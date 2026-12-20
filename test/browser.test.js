'use strict';
/* End-to-end tests in a real (headless) Chrome or Chromium.
   Skipped when no browser is found; set CHROME_PATH to point at one. */
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { WebSocketServer } = require('ws');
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
  const model = http.createServer((req, res) => {
    modelCalls++;
    res.writeHead(500).end('Ollama must not be used by raw transcription');
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  const files = [];
  let voiceSamples = 0, fileRequests = 0, fileSpeakers = [], fileGate = null;
  const audiopsyHttp = http.createServer(async (req, res) => {
    assert.equal(req.method, 'POST');
    assert.equal(req.headers.authorization, 'Bearer test-token');
    if (req.url === '/v1/audio/voices') {
      req.resume();
      const voice = Array(192).fill(0);
      voice[voiceSamples++] = 1;
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ voice }));
    }
    assert.equal(req.url, '/v1/audio/transcriptions');
    const form = await new Request('http://localhost', {
      method: 'POST', headers: req.headers, body: req, duplex: 'half'
    }).formData();
    assert.equal(form.get('response_format'), 'verbose_json');
    assert.equal(form.get('timestamp_granularities[]'), 'word');
    assert.equal(form.get('diarize'), 'true');
    assert.equal(form.get('num_speakers'), '2');
    const wav = Buffer.from(await form.get('file').arrayBuffer());
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.readUInt32LE(24), 16000);
    if (++fileRequests === 1) {
      res.writeHead(503).end();
      return;
    }
    files.push(wav.subarray(44));
    await fileGate;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ words: [
      { word: 'First', start: 0, end: 0.1, probability: 1 },
      { word: 'Second', start: 0.1, end: 0.2, probability: 1 },
      { word: 'Third', start: 0.2, end: 0.3, probability: 1 }
    ].map((word, i) => ({ ...word, speaker: fileSpeakers[i] ?? null })) }));
  });
  const audiopsy = new WebSocketServer({ server: audiopsyHttp, path: '/ws/stream' });
  await new Promise(resolve => audiopsyHttp.listen(0, '127.0.0.1', resolve));
  const streams = [];
  audiopsy.on('connection', (socket, request) => {
    assert.equal(request.headers.authorization, 'Bearer test-token');
    const stream = { chunks: [], start: null, ended: false };
    streams.push(stream);
    const send = event => socket.send(JSON.stringify(event));
    const final = (word, start, end) => send({ type: 'final', words: [{ word, start, end, probability: 1 }] });
    socket.on('message', (raw, binary) => {
      if (binary) {
        stream.chunks.push(raw);
        if (stream.chunks.length === 1) send({ type: 'partial', text: 'Provisional' });
        if (stream.chunks.length === 2) {
          final('First', 0, 0.1);
          if (stream.start.voices.length) {
            final('Reply', 0.1, 0.2);
            send({ type: 'speakers', start: 0, words: [1, 0], voices: null });
          }
          send({ type: 'partial', text: 'Next draft' });
        }
      } else {
        const event = JSON.parse(raw.toString());
        if (event.type === 'start') {
          stream.start = event;
          send({ type: 'session_started' });
        } else if (event.type === 'end') {
          final('Second', 0.1, 0.2);
          stream.ended = true;
          send({ type: 'session_ended' });
        }
      }
    });
  });
  const srv = await startServer({ OLLAMA_URL: 'http://127.0.0.1:' + model.address().port,
    AUDIOPSY_URL: 'http://127.0.0.1:' + audiopsyHttp.address().port,
    AUDIOPSY_API_TOKEN: 'test-token',
    TWINE_EXPERIMENT_FILE: '', OLLAMA_PROMPT_FILE: '' });
  let browser;
  t.after(async () => {
    try { await browser?.close(); } finally {
      await srv.stop();
      model.closeAllConnections();
      await new Promise(resolve => model.close(resolve));
      for (const socket of audiopsy.clients) socket.terminate();
      await new Promise(resolve => audiopsy.close(resolve));
      audiopsyHttp.closeAllConnections();
      await new Promise(resolve => audiopsyHttp.close(resolve));
    }
  });
  browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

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

  await t.test('a shared device edits and accepts for both, but agrees for nobody', async () => {
    const click = (frame, selector) => frame.$eval(selector, e => e.click());
    await click(miraB, '[data-act="shared"]');
    await click(miraB, '[data-act="sharedAllow"][data-v="a"]');
    await miraB.waitForSelector('[data-act="sharedAllow"][data-v="a"][disabled]');
    assert.equal(await miraB.$('[data-act="sharedOn"]'), null, 'one of two is not enough');
    await kaiB.waitForSelector('[data-act="shared"] .badge');
    await click(kaiB, '[data-act="shared"]');
    await click(kaiB, '[data-act="sharedAllow"][data-v="b"]');
    await miraB.waitForSelector('[data-act="sharedOn"][data-v="1"]');
    const agreed = await miraB.evaluate(() => appendCard('Agreed'));
    await kaiB.waitForFunction(id => items.has(id), {}, agreed);
    await kaiB.evaluate(id => toggleAccept(id), agreed);
    await miraB.waitForFunction(id => agState(items.get(id)) === 'ok', {}, agreed);
    await click(miraB, '[data-act="sharedOn"][data-v="1"]');
    await miraB.waitForFunction(() => shared && document.body.classList.contains('shared'));
    assert.equal(await kaiB.evaluate(() => shared), false, 'only this device');
    const got = await miraB.evaluate(id => {
      const out = { undo: undoStack.length, todo: myTodo().length };
      spk = 'b';
      const typed = appendCard('Typed');
      out.typed = [items.get(typed).by, items.get(typed).acc, 'wb' in items.get(typed)];
      spk = null;
      toggleAccept(typed);
      out.agreedHere = agState(items.get(typed));
      const draft = uid();
      put(draft, { ...newCard({ mode: 'flow', ord: 900 }), by: 'b', text: 'Said', acc: {}, draft: true });
      acceptDrafts([draft]);
      const { draft: open, acc, wb = null } = items.get(draft);
      out.accepted = { open, wb, acc };
      requestDelete(id);
      out.kept = items.has(id) && !items.get(id).del;
      bump(id, { text: 'Changed' });
      out.changed = [items.get(id).v, agState(items.get(id)), items.get(id).acc];
      requestDelete(typed);
      requestDelete(draft);
      out.deleted = !items.has(typed) && !items.has(draft);
      return out;
    }, agreed);
    assert.deepEqual(got, { undo: 0, todo: 0, typed: ['b', {}, false], agreedHere: 'none',
      accepted: { open: false, wb: null, acc: {} }, kept: true, changed: [2, 'chg', { a: 1, b: 1 }], deleted: true });
    // Both see the change as something to answer, each on a device of their own.
    await kaiB.waitForFunction(id => items.get(id).v === 2 && myTodo().some(it => it.id === id), {}, agreed);
    await click(miraB, '[data-act="shared"]');
    await click(miraB, '[data-act="sharedOn"][data-v=""]');
    await miraB.waitForFunction(id => !shared && myTodo().some(it => it.id === id), {}, agreed);
    await miraB.evaluate(id => cascadeDelete(id), agreed);
    await click(kaiB, '[data-act="shared"]');
    await click(kaiB, '[data-act="sharedRevoke"]');
    await miraB.waitForFunction(() => !sharedAllowed());
    assert.deepStrictEqual([...mira.errors, ...kai.errors], []);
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

  // A real, decodable WAV rather than JSON or simulated browser audio.
  const sampleRate = 16000, frames = sampleRate * 3;
  const wave = Buffer.alloc(44 + frames * 2);
  wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(sampleRate, 24); wave.writeUInt32LE(sampleRate * 2, 28);
  wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34); wave.write('data', 36);
  wave.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) wave.writeInt16LE(i % 2000 - 1000, 44 + i * 2);
  const fixture = path.join(srv.data, 'speech.wav');
  fs.writeFileSync(fixture, wave);
  async function rawBoard(name) {
    const page = await person(name);
    await page.$eval('#plus', e => e.click());
    const frame = await boardOf(page);
    await frame.waitForFunction(() => me === 'a' && tr?.loaded && !tr.state);
    await frame.waitForSelector('.tc-raw #comp', { visible: true });
    assert.equal(await frame.$eval('#now-card .tc-title', el => el.textContent), 'Input');
    await frame.$eval('#now-card', el => { el.sameElement = true; });
    return { page, frame };
  }
  async function assertRawFinished(page, frame, streamIndex, source) {
    const expected = source === 'file' ? 'First Second Third' : 'First Second';
    await frame.waitForFunction(text => !tr.capture && tr.state?.transcript === text && !tr.state.recording,
      { timeout: 20000 }, expected);
    assert.equal(await frame.$eval('#now-card .tc-final', e => e.textContent), '');
    assert.equal(await frame.$eval('.tc-raw .tc-text', e => e.hidden), true);
    // The proposal is an ordinary card of the board, right above the input.
    const proposal = await frame.waitForSelector('.secw > .it.k-card.draft');
    assert.equal(await proposal.$eval('.tx', e => e.textContent), expected);
    assert.ok(await proposal.evaluate(el =>
      el.compareDocumentPosition(document.querySelector('#now-card')) & Node.DOCUMENT_POSITION_FOLLOWING));
    assert.equal(await frame.$eval('#now-card .tc-partial', e => e.textContent), '');
    assert.equal(await frame.$eval('#now-card', e => e.sameElement), true, 'the Now Card itself remains in place');
    assert.ok(await frame.$('#now-card.transcribing article[aria-label="Eingabe"]'));
    for (const part of ['.ih .grip', '.ih [data-artopen] svg', '.ih [data-act="sourceAudio"]', '.ih [data-act="when"]',
      '.ih [data-act="del"]', '.ih [data-act="draftSplit"]', '.ih [data-act="draftAccept"]'])
      assert.ok(await proposal.$(part), 'a proposal has the header of a normal card: ' + part);
    assert.equal(await proposal.$('.yy'), null, 'nobody can agree to a proposal yet');
    assert.ok(await frame.evaluate(() => myTodo().every(it => !it.draft)));
    await frame.waitForFunction(() => items.get(tr.state.id)?.role === 'abschnitt' &&
      document.querySelector('#now-card').closest('.secw')?.dataset.sec === tr.state.id);
    assert.equal(await frame.$eval('#rail .tl.n', e => e.textContent), 'Jetzt');
    assert.ok(await frame.$('#rail .rcon.now-link'));
    assert.equal((await frame.$('#rail .rd.rn')).length, 1, 'Now has a single marker');
    assert.equal(await frame.$('#rail .now-span'), null);
    assert.ok(await frame.evaluate(() => {
      const input = document.querySelector('#now-card article[aria-label="Eingabe"]');
      const marker = document.querySelector('#rail .rd.rn');
      const r = wrect(input);
      return Math.abs(parseFloat(marker.style.top) - (r.y + r.h / 2)) < 1;
    }), 'Now is aligned with the input card');
    assert.ok(await frame.$('.tc-raw #comp'));
    assert.equal(await frame.evaluate(() => tr.state.cards.length), 0);
    const id = await frame.evaluate(() => cur);
    const base = path.join(srv.data, 'boards', 'temp', id + '.transcription');
    const saved = JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
    assert.equal(saved.source, source);
    assert.equal(saved.error, null);
    assert.equal(saved.recording, false);
    assert.equal(saved.cards.length, 0);
    assert.equal(saved.words.length, source === 'file' ? 3 : 2);
    if (source === 'file') {
      assert.equal(streams.length, 0);
      assert.deepEqual(fs.readFileSync(base + '.pcm'), files[streamIndex]);
      assert.equal(saved.sampleRate, 16000);
      assert.equal(saved.audioBytes, frames * 2);
      assert.equal(saved.fileName, 'speech.wav');
    } else {
      assert.ok(streams[streamIndex].ended);
      assert.deepEqual(fs.readFileSync(base + '.pcm'), Buffer.concat(streams[streamIndex].chunks));
    }
    assert.equal(modelCalls, 0);
    assert.deepStrictEqual(page.errors, []);
  }
  await t.test('audio file picker submits WAV to Audiopsy and persists the raw transcription', async () => {
    const { page, frame } = await rawBoard('File');
    const index = files.length;
    const [chooser] = await Promise.all([page.waitForFileChooser(), frame.click('#now-card [data-act="audiofile"]')]);
    await chooser.accept([fixture]);
    await assertRawFinished(page, frame, index, 'file');
    assert.equal(fileRequests, 2, 'only the failed request was retried');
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
    assert.ok(await frame.$('.it.draft + .ins:has(.join) + .it.draft'));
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
    await reopened.hover('.ins:has(.join)');
    await reopened.click('.ins .join');
    await reopened.waitForFunction(() => draftCards().length === 1);
    assert.deepEqual(await texts(reopened), ['a:First Second Third']);
    await reopened.click('[data-act="draftAccept"]');
    await reopened.waitForFunction(() => !draftCards().length && document.querySelector('.it.todo .yy'));
    const [nextFile] = await Promise.all([
      page.waitForFileChooser(), reopened.click('#now-card [data-act="audiofile"]')
    ]);
    await nextFile.accept([fixture]);
    await reopened.waitForFunction(() => !tr.capture && !tr.state.recording &&
      tr.state.total === 6 && draftCards().length === 1);
    assert.deepEqual(await texts(reopened), ['b:First Second Third']);
    await reopened.click('[data-act="draftAcceptAll"]');
    await reopened.waitForFunction(() => !draftCards().length &&
      [...items.values()].filter(item => item.source?.recordingId === tr.state.id).length === 2);
    assert.deepEqual(await reopened.evaluate(() => [...items.values()]
      .filter(item => item.source?.recordingId === tr.state.id)
      .sort((a, b) => a.source.wordStart - b.source.wordStart).map(item => item.by)), ['a', 'b']);
    assert.equal(await reopened.$$eval('.secw:has(#now-card) .it [data-act="sourceAudio"]', nodes => nodes.length), 2);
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
    await assertRawFinished(page, frame, index, 'file');
  });
  await t.test('detected speakers split the proposals and can be corrected', async () => {
    const { frame } = await rawBoard('Voices');
    fileSpeakers = [0, 1, 1];
    let release;
    fileGate = new Promise(resolve => { release = resolve; });
    await frame.evaluate(bytes => queueRawInput(new File([new Uint8Array(bytes)], 'speech.wav')), Array.from(wave));
    await frame.waitForSelector('.tc-raw .tc-progress.working .tc-spinner', { visible: true });
    assert.equal(await frame.$eval('.tc-header .tc-state', e => e.textContent), '');
    release();
    const proposals = () => frame.evaluate(() => draftCards().sort((a, b) => a.ord - b.ord).map(it => it.by + ':' + it.text));
    await frame.waitForFunction(() => !tr.capture && draftCards().length === 2, { timeout: 20000 });
    fileSpeakers = [];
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
    await frame.click('.it.draft .tx');
    await frame.click('.it.sel [data-act="roles"]');
    await frame.$eval('.picker [data-act="spk"][data-v="a"]', button => button.click());
    await frame.waitForFunction(() => items.get(sel).by === 'a');
    if (!await frame.$('.picker')) await frame.click('.it.sel [data-act="roles"]');
    await frame.$eval('.picker [data-act="art"][data-r="frage"]', button => button.click());
    await frame.waitForFunction(() => items.get(sel).role === 'frage');
    assert.deepEqual(await frame.evaluate(() => { const { v, hist = null, draft } = items.get(sel); return { v, hist, draft }; }),
      { v: 1, hist: null, draft: true });
    assert.deepEqual(await proposals(), ['a:First', 'a:Second Third']);
  });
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
    assert.equal(await frame.$eval('#now-card .tc-title', e => e.textContent), 'Input');
    await frame.type('#comp', 'Getippt während der Aufnahme');
    await page.keyboard.press('Enter');
    await frame.waitForFunction(() => tr.capture && [...document.querySelectorAll('#flow .it .tx')]
      .some(el => el.textContent === 'Getippt während der Aufnahme'));
    assert.equal(await frame.evaluate(() => document.activeElement?.id), 'comp');
    // The typed card pushes the input down; a click during that move would miss the button.
    await frame.waitForFunction(() => {
      const { top } = document.querySelector('#now-card [data-tr-action="stop"]').getBoundingClientRect();
      window.stopMoves = window.stopMoves?.top === top ? { top, still: window.stopMoves.still + 1 } : { top, still: 0 };
      return window.stopMoves.still >= 10;
    });
    await frame.click('#now-card [data-tr-action="stop"]');
    await assertRawFinished(page, frame, index, 'microphone');
    assert.ok(streams[index].chunks.length >= 2);
  });
  await t.test('voice samples name the speakers, and cards appear while recording', { timeout: 60000 }, async () => {
    const { page, frame } = await rawBoard('Samples');
    const index = streams.length;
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
