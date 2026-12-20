'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { transcriptWords } = require('./replay');
const { createBuffer } = require('./transcription-buffer');
const { createReconstructor } = require('./reconstruction');
const { reviewContributions, transcriptionView, REVIEW_ACTIONS } = require('./transcription-review');
const { loadExperiment } = require('./experiment');
const { ensureTranscriptionSection, changeRawStatements, acceptRawStatements, recoverInput } = require('./transcription-section');
const { swapVoices } = require('./voices');
const active = new Set();
const client = createReconstructor();

function transcription(file, store, boardId, method, body, reconstruct = (input, options) => client.reconstruct(input, options), actor) {
  file = file.replace(/\.buddy\.json$/, '.transcription.json');
  const read = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const save = state => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  };
  let state = recoverInput(read());
  const response = () => transcriptionView(state, { busy: active.has(file) });
  if (method === 'GET') {
    ensureTranscriptionSection(state, store, boardId);
    return response();
  }
  if (body.action === 'accept-raw') {
    const result = acceptRawStatements(state, store, boardId, actor, body.ranges);
    if (result.status !== 200) return result;
    save(state);
    return response();
  }
  if (['split-raw', 'merge-raw', 'speaker-raw', 'swap-raw', 'kind-raw', 'untitle-raw'].includes(body.action)) {
    const result = changeRawStatements(state, body);
    if (result.status !== 200) return result;
    save(state);
    // Both people were mixed up, so the next recording must know their voices the other way round.
    if (body.action === 'swap-raw' && state.detected) swapVoices(file);
    return response();
  }
  if (REVIEW_ACTIONS.has(body.action)) {
    const result = reviewContributions(state, store, boardId, body);
    if (result.status !== 200) return result;
    save(state);
    return response();
  }
  if (active.has(file)) return { status: 409, error: 'busy' };
  if (body.action === 'import') {
    if (state) return { status: 409, error: 'transcript_exists' };
    const words = transcriptWords(body.data).map(w => w.word);
    if (words.length > 20000) return { status: 400, error: 'too_large' };
    state = { id: crypto.randomUUID(), words, cards: [], revision: 0, error: null };
    save(state);
    return response();
  }
  if (!state || body.revision !== state.revision) return { status: 409, error: 'stale_review' };
  if (body.action === 'raw' && state.error) {
    const start = state.cards.length ? state.cards.at(-1).wordEnd + 1 : 0;
    const batch = state.words.slice(start, start + 20);
    const text = batch.map(w => w[1]).join(' ').trim();
    if (!batch.length || !text) return { status: 400, error: 'invalid_review' };
    state.cards.push({ id: 'word-' + start, speaker: null, text, wordStart: start,
      wordEnd: batch.at(-1)[0], protected: true, confirmed: false });
    state.error = null;
    state.revision++;
    save(state);
    return response();
  }
  if (body.action !== 'process') return { status: 400, error: 'bad_action' };
  let settings;
  try { settings = loadExperiment(process.env, { revisionTail: 0 }); } catch (error) { return { status: 400, error: error.message }; }
  active.add(file);
  // Persist the source before inference; no board store is held across an await.
  return (async () => {
    try {
      const start = state.cards.length ? state.cards.at(-1).wordEnd + 1 : 0;
      const batch = state.words.slice(start, start + settings.maxWords);
      if (!batch.length) { active.delete(file); return response(); }
      const people = store.get('meta/people') || {};
      const buffer = createBuffer({
        participants: { a: people.a?.n || 'A', b: people.b?.n || 'B' },
        ...settings, revisionTail: 0,
        reconstruct: input => reconstruct({
          ...input, context: state.cards.filter(c => state.words[c.wordEnd]?.[3] >= batch[0][2] - settings.contextSeconds)
            .map(c => ({ speaker: c.speaker, text: c.text }))
        }, settings)
      });
      buffer.append(batch);
      await buffer.process({ force: true });
      const snapshot = buffer.snapshot();
      // Review may commit during inference. It is allowed to change segmentation
      // and text within the existing prefix, but not the coverage boundary.
      const latest = read();
      if (!latest || latest.id !== state.id ||
          (latest.cards.length ? latest.cards.at(-1).wordEnd + 1 : 0) !== start)
        return { status: 409, error: 'stale_review' };
      state = latest;
      state.cards.push(...snapshot.cards);
      const sameExperiment = JSON.stringify(state.experiment) === JSON.stringify(settings);
      if (!sameExperiment && state.metrics && state.experiment) {
        (state.experimentRuns ||= []).push({ experiment: state.experiment, metrics: state.metrics });
      }
      const previous = sameExperiment ? state.metrics || {} : {};
      state.experiment = settings;
      state.metrics = { ...snapshot.metrics };
      for (const key of ['attempts', 'failures', 'wallMs', 'inputTokens', 'outputTokens', 'tokenReports'])
        state.metrics[key] += previous[key] || 0;
      state.error = snapshot.error || (!snapshot.cards.length ? 'No completed contribution' : null);
      state.revision++;
      save(state);
      active.delete(file);
      return response();
    } finally { active.delete(file); }
  })();
}
module.exports = { transcription, active, client };
