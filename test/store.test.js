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
