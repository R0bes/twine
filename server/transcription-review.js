'use strict';
const crypto = require('node:crypto');

// Promotion is separate from agreement with the content of an utterance.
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
  const ord = store.query('items').reduce((max, { data }) =>
    Number.isFinite(data.ord) ? Math.max(max, data.ord) : max, 0) + 1;
  store.batch([[path, {
    type: 'card', bid: boardId, by: contribution.speaker, mode: 'flow',
    ord, role: '', title: '', text: contribution.text, ts: Date.now(),
    v: 1, acc: {}, when: { ca: false, cad: false, d: '', tm: '' },
    source: { recordingId, wordStart: contribution.wordStart, wordEnd: contribution.wordEnd }
  }]]);
  return { id, created: true };
}

module.exports = { promoteContribution };
