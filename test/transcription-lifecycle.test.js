'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBuffer } = require('../server/transcription-buffer');
const { Boards } = require('../server/boards');
const { sessions } = require('../server/live-recording');
const { active } = require('../server/transcription-api');

test('confirmed contribution cannot lose its speaker', async () => {
  const buffer = createBuffer({ minWords: 1, reconstruct: async () => ({
    contributions: [{ speaker: 'a', text: 'Hello', wordStart: 0, wordEnd: 0 }],
    pendingFromWord: null
  }) });
  buffer.append([[0, 'Hello', 0, 1, 1]]);
  assert.equal(await buffer.process(), true);
  buffer.review('word-0', {}, true);
  assert.throws(() => buffer.review('word-0', { speaker: null }), /Invalid review/);
  assert.equal(buffer.snapshot().cards[0].speaker, 'a');
});

test('board disposal includes transcript and audio sidecars', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-disposal-'));
  try {
    const id = 'abc';
    const board = Object.create(Boards.prototype);
    board.access = new Map([[id, { kind: 'temp' }]]);
    board.file = (kind, key, ext) => path.join(dir, key + ext);
    const extensions = ['.json', '.access.json', '.buddy.json',
      '.transcription.json', '.transcription.pcm', '.transcription.json.tmp'];
    for (const ext of extensions) fs.writeFileSync(board.file('temp', id, ext), 'fixture');
    board.drop(id);
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.equal(board.access.has(id), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('board lifecycle recognizes both recording and reconstruction locks', () => {
  const id = 'test-board';
  const board = Object.create(Boards.prototype);
  board.access = new Map([[id, { kind: 'temp' }]]);
  board.file = (kind, key, ext) => key + ext;
  try {
    assert.equal(board.recordingBusy(id), false);
    sessions.set(id, true);
    assert.equal(board.recordingBusy(id), true);
    sessions.delete(id);
    active.add(id + '.transcription.json');
    assert.equal(board.recordingBusy(id), true);
  } finally {
    sessions.delete(id);
    active.delete(id + '.transcription.json');
  }
});
