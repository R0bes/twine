'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { transcription, active } = require('../server/transcription-api');
const { attachRecording } = require('../server/live-recording');

test('F08 rejects recording admission during an active transcription write', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-lock-'));
  const file = path.join(dir, 'board.transcription.json');
  active.add(file);
  t.after(() => { active.delete(file); fs.rmSync(dir, { recursive: true, force: true }); });
  let code;
  attachRecording({ close(value) { code = value; } }, {
    file, boardId: 'board', authorized: () => true, participants: { a: 'A', b: 'B' }
  });
  assert.equal(code, 4009);
  assert.equal(fs.existsSync(file), false);
});

test('F11 busy is true during inference and false in completed response', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-api-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.buddy.json');
  const store = { get: () => ({}), query: () => [] };
  const call = (method, body, reconstruct) => transcription(file, store, 'board', method, body, reconstruct);
  const initial = call('POST', { action: 'import', data: {
    words: [{ word: 'Hello', start: 0, end: 1, probability: 1 }]
  } });
  assert.equal(initial.status, 200);
  let resolve;
  const gate = new Promise(r => { resolve = r; });
  const pending = call('POST', { action: 'process', revision: initial.state.revision }, () => gate);
  assert.equal(call('GET', {}).state.busy, true);
  assert.equal(call('POST', { action: 'process', revision: initial.state.revision }).status, 409);
  resolve({ contributions: [{ speaker: 'a', text: 'Hello', wordStart: 0, wordEnd: 0 }], pendingFromWord: null });
  const result = await pending;
  assert.equal(result.state.busy, false);
  assert.equal(result.state.cards.length, 1);
  assert.equal(call('GET', {}).state.busy, false);
  const empty = await call('POST', { action: 'process', revision: result.state.revision });
  assert.equal(empty.state.busy, false);
});

test('manual batches use local experiment settings and retain metrics for earlier configurations', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-experiment-api-'));
  const config = path.join(dir, 'config.json');
  const previous = process.env.TWINE_EXPERIMENT_FILE;
  process.env.TWINE_EXPERIMENT_FILE = config;
  t.after(() => {
    if (previous === undefined) delete process.env.TWINE_EXPERIMENT_FILE;
    else process.env.TWINE_EXPERIMENT_FILE = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, 'board.buddy.json');
  const store = { get: () => ({}), query: () => [] };
  const words = Array.from({ length: 3 }, (_, i) => ({ word: 'Word', start: i, end: i + 0.5 }));
  const imported = transcription(file, store, 'board', 'POST', { action: 'import', data: { words } });
  const processBatch = async (revision, model) => {
    fs.writeFileSync(config, JSON.stringify({ model, minWords: 1, maxWords: 1, revisionTail: 3 }));
    return transcription(file, store, 'board', 'POST', { action: 'process', revision },
      async (input, settings) => {
        assert.equal(input.words.length, 1);
        assert.equal(settings.model, model);
        assert.equal(settings.revisionTail, 0, 'manual processing may not revise earlier cards');
        return { contributions: [{ speaker: 'a', text: 'Word', wordStart: input.words[0][0],
          wordEnd: input.words[0][0] }], pendingFromWord: null,
          metrics: { inputTokens: 10, outputTokens: 5 } };
      });
  };
  const first = await processBatch(imported.state.revision, 'first');
  const second = await processBatch(first.state.revision, 'first');
  const third = await processBatch(second.state.revision, 'second');
  assert.equal(second.state.metrics.attempts, 2);
  assert.equal(third.state.cards.length, 3);
  assert.equal(third.state.metrics.attempts, 1);
  assert.equal(third.state.experiment.model, 'second');
  const persisted = JSON.parse(fs.readFileSync(file.replace('.buddy.json', '.transcription.json')));
  assert.equal(persisted.experimentRuns[0].experiment.model, 'first');
  assert.equal(persisted.experimentRuns[0].metrics.inputTokens, 20);
});

test('review can split, merge and promote during an append-only inference without losing corrections', async t => {
  const { Store } = require('../server/store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-review-race-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.buddy.json');
  const data = file.replace('.buddy.json', '.transcription.json');
  const store = new Store(path.join(dir, 'store.json'));
  const words = Array.from({ length: 5 }, (_, i) => [i, 'w' + i, i, i + 0.5, 1]);
  fs.writeFileSync(data, JSON.stringify({ id: 'source', revision: 1, words,
    cards: [{ id: 'word-0', speaker: 'a', text: 'w0 w1 w2', wordStart: 0, wordEnd: 2 }] }));
  const call = (method, body, reconstruct) => transcription(file, store, 'board', method, body, reconstruct);
  const initial = call('GET', {}).state;
  assert.equal(initial.covered, 3);
  assert.equal(initial.raw, 'w3 w4');
  assert.deepEqual(initial.cards[0].sourceWords, ['w0', 'w1', 'w2']);
  let release;
  const gate = new Promise(r => { release = r; });
  const pending = call('POST', { action: 'process', revision: 1 }, () => gate);
  const split = call('POST', { action: 'split', revision: 1, id: 'word-0', cut: 1,
    leftText: 'Corrected first', rightText: 'second part' });
  assert.equal(split.status, 200);
  assert.equal(split.state.cards[1].speaker, null);
  const merge = call('POST', { action: 'merge', revision: split.state.revision, id: 'word-0' });
  assert.equal(merge.status, 200);
  const c = merge.state.cards[0];
  const promoted = call('POST', { action: 'review', revision: 1, expected: c,
    id: c.id, speaker: 'b', text: 'Human correction' });
  assert.equal(promoted.status, 200, 'unrelated revision mismatch is allowed only with matching card evidence');
  release({ contributions: [{ speaker: 'a', wordStart: 3, wordEnd: 4, text: 'last words' }], pendingFromWord: null });
  const done = await pending;
  assert.equal(done.state.covered, 5);
  assert.equal(done.state.cards[0].text, 'Human correction');
  assert.ok(done.state.cards[0].promoted);
  assert.equal(store.get('items/' + done.state.cards[0].promoted).text, 'Human correction');
  assert.equal(call('POST', { action: 'edit', revision: done.state.revision, id: c.id, speaker: 'a', text: 'overwrite' }).status, 409);
  store.persist();
});
