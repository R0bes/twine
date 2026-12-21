'use strict';
/* Shared set-up for the end-to-end tests in a real (headless) Chrome or Chromium: a Twine server, a stand-in for
   Audiopsy and one browser per test file. The files share nothing, so node runs them side by side.
   Skipped when no browser is found; set CHROME_PATH to point at one. */
const assert = require('node:assert');
const http = require('node:http');
const { WebSocketServer } = require('ws');
const fs = require('fs'),
  path = require('path');
const { startServer } = require('./server');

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

/* `mock` holds what a test may change: the speakers of the next file, a gate that delays the answer. */
async function setup(t) {
  let modelCalls = 0;
  const model = http.createServer((req, res) => {
    modelCalls++;
    res.writeHead(500).end('Ollama must not be used by raw transcription');
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  const files = [];
  const mock = { fileSpeakers: [], fileGate: null, fileRequests: 0, refuseFiles: 0 };
  let voiceSamples = 0;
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
    if (++mock.fileRequests === 1) {
      res.writeHead(503).end();
      return;
    }
    if (mock.refuseFiles) {
      mock.refuseFiles--;
      return res.writeHead(400, { 'content-type': 'application/json' }).end('{"detail":"unreadable"}');
    }
    files.push(wav.subarray(44));
    await mock.fileGate;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ words: [
      { word: 'First', start: 0, end: 0.1, probability: 1 },
      { word: 'Second', start: 0.1, end: 0.2, probability: 1 },
      { word: 'Third', start: 0.2, end: 0.3, probability: 1 }
    ].map((word, i) => ({ ...word, speaker: mock.fileSpeakers[i] ?? null })) }));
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
    page.setDefaultTimeout(8000); // a stale expectation should fail quickly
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
  // the document of the board that is open in this page, once it is shown
  async function boardOf(page) {
    const el = await page.waitForSelector('#board.ready', { timeout: 15000 });
    return el.contentFrame();
  }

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
    assert.equal(await frame.$eval('#now-card .tc-title', el => el.textContent), 'Eingabe');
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
    const proposal = await frame.waitForSelector('.draft-area > .it.k-card.draft');
    assert.equal(await proposal.$eval('.tx', e => e.textContent), expected);
    assert.ok(await proposal.evaluate(el =>
      el.compareDocumentPosition(document.querySelector('#now-card')) & Node.DOCUMENT_POSITION_FOLLOWING));
    assert.equal(await frame.$eval('#now-card .tc-partial', e => e.textContent), '');
    assert.equal(await frame.$eval('#now-card', e => e.sameElement), true, 'the Now Card itself remains in place');
    assert.ok(await frame.$('#now-card.transcribing article[aria-label="Eingabe"]'));
    for (const part of ['.ih [data-artopen] svg', '.ih [data-act="sourceAudio"]',
      '.ih [data-act="del"]', '.ih [data-act="draftSplit"]', '.draft-footer [data-act="draftAccept"]'])
      assert.ok(await proposal.$(part), 'a proposal has the header of a normal card: ' + part);
    assert.ok(await proposal.$('.card-speaker'));
    assert.equal(await proposal.$('[data-act="when"]'), null, 'recorded timestamps are not editable');
    assert.equal(await proposal.$('.grip'), null);
    assert.equal(await frame.$$eval('.draft-area [data-act="draftSwap"]', nodes => nodes.length), 2);
    assert.equal(await frame.$$eval('.draft-area [data-act="draftAcceptAll"]', nodes => nodes.length), 2);
    const avatar = await proposal.$('.card-speaker');
    const before = await avatar.evaluate(el => {
      const css = getComputedStyle(el);
      return { radius: css.borderRadius, width: css.width, height: css.height, background: css.backgroundColor };
    });
    assert.equal(before.radius, '50%');
    assert.equal(before.width, before.height);
    await avatar.hover();
    await sleep(180);
    const after = await avatar.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(after, before.background);
    assert.notEqual(after, 'rgb(255, 79, 0)');
    await frame.waitForFunction(() => items.get(tr.state.id)?.role === 'abschnitt' &&
      document.querySelector('#now-card').parentElement.id === 'flow');
    assert.equal(await frame.$eval('#rail .tl.n', e => e.textContent), 'Jetzt');
    assert.ok(await frame.$('#rail .rcon.now-link'));
    assert.equal(await frame.$$eval('#rail .rd.rn', nodes => nodes.length), 1, 'Now has a single marker');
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
  return { srv, browser, person, boardOf, rawBoard, assertRawFinished, wave, fixture, files, streams, mock };
}

module.exports = { setup, skip, sleep };
