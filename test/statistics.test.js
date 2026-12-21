'use strict';
/* Words and speech time. All data here is made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { board, card } = require('./board-fixture');
const { statistics, words } = require('../server/statistics');
const { mergeCards } = require('../server/buddy');

const at = (i, s, e) => [i, 'w', s, e, 1];
const from = (wordStart, wordEnd) => ({ source: { recordingId: 'r', wordStart, wordEnd } });

test('words, shares, overlaps, pauses, hidden cards and joined cards', t => {
  assert.equal(words("Geht's dir gut? – Ja, 3 mal!"), 6);
  const b = board(t, {
    s: card('a', '', 0, { role: 'abschnitt', title: 'Anfang', endOrd: 2 }),
    c1: card('a', 'eins zwei', 1, from(0, 1)), c2: card('a', 'drei', 2, from(2, 2)),
    c3: card('b', 'vier', 3, from(3, 3)), c4: card('b', 'eine Störung', 4, { ...from(4, 4), hidden: 'technical' })
  });
  // a: 0–1, 1.5–2 (pause of 0.5 s counts), 5–6; b: 5.5–7 (0.5 s together with a)
  const state = { id: 'r', words: [at(0, 0, 1), at(1, 1.5, 2), at(2, 5, 6), at(3, 5.5, 7), at(4, 8, 20)], inputs: [{ wordStart: 0, speakers: 'assumed' }] };
  const side = b.file.replace('.buddy.', '.transcription.');
  fs.writeFileSync(side, JSON.stringify(state));
  const r = statistics(b.file, b.store, { sections: true });
  assert.deepEqual([r.words, r.contributions, r.scope], [4, 3, { cards: 3, leftOut: 1 }]);
  assert.deepEqual([r.people.a.wordShare, r.people.a.wordsPerContribution, r.people.a.speechSeconds, r.people.b.speechSeconds, r.people.a.speechShare], [75, 1.5, 3, 1.5, 66.7]);
  assert.deepEqual([r.speechTime, r.notes.length], [{ seconds: 4.5, overlap: 0.5 }, 2]);
  assert.deepEqual(r.sections.map(s => [s.id, s.words]), [['K1', 3]]);
  mergeCards(b.file, b.store, ['c1', 'c2']);
  const joined = statistics(b.file, b.store);
  assert.deepEqual([joined.people.a.speechSeconds, joined.people.a.contributions, joined.words], [3, 1, 4]);
  // a card written by hand has words but no time: beyond a fifth of the words there is no speech time at all
  b.store.write('set', 'items/c9', { ...card('b', 'mit der Hand geschrieben', 9), bid: 'abc' });
  const partly = statistics(b.file, b.store);
  assert.equal(partly.speechTime, null);
  assert.equal(partly.people.a.speechShare, undefined);
  assert.match(partly.notes[0], /Keine Redezeit/);
  fs.rmSync(side);
  assert.equal(statistics(b.file, b.store).speechTime, null);
});

test('only part of the exchange when somebody has asked for it', t => {
  const b = board(t, { c1: card('a', 'eins', 1) });
  assert.equal(b.exportBoard().statistics, undefined);
  const { changeSettings } = require('../server/buddy');
  changeSettings(b.file, { level: 5, analysis: { strength: 1, on: ['statistics'] } });
  assert.equal(b.exportBoard().statistics.words, 1);
});
