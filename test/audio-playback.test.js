'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer } = require('./server');

test('promoted cards serve authenticated, overlapping WAV clips from unchanged PCM', async t => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const createBoard = async () => {
    const response = await fetch(srv.url + '/api/boards', { method: 'POST', body: '{}' });
    assert.equal(response.status, 201);
    return { id: (await response.json()).id, cookie: response.headers.get('set-cookie').split(';')[0] };
  };
  const board = await createBoard(), other = await createBoard();
  const base = path.join(srv.data, 'boards', 'temp', board.id + '.transcription');
  const rate = 8000, pcm = Buffer.alloc(rate * 3 * 2);
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(i % 32768, i * 2);
  const state = {
    id: 'recording', sampleRate: rate, audioBytes: 2, revision: 1, recording: false,
    words: [[0, 'Hello', 0.1, 0.75, 1], [1, 'there', 0.75, 1.5, 1], [2, 'again', 1.5, 2.9, 1]],
    cards: [
      { id: 'word-0', speaker: 'a', text: 'Hello', wordStart: 0, wordEnd: 0 },
      { id: 'word-1', speaker: 'b', text: 'there again', wordStart: 1, wordEnd: 2 }
    ]
  };
  fs.writeFileSync(base + '.json', JSON.stringify(state));
  fs.writeFileSync(base + '.pcm', pcm);
  const promote = async (id, speaker, text, revision) => {
    const response = await fetch(srv.url + '/api/boards/' + board.id + '/transcription', {
      method: 'POST', headers: { cookie: board.cookie },
      body: JSON.stringify({ action: 'review', id, speaker, text, revision })
    });
    assert.equal(response.status, 200);
    return (await response.json()).state.cards.find(c => c.id === id).promoted;
  };
  const a = await promote('word-0', 'a', 'Hello', 1);
  const b = await promote('word-1', 'b', 'there again', 2);
  const url = id => srv.url + '/api/boards/' + board.id + '/audio/' + id;
  const get = (id, options = {}) => fetch(url(id), {
    ...options, headers: { cookie: board.cookie, ...options.headers }
  });
  assert.equal((await fetch(url(a))).status, 404);
  assert.equal((await get(a, { headers: { cookie: other.cookie } })).status, 404);
  assert.equal((await get(a, { headers: { origin: 'https://other.invalid' } })).status, 403);
  assert.equal((await get('missing')).status, 404);
  assert.equal((await fetch(srv.url + '/api/boards/' + other.id + '/audio/' + a, {
    headers: { cookie: other.cookie }
  })).status, 404);
  const response = await get(a);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/wav');
  assert.match(response.headers.get('cache-control'), /no-store/);
  const wav = Buffer.from(await response.arrayBuffer());
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), rate);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.readUInt32LE(40), rate * 1.25 * 2);
  assert.deepEqual(wav.subarray(44), pcm.subarray(0, rate * 1.25 * 2));
  const wavB = Buffer.from(await (await get(b)).arrayBuffer());
  assert.deepEqual(wavB.subarray(44), pcm.subarray(rate * 0.25 * 2));
  assert.deepEqual(fs.readFileSync(base + '.pcm'), pcm);
  for (const [range, sliceStart, sliceEnd] of [
    ['bytes=0-1', 0, 2], ['bytes=40-49', 40, 50], ['bytes=44-47', 44, 48],
    ['bytes=-8', wav.length - 8, wav.length], ['bytes=44-', 44, wav.length]
  ]) {
    const r = await get(a, { headers: { range } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), `bytes ${sliceStart}-${sliceEnd - 1}/${wav.length}`);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), wav.subarray(sliceStart, sliceEnd));
  }
  const head = await get(a, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(Number(head.headers.get('content-length')), wav.length);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal((await get(a, { headers: { range: 'bytes=999999-' } })).status, 416);
  // A stale recording reference cannot resolve to a different recording.
  const current = JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
  fs.writeFileSync(base + '.json', JSON.stringify({ ...current, id: 'replacement' }));
  assert.equal((await get(a)).status, 404);
  fs.writeFileSync(base + '.json', JSON.stringify(current));
  fs.unlinkSync(base + '.pcm');
  assert.equal((await get(a)).status, 404);
});
