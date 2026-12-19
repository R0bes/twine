'use strict';
/* End-to-end tests in a real (headless) Chrome or Chromium.
   Skipped when no browser is found; set CHROME_PATH to point at one. */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('fs'),
  path = require('path');
const { startServer, ROOT } = require('./server');

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];
const chrome = CANDIDATES.find(p => p && fs.existsSync(p));
let puppeteer = null;
try {
  puppeteer = require('puppeteer-core');
} catch (e) {}
const skip = !chrome
  ? 'no Chrome/Chromium found (set CHROME_PATH)'
  : !puppeteer
    ? 'puppeteer-core not installed'
    : false;

const sleep = ms => new Promise(r => setTimeout(r, ms));

test('browser', { skip }, async t => {
  let modelCalls = 0;
  const model = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const { words } = JSON.parse(body.messages[1].content);
    const contributions = [];
    for (let i = 0; i < words.length; i += 5) {
      const batch = words.slice(i, i + 5);
      contributions.push({ speaker: i % 10 === 0 ? 'a' : 'b', text: batch.map(w => w[1]).join(' '),
        wordStart: batch[0][0], wordEnd: batch.at(-1)[0] });
    }
    if (++modelCalls === 1) contributions[0].wordStart = 1; // exercise bounded structural retry
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ message: { content: JSON.stringify({ contributions, pendingFromWord: null }) },
      prompt_eval_count: 20, eval_count: 10 }));
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  const srv = await startServer({ OLLAMA_URL: 'http://127.0.0.1:' + model.address().port,
    TWINE_EXPERIMENT_FILE: '', OLLAMA_PROMPT_FILE: '' });
  let browser;
  t.after(async () => {
    try { await browser?.close(); } finally {
      await srv.stop();
      model.closeAllConnections();
      await new Promise(resolve => model.close(resolve));
    }
  });
  browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });

  // a fresh browser profile per person, collecting page errors (web fonts may be offline: ignored)
  async function person(name) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    await page.setViewport({ width: 1400, height: 900 });
    await page.bringToFront();
    await page.goto(srv.url);
    await page.waitForSelector('#prof[data-state="center"]', { visible: true });
    await sleep(200);
    assert.ok(await page.$eval('main', e => e.hidden), 'the board list waits for name and colour');
    await page.type('#pn', name);
    assert.ok(await page.$eval('#prof', e => !e.classList.contains('open')), 'the colours start collapsed');
    // both pick blue
    const blue = '.cols button[data-c="#254bb2"]';
    if (await page.$(blue)) {
      await page.click('#pdot');
      await sleep(450);
      assert.strictEqual(await page.$$eval('.cols button', e => e.length), 5);
      // read in the same task as the click, so the flight has certainly not landed yet
      const [before, inSlot] = await page.$eval(blue, e => {
        const before = card.color;
        e.click();
        return [before, e.style.getPropertyValue('--hc')];
      });
      assert.strictEqual(inSlot, before, 'the previous colour is in the slot as soon as the new one takes off');
      await sleep(400);
      assert.ok(!(await page.$(blue)), 'the previous colour took its place');
    }
    await page.keyboard.press('Enter');
    await page.waitForSelector('#prof[data-state="pill"]');
    await sleep(850);
    return page;
  }
  let mira, kai, miraB, kaiB;
  // the document of the board that is open in this page, once it is shown
  async function boardOf(page) {
    const el = await page.waitForSelector('#board.ready', { timeout: 15000 });
    return el.contentFrame();
  }

  await t.test('a new board asks for nothing and shows the owner', async () => {
    mira = await person('Mira');
    await mira.$eval('#prof', e => (e.sameElement = true));
    await mira.$eval('#plus', e => e.click());
    miraB = await boardOf(mira);
    await miraB.waitForFunction(() => me === 'a' && people.a.n === 'Mira');
    await mira.waitForSelector('#prof[data-state="stack"]', { visible: true });
    assert.ok(await mira.$eval('#prof', e => e.sameElement), 'the visiting card is the same element on the board');
    await sleep(1200); // page transition and fade-in
    assert.deepStrictEqual(mira.errors, []);
  });

  await t.test('invite by icons, confirmed by the owner', async () => {
    await mira.waitForSelector('#prof .vc-dot.other.empty', { visible: true });
    await mira.$eval('#prof .vc-dot.other.empty', e => e.click());
    await miraB.waitForSelector('#seat .code');
    await mira.waitForSelector('#prof .vc-dot.other.empty.timing', { visible: true });
    assert.strictEqual(
      await miraB.$eval('#seat', e => e.textContent.replace(/\p{Extended_Pictographic}|\p{Join_Control}|\uFE0F/gu, '')),
      '',
      'icons only, no text'
    );
    const icons = await miraB.evaluate(() => seatInfo.invites[0].icons);
    kai = await person('Kai');
    await kai.click('#join');
    await sleep(400);
    for (const i of icons) await kai.click(`#grid [data-i="${i}"]`);
    // waiting can be called off, which frees the invite for another try
    await kai.waitForSelector('main.pending #cancel', { visible: true, timeout: 10000 });
    await miraB.waitForSelector('#seat .who');
    await sleep(500);
    await kai.click('#cancel');
    await miraB.waitForSelector('#seat .code');
    assert.ok(await kai.$eval('main', e => !e.classList.contains('coding') && !e.classList.contains('pending')));
    await kai.click('#join');
    await sleep(500);
    for (const i of icons) await kai.click(`#grid [data-i="${i}"]`);
    await miraB.waitForFunction(() => document.querySelector('#seat .who')?.textContent === 'Kai');
    await miraB.$eval('#seat [data-i="0"]', e => e.click());
    kaiB = await boardOf(kai);
    await kaiB.waitForFunction(() => typeof me !== 'undefined' && me === 'b', { timeout: 10000 });
    await miraB.waitForFunction(() => people.b.n === 'Kai');
  });

  await t.test('same colour: each sees themselves in it and the other in the opposite one', async () => {
    const see = p => p.evaluate(() => [pc(me), pc(other(me))]);
    assert.deepStrictEqual(await see(miraB), ['#254bb2', '#86700a']);
    assert.deepStrictEqual(await see(kaiB), ['#254bb2', '#86700a']);
  });

  await t.test('name changes arrive at the other person', async () => {
    await kaiB.evaluate(() => {
      setProfile('Kai B', PERSON_COLORS[1]);
      syncProfile();
    });
    await miraB.waitForFunction(() => people.b.n === 'Kai B' && pc('b') === PERSON_COLORS[1]);
    assert.deepStrictEqual([...mira.errors, ...kai.errors], []);
  });

  await t.test('the people open into a card with both of them, yourself last and editable', async () => {
    await kai.bringToFront();
    await kai.waitForSelector('#prof[data-state="stack"]', { visible: true });
    await sleep(800);
    await kai.$eval('#prof .vc-dot.own', e => e.click());
    await kai.waitForSelector('#prof[data-state="corner"]');
    await sleep(800);
    assert.ok(await kai.$eval('#prof .vc-caret', e => e.hidden), 'no caret before the name is clicked');
    await kai.$eval('#prof .vc-dot.own', e => e.click());
    await sleep(450);
    const picked = await kai.$eval('#prof .cols button', e => (e.click(), e.dataset.c));
    await miraB.waitForFunction(c => people.b.c === c, { polling: 100 }, picked);
    assert.strictEqual(await kai.$eval('#prof', e => e.dataset.state), 'corner', 'applied while still open');
    await kai.$eval('#prof input', e => e.focus());
    assert.ok(await kai.$eval('#prof .vc-caret', e => !e.hidden));
    assert.strictEqual(await kai.$eval('#prof .vc-name.other', e => e.textContent), 'Mira');
    assert.strictEqual(await kai.$$eval('#prof .cols button', e => e.length), 4, 'their colour is not on offer');
    await kai.$eval('#prof input', e => e.select());
    await kai.keyboard.type('Kai C');
    await kai.keyboard.press('Enter');
    await kai.waitForSelector('#prof[data-state="stack"]');
    await mira.bringToFront();
    await miraB.waitForFunction(() => people.b.n === 'Kai C');
    assert.deepStrictEqual([...mira.errors, ...kai.errors], []);
  });

  await t.test('a new title needs the other person to agree', async () => {
    await miraB.$eval('#bt', e => {
      e.focus();
      e.select();
    });
    await mira.keyboard.type('Urlaub');
    await mira.keyboard.press('Enter');
    await kaiB.waitForFunction(() => /Mira schlägt vor: Urlaub/.test(document.querySelector('#btp').textContent));
    assert.strictEqual(await kaiB.$eval('#bt', e => e.value), 'Board');
    await kaiB.$eval('#btp [data-t="yes"]', e => e.click());
    for (const p of [miraB, kaiB])
      await p.waitForFunction(
        () => document.querySelector('#bt').value === 'Urlaub' && document.querySelector('#btp').hidden
      );
  });

  await t.test('a wrong code is sent by itself, turns red and is cleared; the icon grid can be dismissed', async () => {
    const page = await person('Eve');
    await page.waitForSelector('#join', { visible: true });
    await page.click('#join');
    assert.ok(await page.$eval('main', e => e.classList.contains('coding')));
    await sleep(500);
    for (const i of [0, 1, 2, 3, 4]) await page.click(`#grid [data-i="${i}"]`);
    await page.waitForSelector('#join.bad', { timeout: 10000 });
    await page.waitForFunction(() => !document.querySelector('#join.bad, #join i.on'));
    await page.$eval('#join', e => e.click());
    assert.ok(await page.$eval('main', e => !e.classList.contains('coding')));
    await page.click('#join');
    await page.mouse.click(20, 300);
    assert.ok(await page.$eval('main', e => !e.classList.contains('coding')));
  });

  await t.test('the visiting card needs a letter, and a click next to it confirms', async () => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.bringToFront();
    await page.goto(srv.url);
    await page.waitForSelector('#prof', { visible: true });
    await page.keyboard.press('Enter');
    await page.mouse.click(5, 300);
    await sleep(300);
    assert.strictEqual(await page.$eval('#prof', e => e.dataset.state), 'center');
    await page.type('#pn', 'B');
    await page.mouse.click(5, 300);
    await page.waitForSelector('#prof[data-state="pill"]');
    assert.strictEqual(await page.$eval('#pn', e => e.value), 'B');
  });

  await t.test('the lock opens by itself once the password is typed, and locks again on click', async () => {
    const page = await person('Ada');
    await page.waitForSelector('#lock', { visible: true });
    await page.click('#lock');
    await sleep(400);
    await page.keyboard.type('secret');
    assert.strictEqual(await page.$eval('#stars', e => e.textContent), '******');
    await page.waitForSelector('#lock[aria-pressed="true"]');
    assert.ok(await page.$eval('#lockbox', e => !e.classList.contains('typing')));
    await page.click('#lock');
    await page.waitForSelector('#lock[aria-pressed="false"]');
  });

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
    await miraB.waitForSelector(selector);
    // The test before this one changes the canvas position; bring the card into view.
    await miraB.evaluate(() => { view = { x: 70, y: 30, s: 1 }; apply(); });
    await miraB.click(selector);
    await miraB.waitForFunction(id => sourcePlayback?.cardId === id &&
      !sourcePlayback.audio.paused && sourcePlayback.audio.currentTime > 0, {}, promoted);
    assert.equal(await miraB.$eval(selector, e => e.getAttribute('aria-pressed')), 'true');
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
    await miraB.waitForFunction(n => typeof items !== 'undefined' && items.size === n, { timeout: 15000 }, expected);
    assert.match(await miraB.$eval('#bt', e => e.value), /Filmabend/);
    assert.ok((await miraB.$$eval('#flow .it', e => e.length)) > 20, 'cards are rendered');

    await mira.goto(srv.url);
    await mira.waitForSelector('.board');
    await mira.hover('.board');
    await sleep(350);
    await mira.click('.board [aria-label="Löschen"]');
    await mira.click('.board [aria-label="Löschen"]');
    await mira.waitForFunction(() => document.querySelectorAll('.board').length === 1);
    assert.deepStrictEqual(mira.errors, []);
  });

  await t.test('transcription stays on the board, retries and preserves human review', async () => {
    const page = await person('Review');
    await page.$eval('#plus', e => e.click());
    const frame = await boardOf(page);
    await frame.waitForFunction(() => me === 'a');
    await frame.$eval('[data-act="transcription"]', e => e.click());
    const host = '#flow #transcription-card';
    await frame.waitForSelector(host, { visible: true });
    const fixture = path.join(srv.data, 'review-fixture.json');
    fs.writeFileSync(fixture, JSON.stringify({ words: Array.from({ length: 50 }, (_, i) => ({
      word: 'word' + i, start: i / 2, end: (i + 1) / 2, probability: 1
    })) }));
    const [chooser] = await Promise.all([page.waitForFileChooser(), frame.click(host + ' [data-tr-action="import"]')]);
    await chooser.accept([fixture]);
    await frame.waitForFunction(() => tr.state?.covered === 50 && !tr.processing && !tr.mutating, { timeout: 15000 });
    assert.equal(await frame.evaluate(() => tr.state.metrics.failures), 1);
    assert.ok(modelCalls >= 3);
    const turn = host + ' .tc-turn:first-child';
    await frame.$eval(turn + ' [data-tr-action="speaker"][data-speaker="b"]', e => e.click());
    await frame.$eval(turn + ' textarea', e => {
      e.value = 'Human correction';
      e.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await frame.$eval(turn + ' [data-tr-action="save-edit"]', e => e.click());
    await frame.waitForFunction(() => !tr.mutating && tr.state.cards[0].text === 'Human correction');
    assert.equal(await frame.evaluate(() => tr.state.cards[0].speaker), 'b');
    assert.equal(await frame.evaluate(() => tr.state.cards[0].protected), true);
    await frame.$eval(turn + ' [data-tr-action="review"]', e => e.click());
    await frame.waitForFunction(() => !tr.mutating && tr.state.cards[0].promoted &&
      items.get(tr.state.cards[0].promoted)?.text === 'Human correction');
    const promoted = await frame.evaluate(() => tr.state.cards[0].promoted);
    await frame.waitForSelector('#flow .it[data-id="' + promoted + '"]');
    assert.deepStrictEqual(page.errors, []);
  });
});
