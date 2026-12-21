'use strict';
/* Hiding, joining, sections, partial exports, agenda, actions and open answers. All data here is made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { board, card, ID } = require('./board-fixture');
const buddy = require('../server/buddy');
const answers = require('../server/buddy-answers');
const { planMerge } = require('../server/merge');
const reasons = r => Object.fromEntries(r.skipped.map(s => [s.id, s.reason]));

// K1 section, K2–K5 in it, K6 K7 outside
const talk = () => ({
  s: card('a', '', 1, { role: 'abschnitt', title: 'Anfang', endOrd: 5 }),
  c2: card('a', 'ich wollte sagen', 2), c3: card('a', 'dass es gut war', 3), c4: card('b', 'ja', 4), c5: card('b', 'Test, eins zwei', 5),
  c6: card('a', 'sechs', 6), c7: card('b', 'sieben', 7),
  h: { type: 'hl', on: 'c3', by: 'a', s: 8, e: 11, quote: 'gut', c: 1, ts: 1 },
  r: { type: 'ref', by: 'b', src: { id: 'c3' }, dst: { id: 'c4' }, kind: 'ans', label: '', v: 1, ts: 1 },
  m: { type: 'meta', origin: 'human', by: 'b', kind: 'kommentar', text: 'Notiz', refs: ['c3', 'c2'], ts: 1 }
});

test('hidden cards stay on the board, keep everything, and stay out of the exchange unless asked for', t => {
  const b = board(t, talk());
  b.store.write('update', 'items/c5', { hidden: 'technical' });
  const ex = b.exportBoard();
  assert.deepEqual(ex.cards.map(c => c.id), ['K1', 'K2', 'K3', 'K4', 'K6', 'K7']);
  assert.deepEqual(ex.omitted, [{ cards: 'K5', count: 1, reason: 'hidden', hidden: 'technical' }]);
  assert.ok(!JSON.stringify(ex).includes('eins zwei'));
  assert.equal(b.exportBoard({ hidden: true }).cards.find(c => c.id === 'K5').hidden, 'technical');
  // what was not sent can be shown or hidden, but neither changed nor interpreted
  const r = b.load(ex, { update: { cards: [{ id: 'K5', text: 'x' }] }, delete: ['K5'].slice(1), add: { notes: [{ id: 'n1', text: 'x', refs: ['K5'] }] }, visibility: [{ refs: ['K5'], hidden: false }] });
  assert.deepEqual(reasons(r), { K5: 'not_exported', n1: 'not_exported' });
  assert.equal(b.get('c5').hidden, undefined);
  assert.equal(r.summary.visibility, 1);
});

test('hiding: ranges and whole sections as one decision, undo, and nobody is overruled', t => {
  const b = board(t, talk()), before = b.items(), ex = b.exportBoard();
  const rest = { visibility: [{ refs: ['K6-K7'], hidden: 'technical' }, { refs: ['K1'], hidden: 'off_topic', note: 'nur geraten' }, { refs: ['K2'], hidden: 'quatsch' }] };
  const p = b.load(ex, rest, {}, false);
  assert.deepEqual(p.entries.map(e => [e.key, e.action, e.id, e.count, e.unsure]), [['visibility-1', 'hide', 'K6-K7', 2, false], ['visibility-2', 'hide', 'K1-K5', 5, true]]);
  assert.deepEqual(reasons(p), { 'visibility-3': 'invalid' });
  const sure = b.load(ex, rest, { only: ['visibility-1'] });
  assert.deepEqual([b.get('c6').hidden, b.get('c2').hidden, sure.summary.visibility], ['technical', undefined, 2]);
  // hiding does not get in the way of an analysis or a correction of the same card
  const both = b.load(ex, { update: { cards: [{ id: 'K6', text: 'Sechs' }] }, add: { notes: [{ id: 'n1', text: 'x', refs: ['K7'] }] } });
  assert.deepEqual([both.skipped, b.get('c6').text, b.get('c6').hidden], [[], 'Sechs', 'technical']);
  assert.equal(b.load(ex, rest, { only: ['visibility-2'] }).summary.visibility, 5);
  // somebody shows one of them again: Buddy does not hide it a second time with the old exchange
  const second = b.exportBoard();
  b.store.write('set', 'items/c4', { ...b.get('c4'), hidden: undefined });
  assert.deepEqual(reasons(b.load(second, { visibility: [{ refs: ['K4'], hidden: 'technical' }] })), { K4: 'changed' });
  const step = buddy.historyStep(b.file, b.store, sure.historyId, 'undo');
  assert.deepEqual([step.kept, b.get('c7').hidden], [1, undefined], 'K6 was corrected since, K7 is back');
  assert.equal(Object.keys(b.items()).length, Object.keys(before).length + 2);
});

test('joining keeps words, order, marks, references, notes, audio and numbers, and goes back as a whole', t => {
  const docs = talk();
  docs.c2.source = { recordingId: 'r', wordStart: 0, wordEnd: 2 };
  docs.c3.source = { recordingId: 'r', wordStart: 5, wordEnd: 8 };
  const b = board(t, docs), before = b.items(), ex = b.exportBoard();
  const r = b.load(ex, { update: { cards: [{ id: 'K3', text: 'dass es ⟨1:gut⟩ war.' }] }, merge: [['K2', 'K3']] }, { only: ['merge-1'] });
  assert.deepEqual([r.summary.merge, r.summary.update, r.skipped], [1, 1, []], 'the correction comes along');
  const c = b.get('c2');
  assert.equal(c.text, 'ich wollte sagen dass es gut war.');
  assert.deepEqual([c.source.wordStart, c.source.wordEnd, c.source.more], [0, 2, [{ recordingId: 'r', wordStart: 5, wordEnd: 8 }]]);
  assert.equal(c.text.slice(b.get('h').s, b.get('h').e), 'gut');
  assert.deepEqual([b.get('h').on, b.get('r').src.id, b.get('m').refs, b.get('c3')], ['c2', 'c2', ['c2'], null]);
  assert.deepEqual([c.merged[0].id, c.merged[0].no, c.no], ['c3', 3, 2]);
  // the old number still leads to the words, and is never given out again
  const late = b.load(ex, { add: { notes: [{ id: 'n1', text: 'spät', refs: ['K3'] }] }, update: { cards: [{ id: 'K3', text: 'weg' }] } });
  assert.deepEqual(reasons(late), { K3: 'merged' });
  assert.deepEqual(Object.values(b.items()).find(x => x.text === 'spät').refs, ['c2']);
  assert.deepEqual(b.exportBoard().cards.find(x => x.id === 'K2').includes, ['K3']);
  b.store.write('set', 'items/neu', card('a', 'neu', 9));
  assert.equal(b.get('neu').no, 8);
  // a note was added on the joined card since: that is no reason to refuse, a mark in its text is
  b.store.write('set', 'items/h2', { type: 'hl', bid: ID, on: 'c2', by: 'a', s: 20, e: 25, quote: 'x', c: 0, ts: 2 });
  assert.equal(buddy.historyStep(b.file, b.store, r.historyId, 'undo').restored, 0);
  assert.ok(!b.get('c3'), 'all or nothing');
  const again = board(t, docs), m = buddy.mergeCards(again.file, again.store, ['c3', 'c2']);
  assert.equal(m.id, 'c2');
  assert.equal(again.get('c2').text, 'ich wollte sagen dass es gut war');
  assert.equal(buddy.historyStep(again.file, again.store, m.historyId, 'undo').kept, 0);
  assert.deepEqual(again.items(), before);
  assert.equal(buddy.historyStep(again.file, again.store, m.historyId, 'redo').kept, 0);
  assert.equal(again.get('c3'), null);
});

test('joining is refused wherever something would be lost', t => {
  const b = board(t, { ...talk(), l: { type: 'ref', by: 'a', src: { id: 'c2' }, dst: { id: 'c3' }, kind: '', label: 'meint', v: 1, ts: 1 } });
  const why = (...ids) => planMerge(new Map(Object.entries(b.items())), ids).problem;
  assert.deepEqual([why('c2', 'c3'), why('c3', 'c4'), why('c2', 'c4'), why('s', 'c2'), why('c2'), why('c5', 'c7')],
    ['linked_together', 'other_speaker', 'not_neighbours', 'not_joinable', 'invalid', 'not_neighbours']);
  b.store.write('delete', 'items/l');
  b.store.write('update', 'items/c3', { hidden: 'technical' });
  assert.equal(why('c2', 'c3'), 'other_visibility');
  b.store.write('update', 'items/c7', { by: 'a' });
  b.store.write('update', 'items/c6', { ord: 5.5, text: 'a'.repeat(15000) });
  b.store.write('update', 'items/c7', { text: 'a'.repeat(15000) });
  assert.equal(why('c6', 'c7'), 'too_long');
  b.store.write('update', 'items/c5', { by: 'a' });
  assert.equal(why('c5', 'c6'), 'other_section');
  const ex = b.exportBoard();
  assert.deepEqual(reasons(b.load(ex, { merge: [['K5', 'K6'], 'K99'] })), { 'K5, K6': 'other_section', K99: 'no_target' });
});

test('sections have a kind; a selection takes only what it needs and says what it left out', t => {
  const b = board(t, talk()), ex0 = b.exportBoard();
  b.load(ex0, { update: { cards: [{ id: 'K1', section: 'meta_conversation' }] }, add: { notes: [{ id: 'n1', text: 'zu sechs', refs: ['K6'] }] } });
  assert.equal(b.get('s').sect, 'meta_conversation');
  const ex = b.exportBoard();
  assert.deepEqual([ex.cards.map(c => c.id), ex.omitted[0]], [['K6', 'K7'], { cards: 'K1-K5', count: 5, reason: 'section' }]);
  const sel = b.exportBoard({ refs: ['K4'], context: 1, task: 'perspectives' });
  assert.deepEqual(sel.cards.map(c => [c.id, !!c.context]), [['K4', false]], 'the rest of the section is left out by its kind');
  b.store.write('update', 'items/s', { sect: '' });
  const near = b.exportBoard({ refs: ['K6'], context: 1, task: 'perspectives' });
  assert.deepEqual(near.cards.map(c => [c.id, !!c.context]), [['K5', true], ['K6', false], ['K7', true]]);
  assert.deepEqual([near.scope.refs, near.task.id, near.omitted[0]], [['K6'], 'perspectives', { cards: 'K1-K4', count: 4, reason: 'outside' }]);
  assert.deepEqual(near.notes.map(n => n.text), ['zu sechs']);
  assert.ok(!JSON.stringify(near).includes('wollte'));
  assert.deepEqual(b.exportBoard({ refs: ['K3'], context: 0 }).cards.map(c => c.id), ['K3', 'K4'], 'a question brings its answer');
  assert.equal(b.exportBoard({ refs: ['K77'] }).error, 'no_target');
  assert.equal(b.exportBoard({ origin: 'https://twine.example' }).board.link, `https://twine.example/?b=${ID}&c={ref}`);
});

test('the agenda: Buddy adds topics, changes only the status of what people wrote', t => {
  const b = board(t, { ...talk(), t: { type: 'topic', origin: 'human', by: 'a', title: 'Urlaub', note: '', refs: ['c6'], ord: 1, ts: 1 } });
  const ex = b.exportBoard();
  assert.deepEqual(ex.topics, [{ id: 'T1', from: 'a', title: 'Urlaub', refs: ['K6'], status: 'open' }]);
  const r = b.load(ex, { add: { topics: [{ id: 'n1', title: 'Haushalt', refs: ['K2', 'M1'] }, { id: 'n2', title: 'Urlaub' }] },
    update: { topics: [{ id: 'T1', status: 'discussed' }], notes: [{ id: 'M1', status: 'discussing' }] } });
  assert.deepEqual([r.summary, r.unchanged, r.numbers.n1], [{ add: 1, update: 2, delete: 0 }, 1, 'T2']);
  assert.deepEqual([b.get('t').status, b.get('m').status], ['discussed', 'discussing']);
  const ex2 = b.exportBoard();
  b.store.write('update', 'items/m', { status: 'archived' });
  assert.deepEqual(reasons(b.load(ex2, { update: { topics: [{ id: 'T1', title: 'Reise' }], notes: [{ id: 'M1', status: 'open' }] } })), { T1: 'human', M1: 'changed' });
  // deleting a card takes it out of the topic as well
  assert.equal(b.load(ex2, { delete: ['K6'] }).skipped[0].reason, 'commented');
});

test('actions are checked, resolved to what exists, and never stored', t => {
  const b = board(t, talk()), ex = b.exportBoard();
  const actions = [{ do: 'focus', refs: ['K2-K4', 'm1'] }, { do: 'compare', refs: ['K2'] }, { do: 'eval', refs: ['K1'] }, { do: 'open', refs: ['K99'] }, { do: 'clear' }, { do: 'highlight', refs: ['https://x.example'] }];
  const p = answers.submit(b.file, b.store, ID, b.answer(ex, { actions }));
  assert.deepEqual(p.actions, [{ do: 'focus', ids: ['c2', 'c3', 'c4', 'm'] }, { do: 'clear', ids: [] }]);
  assert.deepEqual(p.rejectedActions.map(a => a.reason), ['no_target', 'unknown_action', 'no_target', 'no_target']);
  assert.equal(p.proposal.closed, 'empty');
  assert.ok(!fs.readFileSync(b.file, 'utf8').includes('focus'));
});

test('open answers: decided one by one, repeated without doubling, closed at the end', t => {
  const b = board(t, talk()), ex = b.exportBoard();
  const changes = b.answer(ex, { analysis: { title: 'Runde' }, add: { notes: [{ id: 'n1', text: 'eins', refs: ['K6'] }, { id: 'n2', text: 'zwei', refs: ['K7', 'n1'] }, { id: 'n3', text: 'drei' }] },
    update: { cards: [{ id: 'K6', text: 'Sechs' }] }, buddyState: { lastCard: 7 }, actions: [{ do: 'focus', refs: ['K6'] }] });
  const one = answers.submit(b.file, b.store, ID, changes, { from: 'mcp', name: 'Chat' });
  assert.equal(one.proposal.preview.entries.length, 4);
  assert.equal(answers.submit(b.file, b.store, ID, structuredClone(changes), { from: 'mcp' }).repeated, true);
  const pid = one.proposal.id, key = n => one.proposal.preview.entries.find(e => e.id === n).key;
  const step = answers.decide(b.file, b.store, ID, pid, { reject: [key('n1')] });
  assert.deepEqual([step.proposal.rejected.sort(), step.proposal.preview.entries.length], [['n1', 'n2'], 2]);
  assert.equal(b.get('c6').text, 'sechs');
  const end = answers.decide(b.file, b.store, ID, pid, { accept: 'all' });
  assert.deepEqual([end.proposal.closed, end.proposal.numbers, end.summary], ['done', { analysis: 'A1', n3: 'M2' }, { add: 1, update: 1, delete: 0 }]);
  assert.equal(buddy.load(b.file).state.lastCard, 7);
  assert.ok(!JSON.stringify(buddy.load(b.file).answers).includes('zwei'), 'the content of a closed answer is gone');
  assert.equal(answers.submit(b.file, b.store, ID, changes, { from: 'mcp' }).proposal.closed, 'done');
  assert.equal(answers.list(b.file, b.store, ID).proposals.length, 0);
  assert.equal(answers.steps(b.file).steps[0].from, 'Chat');
  // taken back and pasted again: a new decision
  for (const s of answers.steps(b.file).steps) buddy.historyStep(b.file, b.store, s.id, 'undo');
  assert.equal(answers.submit(b.file, b.store, ID, changes).proposal.preview.entries.length, 4);
});

test('ranges and lists in the refs of notes and topics, and what is missing is named', t => {
  const docs = Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => ['c' + n, card(n % 2 ? 'a' : 'b', 'Satz ' + n, n)]));
  docs.c3.hidden = 'technical';
  docs.c5.role = 'abschnitt';
  const b = board(t, docs), ex = b.exportBoard(), no = Object.fromEntries(Object.entries(b.items()).map(([id, it]) => [id, 'K' + it.no]));
  const note = (id, refs) => ({ id, text: 'Notiz ' + id, refs });
  const out = b.load(ex, { add: { notes: [
    note('n1', [`${no.c1}-${no.c6}`]), note('n2', [`${no.c4}–${no.c2}`.toLowerCase(), no.c6]), note('n3', [`${no.c1}, ${no.c4}`]),
    note('n4', [`${no.c1}-K99`]), note('n5', [no.c3]), note('n6', ['K99']) ], topics: [{ id: 't1', title: 'Thema', refs: [`${no.c1}-${no.c2}`] }] } });
  const refs = id => Object.entries(b.items()).find(([k]) => k.endsWith('-' + id))?.[1].refs;
  assert.deepEqual(refs('n1'), ['c1', 'c2', 'c4', 'c6'], 'neither the hidden card nor the heading');
  assert.deepEqual([refs('n2'), refs('n3'), refs('t1')], [['c2', 'c4', 'c6'], ['c1', 'c4'], ['c1', 'c2']]);
  assert.deepEqual(out.skipped.map(s => [s.id, s.reason, s.refs]), [['n4', 'no_target', [`${no.c1}-K99`]], ['n5', 'not_exported', undefined], ['n6', 'no_target', ['K99']]]);
  // the numbers of cards that were joined lead to the card they are in now, also at the end of a range
  const joined = board(t, { c1: card('a', 'eins', 1), c2: card('a', 'zwei', 2), c3: card('b', 'drei', 3) }), before = joined.exportBoard();
  buddy.mergeCards(joined.file, joined.store, ['c1', 'c2']);
  const now = joined.exportBoard();
  joined.load(now, { add: { notes: [note('n1', [`${before.cards[1].id}-${before.cards[2].id}`])] } });
  assert.deepEqual(Object.values(joined.items()).find(x => x.type === 'meta').refs, ['c1', 'c3']);
});

test('how much a relation counts is kept, given back, and never needed', t => {
  const b = board(t, { c1: card('a', 'eins', 1), c2: card('b', 'zwei', 2), r9: { type: 'ref', by: 'a', src: { id: 'c1' }, dst: { id: 'c2' }, kind: '' } }), ex = b.exportBoard();
  const out = b.load(ex, { add: { links: [{ id: 'n1', src: 'K1', dst: 'K2', weight: 3, line: 'dashed' }, { id: 'n2', src: 'K2', dst: 'K1', weight: 4 }, { id: 'n4', src: 'R1', dst: 'K2' }],
    notes: [{ id: 'n3', text: 'über die Beziehung', refs: ['R1', 'K2'], weights: { R1: 3, K2: 1 } }] } });
  assert.deepEqual(reasons(out), { n2: 'invalid' });
  const now = b.exportBoard(), link = now.links.find(l => l.weight);
  assert.deepEqual([link.weight, link.line, now.links.find(l => l.id === 'R1').weight, now.notes[0].refs, now.notes[0].weights], [3, 'dashed', undefined, ['R1', 'K2'], { R1: 3, K2: 1 }]);
  assert.ok(now.links.some(l => l.src === 'R1'), 'a relation can point to a relation');
});
