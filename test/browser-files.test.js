'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip } = require('./browser-harness');

test('browser: files', { skip }, async t => {
  const { rawBoard, assertRawFinished, boardOf, wave, fixture, files, mock } = await setup(t);

  await t.test('audio file picker submits WAV to Audiopsy and persists the raw transcription', async () => {
    const { page, frame } = await rawBoard('File');
    const index = files.length;
    const [chooser] = await Promise.all([page.waitForFileChooser(), frame.click('#now-card [data-act="audiofile"]')]);
    await chooser.accept([fixture]);
    await frame.waitForSelector('.recording-start .recording-continue:not([disabled])');
    await frame.click('.recording-start .recording-continue');
    await frame.waitForSelector('[data-tr-action="voices-start"]', { visible: true });
    assert.equal(await frame.$eval('.tc-person-name[data-person="a"]', el => el.value), 'File');
    await frame.click('[data-tr-action="voices-start"]');
    await assertRawFinished(page, frame, index, 'file');
    assert.equal(mock.fileRequests, 2, 'only the failed request was retried');
    const texts = f => f.evaluate(() => draftCards().sort((a, b) => a.ord - b.ord).map(it => it.by + ':' + it.text));
    await frame.$eval('[data-act="draftSplit"]', button => button.click());
    const marker = await frame.waitForSelector('.split-marker');
    const first = await marker.boundingBox();
    assert.match(await marker.evaluate(el => el.getAttribute('aria-label')), /Wort 1/);
    await page.keyboard.press('ArrowRight');
    assert.match(await marker.evaluate(el => el.getAttribute('aria-label')), /Wort 2/);
    const second = await marker.boundingBox();
    await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
    await page.mouse.down();
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2, { steps: 4 });
    await page.mouse.up();
    assert.match(await marker.evaluate(el => el.getAttribute('aria-label')), /Wort 1/);
    await page.keyboard.press('ArrowRight');
    await frame.click('[data-act="draftSplitApply"]');
    await frame.waitForFunction(() => draftCards().length === 2);
    assert.deepEqual(await texts(frame), ['a:First Second', 'a:Third']);
    assert.deepEqual(await frame.evaluate(() => draftCards().map(it => [it.source.wordStart, it.source.wordEnd])
      .sort((a, b) => a[0] - b[0])), [[0, 1], [2, 2]]);
    assert.equal(await frame.$eval('.tc-raw .tc-final', e => e.textContent), '');
    assert.ok(await frame.$('.it.draft + .draft-join:has(.join) + .it.draft'));
    const mergeLayout = await frame.$eval('.draft-join', el => {
      const button = el.querySelector('.join');
      const previous = el.previousElementSibling;
      const next = el.nextElementSibling;
      return { height: el.offsetHeight, buttonSize: button.offsetHeight,
        gap: next.offsetTop - previous.offsetTop - previous.offsetHeight };
    });
    assert.equal(mergeLayout.height, 0, 'merge adds no row to the draft area');
    assert.ok(mergeLayout.buttonSize <= 16, 'merge icon is compact');
    assert.ok(mergeLayout.gap <= 7, 'merge keeps normal card spacing');
    // The changes are in the board's history like any other.
    await frame.evaluate(() => doUndo());
    assert.deepEqual(await texts(frame), ['a:First Second Third']);
    await frame.evaluate(() => doRedo());
    // Reload from persisted raw data, not the capture object's transient text.
    // Twine's parent shell owns the board iframe. Reload the actual user-facing page.
    await page.reload({ waitUntil: 'domcontentloaded' });
    const reopened = await boardOf(page);
    try {
      await reopened.waitForFunction(() => tr?.loaded && tr.state?.transcript === 'First Second Third', { timeout: 15000 });
    } catch (error) {
      throw new Error('Reopening the board failed: ' + JSON.stringify(await reopened.evaluate(() => ({
        cur, me, loaded: tr?.loaded, total: tr?.state?.total, recording: tr?.state?.recording
      }))) + '; page errors: ' + page.errors.join(', '), { cause: error });
    }
    await reopened.waitForFunction(() => document.querySelectorAll('.it.draft').length === 2);
    assert.deepEqual(await texts(reopened), ['a:First Second', 'a:Third']);
    assert.equal(await reopened.$eval('.tc-raw .tc-text', e => e.hidden), true);
    await reopened.click('.draft-join .join');
    await reopened.waitForFunction(() => draftCards().length === 1);
    assert.deepEqual(await texts(reopened), ['a:First Second Third']);
    // the joined card is drawn once more when the server has answered
    await reopened.waitForFunction(() => !unanswered.size);
    await reopened.click('[data-act="draftAccept"]');
    await reopened.waitForFunction(() => !draftCards().length && document.querySelector('.it:not(.draft) .card-speaker'));
    const [nextFile] = await Promise.all([
      page.waitForFileChooser(), reopened.click('#now-card [data-act="audiofile"]')
    ]);
    await nextFile.accept([fixture]);
    // The board's own pickers set the beginning; they open inside the dialog.
    await reopened.waitForSelector('.recording-start .recording-continue:not([disabled])');
    assert.equal(await reopened.$('.recording-start input'), null, 'no native date or time field');
    await reopened.click('.recording-start [data-ai="time"]');
    await reopened.waitForSelector('dialog #clock [data-m="s"]', { visible: true });
    await page.keyboard.press('Enter');
    await reopened.waitForFunction(() => /12:00:00/.test(document.querySelector('.ai-row [data-ai="time"]').textContent));
    await reopened.click('.recording-start .recording-continue');
    await reopened.waitForFunction(() => !tr.capture && !tr.state.recording &&
      tr.state.total === 6 && draftCards().length === 1);
    assert.deepEqual(await texts(reopened), ['b:First Second Third']);
    await reopened.click('[data-act="draftAcceptAll"]');
    await reopened.waitForFunction(() => !draftCards().length &&
      [...items.values()].filter(item => item.source?.recordingId === tr.state.id).length === 2);
    assert.deepEqual(await reopened.evaluate(() => [...items.values()]
      .filter(item => item.source?.recordingId === tr.state.id)
      .sort((a, b) => a.source.wordStart - b.source.wordStart).map(item => item.by)), ['a', 'b']);
    assert.equal(await reopened.$$eval('.secw .it [data-act="sourceAudio"]', nodes => nodes.length), 2);
  });
  await t.test('a dropped audio file uses the same Audiopsy file endpoint', async () => {
    const { page, frame } = await rawBoard('Drop');
    const index = files.length;
    await frame.$eval('#now-card', (el, bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], 'speech.wav', { type: 'audio/wav' }));
      el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, Array.from(wave));
    await frame.waitForSelector('.recording-start .recording-continue:not([disabled])');
    await frame.click('.recording-start .recording-continue');
    await frame.waitForSelector('[data-tr-action="voices-start"]', { visible: true });
    await frame.click('[data-tr-action="voices-start"]');
    await assertRawFinished(page, frame, index, 'file');
  });
  await t.test('detected speakers split the proposals and can be corrected', async () => {
    const { frame } = await rawBoard('Voices');
    mock.fileSpeakers = [0, 1, 1];
    let release;
    mock.fileGate = new Promise(resolve => { release = resolve; });
    await frame.evaluate(bytes => queueAudioFiles([{ id: 'f', file: new File([new Uint8Array(bytes)], 'speech.wav'), start: null, duration: 3000 }]), Array.from(wave));
    await frame.waitForSelector('[data-tr-action="voices-start"]', { visible: true });
    await frame.click('[data-tr-action="voices-start"]');
    await frame.waitForSelector('.tc-raw .tc-progress.working .tc-spinner', { visible: true });
    assert.equal(await frame.$eval('.tc-header .tc-state', e => e.textContent), '');
    release();
    const proposals = () => frame.evaluate(() => draftCards().sort((a, b) => a.ord - b.ord).map(it => it.by + ':' + it.text));
    await frame.waitForFunction(() => !tr.capture && draftCards().length === 2, { timeout: 20000 });
    mock.fileSpeakers = [];
    assert.deepEqual(await proposals(), ['a:First', 'b:Second Third']);
    assert.equal(await frame.$eval('.tc-progress', e => e.hidden), true);
    const look = () => frame.$$eval('.it.draft', cards =>
      cards.map(card => getComputedStyle(card).borderLeftColor));
    const [first, second] = await look();
    assert.notEqual(first, second, 'proposals wear the colour of their speaker');
    for (const selector of ['.it.draft .tx', '.tc-raw', '#comp']) {
      // The board claims the event, even where it cannot scroll any further.
      const claimed = await frame.$eval(selector, el =>
        !el.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true })));
      assert.ok(claimed, 'the wheel scrolls the board over ' + selector);
    }
    await frame.click('[data-act="draftSwap"]');
    await frame.waitForFunction(() => draftCards().some(it => it.by === 'b' && it.text === 'First'));
    assert.deepEqual(await proposals(), ['b:First', 'a:Second Third']);
    // The answer to the first of several writes still has the old state of the other cards: it must not show again.
    assert.deepEqual(await frame.evaluate(() => {
      const old = new Map(stored), ids = draftCards().map(it => it.id);
      for (const id of ids) patch(id, { title: 'New' });
      applySnapshot(old);
      const shown = ids.map(id => items.get(id).title);
      for (const id of ids) patch(id, { title: '' });
      return shown;
    }), ['New', 'New']);
    // Kind, person and text are changed exactly as on every other card, without a version nobody has agreed to.
    // the writes above are answered one by one, and each answer may draw the card anew
    await frame.waitForFunction(() => draftCards().every(it => stored.get(it.id)?.title === ''));
    await frame.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await frame.click('.it.draft .tx');
    await frame.waitForSelector('.it.sel [data-act="roles"]');
    await frame.$eval('.it.sel [data-act="roles"]', button => button.click()); // selecting may still be redrawing the card
    assert.equal(await frame.$('.picker .pdot'), null, 'who speaks is changed at the initial, not here as well');
    await frame.$eval('.it.sel [data-act="speaker"]', button => button.click());
    await frame.waitForFunction(() => items.get(sel).by === 'a');
    if (!await frame.$('.picker')) await frame.click('.it.sel [data-act="roles"]');
    await frame.$eval('.picker [data-act="art"][data-r="frage"]', button => button.click());
    await frame.waitForFunction(() => items.get(sel).role === 'frage');
    assert.deepEqual(await frame.evaluate(() => { const { v, hist = null, draft } = items.get(sel); return { v, hist, draft }; }),
      { v: 1, hist: null, draft: true });
    assert.deepEqual(await proposals(), ['a:First', 'a:Second Third']);
  });
});
