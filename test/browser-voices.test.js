'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip } = require('./browser-harness');

test('browser: voices', { skip }, async t => {
  const { rawBoard, streams } = await setup(t);

  await t.test('voice samples name the speakers, and cards appear while recording', { timeout: 60000 }, async () => {
    const { page, frame } = await rawBoard('Samples');
    const index = streams.length;
    await frame.evaluate(() => { VOICE_SAMPLE_SECONDS = 1; });
    await frame.click('#now-card [data-act="mic"]');
    for (const person of ['a', 'b']) {
      await frame.waitForSelector(`[data-tr-action="voice-sample"][data-person="${person}"]:not([disabled])`, { visible: true });
      await frame.click(`[data-tr-action="voice-sample"][data-person="${person}"]`);
      await frame.waitForFunction(p => !tr.sampling && tr.voices[p], { timeout: 20000 }, person);
    }
    page.once('dialog', dialog => dialog.accept());
    await frame.click('.tc-voices [data-tr-action="voices-start"]');
    await frame.waitForFunction(() => tr.capture && draftCards().length === 1, { timeout: 20000 });
    assert.equal(streams[index].start.voices.length, 2);
    // Speaker number 1 spoke first: the sample decides, not the order of speaking.
    assert.deepEqual(await frame.evaluate(() => draftCards().map(it => it.by + ':' + it.text)), ['b:First']);
    assert.equal(await frame.$eval('.tc-raw .tc-final', e => e.textContent), 'Reply');
    assert.equal(await frame.$eval('.tc-voices', e => e.hidden), true);
    await frame.evaluate(() => tr.capture.stop());
    await frame.waitForFunction(() => !tr.capture && tr.state?.recording === false, { timeout: 20000 });
    assert.deepEqual(page.errors || [], []);
  });
});
