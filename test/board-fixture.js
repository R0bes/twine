'use strict';
/* A board on disk without a server, for tests of the server modules. Everything in it is made up. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../server/store');
const buddy = require('../server/buddy');

const ID = 'abc';
const card = (by, text, ord, extra) => ({ type: 'card', bid: ID, by, role: '', title: '', text, mode: 'flow', ord, v: 1, ...extra });
function board(t, docs = {}) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'twine-board-')), 'boards', 'keep');
  t.after(() => fs.rmSync(path.join(dir, '../..'), { recursive: true, force: true }));
  fs.mkdirSync(dir, { recursive: true });
  const store = new Store(path.join(dir, ID + '.json')), file = path.join(dir, ID + '.buddy.json');
  store.persistSoon = () => {};
  store.write('set', 'boards/' + ID, { title: 'Test' });
  store.write('set', 'meta/people', { a: { n: 'Ada', c: '#254bb2' }, b: { n: 'Bo', c: '#a7207b' } });
  for (const [id, d] of Object.entries(docs)) store.write('set', 'items/' + id, { bid: ID, ...d });
  const items = () => Object.fromEntries(store.query('items').map(x => [x.id, x.data]));
  const exportBoard = opts => buddy.exportBoard(file, store, ID, opts);
  const answer = (ex, rest) => ({ format: 'twine-buddy-changes', version: 3, exchangeId: ex.exchangeId, boardId: ID, ...rest });
  const load = (ex, rest, opts, apply = true) => buddy.importChanges(file, store, ID, answer(ex, rest), apply, opts);
  return { dir, file, store, items, exportBoard, answer, load, get: id => store.get('items/' + id) };
}
module.exports = { ID, board, card };
