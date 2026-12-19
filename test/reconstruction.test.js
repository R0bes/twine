'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createReconstructor, validateResult } = require('../server/reconstruction');

const input = { participants: { a: 'A', b: 'B' }, context: [], words: [
  [10, 'Hello.', 0, 0.5, 0.9], [11, 'Yes.', 0.6, 1, 0.8]
] };
const complete = { contributions: [
  { speaker: 'a', text: 'Hello.', wordStart: 10, wordEnd: 10 },
  { speaker: null, text: 'Yes.', wordStart: 11, wordEnd: 11 }
], pendingFromWord: null };

test('accepts complete coverage and an unresolved speaker', () => {
  assert.deepEqual(validateResult(input, complete), complete);
});

test('accepts a pending suffix but rejects gaps and overlap', () => {
  assert.deepEqual(validateResult(input, {
    contributions: complete.contributions.slice(0, 1), pendingFromWord: 11
  }).pendingFromWord, 11);
  for (const wordStart of [10, 12]) {
    const bad = structuredClone(complete);
    bad.contributions[1].wordStart = wordStart;
    assert.throws(() => validateResult(input, bad));
  }
  assert.throws(() => validateResult(input, { contributions: [], pendingFromWord: null }));
});

const wireComplete = { ...complete, contributions: complete.contributions.map(c => ({
  ...c, wordStart: c.wordStart - 10, wordEnd: c.wordEnd - 10 })) };

test('requests structured output and reports metrics', async () => {
  const client = createReconstructor({ fetchImpl: async (url, options) => {
    assert.ok(url.endsWith('/api/chat'));
    const body = JSON.parse(options.body);
    assert.equal(body.stream, false);
    assert.equal(body.think, false);
    assert.equal(body.format.type, 'object');
    assert.deepEqual(body.options, { temperature: 0, num_ctx: 8192, num_predict: 1024 });
    assert.deepEqual(JSON.parse(body.messages[1].content), { ...input,
      words: input.words.map((w, i) => [i, ...w.slice(1)]) });
    assert.equal(body.format.properties.contributions.items.properties.wordEnd.maximum, 1);
    return { ok: true, json: async () => ({
      message: { content: JSON.stringify(wireComplete) }, eval_count: 12
    }) };
  } });
  const response = await client.reconstruct(input, { model: 'test' });
  assert.equal(response.metrics.outputTokens, 12);
  assert.deepEqual(response.contributions, complete.contributions);
});

test('reports empty content when Ollama uses the output limit for thinking', async () => {
  const client = createReconstructor({ fetchImpl: async () => ({
    ok: true,
    json: async () => ({ message: { content: '', thinking: 'reasoning' }, done_reason: 'length' })
  }) });
  await assert.rejects(client.reconstruct(input, { model: 'test' }),
    /Ollama returned empty response content \(length\)/);
});

test('reports truncated structured output instead of a generic JSON parse error', async () => {
  const client = createReconstructor({ fetchImpl: async () => ({
    ok: true,
    json: async () => ({ message: { content: '{"contributions":[' }, done_reason: 'length' })
  }) });
  await assert.rejects(client.reconstruct(input, { model: 'test' }),
    /Ollama response was truncated at generation limit/);
});

test('rejects concurrent calls and releases the lock after failure', async () => {
  let release;
  const client = createReconstructor({ fetchImpl: () => new Promise(resolve => { release = resolve; }) });
  const first = client.reconstruct(input, { model: 'test' });
  await assert.rejects(client.reconstruct(input, { model: 'test' }), /already running/);
  release({ ok: false, status: 503 });
  await assert.rejects(first, /503/);
  const retry = client.reconstruct(input, { model: 'test' });
  release({ ok: true, json: async () => ({ message: { content: JSON.stringify(wireComplete) } }) });
  assert.equal((await retry).pendingFromWord, null);
});
