'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'),
  path = require('path');
const { ROOT } = require('./server');
const { setup, skip, sleep } = require('./browser-harness');

test('browser: canvas', { skip }, async t => {
  const { srv, person, boardOf } = await setup(t);
  const mira = await person('Mira');
  await mira.$eval('#prof', e => (e.sameElement = true));
  await mira.$eval('#plus', e => e.click());
  let miraB = await boardOf(mira);
  await miraB.waitForFunction(() => me === 'a' && people.a.n === 'Person A');

  await t.test('the title sits in the header bar; the board scrolls below it, but not up past it', async () => {
    await mira.bringToFront();
    // the board is empty: a low window, so that there is something to scroll at all
    await mira.setViewport({ width: 1400, height: 300 });
    await sleep(900);
    const wheel = dy =>
      miraB.evaluate(dy => {
        vp.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }));
        return [view.y, Math.round(document.querySelector('#head').getBoundingClientRect().top)];
      }, dy);
    const [top, title] = await wheel(-5000);
    assert.ok(title >= 0 && title < 52, 'title in the bar, at ' + title);
    assert.deepStrictEqual(await wheel(-500), [top, title]);
    assert.deepStrictEqual(await wheel(10), [top - 10, title], 'the title stays where it is');
    assert.deepStrictEqual(await wheel(-5000), [top, title]);
    await mira.setViewport({ width: 1400, height: 900 });
    await sleep(300);
  });

  await t.test('the board cannot be moved away to the left, to the right or downwards', async () => {
    const wheel = (dx, dy) =>
      miraB.evaluate(
        (deltaX, deltaY) => {
          vp.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true }));
          return [Math.round(view.x), Math.round(view.y)];
        },
        dx,
        dy
      );
    for (const [dx, dy] of [
      [-9000, 0],
      [9000, 0],
      [0, 9000]
    ]) {
      const at = await wheel(dx, dy);
      assert.ok(Math.abs(at[0]) < 3000 && Math.abs(at[1]) < 3000, 'stopped at ' + at);
      assert.deepStrictEqual(await wheel(dx, dy), at, 'pushing on does nothing');
    }
    await wheel(0, -9000);
  });

  await t.test('a promoted card plays original audio and can stop it', async () => {
    const id = await miraB.evaluate(() => cur);
    const base = path.join(srv.data, 'boards', 'temp', id + '.transcription');
    fs.writeFileSync(base + '.pcm', Buffer.alloc(8000 * 2 * 4));
    fs.writeFileSync(base + '.json', JSON.stringify({
      id: 'test-recording', sampleRate: 8000, revision: 1, recording: false,
      words: [[0, 'Hello', 0, 3.5, 1]],
      cards: [{ id: 'word-0', speaker: 'a', text: 'Hello', wordStart: 0, wordEnd: 0 }]
    }));
    const promoted = await miraB.evaluate(async id => {
      const result = await api('POST', 'boards/' + id + '/transcription', {
        revision: 1, action: 'review', id: 'word-0', speaker: 'a', text: 'Hello'
      });
      return result.state.cards[0].promoted;
    }, id);
    const selector = `[data-act="sourceAudio"][data-id="${promoted}"]`;
    await miraB.waitForFunction(s => document.querySelector(s + ' .src-time')?.textContent === '0:04', { timeout: 10000 }, selector);
    // The test before this one changes the canvas position; bring the card into view.
    await miraB.evaluate(() => { view = { x: 70, y: 30, s: 1 }; apply(); });
    await miraB.click(selector);
    await miraB.waitForFunction(id => sourcePlayback?.cardId === id &&
      !sourcePlayback.audio.paused && sourcePlayback.audio.currentTime > 0, {}, promoted);
    assert.equal(await miraB.$eval(selector, e => e.getAttribute('aria-pressed')), 'true');
    await miraB.waitForFunction(s => Number(document.querySelector(s).style.getPropertyValue('--played')) > 0.2 &&
      document.querySelector(s + ' .src-time').textContent !== '0:04', {}, selector);
    await miraB.click(selector);
    await miraB.waitForFunction(() => sourcePlayback === null);
    assert.equal(await miraB.$eval(selector, e => e.getAttribute('aria-pressed')), 'false');
  });

  await t.test('the board has no menu; the logo leads back to the start page', async () => {
    assert.strictEqual(await miraB.$('#bmenu'), null);
    await miraB.$eval('#brand', e => e.click());
    await mira.waitForSelector('#board', { hidden: true });
    await mira.waitForSelector('.board', { visible: true });
    assert.ok(await mira.$eval('#prof', e => e.sameElement), 'and it is still that element back on the start page');
  });

  await t.test('import, rename, export and delete on the start page', async () => {
    const file = path.join(ROOT, 'examples', 'demo.json');
    const expected = JSON.parse(fs.readFileSync(file, 'utf8')).items.length;
    await mira.hover('.first');
    await sleep(350);
    const [chooser] = await Promise.all([mira.waitForFileChooser(), mira.click('#imp')]);
    await chooser.accept([file]);
    await mira.waitForFunction(() => document.querySelectorAll('.board').length === 2);
    const id = await mira.$eval('.board .open', e => e.dataset.id);
    const exported = await mira.evaluate(id => api('GET', `boards/${id}/export`), id);
    assert.strictEqual(exported.items.length, expected);

    await sleep(700);
    await mira.click('.board .open');
    miraB = await boardOf(mira);
    await miraB.waitForFunction(n => [...items.values()].filter(item => !item.transcription).length === n,
      { timeout: 15000 }, expected);
    assert.match(await miraB.$eval('#bt', e => e.value), /Filmabend/);
    await miraB.waitForFunction(() => document.querySelectorAll('#flow .it').length > 20);
    await miraB.waitForFunction(() => {
      const bar = document.querySelector('#sbar').getBoundingClientRect();
      const rail = document.querySelector('#rail .ln').getBoundingClientRect();
      return bar.left === 0 && rail.left > bar.right && rail.left - bar.right < 120 &&
        !document.querySelector('#sbridge').hidden;
    });
    const desktopWidth = await miraB.$eval('#flow', el => el.offsetWidth);
    await mira.setViewport({ width: 420, height: 860 });
    await miraB.waitForFunction(width => document.querySelector('#flow').offsetWidth < width, {}, desktopWidth);
    assert.ok(await miraB.$eval('#flow', el => el.getBoundingClientRect().right <= innerWidth));
    await mira.setViewport({ width: 1400, height: 900 });

    await mira.goto(srv.url);
    await mira.waitForSelector('.board');
    await mira.hover('.board');
    await sleep(350);
    mira.on('dialog', dialog => { mira.errors.push('Unexpected board deletion dialog'); void dialog.dismiss(); });
    await mira.click('.board [aria-label="Löschen"]');
    await mira.waitForSelector('.board [aria-label="Löschen bestätigen"]');
    assert.equal(await mira.$eval('.board .del.armed', e => e.textContent), '', 'only the check mark');
    assert.equal((await mira.$$('.board')).length, 2);
    await mira.keyboard.press('Escape');
    await mira.waitForSelector('.board [aria-label="Löschen bestätigen"]', { hidden: true });
    await mira.click('.board [aria-label="Löschen"]');
    await mira.click('.board [aria-label="Löschen bestätigen"]');
    await mira.waitForFunction(() => document.querySelectorAll('.board').length === 1);
    assert.equal((await mira.evaluate(() => api('GET', 'me'))).boards.some(b => b.id === id), false);
    assert.deepStrictEqual(mira.errors, []);
  });
});
