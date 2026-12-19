'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { cardTimes, tokens } = require('../server/times');

const said =
  'gestern wollte ich eigentlich früh anrufen aber dann kam etwas dazwischen ja verstehe ich und morgen klappt es bestimmt';
const round = { n: 1, startedAt: '2026-05-01T23:59', words: said.split(' ').map((w, i) => [w, i * 10, i * 10 + 1]) };
const card = (ord, text, when) => ({ type: 'card', ord, text, when });
const run = cards => Object.fromEntries(cardTimes([round], cards).map(([id, w]) => [id, `${w.d} ${w.tm}`]));

test('cards get the time at which their words were said, also when corrected', () => {
  assert.deepStrictEqual(tokens('Früh, anrufen!'), ['früh', 'anrufen']);
  assert.deepStrictEqual(
    run([
      ['c1', card(1, 'Gestern wollte ich eigentlich früh anrufen.')],
      ['c2', card(2, 'Aber dann kam was dazwischen, wirklich.')],
      ['c3', card(3, 'Ja, verstehe.')],
      ['c4', card(4, 'Und morgen klappt es bestimmt.')],
      ['own', card(5, 'Das hat jemand selbst dazugeschrieben.')]
    ]),
    // the round starts just before midnight
    { c1: '2026-05-01 23:59', c2: '2026-05-02 00:00', c3: '2026-05-02 00:00', c4: '2026-05-02 00:01' }
  );
});

test('a time set by hand stays; one from the recording follows its start', () => {
  const c = when => [['c', card(1, 'gestern wollte ich eigentlich früh anrufen', when)]],
    later = { ...round, startedAt: '2026-05-03T08:00' };
  assert.deepStrictEqual(cardTimes([round], c({ d: '2026-01-01', tm: '10:00' })), []);
  const [[, when]] = cardTimes([round], c());
  assert.strictEqual(cardTimes([later], c(when))[0][1].tm, '08:00');
  // edited by hand afterwards
  assert.deepStrictEqual(cardTimes([later], c({ ...when, tm: '12:00' })), []);
  // the start is taken away again
  assert.strictEqual(cardTimes([{ ...round, startedAt: undefined }], c(when))[0][1].tm, '');
});
