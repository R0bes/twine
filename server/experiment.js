'use strict';
const fs = require('node:fs');
const { DEFAULT_PROMPT } = require('./reconstruction');

// Local operator configuration, never supplied by a remote board participant.
function loadExperiment(env = process.env, overrides = {}) {
  const local = env.TWINE_EXPERIMENT_FILE ? JSON.parse(fs.readFileSync(env.TWINE_EXPERIMENT_FILE, 'utf8')) : {};
  if (!local || typeof local !== 'object' || Array.isArray(local)) throw new Error('Invalid experiment settings');
  const defaults = {
    model: env.TWINE_RECONSTRUCTION_MODEL || 'qwen3.5:4b',
    prompt: env.OLLAMA_PROMPT_FILE ? fs.readFileSync(env.OLLAMA_PROMPT_FILE, 'utf8') : DEFAULT_PROMPT,
    temperature: 0, numCtx: 8192, numPredict: 1024,
    intervalSeconds: 15, minWords: 15, maxWords: 60, contextSeconds: 120, revisionTail: 0
  };
  for (const key of Object.keys(local)) {
    if (!Object.hasOwn(defaults, key)) throw new Error('Unknown experiment setting: ' + key);
  }
  const settings = { ...defaults, ...local, ...overrides };
  for (const [key, min, max] of [
    ['numCtx', 1024, 131072], ['numPredict', 1, 32768], ['minWords', 1, 2000],
    ['maxWords', 1, 2000], ['revisionTail', 0, 100], ['contextSeconds', 0, 3600]
  ]) {
    if (!Number.isInteger(settings[key]) || settings[key] < min || settings[key] > max)
      throw new Error('Invalid experiment setting: ' + key);
  }
  for (const [key, min, max] of [['intervalSeconds', 0.1, 300], ['temperature', 0, 2]]) {
    if (!Number.isFinite(settings[key]) || settings[key] < min || settings[key] > max)
      throw new Error('Invalid experiment setting: ' + key);
  }
  if (settings.minWords > settings.maxWords) throw new Error('minWords exceeds maxWords');
  if (typeof settings.model !== 'string' || !settings.model.trim() || settings.model.length > 200 ||
      typeof settings.prompt !== 'string' || !settings.prompt.trim() || settings.prompt.length > 20000)
    throw new Error('Invalid experiment model or prompt');
  return settings;
}

module.exports = { loadExperiment };
