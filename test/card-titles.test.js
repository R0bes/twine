'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTitleSuggester } = require('../server/card-titles');
const { rawStatements, changeRawStatements, acceptRawStatements } = require('../server/transcription-section');

// Cards of 20, 3 and 20 words; the short one needs no title.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-titles-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'b.transcription.json');
  const write = state => fs.writeFileSync(file, JSON.stringify(state));
  write({ id: 'input-b', mode: 'raw', recording: false, revision: 1, cuts: [20, 23],
    words: Array.from({ length: 43 }, (_, i) => [i, 'w' + i, i, i + 0.5, 1]) });
  return { file, write, read: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
}
function model(titles, before = () => {}) {
  const calls = [];
  return { calls, log: () => {}, fetchImpl: async (url, { body }) => {
    calls.push(JSON.parse(body));
    await before();
    return { ok: true, json: async () => ({ message: { content: JSON.stringify(titles) } }) };
  } };
}
const titles = state => rawStatements(state).map(s => s.title);

test('suggests titles once, only for longer cards', async t => {
  const f = fixture(t), m = model({ 1: ' Erste  Karte ', 2: 'x'.repeat(100) });
  const suggester = createTitleSuggester({ model: 'test', ...m });
  await suggester.run(f.file);
  await suggester.run(f.file);
  assert.equal(m.calls.length, 1);
  assert.deepEqual(titles(f.read()), ['Erste Karte', '', '']);
});

test('titles follow their words and never overwrite what people did', async t => {
  const f = fixture(t);
  const split = () => {
    const state = f.read();
    assert.equal(changeRawStatements(state, { action: 'split-raw', cut: 10, revision: state.revision }).status, 200);
    f.write(state);
  };
  await createTitleSuggester({ model: 'test', ...model({ 1: 'Alt', 2: 'Letzte' }, split) }).run(f.file);
  const state = f.read();
  assert.deepEqual(titles(state), ['', '', '', 'Letzte'], 'the divided card lost its title');
  assert.equal(changeRawStatements(state, { action: 'untitle-raw', start: 23 }).status, 200);
  assert.deepEqual(titles(state), ['', '', '', '']);
});

test('only a title that was shown reaches the card', () => {
  const docs = new Map();
  const store = { get: p => docs.get(p), query: () => [...docs].map(([id, data]) => ({ id, data })),
    batch: changes => { for (const [p, d] of changes) docs.set(p, d); } };
  const state = { id: 'input-b', mode: 'raw', recording: false, revision: 1, cuts: [1], titles: { '0-1': 'A', '1-2': 'B' },
    words: [[0, 'eins', 0, 1, 1], [1, 'zwei', 1, 2, 1]] };
  const ranges = [{ start: 0, end: 1, title: 'A' }, { start: 1, end: 2, title: '' }];
  assert.equal(acceptRawStatements(state, store, 'b', 'a', ranges).status, 200);
  const cards = [...docs.values()].filter(d => d.source);
  assert.deepEqual(cards.map(c => [c.text, c.title]), [['eins', 'A'], ['zwei', '']]);
});

test('a failing model is left alone for a while', async t => {
  const f = fixture(t);
  let calls = 0;
  const suggester = createTitleSuggester({ model: 'test', log: () => {}, fetchImpl: async () => { calls++; throw new Error('down'); } });
  await suggester.run(f.file);
  await suggester.run(f.file);
  assert.equal(calls, 1);
  assert.deepEqual(titles(f.read()), ['', '', '']);
});
