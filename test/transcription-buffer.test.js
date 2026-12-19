'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBuffer } = require('../server/transcription-buffer');
const words = (start, count) => Array.from({ length: count }, (_, i) =>
  [start + i, 'word', start + i, start + i + 0.5, 0.9]);
const result = input => ({ contributions: input.words.map(w => ({
  speaker: 'a', text: w[1], wordStart: w[0], wordEnd: w[0]
})), pendingFromWord: null });
const setup = reconstruct => createBuffer({ reconstruct, minWords: 1, maxWords: 4, revisionTail: 2 });

test('preserves confirmed and corrected contributions across revisions', async () => {
  const b = setup(async input => result(input));
  b.append(words(0, 3));
  await b.process();
  b.review('word-1', { text: 'Corrected', speaker: 'b' }, true);
  b.append(words(3, 2));
  await b.process();
  assert.equal(b.snapshot().cards[1].text, 'Corrected');
  assert.equal(b.snapshot().cards[1].confirmed, true);
  assert.deepEqual(b.snapshot().cards.map(c => c.wordStart), [0, 1, 2, 3, 4]);
});

test('discards stale results when a human edits during inference', async () => {
  let release;
  let calls = 0;
  const b = setup(async input => {
    if (++calls === 1) return result(input);
    return new Promise(resolve => { release = () => resolve(result(input)); });
  });
  b.append(words(0, 2));
  await b.process();
  b.append(words(2, 1));
  const pending = b.process();
  b.review('word-0', { text: 'Human edit' });
  assert.equal(await b.process(), false);
  release();
  assert.equal(await pending, false);
  assert.equal(b.snapshot().cards[0].text, 'Human edit');
  assert.equal(b.snapshot().words.length, 3);
});

test('keeps raw words on invalid model output and supports retry', async () => {
  let fail = true;
  const b = setup(async input => fail ? { contributions: [], pendingFromWord: null } : result(input));
  b.append(words(10, 2));
  assert.equal(await b.process(), false);
  assert.ok(b.snapshot().error);
  assert.equal(b.snapshot().words.length, 2);
  fail = false;
  assert.equal(await b.process({ force: true }), true);
  assert.equal(b.snapshot().cards.length, 2);
});

test('drains a backlog in bounded batches', async () => {
  const b = setup(async input => result(input));
  b.append(words(0, 10));
  while (await b.process({ force: true })) {}
  assert.deepEqual(b.snapshot().cards.map(c => c.wordStart), Array.from({ length: 10 }, (_, i) => i));
  assert.throws(() => b.append(words(9, 1)), /non-contiguous/);
});

test('invalid model coverage retries smaller batches, retains failed usage and never skips raw words', async () => {
  const calls = [];
  const buffer = createBuffer({ minWords: 1, maxWords: 40, revisionTail: 0,
    reconstruct: async input => {
      calls.push(input.words.length);
      if (calls.length === 1) {
        const error = new Error('Invalid contribution or source coverage');
        error.code = 'invalid_reconstruction';
        error.metrics = { inputTokens: 100, outputTokens: 20 };
        throw error;
      }
      return { ...result(input), metrics: { inputTokens: 50, outputTokens: 10 } };
    } });
  buffer.append(words(50, 40));
  assert.equal(await buffer.process(), true);
  assert.deepEqual(calls, [40, 20]);
  assert.equal(buffer.snapshot().cards.at(-1).wordEnd, 69);
  assert.equal(buffer.snapshot().words.length, 40);
  assert.equal(buffer.snapshot().metrics.failures, 1);
  assert.equal(buffer.snapshot().metrics.inputTokens, 150);
  assert.equal(await buffer.process(), true);
  assert.equal(buffer.snapshot().cards.at(-1).wordEnd, 89);
});
