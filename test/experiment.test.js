'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadExperiment } = require('../server/experiment');
const { createBuffer } = require('../server/transcription-buffer');

test('local experiment file configures model, prompt, bounds and scheduling', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-experiment-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config.json'), prompt = path.join(dir, 'prompt.txt');
  fs.writeFileSync(prompt, 'Local prompt');
  fs.writeFileSync(file, JSON.stringify({
    model: 'test:2b', temperature: 0.2, numCtx: 4096, numPredict: 512,
    intervalSeconds: 2, minWords: 2, maxWords: 20, contextSeconds: 30, revisionTail: 3
  }));
  const env = { TWINE_EXPERIMENT_FILE: file, OLLAMA_PROMPT_FILE: prompt };
  assert.deepEqual(loadExperiment(env), {
    model: 'test:2b', prompt: 'Local prompt', temperature: 0.2, numCtx: 4096,
    numPredict: 512, intervalSeconds: 2, minWords: 2, maxWords: 20,
    contextSeconds: 30, revisionTail: 3
  });
  assert.equal(loadExperiment(env, { model: 'cli:4b' }).model, 'cli:4b');
  for (const invalid of [{ minWords: 20, maxWords: 10 }, { intervalSeconds: 0 },
    { temperature: 7 }, { revisionTail: -1 }, { typo: true }]) {
    fs.writeFileSync(file, JSON.stringify(invalid));
    assert.throws(() => loadExperiment(env));
  }
});

test('buffer records measured tokens and failed requests without inventing token counts', async () => {
  let calls = 0;
  const buffer = createBuffer({
    ...loadExperiment({}, { minWords: 1 }),
    reconstruct: async input => {
      if (++calls === 2) throw new Error('model unavailable');
      return { contributions: [{ speaker: 'a', text: 'Hi', wordStart: input.words[0][0],
        wordEnd: input.words.at(-1)[0] }], pendingFromWord: null,
        metrics: { inputTokens: 25, outputTokens: 12 } };
    }
  });
  buffer.append([[0, 'Hi', 0, 0.5, 1]]);
  assert.equal(await buffer.process(), true);
  buffer.append([[1, 'Hello', 0.5, 1, 1]]);
  assert.equal(await buffer.process(), false);
  const { metrics } = buffer.snapshot();
  assert.equal(metrics.attempts, 2);
  assert.equal(metrics.failures, 1);
  assert.equal(metrics.tokenReports, 1);
  assert.equal(metrics.inputTokens, 25);
  assert.equal(metrics.outputTokens, 12);
  assert.equal(metrics.last.inputTokens, null);
  assert.equal(metrics.last.outputTokens, null);
  assert.equal(metrics.last.error, 'model unavailable');
  assert.ok(metrics.wallMs >= 0);
});
