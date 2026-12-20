'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTitleSuggester } = require('../server/card-titles');
const { publishProposals, draftsOf } = require('../server/transcription-section');
const { Store } = require('../server/store');

// Cards of 20, 3 and 20 words; the short one needs no title.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-titles-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'b.transcription.json');
  const write = state => fs.writeFileSync(file, JSON.stringify(state));
  write({ id: 'input-b', mode: 'raw', recording: false, revision: 1, cuts: [20, 23],
    words: Array.from({ length: 43 }, (_, i) => [i, 'w' + i, i, i + 0.5, 1]) });
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const store = new Store(path.join(dir, 'board.json')), state = read();
  publishProposals(state, store, 'b');
  write(state);
  const cards = () => draftsOf(read(), store);
  return { file, store, withStore: run => run(store), cards, titles: () => cards().map(card => card.title) };
}
function model(titles, before = () => {}) {
  const calls = [];
  return { calls, log: () => {}, fetchImpl: async (url, { body }) => {
    calls.push(JSON.parse(body));
    await before();
    return { ok: true, json: async () => ({ message: { content: JSON.stringify(titles) } }) };
  } };
}
test('suggests titles once, only for longer cards', async t => {
  const f = fixture(t), m = model({ 1: ' Erste  Karte ', 2: 'x'.repeat(100) });
  const suggester = createTitleSuggester({ model: 'test', ...m });
  await suggester.run(f.file, f.withStore);
  await suggester.run(f.file, f.withStore);
  assert.equal(m.calls.length, 1);
  assert.deepEqual(f.titles(), ['Erste Karte', '', '']);
});

test('cards people worked on meanwhile are left alone', async t => {
  const f = fixture(t);
  const work = () => {
    const [{ id: edited, ...first }, , { id: accepted, ...last }] = f.cards();
    f.store.batch([['items/' + edited, { ...first, text: 'Korrigiert' }], ['items/' + accepted, { ...last, draft: false }]]);
  };
  await createTitleSuggester({ model: 'test', ...model({ 1: 'Alt', 2: 'Letzte' }, work) }).run(f.file, f.withStore);
  assert.deepEqual(f.store.query('items').filter(({ data }) => data.source).map(({ data }) => data.title), ['', '', '']);
});

test('a failing model is left alone for a while', async t => {
  const f = fixture(t);
  let calls = 0;
  const suggester = createTitleSuggester({ model: 'test', log: () => {}, fetchImpl: async () => { calls++; throw new Error('down'); } });
  await suggester.run(f.file, f.withStore);
  await suggester.run(f.file, f.withStore);
  assert.equal(calls, 1);
  assert.deepEqual(f.titles(), ['', '', '']);
});
