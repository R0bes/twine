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
