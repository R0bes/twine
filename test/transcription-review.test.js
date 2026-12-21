'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { promoteContribution, transcriptionView } = require('../server/transcription-review');
const { addMark, rawStatements, publishProposals, draftsOf, recoverInput } = require('../server/transcription-section');

function store() {
  const docs = new Map();
  return { get: p => docs.get(p), query: () => [...docs].map(([p, data]) => ({ id: p.slice('items/'.length), data })),
    batch: changes => { for (const [p, d] of changes) d ? docs.set(p, d) : docs.delete(p); } };
}
const reviewed = { confirmed: true, speaker: 'a', text: 'Reviewed text', wordStart: 10, wordEnd: 12 };

test('promotes reviewed text with source and no agreement', () => {
  const s = store();
  const result = promoteContribution(s, 'board', 'recording', reviewed);
  const card = s.get('items/' + result.id);
  assert.equal(card.type, 'card');
  assert.equal(card.by, 'a');
  assert.equal(card.acc, undefined);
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

test('raw proposals need a finished sentence and a pause, and stay stable while words arrive', () => {
  let time = 0;
  const words = [];
  const say = (text, pause = 0.05) => {
    time += pause;
    words.push([words.length, text, time, time += 0.2]);
  };
  for (const text of ['Ich', 'sage', 'das.', 'Und', 'weiter', 'geht', 'es']) say(text); // no pause after "das."
  say('nach', 3); // thinking pause inside the sentence
  say('einer', 0.05); say('Pause...');
  say('genau', 2); say('so.'); // trailing off is not a sentence end
  say('Ja.', 0.6); // a short answer is a statement of its own
  say('Gut', 0.6);
  const ranges = state => rawStatements(state).map(({ start, end }) => [start, end]);
  assert.deepEqual(ranges({ words, recording: true }), [[0, 12], [12, 13]]);
  const state = { words, mode: 'raw', recording: false, revision: 1 };
  assert.deepEqual(ranges(state), [[0, 12], [12, 13], [13, 14]]);
  assert.equal(state.words, words);
});

test('overlong statements are cut at their best sentence end or longest pause without moving earlier cuts', () => {
  const build = (ends, pauses) => {
    let time = 0;
    return Array.from({ length: 200 }, (_, i) => {
      time += pauses[i] ?? 0.05;
      return [i, 'Wort' + i + (ends.includes(i) ? '.' : ''), time, time += 0.2];
    });
  };
  const cuts = words => rawStatements({ words, recording: true }).map(s => s.end);
  const words = build([30, 49], { 60: 2, 120: 1 });
  assert.deepEqual(cuts(words), [50, 120]);
  for (let n = 1; n <= words.length; n++) {
    const partial = cuts(words.slice(0, n));
    assert.deepEqual(partial, [50, 120].slice(0, partial.length));
  }
});

test('only the open words appear as raw text across incoming batches', () => {
  const words = Array.from({ length: 14 }, (_, i) =>
    [i, i === 11 ? 'Satzende.' : 'Wort' + i, i * 0.3 + (i > 11 ? 1 : 0), i * 0.3 + 0.1 + (i > 11 ? 1 : 0)]);
  const state = { words: words.slice(0, 12), cards: [], mode: 'raw', recording: true };
  let view = transcriptionView(state).state;
  assert.match(view.unassignedText, /Satzende\.$/);

  state.words.push(...words.slice(12));
  view = transcriptionView(state).state;
  assert.equal(view.unassignedText, 'Wort12 Wort13');
  assert.match(view.transcript, /Satzende\. Wort12 Wort13$/);

  state.recording = false;
  view = transcriptionView(state).state;
  assert.equal(view.unassignedText, '');
});

test('an interrupted recording still offers proposals', () => {
  const words = [[0, 'Eins.', 0, 0.2, 1], [1, 'Zwei.', 2, 2.2, 1]];
  const state = recoverInput({ words, mode: 'raw', recording: true, revision: 1, cuts: [], inputStart: 0, awaitingSpeakers: true });
  assert.equal(state.recording, false);
  assert.match(state.error, /interrupted/);
  assert.deepEqual(rawStatements(state).map(s => s.text), ['Eins.', 'Zwei.']);
});

test('a turn is divided at clear pauses, and long cards get paragraphs', () => {
  const words = [];
  let time = 0;
  const say = (text, pause = 0.05) => {
    for (const word of text.split(' ')) {
      time += pause;
      words.push([words.length, word, time, time += 0.2, 1]);
      pause = 0.05;
    }
  };
  say('Das war gut.');
  say('Und dann noch das.', 1.5); // a paragraph, not a new card
  say('Neuer Gedanke, der', 2.5);
  say('erst stockt', 9); // thinking in the middle of a sentence
  say('und abbricht', 11);
  const state = { mode: 'raw', words, recording: true, awaitingSpeakers: true, inputStart: 0, cuts: [],
    speakers: words.map(() => 'a'), speakersTo: words.length };
  const texts = () => rawStatements(state).map(s => s.text);
  assert.deepEqual(texts(), ['Das war gut.\n\nUnd dann noch das.', 'Neuer Gedanke, der erst stockt']);
});

test('a closing question is suggested as such', () => {
  const words = ['Was', 'soll', 'das?', 'Egal.', 'Kommst', 'du?'].map((w, i) => [i, w, i, i + 0.5, 1]);
  const state = { mode: 'raw', words, recording: false, revision: 1, cuts: [4], speakers: ['a', 'a', 'a', 'a', 'b', 'b'] };
  const kinds = () => rawStatements(state).map(s => s.kind);
  assert.deepEqual(kinds(), ['', 'frage'], 'a question that is talked over is no question to the other person');
});

test('markers belong to what had just been said and reach the card', () => {
  const words = Array.from({ length: 6 }, (_, i) => [i, 'w' + i, i * 2, i * 2 + 1, 1]);
  const state = { id: 'input-b1', mode: 'raw', words: words.slice(0, 5), recording: true, awaitingSpeakers: true,
    inputStart: 0, cuts: [], revision: 1, speakers: ['a', 'a', 'b', 'b', 'a'], speakersTo: 5 };
  addMark(state, 'wichtig', 3);
  addMark(state, 'frage', 4.5); // pressed while b had just begun: meant for a
  addMark(state, 'wichtig', 30); // still being spoken
  assert.equal(addMark(state, 'anything', 3), false);
  const view = () => rawStatements(state).map(s => [s.speaker, s.kind, ...s.flags]);
  assert.deepEqual(view(), [['a', 'frage', 'wichtig'], ['b', '']]);
  const s = store();
  publishProposals(state, s, 'b1');
  assert.deepEqual(draftsOf(state, s).map(card => [card.role, card.flags]), [['frage', ['wichtig']], ['', undefined]]);
});

test('proposals are ordinary cards in the input section, created once', () => {
  const s = store();
  const words = ['Eins.', 'Zwei.', 'Drei.'].map((text, i) => [i, text, i * 3, i * 3 + 1, 1]);
  const state = { id: 'input-b1', mode: 'raw', words: words.slice(0, 2), recording: true, awaitingSpeakers: true,
    inputStart: 0, cuts: [], revision: 1, speakers: ['b', 'a'], speakersTo: 2, clock: 1000000, clockFrom: 0 };
  assert.equal(publishProposals(state, s, 'b1'), true);
  const [first, ...rest] = draftsOf(state, s);
  assert.equal(rest.length, 0, 'the open turn is no card yet');
  assert.deepEqual({ ...first, id: undefined }, { id: undefined, type: 'card', bid: 'b1', by: 'b', mode: 'flow',
    ord: first.ord, draft: true, role: '', title: '', text: 'Eins.', ts: 1000000, v: 1,
    when: { d: '', tm: '', ca: false }, live: true, source: { recordingId: 'input-b1', wordStart: 0, wordEnd: 0 } });
  // Somebody deletes it and types a card later than the next thing that was said.
  const section = s.get('items/input-b1');
  s.batch([['items/' + first.id, undefined],
    ['items/typed', { type: 'card', mode: 'flow', live: true, ts: 1009000, ord: section.endOrd + 1 }],
    ['items/input-b1', { ...section, endOrd: section.endOrd + 1 }]]);
  state.words = words;
  state.speakers.push('b');
  state.speakersTo = 3;
  publishProposals(state, s, 'b1');
  const [second, none] = draftsOf(state, s);
  assert.equal(none, undefined, 'a deleted proposal does not come back');
  assert.equal(second.text, 'Zwei.');
  assert.ok(second.ord < s.get('items/typed').ord, 'cards follow the time of the conversation');
  assert.equal(publishProposals(state, s, 'b1'), false);
});

test('proposals of older recordings move to the board, accepted ones stay as they are', () => {
  const s = store();
  const words = ['Eins.', 'Zwei.'].map((text, i) => [i, text, i * 3, i * 3 + 1, 1]);
  const state = { id: 'input-b1', mode: 'raw', words, recording: false, cuts: [1], revision: 1, accepted: { 0: 'old-card' } };
  publishProposals(state, s, 'b1');
  assert.deepEqual(draftsOf(state, s).map(card => [card.text, card.live]), [['Zwei.', undefined]]);
});

test('durations follow the current word range of each card', () => {
  const s = store();
  const state = { id: 'rec', mode: 'raw', revision: 1, cards: [], words: [[0, 'One', 1, 1.4], [1, 'two', 2, 3.5], [2, 'three', 9, 10]] };
  const card = (id, recordingId, wordStart, wordEnd) => ['items/' + id, { type: 'card', source: { recordingId, wordStart, wordEnd } }];
  s.batch([card('x', 'rec', 0, 1), card('y', 'rec', 2, 2), card('z', 'older', 0, 0), ['items/typed', { type: 'card' }]]);
  assert.deepEqual(transcriptionView(state, { store: s }).durations, { '0-1': 2.5, '2-2': 1 });
  assert.equal(transcriptionView(state).durations, undefined);
});


test('source timings distinguish recording dates from elapsed audio and follow splits', () => {
  const { cardTimings } = require('../server/transcription-review');
  const s = store();
  const recordedAt = Date.UTC(2026, 11, 20, 20);
  const state = { id: 'r', words: [[0, 'First', 0, 1], [1, 'Second', 3, 4], [2, 'Third', 10.5, 11]],
    inputs: [{ wordStart: 0, audioStart: 0, recordedAt: null },
      { wordStart: 2, audioStart: 10, recordedAt }] };
  s.batch([['items/a', { source: { recordingId: 'r', wordStart: 0, wordEnd: 1 } }],
    ['items/b', { source: { recordingId: 'r', wordStart: 2, wordEnd: 2 } }]]);
  assert.deepEqual(cardTimings(state, s), {
    '0-1': { elapsedMs: 0, sourceMs: 0, ts: null, input: 0 },
    '2-2': { elapsedMs: 10500, sourceMs: 500, ts: recordedAt + 500, input: 2 }
  });
  s.batch([['items/a', { source: { recordingId: 'r', wordStart: 1, wordEnd: 1 } }]]);
  assert.deepEqual(cardTimings(state, s)['1-1'], { elapsedMs: 3000, sourceMs: 3000, ts: null, input: 0 });
});
