'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const buddy = require('../server/buddy');

test('reusable prompt does not allocate an exchange and every board copy has a current exchange ID', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-buddy-prompt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.buddy.json');
  const prompt = buddy.status(file).instructions;
  assert.match(prompt, /Arbeitsstufen/);
  assert.match(prompt, /Gesprächsanalyse/);
  assert.equal(fs.existsSync(file), false);
  const store = {
    query: () => [
      { id: 'accepted', data: { type: 'card', by: 'a', text: 'Hi', ord: 1 } },
      { id: 'draft', data: { type: 'card', by: 'b', text: 'Draft', draft: true, ord: 2 } }
    ],
    get: () => ({})
  };
  const first = buddy.exportBoard(file, store, 'board');
  const second = buddy.exportBoard(file, store, 'board');
  assert.equal(first.instructions, prompt);
  assert.notEqual(first.exchangeId, second.exchangeId);
  assert.equal(first.cards.length, 1);
  assert.equal(first.cards[0].text, 'Hi');
});

test('specific Buddy imports can be undone and redone without overwriting later edits', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-buddy-history-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.buddy.json');
  const docs = new Map([['items/a', { type: 'card', bid: 'board', by: 'a', text: 'Original', ord: 1, mode: 'flow', v: 1 }]]);
  const store = {
    query: () => [...docs].map(([p, data]) => ({ id: p.slice(6), data })),
    get: p => docs.get(p),
    batch: changes => { for (const [p, d] of changes) d ? docs.set(p, d) : docs.delete(p); }
  };
  const submit = text => {
    const ex = buddy.exportBoard(file, store, 'board');
    return buddy.importChanges(file, store, 'board', { format: 'twine-buddy-changes', version: 2,
      boardId: 'board', exchangeId: ex.exchangeId, update: { cards: [{ id: ex.cards[0].id, text }] },
      buddyState: { text } }, true);
  };
  const first = submit('First'), second = submit('Second');
  assert.ok(first.historyId && second.historyId);
  assert.equal(docs.get('items/a').text, 'Second');
  assert.equal(buddy.historyStep(file, store, second.historyId, 'undo').restored, 1);
  assert.equal(docs.get('items/a').text, 'First');
  assert.equal(buddy.historyStep(file, store, first.historyId, 'undo').restored, 1);
  assert.equal(docs.get('items/a').text, 'Original');
  assert.equal(buddy.historyStep(file, store, first.historyId, 'redo').restored, 1);
  assert.equal(docs.get('items/a').text, 'First');
  docs.get('items/a').text = 'Human edit';
  assert.equal(buddy.historyStep(file, store, second.historyId, 'redo').kept, 1);
  assert.equal(docs.get('items/a').text, 'Human edit');
});
