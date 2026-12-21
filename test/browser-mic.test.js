'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip } = require('./browser-harness');

test('browser: mic', { skip }, async t => {
  const { rawBoard, assertRawFinished, streams } = await setup(t);

  await t.test('microphone streams through the AudioWorklet and stops in the same Now Card', async () => {
    const { page, frame } = await rawBoard('Mic');
    const index = streams.length;
    page.once('dialog', dialog => dialog.accept());
    await frame.click('#now-card [data-act="mic"]');
    // Voice samples are offered first and can be skipped.
    await frame.waitForSelector('.tc-voices [data-tr-action="voices-start"]', { visible: true });
    assert.equal(streams.length, index);
    await frame.click('.tc-voices [data-tr-action="voices-start"]');
    await frame.waitForFunction(() => document.querySelector('.tc-raw .tc-final')?.textContent === 'First', { timeout: 20000 });
    assert.equal(await frame.$eval('#now-card .tc-title', e => e.textContent), 'Eingabe');
    await frame.type('#comp', 'Getippt während der Aufnahme');
    await page.keyboard.press('Enter');
    await frame.waitForFunction(() => tr.capture && [...document.querySelectorAll('#flow .it .tx')]
      .some(el => el.textContent === 'Getippt während der Aufnahme'));
    assert.equal(await frame.evaluate(() => document.activeElement?.id), 'comp');
    // The typed card pushes the input down; a click during that move would miss the button.
    await frame.waitForFunction(() => {
      const { top } = document.querySelector('#now-card [data-act="mic"]').getBoundingClientRect();
      window.stopMoves = window.stopMoves?.top === top ? { top, still: window.stopMoves.still + 1 } : { top, still: 0 };
      return window.stopMoves.still >= 10;
    });
    await frame.click('#now-card [data-act="mic"]');
    await assertRawFinished(page, frame, index, 'microphone');
    assert.ok(streams[index].chunks.length >= 2);
  });
  await t.test('a recording phone shows a reduced view that only a long press ends', { timeout: 60000 }, async () => {
    const { page, frame } = await rawBoard('Phone');
    await page.setViewport({ width: 390, height: 780 });
    page.on('dialog', dialog => dialog.accept());
    await frame.evaluate(() => startRawTranscription());
    await frame.waitForSelector('#recorder', { visible: true, timeout: 20000 });
    await frame.waitForFunction(() => document.querySelector('.rec-text').textContent.includes('First'), { timeout: 20000 });
    await frame.evaluate(() => {
      window.markers = [];
      const mark = tr.capture.mark;
      tr.capture.mark = kind => { window.markers.push(kind); return mark(kind); };
    });
    await frame.click('#recorder [data-kind="wichtig"]');
    assert.deepEqual(await frame.evaluate(() => window.markers), ['wichtig']);
    await frame.click('#recorder [data-tr-action="recorder-board"]');
    await frame.waitForSelector('#recorder', { hidden: true });
    await frame.$eval('.tc-recorder-open', button => button.click());
    const stop = await frame.waitForSelector('#recorder .rec-stop', { visible: true });
    await stop.click();
    assert.equal(await frame.evaluate(() => !!tr.capture && !tr.capture.stopping), true, 'a tap does not stop');
    await stop.click({ delay: 1300 });
    await frame.waitForFunction(() => !tr.capture && tr.state?.recording === false, { timeout: 20000 });
    assert.equal(await frame.$('#recorder'), null);
  });
});
