'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { transcriptWords } = require('./replay');
const { createBuffer } = require('./transcription-buffer');
const { createReconstructor } = require('./reconstruction');
const { promoteContribution } = require('./transcription-review');
const active = new Set();
const client = createReconstructor();

function transcription(file, store, boardId, method, body, reconstruct = (input, options) => client.reconstruct(input, options)) {
  file = file.replace(/\.buddy\.json$/, '.transcription.json');
  const read = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const save = state => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  };
  let state = read();
  const response = () => ({ status: 200, state: state && {
    id: state.id, cards: state.cards, total: state.words.length, error: state.error,
    busy: active.has(file), revision: state.revision
  } });
  if (method === 'GET') return response();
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
  if (body.action === 'review') {
    const card = state.cards.find(c => c.id === body.id);
    if (!card || card.promoted || !['a','b'].includes(body.speaker) ||
        typeof body.text !== 'string' || !body.text.trim() || body.text.length > 20000)
      return { status: 400, error: 'invalid_review' };
    Object.assign(card, { speaker: body.speaker, text: body.text, protected: true, confirmed: true });
    const result = promoteContribution(store, boardId, state.id, card);
    card.promoted = result.id;
    state.revision++;
    save(state);
    return response();
  }
  if (body.action !== 'process') return { status: 400, error: 'bad_action' };
  active.add(file);
  // Persist the source before inference; no board store is held across an await.
  return (async () => {
    try {
      const start = state.cards.length ? state.cards.at(-1).wordEnd + 1 : 0;
      const batch = state.words.slice(start, start + 60);
      if (!batch.length) { active.delete(file); return response(); }
      const people = store.get('meta/people') || {};
      const buffer = createBuffer({
        participants: { a: people.a?.n || 'A', b: people.b?.n || 'B' },
        minWords: 1, revisionTail: 0,
        reconstruct: input => reconstruct({
          ...input, context: state.cards.slice(-3).map(c => ({ speaker: c.speaker, text: c.text }))
        }, { model: process.env.TWINE_RECONSTRUCTION_MODEL || 'qwen3.5:4b', numCtx: 8192 })
      });
      buffer.append(batch);
      await buffer.process({ force: true });
      const snapshot = buffer.snapshot();
      state.cards.push(...snapshot.cards);
      state.error = snapshot.error || (!snapshot.cards.length ? 'No completed contribution' : null);
      state.revision++;
      save(state);
      active.delete(file);
      return response();
    } finally { active.delete(file); }
  })();
}
module.exports = { transcription, active };
