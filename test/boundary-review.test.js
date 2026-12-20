'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBoundaryReviewer } = require('../server/boundary-review');
const { publishProposals, draftsOf } = require('../server/transcription-section');
const { Store } = require('../server/store');

// Every word is a finished sentence followed by a pause, so each one is a statement.
function fixture(t, count, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-boundary-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.transcription.json');
  const words = Array.from({ length: count }, (_, i) => [i, 'Satz' + i + '.', i, i + 0.2, 1]);
  const write = state => fs.writeFileSync(file, JSON.stringify(state));
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  write({ id: 'input', mode: 'raw', recording: false, revision: 1, reviewedTo: 0, words,
    cuts: words.slice(1).map(w => w[0]), ...extra });
  const store = new Store(path.join(dir, 'board.json'));
  const state = read();
  publishProposals(state, store, 'b1');
  write(state);
  return { file, read, write, store, withStore: run => run(store), cards: () => draftsOf(read(), store),
    accept(start) {
      const { id, ...card } = this.cards().find(c => c.source.wordStart === start);
      store.batch([['items/' + id, { ...card, draft: false }]]);
    },
    starts() { return this.cards().map(card => card.source.wordStart); } };
}

function ollama(label, before = () => {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    await before(calls.length);
    const content = typeof label === 'string' ? label
      : JSON.stringify(Object.fromEntries(body.format.required.map(id => [id, label(Number(id))])));
    return { ok: true, json: async () => ({ message: { content } }) };
  };
  return { calls, fetchImpl, log: () => {} };
}

test('joins only continued thoughts and reviews every cut once', async t => {
  const f = fixture(t, 5);
  const model = ollama(id => id === 3 ? 'weiter' : 'wechsel');
  const reviewer = createBoundaryReviewer({ model: 'test', ...model });
  await reviewer.review(f.file, f.withStore);
  assert.deepEqual(f.starts(), [0, 1, 3, 4]);
  assert.equal(f.read().revision, 2);
  assert.equal(f.read().reviewedTo, 5);
  await reviewer.review(f.file, f.withStore);
  assert.equal(model.calls.length, 1);
});

test('keeps human splits, accepted cards and recording boundaries', async t => {
  const f = fixture(t, 6, { fixedCuts: [2] });
  f.accept(4);
  await createBoundaryReviewer({ model: 'test', ...ollama(() => 'weiter') }).review(f.file, f.withStore);
  assert.deepEqual(f.starts(), [0, 2, 5]);
});

test('respects edits made while the model is running', async t => {
  const f = fixture(t, 4);
  const model = ollama(() => 'weiter', () => f.accept(1));
  await createBoundaryReviewer({ model: 'test', ...model }).review(f.file, f.withStore);
  assert.deepEqual(f.starts(), [0, 2], 'only the last two belong together and are still open');
  assert.equal(f.cards()[1].text, 'Satz2. Satz3.');
});

test('limits joined statements in length', async t => {
  const f = fixture(t, 300);
  await createBoundaryReviewer({ model: 'test', ...ollama(() => 'weiter') }).review(f.file, f.withStore);
  assert.ok(f.cards().every(card => card.source.wordEnd - card.source.wordStart < 120));
  assert.equal(f.read().reviewedTo, 300);
});

test('stops for a recording and resumes afterwards', async t => {
  const f = fixture(t, 30);
  let recording = false;
  const model = ollama(() => 'weiter', () => { recording = model.calls.length === 1; });
  const reviewer = createBoundaryReviewer({ model: 'test', paused: () => recording, ...model });
  await reviewer.review(f.file, f.withStore);
  assert.equal(f.starts().length, 30);
  recording = false;
  await reviewer.review(f.file, f.withStore);
  assert.deepEqual(f.starts(), [0]);
});

test('keeps rule-based proposals when Ollama fails, answers unusably or the board vanishes', async t => {
  const f = fixture(t, 4);
  let requests = 0;
  const down = createBoundaryReviewer({ model: 'test', log: () => {},
    fetchImpl: async () => { requests++; throw new Error('offline'); } });
  await down.review(f.file, f.withStore);
  await down.review(f.file, f.withStore);
  assert.equal(requests, 1, 'a failure is not retried on every poll');
  assert.equal(f.read().reviewedTo, 0);
  await createBoundaryReviewer({ model: 'test', ...ollama('no json') }).review(f.file, f.withStore);
  assert.deepEqual(f.starts(), [0, 1, 2, 3]);

  const gone = fixture(t, 4);
  await createBoundaryReviewer({ model: 'test', ...ollama(() => 'weiter', () => fs.rmSync(gone.file)) }).review(gone.file, gone.withStore);
  assert.equal(fs.existsSync(gone.file), false);
});

test('leaves recordings from before the option untouched', async t => {
  const f = fixture(t, 4, { reviewedTo: undefined });
  const model = ollama(() => 'weiter');
  await createBoundaryReviewer({ model: 'test', ...model }).review(f.file, f.withStore);
  assert.equal(model.calls.length, 0);
});

test('never joins proposals that were split by voice', async t => {
  const f = fixture(t, 3, { speakers: ['a', 'b', 'a'] });
  const model = ollama(() => 'weiter');
  await createBoundaryReviewer({ model: 'test', ...model }).review(f.file, f.withStore);
  assert.equal(model.calls.length, 0);
  assert.deepEqual(f.starts(), [0, 1, 2]);
});

test('keeps a human-corrected draft intact if it changes during inference', async t => {
  const f = fixture(t, 3);
  const model = ollama(() => 'weiter', () => {
    const { id, ...card } = f.cards()[1];
    f.store.batch([['items/' + id, {
      ...card, text: 'Corrected by an editor.', source: { ...card.source, manual: true }
    }]]);
  });
  await createBoundaryReviewer({ model: 'test', ...model }).review(f.file, f.withStore);
  assert.deepEqual(f.starts(), [0, 1, 2]);
  assert.equal(f.cards()[1].text, 'Corrected by an editor.');
});
