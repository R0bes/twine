'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { promoteContribution, transcriptionView } = require('../server/transcription-review');
const { addMark, rawStatements, changeRawStatements, acceptRawStatements, recoverInput } = require('../server/transcription-section');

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
  assert.equal(changeRawStatements(state, { action: 'merge-raw', cut: 12, revision: 1 }).status, 200);
  assert.deepEqual(ranges(state), [[0, 13], [13, 14]]);
  assert.equal(changeRawStatements(state, { action: 'split-raw', cut: 5, revision: 2 }).status, 200);
  assert.deepEqual(state.fixedCuts, [5]);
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

test('speaker corrections change only open proposals and keep alternating guesses in place', () => {
  const words = ['Eins.', 'Zwei.', 'Drei.', 'Vier.'].map((text, i) => [i, text, i, i + 0.2, 1]);
  const state = { words, mode: 'raw', recording: false, revision: 1, cuts: [1, 2, 3],
    accepted: { 0: 'card' }, acceptedSpeakers: { 0: 'a' } };
  const speakers = () => rawStatements(state).map(s => s.speaker).join('');
  const change = body => changeRawStatements(state, { revision: state.revision, ...body }).status;
  assert.equal(speakers(), 'abab');
  assert.equal(change({ action: 'speaker-raw', start: 1 }), 200);
  assert.equal(speakers(), 'aaab');
  assert.equal(change({ action: 'swap-raw' }), 200);
  assert.equal(speakers(), 'abba');
  assert.equal(change({ action: 'speaker-raw', start: 0 }), 409);
  assert.equal(change({ action: 'swap-raw', revision: 1 }), 409);
  // Merging takes the first speaker; splitting again brings the second one back.
  assert.equal(change({ action: 'merge-raw', cut: 3 }), 200);
  assert.equal(speakers(), 'abb');
  assert.equal(change({ action: 'split-raw', cut: 3 }), 200);
  assert.equal(speakers(), 'abba');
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
  const [first] = rawStatements(state);
  assert.equal(first.text.slice(first.offsets[3]), 'Und dann noch das.');
});

test('a closing question is suggested as such and can be corrected', () => {
  const words = ['Was', 'soll', 'das?', 'Egal.', 'Kommst', 'du?'].map((w, i) => [i, w, i, i + 0.5, 1]);
  const state = { mode: 'raw', words, recording: false, revision: 1, cuts: [4], speakers: ['a', 'a', 'a', 'a', 'b', 'b'] };
  const kinds = () => rawStatements(state).map(s => s.kind);
  assert.deepEqual(kinds(), ['', 'frage'], 'a question that is talked over is no question to the other person');
  assert.equal(changeRawStatements(state, { action: 'kind-raw', start: 4, kind: 'regel' }).status, 400);
  assert.equal(changeRawStatements(state, { action: 'kind-raw', start: 3, kind: 'frage' }).status, 409);
  assert.equal(changeRawStatements(state, { action: 'kind-raw', start: 0, kind: 'frage' }).status, 200);
  assert.deepEqual(kinds(), ['frage', 'frage']);
  const s = store();
  const accept = kind => acceptRawStatements(state, s, 'b1', 'a', [{ start: 4, end: 6, speaker: 'b', kind }]);
  state.id = 'input-b1';
  assert.equal(accept('').status, 409, 'what is accepted must be what was shown');
  assert.equal(accept('frage').status, 200);
  assert.equal(s.query('items').find(({ data }) => data.text === 'Kommst du?').data.role, 'frage');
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
  assert.equal(acceptRawStatements(state, s, 'b1', 'a', [{ start: 0, end: 2 }]).status, 200);
  assert.deepEqual(s.query('items').find(({ data }) => data.source).data.flags, ['wichtig']);
});
