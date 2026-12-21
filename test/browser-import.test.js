'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip, sleep } = require('./browser-harness');

const shot = (page, name) => process.env.TWINE_SHOTS && page.screenshot({ path: `${process.env.TWINE_SHOTS}/${name}.png` });

test('browser: import', { skip }, async t => {
  const { rawBoard, wave, mock, files } = await setup(t);
  const drop = (frame, names) => frame.$eval('#now-card', (el, bytes, names) => {
    const dt = new DataTransfer();
    for (const name of names) dt.items.add(new File([new Uint8Array(bytes)], name, { type: 'audio/wav' }));
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, Array.from(wave), names);
  const rows = frame => frame.$$eval('.ai-row', list => list.map(row =>
    row.querySelector('.recording-filename').textContent + ' ' + row.querySelector('[data-ai="time"]').textContent.trim()));

  const states = frame => frame.$$eval('.tc-queue li', list => list.map(li => li.className + ' ' + li.querySelector('.tc-name').textContent));

  await t.test('several files are ordered, timed and transcribed one after the other', async () => {
    const { page, frame } = await rawBoard('Several');
    await drop(frame, ['Teil 10.wav', 'Teil 2.wav', 'Teil 1.wav']);
    await frame.waitForSelector('.recording-continue:not([disabled])');
    assert.deepEqual(await rows(frame), ['Teil 1.wav Uhrzeit', 'Teil 2.wav +0:03', 'Teil 10.wav +0:06']);
    // the first file gets a start through Twine's own clock; the others follow it
    await frame.click('.ai-row [data-ai="time"]');
    await frame.waitForSelector('dialog #clock');
    await page.keyboard.press('Enter');
    assert.deepEqual(await rows(frame), ['Teil 1.wav 12:00:00', 'Teil 2.wav 12:00:03', 'Teil 10.wav 12:00:06']);
    // the last one starts later: a pause appears
    await frame.click('.ai-row:last-child [data-ai="time"]');
    const digits = await frame.waitForSelector('#clock [data-m="m"]');
    await digits.click();
    const dial = await (await frame.$('#clock .ck-dial')).boundingBox();
    await page.mouse.click(dial.x + dial.width - 24, dial.y + dial.height / 2); // a quarter past
    await page.keyboard.press('Enter');
    assert.deepEqual(await rows(frame), ['Teil 1.wav 12:00:00', 'Teil 2.wav 12:00:03', 'Teil 10.wav 12:15:06']);
    assert.match(await frame.$eval('.ai-gap', el => el.textContent), /Pause 15:00/);
    assert.match(await frame.$eval('.ai-summary', el => el.textContent), /3 Dateien · 0:09 · 1 Pause \(15:00\)/);
    await shot(page, 'import');
    // moved up, the set time stays with its file and now contradicts the order
    await frame.click('.ai-row:last-child [data-ai="up"]');
    assert.deepEqual(await rows(frame), ['Teil 1.wav 12:00:00', 'Teil 10.wav 12:15:06', 'Teil 2.wav 12:15:09']);
    await frame.click('.ai-row:last-child [data-ai="up"]');
    await frame.click('.ai-row:first-child [data-ai="down"]');
    await frame.waitForSelector('.ai-gap');
    await frame.click('.ai-row:nth-of-type(2) [data-ai="up"], .ai-row[data-i="1"] [data-ai="up"]');
    assert.deepEqual(await rows(frame), ['Teil 1.wav 12:00:00', 'Teil 2.wav 12:00:03', 'Teil 10.wav 12:15:06']);

    mock.fileSpeakers = [0, 1, 1];
    await frame.click('.recording-continue');
    // nothing may start while people say who is who
    await frame.waitForSelector('[data-tr-action="voices-start"]', { visible: true });
    await sleep(3000); // longer than one poll of the server
    assert.deepEqual(await frame.evaluate(() => [!!tr.capture, tr.queue.length, tr.state]), [false, 3, null]);
    assert.deepEqual(await states(frame), ['waiting Teil 1.wav', 'waiting Teil 2.wav', 'waiting Teil 10.wav']);

    let release;
    mock.fileGate = new Promise(resolve => { release = resolve; });
    await frame.click('[data-tr-action="voices-start"]');
    // the whole import stays listed: a check mark for what is done, the rotating icon for the running file
    await frame.waitForSelector('.tc-queue li.running [data-tr-action="cancel"]', { visible: true });
    assert.deepEqual(await states(frame), ['running Teil 1.wav', 'waiting Teil 2.wav', 'waiting Teil 10.wav']);
    while (!files.length) await sleep(50); // the first attempt is answered with 503 and repeated
    release();
    mock.fileGate = new Promise(resolve => { release = resolve; });
    await frame.waitForFunction(() => document.querySelector('.tc-queue li:nth-child(2).running'));
    assert.deepEqual(await states(frame), ['done Teil 1.wav', 'running Teil 2.wav', 'waiting Teil 10.wav']);
    assert.equal(await frame.$$eval('.tc-spinner, .running .tc-mark', list => list.filter(el => el.offsetWidth).length), 1);
    await shot(page, 'list');
    release();
    mock.fileGate = null;
    await frame.waitForFunction(() => !tr.capture && !tr.queue.length && tr.state?.inputs?.length === 3 && !tr.state.recording &&
      draftCards().length === 6, { timeout: 25000 });
    assert.deepEqual(await states(frame), ['done Teil 1.wav', 'done Teil 2.wav', 'done Teil 10.wav']);
    const inputs = await frame.evaluate(() => tr.state.inputs.map(i => [i.fileName, i.audioStart, i.audioEnd,
      new Date(i.recordedAt).toTimeString().slice(0, 8)]));
    assert.deepEqual(inputs, [['Teil 1.wav', 0, 3, '12:00:00'], ['Teil 2.wav', 3, 6, '12:00:03'], ['Teil 10.wav', 6, 9, '12:15:06']]);
    await frame.waitForFunction(() => document.querySelectorAll('.draft-input').length === 3);
    await shot(page, 'imported');
    await frame.waitForFunction(() => document.querySelector('.tc-queue').hidden); // it goes once everything is done
    // a mix-up in one file is corrected without touching the others
    const speakers = () => frame.evaluate(() => draftCards().sort((a, b) => a.ord - b.ord).map(it => it.by).join(''));
    assert.equal(await speakers(), 'ababab');
    await frame.$$eval('[data-act="draftSwapInput"]', list => list[1].click());
    assert.equal(await speakers(), 'abbaab');
    // cards of different files never merge
    assert.equal(await frame.$$eval('.draft-join', list => list.length), 3);
    // each card plays its own stretch
    const bytes = await frame.evaluate(async () => {
      const it = draftCards().sort((a, b) => a.ord - b.ord)[4];
      return (await (await fetch(`/api/boards/${cur}/audio/${it.id}`)).arrayBuffer()).byteLength;
    });
    assert.ok(bytes > 44);
    assert.deepEqual(page.errors, []);
  });

  await t.test('a failed file holds the queue, can be tried again or skipped, and can be cancelled', async () => {
    const { page, frame } = await rawBoard('Retry');
    mock.fileSpeakers = [];
    mock.refuseFiles = 1;
    await drop(frame, ['1.wav', '2.wav']);
    await (await frame.waitForSelector('.recording-continue:not([disabled])')).click();
    await (await frame.waitForSelector('[data-tr-action="voices-start"]', { visible: true })).click();
    await frame.waitForSelector('[data-tr-action="queue-retry"]', { visible: true });
    assert.match(await frame.$eval('.tc-held', el => el.textContent), /1\.wav.*unreadable/);
    assert.deepEqual(await states(frame), ['failed 1.wav', 'waiting 2.wav']);
    await shot(page, 'held');
    await sleep(2800);
    assert.deepEqual(await frame.evaluate(() => [tr.queue.length, !!tr.capture, draftCards().length]), [2, false, 0], 'the next file waits');
    await frame.click('[data-tr-action="queue-retry"]');
    await frame.waitForFunction(() => tr.state?.inputs?.length === 1 && draftCards().length === 1, { timeout: 15000 });

    let release;
    mock.fileGate = new Promise(resolve => { release = resolve; });
    await (await frame.waitForSelector('.tc-queue li.running:nth-child(2) [data-tr-action="cancel"]', { visible: true })).click();
    await frame.waitForFunction(() => tr.held.includes('abgebrochen') && !tr.capture && tr.queue.length === 1);
    release();
    mock.fileGate = null;
    await frame.click('[data-tr-action="queue-skip"]');
    await frame.waitForFunction(() => !tr.queue.length && !tr.held && tr.state?.recording === false && tr.state.inputs.length === 1);
    assert.deepEqual(await frame.evaluate(() => draftCards().map(it => it.text)), ['First Second Third']);
    assert.deepEqual(page.errors, []);
  });
});
