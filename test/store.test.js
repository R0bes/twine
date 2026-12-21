'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'),
  fs = require('fs'),
  path = require('path');
const { Store, merge, validPath } = require('../server/store');

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'twine-')), 'db.json');

test('merge keeps untouched nested fields', () => {
  assert.deepStrictEqual(merge({ acc: { a: 1, b: 2 }, t: 'x' }, { acc: { b: 3 } }), { acc: { a: 1, b: 3 }, t: 'x' });
});

test('paths must be collection/document pairs', () => {
  assert.ok(validPath('items/abc-1'));
  assert.ok(validPath('meta/people'));
  assert.ok(!validPath('items'));
  assert.ok(!validPath('../etc/passwd'));
});

test('set, update, query, delete and persistence', () => {
  const f = tmp(),
    s = new Store(f);
  s.write('set', 'items/a', { bid: 'b1', ord: 2 });
  s.write('set', 'items/b', { bid: 'b1', ord: 1 });
  s.write('set', 'items/c', { bid: 'b2', ord: 0 });
  s.write('update', 'items/a', { acc: { a: 1 } });
  assert.deepStrictEqual(
    s.query('items', [['bid', 'b1']], ['ord', 'asc']).map(d => d.id),
    ['b', 'a']
  );
  assert.throws(() => s.write('update', 'items/zzz', { x: 1 }), { code: 'not_found' });
  s.write('delete', 'items/c');
  s.persist();
  const s2 = new Store(f);
  assert.strictEqual(s2.get('items/c'), null);
  assert.deepStrictEqual(s2.get('items/a'), { bid: 'b1', ord: 2, acc: { a: 1 } });
});

test('change events carry before and after', () => {
  const s = new Store(tmp()),
    seen = [];
  s.on('change', (p, b, a) => seen.push([p, !!b, !!a]));
  s.write('set', 'boards/x', { title: '' });
  s.write('delete', 'boards/x');
  assert.deepStrictEqual(seen, [
    ['boards/x', false, true],
    ['boards/x', true, false]
  ]);
});

test('highlights are packed per card in the file and come back unchanged', () => {
  const file = tmp(),
    store = new Store(file);
  const docs = {
    'items/c1': { type: 'card', bid: 'b', text: 'eins zwei' },
    'items/h1': { type: 'hl', bid: 'b', on: 'c1', by: 'a', s: 0, e: 4, c: 0, ts: 1, quote: 'eins' },
    'items/h2': { type: 'hl', bid: 'b', on: 'c1', by: 'b', s: 5, e: 9, c: 1, ts: 2, quote: 'anders', ai: true },
    'items/h3': { type: 'hl', bid: 'b', on: 'gone', by: 'a', s: 0, e: 1, c: 0, ts: 3, quote: 'x' }
  };
  for (const [p, d] of Object.entries(docs)) store.write('set', p, d);
  store.persist();
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual(Object.keys(raw.docs), ['items/c1', 'items/h3']);
  assert.deepStrictEqual(raw.marks.c1, [
    ['h1', 'a', 0, 4, 0, 1],
    ['h2', 'b', 5, 9, 1, 2, 'anders', true]
  ]);
  const again = new Store(file);
  for (const [p, d] of Object.entries(docs)) assert.deepStrictEqual(again.get(p), p === 'items/c1' ? { ...d, no: 1 } : d);
});
