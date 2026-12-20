'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { promoteContribution, transcriptionView } = require('../server/transcription-review');
const { rawStatements, changeRawStatements } = require('../server/transcription-section');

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

test('raw proposals use sentence endings, pauses and a maximum length while keeping the open tail', () => {
  const words = Array.from({ length: 77 }, (_, i) => {
    const time = i * 0.25 + (i >= 20 ? 1.5 : 0);
    return [i, i === 11 ? 'Satzende.' : 'Wort' + i, time, time + 0.2];
  });
  const ranges = state => rawStatements(state).map(({ start, end }) => [start, end]);
  assert.deepEqual(ranges({ words: words.slice(0, 20), recording: true }), [[0, 12]]);
  const state = { words, mode: 'raw', recording: true, revision: 1 };
  assert.deepEqual(ranges(state), [[0, 12], [12, 20], [20, 75]]);
  state.recording = false;
  assert.deepEqual(ranges(state), [[0, 12], [12, 20], [20, 75], [75, 77]]);
  assert.equal(changeRawStatements(state, { action: 'merge-raw', cut: 12, revision: 1 }).status, 200);
  assert.deepEqual(ranges(state), [[0, 20], [20, 75], [75, 77]]);
  assert.equal(state.words, words);
});

test('only the open words appear as raw text across incoming batches', () => {
  const words = Array.from({ length: 14 }, (_, i) =>
    [i, i === 11 ? 'Satzende.' : 'Wort' + i, i * 0.3, i * 0.3 + 0.1]);
  const state = { words: words.slice(0, 12), cards: [], mode: 'raw', recording: true };
  let view = transcriptionView(state).state;
  assert.deepEqual(view.statements, []);
  assert.match(view.unassignedText, /Satzende\.$/);

  state.words.push(...words.slice(12));
  view = transcriptionView(state).state;
  assert.deepEqual(view.statements.map(s => s.end), [12]);
  assert.equal(view.unassignedText, 'Wort12 Wort13');
  assert.match(view.transcript, /Satzende\. Wort12 Wort13$/);

  state.recording = false;
  view = transcriptionView(state).state;
  assert.deepEqual(view.statements.map(s => s.end), [12, 14]);
  assert.equal(view.unassignedText, '');
});
