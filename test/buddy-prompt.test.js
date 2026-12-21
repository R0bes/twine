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
  assert.match(prompt, /^# Twine Buddy/);
  assert.match(prompt, /interaktiven Twine-Buddy-Interface\.$/);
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
  // one source, and it names what the importer accepts
  const { KINDS, PRIOS } = require('../server/meta-objects');
  for (const word of [...KINDS, ...PRIOS.filter(Boolean), 'exchangeId', 'boardId', 'analysis', 'integratedRounds', 'buddyState', 'settings'])
    assert.ok(prompt.includes(`"${word}"`), word);
  for (const word of ['wichtig', 'schluessel', 'merken', 'klaeren', 'lastCard']) assert.ok(prompt.includes(word), word);
  const { STATUSES, HIDDEN, SECTIONS } = require('../server/meta-objects'), { ACTIONS } = require('../server/buddy-refs');
  for (const word of [...STATUSES, ...HIDDEN, ...SECTIONS, 'visibility', 'merge', 'actions', 'topics', 'unsure']) assert.ok(prompt.includes(`"${word}"`), word);
  for (const word of [...ACTIONS, 'statistics', 'omitted', 'scope', 'task', 'leaveOut']) assert.ok(prompt.includes('`' + word), word);
  // every tool it speaks of exists, and what it says about the answer is what the answer is called
  const { TOOLS } = require('../server/mcp'), tools = new Set(TOOLS.map(x => x.name));
  for (const [name] of prompt.matchAll(/\b(?:get|submit|apply|preview|execute|update|undo)_[a-z_]+/g)) assert.ok(tools.has(name), name);
  // all blocks of JSON can be read
  for (const [, json] of prompt.matchAll(/```json\n([\s\S]*?)```/g)) assert.doesNotThrow(() => JSON.parse(json));
  // the reply shown in the prompt is valid and is accepted as it stands
  const example = JSON.parse(prompt.match(/```json\n([\s\S]*?)```/)[1]);
  assert.doesNotMatch(prompt, /\{\{/, 'all placeholders are filled in');
  assert.equal(example.version, 3);
  const res = buddy.importChanges(file, store, 'board', { ...example, boardId: 'board', exchangeId: second.exchangeId }, false);
  assert.equal(res.status, 200);
  assert.deepEqual(res.skipped, []);
  assert.doesNotMatch(prompt, /<!--/);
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

test('insight-only import materializes deduplicated metadata and empty state preserves it', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-buddy-insights-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.buddy.json');
  const docs = new Map([
    ['items/first', { type: 'card', bid: 'board', by: 'a', text: 'Question', ord: 1, mode: 'flow', v: 1 }],
    ['items/second', { type: 'card', bid: 'board', by: 'b', text: 'Answer', ord: 2, mode: 'flow', v: 1 }]
  ]);
  const store = {
    query: () => [...docs].map(([p, data]) => ({ id: p.slice(6), data })),
    get: p => docs.get(p),
    batch: changes => { for (const [p, d] of changes) d ? docs.set(p, d) : docs.delete(p); }
  };
  const submit = (ex, buddyState, apply = true) => buddy.importChanges(file, store, 'board', {
    format: 'twine-buddy-changes', version: 2, boardId: 'board', exchangeId: ex.exchangeId, buddyState
  }, apply);
  const ex = buddy.exportBoard(file, store, 'board');
  const state = { context: 'Keep me', insights: [{ text: 'A tentative connection', cardIds: ['k2', 'k1'] }] };
  const preview = submit(ex, state, false);
  assert.equal(preview.insights, 1);
  assert.equal(docs.size, 2, 'preview does not mutate the board');
  const applied = submit(ex, state);
  assert.equal(applied.summary.add, 1);
  const [metaPath, meta] = [...docs].find(([, v]) => v.type === 'meta');
  assert.deepEqual(meta.refs, ['first', 'second']);
  assert.equal(meta.kind, 'beobachtung');
  assert.equal(docs.get('items/' + meta.group).type, 'group');
  assert.equal(meta.origin, 'buddy');
  assert.equal(meta.by, undefined);
  assert.equal(meta.ord, undefined);
  assert.equal(submit(ex, state).summary.add, 0, 'same insight is idempotent');
  const fresh = buddy.exportBoard(file, store, 'board');
  assert.equal(fresh.cards.length, 2, 'a meta note is not a spoken contribution');
  assert.deepEqual(fresh.notes[0].refs, ['K1', 'K2']);
  assert.equal(fresh.notes[0].analysis, fresh.analyses[0].id);
  assert.equal(submit(fresh, {}).historyId, undefined, 'empty state is a no-op');
  assert.equal(buddy.exportBoard(file, store, 'board').buddy.state.context, 'Keep me');
  assert.equal(buddy.exportBoard(file, store, 'board').notes.length, 1);
  assert.equal(submit(fresh, { insights: [{ text: 'Bad reference', cardIds: ['k999'] }] }).skipped[0].reason, 'no_target');
  assert.equal(buddy.historyStep(file, store, applied.historyId, 'undo').restored, 2, 'the note and its group');
  assert.equal(docs.has(metaPath), false);
  assert.equal(buddy.exportBoard(file, store, 'board').notes.length, 0);
  assert.equal(buddy.historyStep(file, store, applied.historyId, 'redo').restored, 2);
  assert.equal(docs.has(metaPath), true);
  docs.get('items/first').text = 'Changed by human';
  assert.equal(submit(fresh, { insights: [{ text: 'Stale analysis', cardIds: ['k1'] }] }).skipped[0].reason, 'no_target');
});

test('legacy accepted insight state survives an empty reply and migrates to metadata on apply', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-buddy-legacy-insight-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.buddy.json');
  fs.writeFileSync(file, JSON.stringify({ state: { insights: [{ text: 'Previous observation', cardIds: ['k1'] }], memo: 'Preserved' } }));
  const docs = new Map([['items/actual', { type: 'card', by: 'a', text: 'Content', ord: 1 }]]);
  const store = { query: () => [...docs].map(([p, data]) => ({ id: p.slice(6), data })), get: p => docs.get(p),
    batch: changes => { for (const [p, d] of changes) d ? docs.set(p, d) : docs.delete(p); } };
  const ex = buddy.exportBoard(file, store, 'board');
  const res = buddy.importChanges(file, store, 'board', { format: 'twine-buddy-changes', version: 2,
    boardId: 'board', exchangeId: ex.exchangeId, buddyState: {} }, true);
  assert.equal(res.insights, 1);
  const note = [...docs.values()].find(c => c.type === 'meta');
  assert.equal(note.text, 'Previous observation');
  assert.deepEqual(note.refs, [], 'old aliases are not guessed against a newer exchange');
  assert.equal(buddy.exportBoard(file, store, 'board').buddy.state.memo, 'Preserved');
});

test('Buddy cannot change source-derived date, time or conversation order', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-buddy-fixed-time-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.buddy.json');
  const docs = new Map([['items/c', { type: 'card', by: 'a', text: 'Original', ord: 1, ts: 1000, mode: 'flow',
    source: { recordingId: 'r', wordStart: 0, wordEnd: 1 }, when: {d: '', tm: ''} }]]);
  const store = { query: () => [...docs].map(([p, data]) => ({ id: p.slice(6), data })), get: p => docs.get(p),
    batch: changes => { for (const [p, d] of changes) d ? docs.set(p, d) : docs.delete(p); } };
  const ex = buddy.exportBoard(file, store, 'board');
  const res = buddy.importChanges(file, store, 'board', { format: 'twine-buddy-changes', version: 2,
    boardId: 'board', exchangeId: ex.exchangeId, update: { cards: [{ id: 'k1', text: 'Corrected', ord: 90, ts: 9000, when: {d: '2026-01-01', tm: '10:00'} }] } }, true);
  assert.equal(res.summary.update, 1);
  assert.equal(docs.get('items/c').text, 'Corrected');
  assert.equal(docs.get('items/c').ord, 1);
  assert.equal(docs.get('items/c').ts, 1000);
  assert.deepEqual(docs.get('items/c').when, {d: '', tm: ''});
});

test('settings are defined once, fill the prompt, travel with the export and come back with the answer', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'twine-buddy-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'board.buddy.json');
  const store = { query: () => [], get: () => ({}) };
  const { OPTIONS, DEFAULTS } = require('../server/buddy-settings');
  const { settings, options, instructions } = buddy.status(file);
  assert.deepEqual(settings, DEFAULTS);
  assert.equal(options, OPTIONS);
  for (const f of OPTIONS.areas.flatMap(a => a.functions)) assert.ok(instructions.includes(`${f.name} – ${f.hint}`) && instructions.includes(`\`${f.id}\``), f.id);
  assert.match(instructions, /- KI-Level: 4\n- Bearbeitung: gering, ausgewählt: Textkorrektur, Klassifizierung\n/);

  const set = buddy.changeSettings(file, { level: 5, analysis: { strength: 2, on: ['solutions', 'invented', 'dynamics'] }, scope: 'nowhere', text: ' Achte auf {{ids}} und $& ' });
  assert.equal(set.settings.rev, 1);
  assert.deepEqual(set.settings.analysis, { strength: 2, on: ['dynamics', 'solutions'] }, 'known functions in their own order');
  assert.equal(set.settings.scope, 'section', 'an unknown value changes nothing');
  assert.deepEqual(set.settings.editing, DEFAULTS.editing);
  assert.equal(buddy.changeSettings(file, { level: 5 }).changed, false, 'the same value is no change');
  const ex = buddy.exportBoard(file, store, 'board');
  assert.deepEqual(ex.settings, set.settings);
  assert.ok(ex.instructions.includes(JSON.stringify(set.settings)));
  assert.match(ex.instructions, /Individueller Auftrag: "Achte auf \{\{ids\}\} und \$&"/);

  // the chat changed something: accepted once, and never over a later change in Twine
  const answer = { ...ex.settings, level: 3, output: 'board' };
  assert.deepEqual([buddy.changeSettings(file, answer, answer.rev).changed, buddy.status(file).settings.level, buddy.status(file).settings.rev], [true, 3, 2]);
  buddy.changeSettings(file, { level: 1 });
  assert.equal(buddy.changeSettings(file, answer, answer.rev).changed, false);
  assert.equal(buddy.status(file).settings.level, 1);
  buddy.changeSettings(file, {}, 3);
  assert.equal(buddy.status(file).settings.output, 'board', 'an answer without values leaves everything as it is');
});
