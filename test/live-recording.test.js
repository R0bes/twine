'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter, once } = require('node:events');
const { attachRecording } = require('../server/live-recording');

class Browser extends EventEmitter {
  readyState = 1;
  messages = [];
  send(raw) { this.messages.push(JSON.parse(raw)); }
  close(code) {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.code = code;
    this.emit('close');
  }
  command(type, extra = {}) {
    this.emit('message', Buffer.from(JSON.stringify({ type, ...extra })), false);
  }
}

function fixture(t, reconstruct = async input => ({
  contributions: [{ speaker: 'a', text: 'Hello', wordStart: input.words[0][0],
    wordEnd: input.words.at(-1)[0] }], pendingFromWord: null
})) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-live-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'recording.json');
  const audio = path.join(dir, 'recording.pcm');
  const ws = new Browser();
  const events = new EventEmitter();
  const stream = { events, sendAudio() {}, end() { events.emit('end'); },
    abort() { events.emit('failure', 'Recording aborted'); } };
  const config = { file, boardId: dir, authorized: () => true,
    participants: { a: 'A', b: 'B' }, connect: () => stream, connectFile: () => stream, reconstruct };
  return { dir, file, audio, ws, events, config,
    start(extra = {}) { attachRecording(this.ws, config); this.ws.command('start', { sampleRate: 48000, ...extra }); events.emit('ready'); },
    read() { return JSON.parse(fs.readFileSync(file, 'utf8')); } };
}

function fixtureDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('F02 rejects a second board while recording', async t => {
  const f = fixture(t);
  f.start();
  const other = new Browser();
  attachRecording(other, { ...f.config, boardId: 'other', file: path.join(f.dir, 'other.json') });
  assert.equal(other.code, 4009);
  const closed = once(f.ws, 'close');
  f.ws.command('end');
  await closed;
});

test('F03 preserves existing PCM even without transcript', t => {
  const f = fixture(t);
  fs.writeFileSync(f.audio, 'original');
  attachRecording(f.ws, f.config);
  assert.equal(f.ws.code, 4009);
  assert.equal(fs.readFileSync(f.audio, 'utf8'), 'original');
});

test('F04 persists all PCM and final words on stop', async t => {
  const f = fixture(t);
  f.start();
  const chunks = [Buffer.from([1, 2, 3, 4]), Buffer.from([5, 6])];
  for (const chunk of chunks) f.ws.emit('message', chunk, true);
  f.events.emit('final', { type: 'final', words: [[0, 'Hello', 0, 1, 1]] });
  const closed = once(f.ws, 'close');
  f.ws.command('end');
  await closed;
  assert.deepEqual(fs.readFileSync(f.audio), Buffer.concat(chunks));
  assert.equal(f.read().audioBytes, 6);
  assert.equal(f.read().words.length, 1);
  assert.equal(f.read().cards.length, 1);
  assert.equal(f.read().recording, false);
});

test('F05 preserves raw words when reconstruction fails', async t => {
  const f = fixture(t, async () => { throw new Error('model unavailable'); });
  f.start();
  f.events.emit('final', { type: 'final', words: [[0, 'Hello', 0, 1, 1]] });
  const closed = once(f.ws, 'close');
  f.ws.command('end');
  await closed;
  assert.equal(f.read().recording, false);
  assert.equal(f.read().words.length, 1);
  assert.match(f.read().error, /model unavailable/);
});

test('F09 reports pending words at finalization', async t => {
  const f = fixture(t, async input => ({ contributions: [], pendingFromWord: input.words[0][0] }));
  f.start();
  f.events.emit('final', { type: 'final', words: [[0, 'Hello', 0, 1, 1]] });
  const closed = once(f.ws, 'close');
  f.ws.command('end');
  await closed;
  assert.match(f.read().error, /Unprocessed/);
});

test('F10 retains original error instead of abort error', async t => {
  const f = fixture(t);
  f.start();
  const closed = once(f.ws, 'close');
  f.ws.command('invalid');
  await closed;
  assert.equal(f.read().error, 'Invalid recording command');
});

test('experiment settings govern live inference and persist metrics on stop', { timeout: 5000 }, async t => {
  const { loadExperiment } = require('../server/experiment');
  const called = new EventEmitter();
  let requests = 0;
  const f = fixture(t, async (input, options) => {
    requests++;
    assert.equal(options.model, 'local:test');
    assert.equal(options.numCtx, 4096);
    called.emit('request');
    return { contributions: [{ speaker: 'a', text: 'Hello', wordStart: input.words[0][0],
      wordEnd: input.words.at(-1)[0] }], pendingFromWord: null,
      metrics: { inputTokens: 20, outputTokens: 10 } };
  });
  f.config.experiment = loadExperiment({}, {
    model: 'local:test', numCtx: 4096, minWords: 1, intervalSeconds: 0.1
  });
  f.start();
  const closed = once(f.ws, 'close');
  t.after(async () => { if (f.ws.readyState === 1) { f.ws.command('end'); await closed; } });
  const request = once(called, 'request');
  f.events.emit('final', { type: 'final', words: [[0, 'Hello', 0, 1, 1]] });
  assert.equal(requests, 0, 'wait for the configured interval');
  await request;
  f.ws.command('end');
  await closed;
  assert.equal(requests, 1);
  assert.equal(f.read().experiment.model, 'local:test');
  assert.equal(f.read().metrics.attempts, 1);
  assert.equal(f.read().metrics.outputTokens, 10);
});

test('human review while recording persists and protects a promoted contribution during inference', { timeout: 5000 }, async t => {
  const { sessions } = require('../server/live-recording');
  const { Store } = require('../server/store');
  const { loadExperiment } = require('../server/experiment');
  const called = new EventEmitter();
  let requests = 0, release;
  const gate = new Promise(r => { release = r; });
  const f = fixture(t, async input => {
    requests++;
    const response = { contributions: input.words.map(w => ({ speaker: 'a', text: w[1],
      wordStart: w[0], wordEnd: w[0] })), pendingFromWord: null };
    called.emit('request');
    if (requests === 2) await gate;
    return response;
  });
  const store = new Store(path.join(f.dir, 'store.json'));
  f.config.experiment = loadExperiment({}, { minWords: 1, intervalSeconds: 0.1, revisionTail: 2 });
  f.start();
  let request = once(called, 'request');
  f.events.emit('final', { words: [[0, 'First', 0, 1, 1]], type: 'final' });
  await request;
  // Wait for the first successful result to be persisted.
  await new Promise(resolve => setImmediate(resolve));
  request = once(called, 'request');
  f.events.emit('final', { words: [[1, 'Second', 1, 2, 1]], type: 'final' });
  await request;
  const session = sessions.get(f.dir);
  const state = session.access(store, 'GET', {}).state;
  assert.equal(state.recording, true);
  const c = state.cards[0];
  const reviewed = session.access(store, 'POST', { action: 'review', revision: state.revision,
    expected: c, id: c.id, speaker: 'b', text: 'Human edit' });
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.state.cards[0].text, 'Human edit');
  const closed = once(f.ws, 'close');
  release();
  f.ws.command('end');
  await closed;
  assert.equal(f.read().cards[0].text, 'Human edit');
  assert.equal(f.read().cards[0].speaker, 'b');
  assert.ok(f.read().cards[0].promoted);
  assert.equal(f.read().cards.at(-1).wordEnd, 1);
  store.persist();
});


for (const source of ['microphone', 'file']) test(`raw ${source} transcription streams and persists without reconstruction`, async t => {
  const { sessions } = require('../server/live-recording');
  let requests = 0;
  const f = fixture(t, async () => { requests++; throw new Error('Ollama must not be used'); });
  f.config.experiment = { maxWords: 0 }; // raw mode is independent of experiment configuration
  f.start({ mode: 'raw', source, fileName: 'speech.wav', sampleRate: 16000 });
  const original = Buffer.from([1, 2, 3, 4]);
  f.ws.emit('message', original, true);
  f.events.emit('partial', 'Draft');
  f.events.emit('final', { type: 'final', words: [[0, 'First', 0, 0.1, 0.9]] });
  const store = new (require('../server/store').Store)(path.join(f.dir, 'board.json'));
  const state = sessions.get(f.dir).access(store, 'GET', {}).state;
  assert.equal(state.transcript, 'First');
  assert.equal(state.recording, true);
  assert.equal(state.source, source);
  assert.equal(state.cards.length, 0);
  assert.equal(f.read().words.length, 1);
  assert.ok(f.ws.messages.some(m => m.type === 'partial' && m.text === 'Draft'));
  assert.equal(requests, 0);
  f.events.emit('final', { type: 'final', words: [[1, 'Second', 0.1, 0.2, 1]] });
  const closed = once(f.ws, 'close');
  f.ws.command('end');
  await closed;
  const saved = f.read();
  assert.equal(saved.recording, false);
  assert.equal(saved.error, null);
  assert.equal(saved.mode, 'raw');
  assert.equal(saved.source, source);
  assert.equal(saved.fileName, source === 'file' ? 'speech.wav' : undefined);
  assert.equal(saved.words.length, 2);
  assert.equal(saved.cards.length, 0);
  assert.equal(saved.metrics, undefined);
  assert.equal(requests, 0);
  assert.deepEqual(fs.readFileSync(f.audio), original);
  assert.deepEqual(f.ws.messages.at(-1), { type: 'end', error: null });
});

test('raw proposals follow the detected voices once the recording ends', async t => {
  const { sessions } = require('../server/live-recording');
  const store = new (require('../server/store').Store)(path.join(fixtureDir(t), 'board.json'));
  const f = fixture(t);
  const record = async (words, voices) => {
    f.ws = new Browser();
    f.start({ mode: 'raw', source: 'file', sampleRate: 16000 });
    f.ws.emit('message', Buffer.alloc(32000), true);
    f.events.emit('final', { type: 'final', words });
    const live = sessions.get(f.dir).access(store, 'GET', {}).state;
    if (voices) f.events.emit('speakers', voices);
    const closed = once(f.ws, 'close');
    f.events.emit('end');
    await closed;
    f.events.removeAllListeners();
    return live;
  };
  const { rawStatements } = require('../server/transcription-section');
  const proposals = () => rawStatements(f.read()).map(s => s.speaker + ':' + s.text);
  const live = await record([[0, 'Ja.', 0, 0.2, 1], [1, 'Gut.', 2, 2.2, 1], [2, 'Nein', 2.3, 2.5, 1]], [4, 4, 2]);
  assert.deepEqual(live.statements, []);
  assert.equal(live.unassignedText, 'Ja. Gut. Nein');
  assert.deepEqual(proposals(), ['a:Ja. Gut.', 'b:Nein'], 'a pause of the same speaker does not cut');
  // A later input without usable voices falls back to the rule and keeps the earlier proposals.
  const second = await record([[0, 'Eins.', 0, 0.2, 1], [1, 'Zwei.', 2, 2.2, 1]], [null, null]);
  assert.equal(second.statements.length, 2);
  assert.deepEqual(proposals(), ['a:Ja. Gut.', 'b:Nein', 'a:Eins.', 'b:Zwei.']);
  assert.equal(f.read().awaitingSpeakers, undefined);
});
