'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip, sleep } = require('./browser-harness');

test('browser: the view stays with the input card while cards arrive', { skip }, async t => {
  const { rawBoard, wave, mock } = await setup(t);
  const { page, frame } = await rawBoard('Follow');
  mock.fileSpeakers = [0, 1, 1];
  // enough conversation to leave the screen, then look at its end
  await frame.evaluate(async () => {
    for (let i = 0; i < 30; i++) await put('c' + i, { ...newCard({ mode: 'flow', ord: i + 1 }), text: 'Beitrag ' + i });
  });
  await frame.waitForFunction(() => document.querySelectorAll('#flow .it').length >= 30);
  const place = where => frame.evaluate(async where => {
    const r = document.querySelector('#now-card').getBoundingClientRect();
    view.y += where === 'low' ? innerHeight - 100 - r.top : 300 - r.top;
    apply();
    window.tops = [];
    window.watching = true;
    (function look() {
      const r = document.querySelector('#now-card').getBoundingClientRect();
      tops.push([Math.round(r.top), Math.round(r.bottom)]);
      if (watching) requestAnimationFrame(look);
    })();
  }, where);
  const names = ['1.wav', '2.wav', '3.wav', '4.wav', '5.wav', '6.wav'];
  const importFiles = async () => {
    await frame.$eval('#now-card', (el, bytes, names) => {
      const dt = new DataTransfer();
      for (const name of names) dt.items.add(new File([new Uint8Array(bytes)], name, { type: 'audio/wav' }));
      el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, Array.from(wave), names);
    await (await frame.waitForSelector('.recording-continue:not([disabled])')).click();
  };
  await importFiles();
  await (await frame.waitForSelector('[data-tr-action="voices-start"]', { visible: true })).click();
  const finished = n => frame.waitForFunction(n => !tr.capture && !tr.queue.length && tr.state?.inputs?.length === n && !tr.state.recording &&
    draftCards().length === 2 * n, { timeout: 25000 }, n);
  const seen = () => frame.evaluate(() => { watching = false; return [tops, innerHeight]; });

  await frame.waitForFunction(() => tr.capture);
  await place('middle');
  await finished(6);
  await sleep(300);
  let [tops, height] = await seen();
  const spread = list => Math.max(...list) - Math.min(...list);
  assert.ok(spread(tops.map(r => r[0])) <= 2, 'the card does not move while proposals arrive above it: ' + [...new Set(tops.map(String))].join(' | '));

  // only the upper part of the card is in view, as with a long list on a small screen
  await place('low');
  await importFiles();
  await finished(12);
  await sleep(300);
  [tops, height] = await seen();
  assert.ok(tops.every(r => r[0] > 0 && r[0] < height - 40), 'the card never leaves the screen: ' + [...new Set(tops.map(String))].join(' | '));

  // whoever reads further up keeps their place
  await importFiles();
  await frame.evaluate(() => {
    const at = document.querySelector('.it[data-id="c10"]');
    view.y += 200 - at.getBoundingClientRect().top;
    apply();
    window.read = [];
    window.watching = true;
    (function look() {
      read.push(Math.round(document.querySelector('.it[data-id="c10"]').getBoundingClientRect().top));
      if (watching) requestAnimationFrame(look);
    })();
  });
  await finished(18);
  const read = await frame.evaluate(() => { watching = false; return read; });
  assert.ok(spread(read) <= 2, 'reading is not disturbed: ' + [...new Set(read)].join(' '));
  assert.deepEqual(page.errors, []);
});
