'use strict';
const { validateResult } = require('./reconstruction');

function createBuffer({ reconstruct, participants, minWords = 15, maxWords = 40,
  revisionTail = 3, contextSeconds = 120 } = {}) {
  if (typeof reconstruct !== 'function' || !Number.isInteger(minWords) || minWords < 1 ||
      !Number.isInteger(maxWords) || maxWords < minWords || maxWords > 2000 ||
      !Number.isInteger(revisionTail) || revisionTail < 0 ||
      !Number.isFinite(contextSeconds) || contextSeconds < 0)
    throw new Error('Invalid buffer configuration');
  const words = [];
  let cards = [], base = null, busy = false, revision = 0, lastAttempt = -1;
  let error = null;
  const metrics = { attempts: 0, failures: 0, wallMs: 0, inputTokens: 0, outputTokens: 0,
    tokenReports: 0, last: null };
  const snapshot = () => structuredClone({ cards, words, busy, error, metrics });
  function append(batch) {
    if (!Array.isArray(batch) || !batch.length) return;
    const first = base ?? batch[0][0];
    const expected = first + words.length;
    for (let i = 0; i < batch.length; i++) {
      const w = batch[i];
      if (!Array.isArray(w) || w.length !== 5 || !Number.isSafeInteger(w[0]) ||
          w[0] < 0 || w[0] !== expected + i || typeof w[1] !== 'string' ||
          !Number.isFinite(w[2]) || !Number.isFinite(w[3]) || w[2] < 0 || w[3] < w[2] ||
          !(w[4] === null || (Number.isFinite(w[4]) && w[4] >= 0 && w[4] <= 1)))
        throw new Error('Invalid or non-contiguous source words');
    }
    base = first;
    words.push(...structuredClone(batch));
  }
  function review(id, patch = {}, confirm = false) {
    const index = cards.findIndex(c => c.id === id);
    if (index < 0) throw new Error('Unknown contribution');
    const card = cards[index];
    const text = patch.text ?? card.text;
    const speaker = Object.hasOwn(patch, 'speaker') ? patch.speaker : card.speaker;
    if (typeof text !== 'string' || !text.trim() || !['a', 'b', null].includes(speaker) ||
        ((confirm || card.confirmed) && speaker === null)) throw new Error('Invalid review');
    cards[index] = { ...card, text, speaker, protected: true, confirmed: card.confirmed || confirm };
    revision++;
    return structuredClone(cards[index]);
  }
  async function process({ force = false } = {}) {
    if (busy || !words.length) return false;
    const end = base + words.length;
    const covered = cards.length ? cards.at(-1).wordEnd + 1 : base;
    if (!force && (end - covered < minWords || lastAttempt === end)) return false;
    if (covered === end) return false;
    let keep = Math.max(0, cards.length - revisionTail);
    for (let i = keep; i < cards.length; i++) if (cards[i].protected) keep = i + 1;
    // Never let revision context consume the entire new-word budget.
    while (keep < cards.length && covered - cards[keep].wordStart >= maxWords) keep++;
    const start = keep ? cards[keep - 1].wordEnd + 1 : base;
    let batch = words.slice(start - base, start - base + maxWords);
    const cutoff = batch[0][2] - contextSeconds;
    const context = cards.slice(0, keep).filter(c => words[c.wordEnd - base][3] >= cutoff)
      .map(c => ({ speaker: c.speaker, text: c.text }));
    const generation = revision;
    busy = true;
    lastAttempt = end;
    error = null;
    try {
      // Only retry malformed model output, and only with a strictly smaller batch.
      // Never trim away covered words when a revision overlaps an existing contribution.
      for (let attempt = 0; attempt < 3; attempt++) {
        const input = { participants, context, words: structuredClone(batch) };
        const started = performance.now();
        let reported, attemptError = null;
        metrics.attempts++;
        try {
          const response = await reconstruct(input);
          reported = response?.metrics;
          const result = validateResult(input, response);
          if (revision !== generation) { lastAttempt = -1; return false; }
          const next = result.pendingFromWord ?? batch.at(-1)[0] + 1;
          if (next < covered) throw new Error('Reconstruction would remove existing coverage');
          cards = cards.slice(0, keep).concat(result.contributions.map(c => ({
            ...c, id: 'word-' + c.wordStart, protected: false, confirmed: false
          })));
          if (next > covered && next < end) lastAttempt = -1;
          error = null;
          return next > covered;
        } catch (err) {
          reported ||= err.metrics;
          attemptError = err.message;
          metrics.failures++;
          if (revision !== generation) { lastAttempt = -1; return false; }
          const smaller = Math.max(covered - start + 1, 10, Math.floor(batch.length / 2));
          if (err.code === 'invalid_reconstruction' && attempt < 2 && smaller < batch.length) {
            batch = batch.slice(0, smaller);
            continue;
          }
          error = err.message;
          return false;
        } finally {
          const elapsedMs = Math.round(performance.now() - started);
          const inputTokens = Number.isSafeInteger(reported?.inputTokens) && reported.inputTokens >= 0 ? reported.inputTokens : null;
          const outputTokens = Number.isSafeInteger(reported?.outputTokens) && reported.outputTokens >= 0 ? reported.outputTokens : null;
          metrics.wallMs += elapsedMs;
          if (inputTokens !== null && outputTokens !== null) {
            metrics.inputTokens += inputTokens;
            metrics.outputTokens += outputTokens;
            metrics.tokenReports++;
          }
          metrics.last = { elapsedMs, inputTokens, outputTokens, error: attemptError, wordCount: input.words.length };
        }
      }
      return false;
    } finally { busy = false; }
  }
  function replaceCards(next) {
    // All callers must preserve the covered source interval; never replace the raw words.
    let index = base;
    for (const card of next) {
      if (card.wordStart !== index || !Number.isSafeInteger(card.wordEnd) || card.wordEnd < index ||
          card.wordEnd >= base + words.length) throw new Error('Invalid reviewed coverage');
      index = card.wordEnd + 1;
    }
    if (index !== (cards.length ? cards.at(-1).wordEnd + 1 : base))
      throw new Error('Review changed covered source interval');
    cards = structuredClone(next);
    revision++;
    lastAttempt = -1;
  }

  return { append, process, review, snapshot, replaceCards };
}

module.exports = { createBuffer };
