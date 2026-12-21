'use strict';
const crypto = require('node:crypto');
const { rawStatements } = require('./transcription-section');
const { segments } = require('./merge');

// every part of the recording that a card stands for
const partsOf = (state, store) => store.query('items').flatMap(({ data }) => segments(data.source))
  .filter(source => source.recordingId === state.id);

// Promotion records human review of the transcription.
function promoteContribution(store, boardId, recordingId, contribution) {
  if (typeof recordingId !== 'string' || !recordingId ||
      !contribution?.confirmed || !['a', 'b'].includes(contribution.speaker) ||
      typeof contribution.text !== 'string' || !contribution.text.trim() ||
      !Number.isSafeInteger(contribution.wordStart) || contribution.wordStart < 0 ||
      !Number.isSafeInteger(contribution.wordEnd) || contribution.wordEnd < contribution.wordStart)
    throw new Error('Contribution must be reviewed before promotion');
  const id = crypto.createHash('sha256')
    .update(JSON.stringify([boardId, recordingId, contribution.wordStart]))
    .digest('hex').slice(0, 32);
  const path = 'items/' + id;
  const existing = store.get(path);
  if (existing) {
    if (existing.source?.recordingId !== recordingId ||
        existing.source?.wordStart !== contribution.wordStart)
      throw new Error('Card ID collision');
    return { id, created: false };
  }
  const ordered = store.query('items').map(({ data }) => data)
    .filter(data => Number.isFinite(data.ord)).sort((a, b) => a.ord - b.ord);
  const next = ordered.findIndex(data => data.source?.recordingId === recordingId &&
    data.source.wordStart > contribution.wordStart);
  const ord = next < 0 ? (ordered.at(-1)?.ord ?? 0) + 1 :
    next === 0 ? ordered[0].ord - 1 : (ordered[next - 1].ord + ordered[next].ord) / 2;
  store.batch([[path, {
    type: 'card', bid: boardId, by: contribution.speaker, mode: 'flow',
    ord, role: '', title: '', text: contribution.text, ts: Date.now(),
    v: 1, when: { ca: false, cad: false, d: '', tm: '' },
    source: { recordingId, wordStart: contribution.wordStart, wordEnd: contribution.wordEnd }
  }]]);
  return { id, created: true };
}

const REVIEW_ACTIONS = new Set(['review', 'edit', 'split', 'merge', 'review-many']);
const textOk = text => typeof text === 'string' && !!text.trim() && text.length <= 20000;

// Edits may race with unrelated word arrival. A stale board revision is safe only when
// the exact source interval, text and speaker being edited still match the user's view.
function reviewContributions(state, store, boardId, body) {
  if (!state || !REVIEW_ACTIONS.has(body.action)) return { status: 400, error: 'invalid_review' };
  const cards = structuredClone(state.cards);
  const current = body.revision === state.revision;
  const matches = (card, expected) => !!card && !card.promoted &&
    (expected ? ['wordStart', 'wordEnd', 'speaker', 'text'].every(k => card[k] === expected[k]) : current);
  const conflict = () => ({ status: 409, error: 'stale_review' });
  const invalid = () => ({ status: 400, error: 'invalid_review' });
  const index = cards.findIndex(c => c.id === body.id);
  const card = cards[index];
  const promotions = [];
  if (body.action === 'review-many') {
    if (!Array.isArray(body.cards) || !body.cards.length || body.cards.length > 12 ||
        new Set(body.cards.map(c => c?.id)).size !== body.cards.length) return invalid();
    for (const patch of body.cards) {
      const c = cards.find(c => c.id === patch?.id);
      if (!matches(c, patch?.expected)) return conflict();
      if (!['a', 'b'].includes(patch.speaker) || !textOk(patch.text)) return invalid();
      Object.assign(c, { text: patch.text, speaker: patch.speaker, protected: true, confirmed: true });
      promotions.push(c);
    }
  } else {
    if (!matches(card, body.expected)) return conflict();
    if (body.action === 'edit' || body.action === 'review') {
      if (!textOk(body.text) || !['a', 'b', null].includes(body.speaker) ||
          (body.action === 'review' && body.speaker === null)) return invalid();
      Object.assign(card, { speaker: body.speaker, text: body.text, protected: true,
        confirmed: body.action === 'review' });
      if (body.action === 'review') promotions.push(card);
    } else if (body.action === 'split') {
      const cut = body.cut;
      if (!Number.isSafeInteger(cut) || cut <= card.wordStart || cut > card.wordEnd ||
          !textOk(body.leftText) || !textOk(body.rightText)) return invalid();
      cards.splice(index, 1,
        { ...card, wordEnd: cut - 1, text: body.leftText, protected: true, confirmed: false },
        { id: 'word-' + cut, wordStart: cut, wordEnd: card.wordEnd,
          text: body.rightText, speaker: null, protected: true, confirmed: false });
    } else {
      const next = cards[index + 1];
      if (!matches(next, body.nextExpected) || next.wordStart !== card.wordEnd + 1) return conflict();
      const text = card.text + ' ' + next.text;
      if (!textOk(text)) return invalid();
      cards.splice(index, 2, { ...card, wordEnd: next.wordEnd, text,
        speaker: card.speaker === next.speaker ? card.speaker : null, protected: true, confirmed: false });
    }
  }
  for (const c of promotions.sort((a, b) => a.wordStart - b.wordStart))
    c.promoted = promoteContribution(store, boardId, state.id, c).id;
  state.cards = cards;
  state.revision++;
  return { status: 200 };
}

// How long the speech behind each card is, by its word range: cards are divided and joined on the board.
function cardDurations(state, store) {
  const out = {};
  for (const source of partsOf(state, store)) {
    const words = state.words.slice(source.wordStart, source.wordEnd + 1);
    if (!words.length) continue;
    const seconds = words.reduce((end, w) => Math.max(end, w[3]), 0) - words[0][2];
    if (Number.isFinite(seconds)) out[source.wordStart + '-' + source.wordEnd] = Math.max(0, Math.round(seconds * 10) / 10);
  }
  return out;
}

// Source time is derived from the first word, not the upload or card creation time.
function cardTimings(state, store) {
  const out = {};
  const inputs = state.inputs || (Number.isFinite(state.clock) ?
    [{ wordStart: state.clockFrom ?? 0, audioStart: 0, recordedAt: state.clock }] : []);
  for (const source of partsOf(state, store)) {
    const start = state.words[source.wordStart]?.[2];
    if (!Number.isFinite(start)) continue;
    const input = inputs.findLast(i => i.wordStart <= source.wordStart);
    const elapsedMs = Math.max(0, Math.round(start * 1000));
    // Where the words are inside their own recording; elapsedMs counts through all recordings of the board.
    const sourceMs = Math.max(0, Math.round((start - (input?.audioStart ?? 0)) * 1000));
    const ts = Number.isFinite(input?.recordedAt) ?
      Math.round(input.recordedAt + (start - input.audioStart) * 1000) : null;
    out[source.wordStart + '-' + source.wordEnd] = { elapsedMs, sourceMs, ts, input: input?.wordStart ?? 0 };
  }
  return out;
}

function transcriptionView(state, { busy = false, recording = false, store = null } = {}) {
  if (!state) return { status: 200, state: null };
  const covered = state.cards.length ? state.cards.at(-1).wordEnd + 1 : 0;
  const statements = state.mode === 'raw' ? rawStatements(state) : null;
  const transcriptText = words => words.map(w => w[1].trim()).join(' ').replace(/\s+([,.;:!?…])/g, '$1');
  return { status: 200, ...(store ? { durations: cardDurations(state, store), timings: cardTimings(state, store) } : {}), state: {
    id: state.id, cards: state.cards.map(c => c.promoted ? c : { ...c,
      sourceWords: state.words.slice(c.wordStart, c.wordEnd + 1).map(w => w[1]) }),
    total: state.words.length, covered, raw: state.words.slice(covered, covered + 45).map(w => w[1]).join(' '),
    transcript: transcriptText(state.words),
    mode: state.mode, source: state.source, fileName: state.fileName,
    ...(state.inputs ? { inputs: state.inputs.map(({ id, source, fileName, wordStart, audioStart, audioEnd, recordedAt, speakers }) =>
      ({ id, source, fileName, wordStart, audioStart, audioEnd, recordedAt, speakers })) } : {}),
    ...(statements ? { sampleRate: state.sampleRate, detected: !!state.detected,
      unassignedText: transcriptText(state.words.slice(statements.at(-1)?.end ?? 0)) } : {}),
    error: state.error, busy, recording, revision: state.revision, metrics: state.metrics,
    experiment: state.experiment
  } };
}

module.exports = { promoteContribution, reviewContributions, transcriptionView, cardTimings, REVIEW_ACTIONS };

