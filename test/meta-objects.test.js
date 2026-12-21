'use strict';
/* One model for comments and analyses: conversion, permanent numbers, exchange version 3. All data here is made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../server/store');
const buddy = require('../server/buddy');

function board(t, docs) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-meta-'));
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  const dir = path.join(data, 'boards', 'keep');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'abc.json');
  if (docs) fs.writeFileSync(file, JSON.stringify({ version: 2, docs, marks: {} }));
  const open = () => {
    const s = new Store(file);
    s.persistSoon = () => {};
    return s;
  };
  return { data, file, open, store: open(), sidecar: path.join(dir, 'abc.buddy.json') };
}
const card = (by, text, ord, extra) => ({ type: 'card', bid: 'abc', by, role: '', title: '', text, mode: 'flow', ord, v: 1, ...extra });
const items = store => Object.fromEntries(store.query('items').map(x => [x.id, x.data]));

test('comments and first Buddy notes become meta objects without losing anything', t => {
  const old = {
    'items/c2': card('b', 'zwei', 2), 'items/c1': card('a', 'eins', 1), 'items/d': card('a', 'Vorschlag', 3, { draft: true }),
    'items/sec': card('a', '', 0, { role: 'abschnitt', transcription: true }),
    'items/x': { type: 'cmt', bid: 'abc', on: 'c1', by: 'b', text: 'Notiz', ts: 5, px: 700, py: 90 },
    'items/y': { type: 'cmt', bid: 'abc', on: 'x', by: 'a', text: 'Antwort', ts: 6 },
    'items/z': { type: 'meta', bid: 'abc', origin: 'buddy', text: 'Beobachtung', cardIds: ['c1', 'c2'], ts: 7 },
    'items/r': { type: 'ref', bid: 'abc', by: 'a', src: { id: 'c1' }, dst: { id: 'x' }, label: 'siehe' }
  };
  const b = board(t, old), now = items(b.store);
  assert.deepEqual(now.x, { bid: 'abc', by: 'b', text: 'Notiz', ts: 5, px: 700, py: 90, type: 'meta', origin: 'human', kind: 'kommentar', refs: ['c1'], no: 1 });
  assert.deepEqual([now.y.refs, now.y.no, now.z.refs, now.z.kind, now.z.no], [['x'], 2, ['c1', 'c2'], 'beobachtung', 3]);
  assert.equal(now.sec.no, undefined, 'the hidden section of a recording has no number');
  delete now.sec;
  assert.deepEqual([now.c1.no, now.c2.no, now.d.no, now.r.no], [1, 2, undefined, 1], 'numbered in reading order, proposals later');
  assert.deepEqual(now.r.dst, { id: 'x' }, 'references keep their target');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(b.data, 'pre-meta', 'abc.json.v2'))).docs, old, 'the original stays');
  b.store.persist();
  const { sec, ...second } = items(b.open());
  assert.deepEqual(second, now, 'the second start changes nothing');
  // a browser that still runs the old page
  b.store.write('set', 'items/late', { type: 'cmt', bid: 'abc', on: 'c2', by: 'a', text: 'spät', ts: 9 });
  assert.deepEqual([b.store.get('items/late').type, b.store.get('items/late').refs], ['meta', ['c2']]);
});

test('numbers are permanent: never changed, never given out twice, given to a proposal once it is accepted', t => {
  const b = board(t), { store } = b;
  store.write('set', 'items/a', card('a', 'eins', 1));
  store.write('set', 'items/b', card('a', 'zwei', 2, { draft: true }));
  assert.equal(store.get('items/b').no, undefined);
  store.write('update', 'items/b', { draft: null });
  store.write('update', 'items/b', { no: 99, ord: 0 });
  assert.equal(store.get('items/b').no, 2);
  store.write('set', 'items/a', card('a', 'ohne Nummer', 1));
  assert.equal(store.get('items/a').no, 1);
  const gone = store.get('items/b');
  store.write('delete', 'items/b');
  store.persist();
  const again = b.open();
  again.write('set', 'items/c', card('a', 'drei', 3));
  assert.equal(again.get('items/c').no, 3, 'K2 is not reused, even after a restart');
  again.write('set', 'items/b', gone);
  assert.equal(again.get('items/b').no, 2, 'undo brings the number back');
  again.write('set', 'items/copy', { ...gone });
  assert.equal(again.get('items/copy').no, 4);
});

test('exchange 3: notes with kind, tags, priority and analysis; single decisions; repeated analyses', t => {
  const b = board(t), { store, sidecar } = b;
  store.write('set', 'boards/abc', { title: 'Test' });
  store.write('set', 'items/a', card('a', 'eins', 1));
  store.write('set', 'items/b', card('b', 'zwei', 2));
  store.write('set', 'items/h', { type: 'meta', bid: 'abc', origin: 'human', kind: 'kommentar', by: 'a', text: 'von mir', refs: ['a'], ts: 1 });
  const load = (ex, rest, opts, apply = true) => buddy.importChanges(sidecar, store, 'abc',
    { format: 'twine-buddy-changes', version: 3, exchangeId: ex.exchangeId, boardId: 'abc', ...rest }, apply, opts);
  const ex = buddy.exportBoard(sidecar, store, 'abc');
  assert.deepEqual(ex.notes, [{ id: 'M1', from: 'a', kind: 'kommentar', text: 'von mir', refs: ['K1'] }]);
  const answer = {
    analysis: { title: 'Missverständnisse' },
    add: {
      cards: [{ id: 'n1', by: 'b', text: 'neu', ord: 3 }],
      links: [{ id: 'n2', by: 'a', src: 'K1', dst: 'n1' }],
      notes: [
        { id: 'n3', kind: 'hypothese', text: 'Vielleicht …', refs: ['n1', 'k2'], tags: ['Emotionen'], priority: 'hoch' },
        { id: 'n4', kind: 'vorschlag', text: 'Nachfragen' },
        { id: 'n5', kind: 'erfunden', text: 'x' },
        { id: 'n6', kind: 'beobachtung', text: 'x', refs: ['K77'] }
      ]
    },
    update: { cards: [{ id: 'K2', text: 'zwei, korrigiert' }], notes: [{ id: 'M1', text: 'anders' }] },
    buddyState: { memo: 1 }
  };
  const p = load(ex, answer, {}, false);
  assert.deepEqual(p.skipped.map(s => [s.id, s.reason]).sort(), [['M1', 'human'], ['n5', 'invalid'], ['n6', 'no_target']]);
  assert.deepEqual(p.summary, { add: 4, update: 1, delete: 0 });
  const entry = Object.fromEntries(p.entries.map(e => [e.id, e]));
  assert.deepEqual(entry.K2.changes, [{ field: 'text', before: 'zwei', after: 'zwei, korrigiert' }]);
  assert.deepEqual(entry.n3.needs, [entry.n1.key]);
  assert.equal(Object.keys(items(store)).length, 3, 'a preview writes nothing');

  // the correction first, then the note: it brings the card it points to, but not the link or the other note
  assert.deepEqual(load(ex, answer, { only: [entry.K2.key] }).summary, { add: 0, update: 1, delete: 0 });
  const one = load(ex, answer, { only: [entry.n3.key] });
  assert.deepEqual(one.summary, { add: 2, update: 0, delete: 0 });
  const note = store.get('items/' + entry.n3.key), group = store.get('items/' + note.group);
  assert.deepEqual([note.kind, note.prio, note.tags, note.refs, note.no], ['hypothese', 'hoch', ['Emotionen'], [entry.n1.key, 'b'], 2]);
  assert.deepEqual([group.title, group.no], ['Missverständnisse', 1]);
  assert.equal(store.get('items/' + entry.n2.key), null);
  assert.equal(buddy.exportBoard(sidecar, store, 'abc').buddy.state.memo, undefined, 'the state waits for the end');
  load(ex, answer, { only: [], finish: true });
  assert.equal(buddy.exportBoard(sidecar, store, 'abc').buddy.state.memo, 1);
  // the second result joins the same analysis
  load(ex, answer, { only: [entry.n4.key] });
  assert.equal(store.get('items/' + entry.n4.key).group, note.group);

  const second = buddy.exportBoard(sidecar, store, 'abc');
  assert.deepEqual(second.analyses, [{ id: 'A1', title: 'Missverständnisse' }]);
  assert.deepEqual(second.notes.find(n => n.id === 'M2'),
    { id: 'M2', from: 'buddy', kind: 'hypothese', text: 'Vielleicht …', refs: ['K3', 'K2'], tags: ['Emotionen'], priority: 'hoch', analysis: 'A1' });
  const next = load(second, {
    add: { notes: [{ id: 'n1', kind: 'hypothese', text: 'Vielleicht …', refs: ['K2', 'K3'] }, { id: 'n2', kind: 'erkenntnis', text: 'Neu', refs: ['M1'] }] },
    update: { notes: [{ id: 'M2', text: 'Genauer', priority: '' }] }, analysis: { id: 'A1' }, delete: ['K3']
  });
  assert.deepEqual(next.summary, { add: 1, update: 1, delete: 1 }, 'nothing twice; the note loses the deleted card');
  const all = items(store), changed = Object.values(all).find(x => x.no === 2 && x.type === 'meta');
  assert.deepEqual([changed.text, changed.prio, changed.refs], ['Genauer', '', ['b']]);
  assert.equal(Object.values(all).filter(x => x.type === 'group').length, 1);
  assert.equal(buddy.historyStep(sidecar, store, next.historyId, 'undo').kept, 0);
  assert.equal(items(store)[entry.n1.key].text, 'neu');

  // corrected by hand after the export: an analysis of the old words is left out
  const third = buddy.exportBoard(sidecar, store, 'abc');
  store.write('update', 'items/a', { text: 'von Hand' });
  store.write('update', 'items/' + entry.n4.key, { text: 'von Hand', px: 5 });
  const late = load(third, { add: { notes: [{ id: 'n1', text: 'alt', refs: ['K1'] }] }, update: { notes: [{ id: 'M3', text: 'überschreiben' }] }, delete: ['K1', 'M1'] });
  assert.deepEqual(late.skipped.map(s => [s.id, s.reason]).sort(), [['K1', 'changed'], ['M1', 'human'], ['M3', 'changed'], ['n1', 'stale']]);
  // moving a note is no change of content
  store.write('update', 'items/' + entry.n3.key, { px: 1, py: 2 });
  assert.equal(load(third, { update: { notes: [{ id: 'M2', text: 'Noch genauer' }] } }).summary.update, 1);
  assert.equal(store.get('items/' + entry.n3.key).px, 1);
});
