'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter, once } = require('node:events');
const { attachRecording } = require('../server/live-recording');
const { draftsOf } = require('../server/transcription-section');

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
  const store = new (require('../server/store').Store)(path.join(dir, 'board.json'));
  const config = { file, boardId: 'b1', withStore: run => run(store), authorized: () => true,
    participants: { a: 'A', b: 'B' }, connect: () => stream, connectFile: () => stream, reconstruct };
  return { dir, file, audio, ws, events, config, store,
    drafts() { return draftsOf(this.read(), store); },
    start(extra = {}) { attachRecording(this.ws, config); this.ws.command('start', { sampleRate: 48000, ...extra }); events.emit('ready'); },
    read() { return JSON.parse(fs.readFileSync(file, 'utf8')); } };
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
  const session = sessions.get('b1');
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
  const state = sessions.get('b1').access(store, 'GET', {}).state;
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
  const f = fixture(t), store = f.store;
  const record = async (words, voices) => {
    f.ws = new Browser();
    f.start({ mode: 'raw', source: 'file', sampleRate: 16000 });
    f.ws.emit('message', Buffer.alloc(32000), true);
    f.events.emit('final', { type: 'final', words });
    const live = sessions.get('b1').access(store, 'GET', {}).state;
    const drafts = proposals();
    if (voices) f.events.emit('speakers', { start: 0, words: voices });
    const closed = once(f.ws, 'close');
    f.events.emit('end');
    await closed;
    f.events.removeAllListeners();
    return { ...live, drafts };
  };
  const proposals = () => f.drafts().map(s => s.by + ':' + s.text);
  const live = await record([[0, 'Ja.', 0, 0.2, 1], [1, 'Gut.', 2, 2.2, 1], [2, 'Nein', 2.3, 2.5, 1]], [0, 0, 1]);
  assert.deepEqual(live.drafts, []);
  assert.equal(live.unassignedText, 'Ja. Gut. Nein');
  assert.deepEqual(proposals(), ['a:Ja.\n\nGut.', 'b:Nein'], 'a pause of the same speaker does not cut');
  // A later input without usable voices falls back to the rule and keeps the earlier proposals.
  const second = await record([[0, 'Eins.', 0, 0.2, 1], [1, 'Zwei.', 2, 2.2, 1]], [null, null]);
  assert.equal(second.drafts.length, 2);
  assert.deepEqual(proposals(), ['a:Ja.\n\nGut.', 'b:Nein', 'a:Eins.', 'b:Zwei.']);
  assert.equal(f.read().awaitingSpeakers, undefined);
});

const voice = direction => Array.from({ length: 192 }, (_, i) => i === direction ? 1 : 0);
const spoken = (count, from = 0, seconds = 1) => Array.from({ length: count }, (_, i) =>
  [from + i, 'w' + (from + i), (from + i) * seconds, (from + i + 0.9) * seconds, 1]);

test('a turn becomes a proposal as soon as the other person takes over', async t => {
  const { sessions } = require('../server/live-recording');
  const f = fixture(t), store = f.store;
  f.start({ mode: 'raw', source: 'microphone', sampleRate: 16000 });
  const view = (method = 'GET', body = {}) => sessions.get('b1').access(store, method, body, 'a').state;
  const proposals = () => f.drafts().map(s => s.by + ':' + s.text);
  f.ws.emit('message', Buffer.alloc(32000 * 2), true);
  f.ws.command('mark', { kind: 'wichtig' });
  f.ws.command('mark', { kind: 'unknown' });
  assert.deepEqual(f.read().marks, [{ kind: 'wichtig', time: 1 }]);
  f.events.emit('final', { type: 'final', words: spoken(5) });
  f.events.emit('speakers', { start: 0, words: [0, 0] });
  assert.deepEqual(proposals(), []);
  assert.equal(view().unassignedText, 'w0 w1 w2 w3 w4');
  const { revision } = view();
  f.events.emit('speakers', { start: 2, words: [1, 1] });
  assert.ok(view().revision > revision);
  assert.equal(f.ws.messages.at(-1).type, 'speakers');
  assert.deepEqual(proposals(), ['a:w0 w1']);
  assert.equal(view().unassignedText, 'w2 w3 w4');
  // Finished proposals can be accepted during the recording.
  const [{ id, ...card }] = f.drafts();
  store.batch([['items/' + id, { ...card, draft: false }]]);
  // Repeated or skipped words must not move anything.
  f.events.emit('speakers', { start: 0, words: [1, 1] });
  f.events.emit('speakers', { start: 9, words: [0] });
  f.events.emit('final', { type: 'final', words: spoken(2, 5) });
  f.events.emit('speakers', { start: 4, words: [0, 0] });
  assert.deepEqual(proposals(), ['b:w2 w3']);
  const closed = once(f.ws, 'close');
  f.events.emit('end');
  await closed;
  assert.deepEqual(proposals(), ['b:w2 w3', 'a:w4 w5 w6']);
});

test('detection that fails midway leaves the rest to the rule', async t => {
  const f = fixture(t);
  f.start({ mode: 'raw', source: 'microphone', sampleRate: 16000 });
  const words = spoken(30).map(w => [w[0], w[0] === 19 ? 'Ende.' : w[1], w[2] + (w[0] > 19 ? 2 : 0), w[3] + (w[0] > 19 ? 2 : 0), 1]);
  f.events.emit('final', { type: 'final', words });
  f.events.emit('speakers', { start: 0, words: [0, 0, 1, 1] });
  f.events.emit('speakers', { start: 4, words: Array(26).fill(null) });
  const closed = once(f.ws, 'close');
  f.events.emit('end');
  await closed;
  assert.deepEqual(f.drafts().map(s => [s.source.wordStart, s.source.wordEnd]), [[0, 1], [2, 3], [4, 19], [20, 29]]);
});

test('voices are remembered, so later recordings keep the assignment', async t => {
  const { readVoices, swapVoices } = require('../server/voices');
  const f = fixture(t);
  const offered = [];
  const connect = f.config.connect;
  f.config.connect = f.config.connectFile = options => { offered.push(options.voices); return connect(); };
  const record = async (source, voices, words) => {
    f.ws = new Browser();
    f.start({ mode: 'raw', source, sampleRate: 16000 });
    f.ws.emit('message', Buffer.alloc(32000), true);
    f.events.emit('final', { type: 'final', words: spoken(words.length) });
    f.events.emit('speakers', { start: 0, words, voices });
    const closed = once(f.ws, 'close');
    f.events.emit('end');
    await closed;
    f.events.removeAllListeners();
    return f.drafts().slice(-2).map(s => s.by).join('');
  };
  const many = speaker => Array(20).fill(speaker);
  // A voice that was hardly heard could be a noise and is not remembered.
  assert.equal(await record('microphone', [voice(7), voice(9)], [...many(0), 1]), 'ab');
  assert.deepEqual(readVoices(f.file), { a: voice(7) });
  assert.equal(await record('microphone', [voice(7), voice(3)], [...many(1), ...many(0)]), 'ba');
  assert.deepEqual(readVoices(f.file), { a: voice(7), b: voice(3) });
  assert.equal(await record('file', [voice(3), voice(7)], [...many(0), ...many(1)]), 'ba');
  swapVoices(f.file);
  assert.equal(await record('file', [voice(3), voice(7)], [...many(0), ...many(1)]), 'ab');
  assert.deepEqual(offered, [[], [voice(7)], [voice(7), voice(3)], [voice(3), voice(7)]]);
  assert.equal(JSON.stringify(f.read()).includes('voices'), false, 'profiles stay out of the transcript');
});

test('swapping people while recording also counts for what follows', async t => {
  const { sessions } = require('../server/live-recording');
  const f = fixture(t);
  f.start({ mode: 'raw', source: 'microphone', sampleRate: 16000 });
  f.events.emit('final', { type: 'final', words: spoken(6) });
  f.events.emit('speakers', { start: 0, words: [0, 0, 1, 1] });
  assert.equal(sessions.get('b1').access(f.store, 'POST', { action: 'swap-voices' }).status, 200);
  f.events.emit('speakers', { start: 4, words: [0, 0] });
  const closed = once(f.ws, 'close');
  f.events.emit('end');
  await closed;
  // The first card already exists and is corrected on the board.
  assert.deepEqual(f.drafts().map(s => s.by + ':' + s.text), ['a:w0 w1', 'a:w2 w3', 'b:w4 w5']);
});

test('a full board keeps the recording and reports it', async t => {
  t.mock.method(console, 'error', () => {});
  const f = fixture(t);
  f.config.withStore = () => { throw new Error('quota'); };
  f.start({ mode: 'raw', source: 'microphone', sampleRate: 16000 });
  f.events.emit('final', { type: 'final', words: spoken(3) });
  f.events.emit('speakers', { start: 0, words: [0, 1, 0] });
  const closed = once(f.ws, 'close');
  f.events.emit('end');
  await closed;
  assert.equal(f.read().words.length, 3);
  assert.match(f.read().error, /could not be stored/);
});

const pcm = Buffer.alloc(16000 * 2); // one second
async function sendFile(f, { inputId, fileName, recordedAt, words = [], fail, cancel, leave }) {
  f.ws = new Browser();
  const closed = once(f.ws, 'close');
  f.start({ mode: 'raw', source: 'file', sampleRate: 16000, inputId, fileName, recordedAt });
  f.ws.emit('message', pcm, true);
  if (leave) f.ws.close();
  else if (cancel) f.ws.command('cancel');
  else if (fail) f.events.emit('failure', fail);
  else {
    f.events.emit('final', { type: 'final', words });
    f.ws.command('end');
  }
  await closed;
  f.events.removeAllListeners();
  return f.ws.messages.at(-1);
}

test('several files keep their own identity, place and time in one conversation', async t => {
  const f = fixture(t), day = Date.UTC(2026, 11, 20, 22, 59, 59);
  await sendFile(f, { inputId: 'one', fileName: 'one.m4a', recordedAt: day, words: [[0, 'Hello.', 0.2, 0.6, 1]] });
  await sendFile(f, { inputId: 'two', fileName: 'two.m4a', recordedAt: day + 61000, words: [[0, 'Again.', 0.1, 0.4, 1]] });
  const state = f.read();
  assert.deepEqual(state.inputs.map(({ id, fileName, wordStart, audioStart, audioEnd, recordedAt }) =>
    [id, fileName, wordStart, audioStart, audioEnd, recordedAt]),
  [['one', 'one.m4a', 0, 0, 1, day], ['two', 'two.m4a', 1, 1, 2, day + 61000]]);
  const { cardTimings } = require('../server/transcription-review');
  assert.deepEqual(cardTimings(state, f.store), {
    '0-0': { elapsedMs: 200, sourceMs: 200, ts: day + 200, input: 0 },
    '1-1': { elapsedMs: 1100, sourceMs: 100, ts: day + 61100, input: 1 }
  });
});

test('a failed, cancelled or half-sent file leaves nothing behind and can be tried again', async t => {
  const f = fixture(t);
  assert.deepEqual(await sendFile(f, { inputId: 'bad', fail: 'HTTP 503' }), { type: 'end', error: 'HTTP 503', cancelled: false });
  assert.ok(!fs.existsSync(f.file) && !fs.existsSync(f.audio), 'a first file that fails does not occupy the board');
  await sendFile(f, { inputId: 'one', words: [[0, 'Hello.', 0, 0.5, 1]] });
  const revision = f.read().revision;
  for (const how of [{ fail: 'HTTP 503' }, { cancel: true }, { leave: true }]) {
    await sendFile(f, { inputId: 'two', ...how });
    assert.deepEqual(f.read().inputs.map(input => input.id), ['one']);
    assert.equal(f.read().recording, false);
    assert.equal(fs.statSync(f.audio).size, pcm.length);
  }
  assert.ok(f.read().revision > revision, 'browsers notice the change');
  await sendFile(f, { inputId: 'two', words: [[0, 'Again.', 0, 0.5, 1]] });
  assert.deepEqual(f.read().inputs.map(input => [input.id, input.audioStart]), [['one', 0], ['two', 1]]);
  assert.equal(f.drafts().length, 2);
});

test('speaker numbers of a file are only trusted when a voice was recognized', () => {
  const { recognizeSpeakers } = require('../server/voices');
  const voice = i => Array.from({ length: 192 }, (_, k) => +(k === i));
  assert.deepEqual(recognizeSpeakers([voice(1), voice(0)], { a: voice(0), b: voice(1) }), { order: ['b', 'a'], sure: true });
  assert.deepEqual(recognizeSpeakers([voice(5), voice(6)], { a: voice(0), b: voice(1) }), { order: ['a', 'b'], sure: false });
  assert.deepEqual(recognizeSpeakers([voice(5)], {}), { order: ['a', 'b'], sure: false });
});
