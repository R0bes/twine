'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { voiceSample, readVoices, speakerOrder } = require('../server/voices');

const voice = (...values) => Array.from({ length: 192 }, (_, i) => values[i] ?? 0);

function boardFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-voices-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'b1.buddy.json');
}
const sample = person => ({ person, sampleRate: 16000, audio: Buffer.alloc(32000).toString('base64') });

test('samples are kept as profiles per person and never returned', async t => {
  const file = boardFile(t);
  const request = async () => voice(1);
  assert.deepEqual(await voiceSample(file, 'POST', sample('b'), { request }),
    { status: 200, voices: { a: false, b: true }, same: false });
  assert.deepEqual(speakerOrder(readVoices(file)), ['b', 'a']);
  const target = file.replace('.buddy', '.voices');
  assert.equal(fs.statSync(target).mode & 0o777, 0o600);
  await voiceSample(file, 'POST', sample('a'), { request: async () => voice(0.1, 1) });
  assert.deepEqual(speakerOrder(readVoices(file)), ['a', 'b']);
  assert.deepEqual((await voiceSample(file, 'DELETE', {})).voices, { a: false, b: false });
  assert.equal(fs.existsSync(target), false);
});

test('one voice cannot be both people', async t => {
  const file = boardFile(t);
  await voiceSample(file, 'POST', sample('a'), { request: async () => voice(1) });
  const result = await voiceSample(file, 'POST', sample('b'), { request: async () => voice(1, 0.2) });
  assert.deepEqual(result, { status: 200, voices: { a: false, b: true }, same: true });
});

test('unusable samples change nothing', async t => {
  const file = boardFile(t);
  const status = async (body, options) => (await voiceSample(file, 'POST', body, options)).status;
  const request = async () => voice(1);
  t.mock.method(console, 'error', () => {});
  assert.equal(await status({ ...sample('a'), person: 'c' }, { request }), 400);
  assert.equal(await status({ ...sample('a'), audio: '' }, { request }), 400);
  assert.equal(await status({ ...sample('a'), audio: Buffer.alloc(16000 * 2 * 16).toString('base64') }, { request }), 400);
  assert.equal(await status(sample('a'), { request: async () => null }), 422);
  assert.equal(await status(sample('a'), { request: async () => { throw new Error('down'); } }), 502);
  assert.equal(await status(sample('a'), { request, exists: () => false }), 404, 'the board was deleted meanwhile');
  assert.deepEqual(readVoices(file), {});
});
