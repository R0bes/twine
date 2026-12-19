'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { promoteContribution } = require('../server/transcription-review');

function store() {
  const docs = new Map();
  return { get: p => docs.get(p), query: () => [...docs].map(([id, data]) => ({ id, data })),
    batch: changes => { for (const [p, d] of changes) docs.set(p, d); } };
}
const reviewed = { confirmed: true, speaker: 'a', text: 'Reviewed text', wordStart: 10, wordEnd: 12 };

test('promotes reviewed text with source and no agreement', () => {
  const s = store();
  const result = promoteContribution(s, 'board', 'recording', reviewed);
  const card = s.get('items/' + result.id);
  assert.equal(card.type, 'card');
  assert.equal(card.by, 'a');
  assert.deepEqual(card.acc, {});
  assert.deepEqual(card.source, { recordingId: 'recording', wordStart: 10, wordEnd: 12 });
  assert.equal(card.text, reviewed.text);
});

test('retry does not duplicate or overwrite a card', () => {
  const s = store();
  const first = promoteContribution(s, 'board', 'recording', reviewed);
  s.get('items/' + first.id).text = 'Later human edit';
  const second = promoteContribution(s, 'board', 'recording', reviewed);
  assert.equal(second.id, first.id);
  assert.equal(second.created, false);
  assert.equal(s.get('items/' + first.id).text, 'Later human edit');
});

test('rejects unconfirmed and unresolved contributions', () => {
  const s = store();
  assert.throws(() => promoteContribution(s, 'board', 'recording', { ...reviewed, confirmed: false }));
  assert.throws(() => promoteContribution(s, 'board', 'recording', { ...reviewed, speaker: null }));
  assert.equal(s.query().length, 0);
});
