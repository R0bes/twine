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
  const store = { get: () => ({}) };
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
