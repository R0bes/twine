'use strict';
/* Rounds and the Buddy exchange, over HTTP. All data here is made up. */
const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { startServer } = require('./server');
const { parseMarks, writeMarks } = require('../server/buddy');

test('highlights in the text: nested ones survive, stray brackets stay text', () => {
  const marked = '⟨4:ich ⟨war⟩ da⟩ ⟨⟨1:so⟩⟩ a ⟩ b';
  const { text, marks } = parseMarks(marked);
  assert.strictEqual(text, 'ich war da so a ⟩ b');
  assert.deepStrictEqual(
    marks.map(m => [m.quote, m.c]),
    [
      ['ich war da', 4],
      ['war', 0],
      ['so', 1],
      ['so', 0]
    ]
  );
  // two marks on the very same words may swap places, which changes nothing
  const set = list => list.map(m => `${m.s}-${m.e}-${m.c}`).sort();
  const again = parseMarks(writeMarks(text, marks));
  assert.strictEqual(again.text, text);
  assert.deepStrictEqual(set(again.marks), set(marks));
});

const words = (...w) => w.map((word, i) => ({ word: ' ' + word, start: i, end: i + 0.5, probability: 0.9 }));

test('buddy exchange', async t => {
  const srv = await startServer();
  t.after(() => srv.stop());
  let cookie = '';
  const api = async (method, p, body) => {
    const r = await fetch(srv.url + '/api/' + p, { method, headers: { cookie }, body: body && JSON.stringify(body) });
    cookie = r.headers.get('set-cookie').split(';')[0];
    return { http: r.status, ...(await r.json()) };
  };
  const { id } = await api('POST', 'boards');
  const base = `boards/${id}/`;
  // writes like the browser does
  const write = (op, path, data) =>
    new Promise((res, rej) => {
      const ws = new WebSocket(srv.url.replace('http', 'ws') + '/ws?b=' + id, { headers: { cookie } });
      ws.on('message', raw => {
        const m = JSON.parse(raw);
        if (m.t === 'hello') ws.send(JSON.stringify({ t: 'write', id: 1, op, path, data }));
        if (m.t === 'ack') {
          ws.close();
          m.ok ? res() : rej(new Error(m.error));
        }
      });
    });
  const card = (by, text, ord, extra = {}) => ({
    type: 'card',
    bid: id,
    by,
    role: '',
    title: '',
    text,
    mode: 'flow',
    ord,
    v: 1,
    acc: {},
    ...extra
  });
  await write('set', 'meta/people', { a: { n: 'Ada', c: '#254bb2' } });
  await write('set', 'items/c1', card('a', 'eins', 1));
  await write('set', 'items/c2', card('b', 'zwei', 2, { acc: { b: 1 } }));
  await write('set', 'items/c3', card('a', 'drei', 3));
  await write('set', 'items/h3', { type: 'hl', bid: id, by: 'a', on: 'c3', s: 0, e: 4, quote: 'drei', c: 1 });
  const items = async () => Object.fromEntries((await api('GET', base + 'export')).items.map(x => [x.id, x]));
  let round, ex;
  const changes = items_ => ({
    format: 'twine-buddy-changes',
    version: 2,
    exchangeId: ex.exchangeId,
    boardId: id,
    ...items_,
    integratedRounds: [round.id]
  });
  const load = (c, apply = true) => api('POST', base + 'buddy/import', { changes: c, apply });

  await t.test('a transcript becomes a round, once', async () => {
    const r = await api('POST', base + 'rounds', {
      name: 'Test',
      language: 'de',
      duration: 9,
      words: words('hallo', 'du')
    });
    assert.strictEqual(r.http, 201);
    round = r.round;
    assert.strictEqual(round.words, 2);
    assert.strictEqual((await api('POST', base + 'rounds', { words: words('hallo', 'du') })).error, 'duplicate');
    assert.strictEqual((await api('POST', base + 'rounds', { words: [{ word: 'x' }] })).error, 'bad_file');
  });

  await t.test('the export is compact: short ids, highlights in the text, words of new rounds', async () => {
    ex = await api('GET', base + 'buddy/export');
    assert.strictEqual(ex.format, 'twine-buddy-exchange');
    assert.strictEqual(ex.people.a.n, 'Ada');
    assert.deepStrictEqual(ex.cards[1], { id: 'k2', by: 'b', text: 'zwei', ord: 2, ok: 'b' });
    assert.deepStrictEqual(ex.cards[2], { id: 'k3', by: 'a', text: '⟨1:drei⟩', ord: 3 });
    assert.deepStrictEqual(ex.rounds[0].words[0], ['hallo', 0, 0.5, 0.9]);
  });

  let answer;
  await t.test('preview writes nothing; edits made meanwhile and approved entries are protected', async () => {
    await write('update', 'items/c1', { text: 'von Hand' });
    answer = changes({
      add: {
        cards: [
          { id: 'n1', by: 'b', text: 'ganz ⟨neu⟩', ord: 4, acc: { a: 1, b: 1 } },
          { id: 'kaputt', by: 'niemand', ord: 5 }
        ],
        links: [
          { id: 'n2', by: 'b', src: 'n1', dst: 'k2', label: 'dazu' },
          { id: 'n3', by: 'b', src: 'n1', dst: 'nirgends' }
        ]
      },
      update: {
        cards: [
          { id: 'k1', text: 'von Buddy' },
          { id: 'k2', text: '⟨zwei⟩, korrigiert' }
        ]
      },
      delete: ['k3']
    });
    const p = await load(answer, false);
    assert.deepStrictEqual(p.summary, { add: 2, update: 1, delete: 1 });
    assert.strictEqual(p.outdated, 1);
    assert.deepStrictEqual(Object.fromEntries(p.skipped.map(s => [s.id, s.reason])), {
      k1: 'changed',
      n3: 'no_target',
      kaputt: 'invalid'
    });
    assert.strictEqual((await items()).c2.text, 'zwei');
  });

  await t.test('import changes the same board, never agrees for anyone, and is idempotent', async () => {
    assert.strictEqual((await load(answer)).http, 200);
    const now = await items();
    const n1 = `${ex.exchangeId}-n1`,
      marks = Object.values(now).filter(x => x.type === 'hl');
    assert.deepStrictEqual(marks.map(m => [m.on, m.quote, m.s]).sort(), [
      ['c2', 'zwei', 0],
      [n1, 'neu', 5]
    ]);
    assert.strictEqual(now[n1].text, 'ganz neu');
    assert.deepStrictEqual(now[`${ex.exchangeId}-n2`].dst, { id: 'c2' });
    assert.ok(!now.c3 && !now.h3);
    assert.strictEqual(now.c1.text, 'von Hand');
    assert.strictEqual(now.c2.text, 'zwei, korrigiert');
    assert.strictEqual(now.c2.v, 2);
    assert.deepStrictEqual(now.c2.acc, { b: 1 });
    assert.strictEqual(now.c2.hist[0].text, 'zwei');
    assert.deepStrictEqual(now[n1].acc, {});
    assert.strictEqual((await api('GET', base + 'buddy')).rounds[0].status, 'integrated');
    const again = await load(answer);
    assert.deepStrictEqual(again.summary, { add: 0, update: 0, delete: 0 });
  });

  await t.test('a round can be sent along again', async () => {
    assert.ok(!(await api('GET', base + 'buddy/export')).rounds[0].words);
    assert.strictEqual((await api('POST', base + 'rounds/' + round.id, { status: 'new' })).http, 200);
    assert.strictEqual((await api('GET', base + 'buddy/export')).rounds[0].words.length, 2);
  });

  await t.test('the start of a round can be set, and only as a date with a time', async () => {
    const at = startedAt => api('POST', base + 'rounds/' + round.id, { startedAt });
    assert.strictEqual((await at('gestern')).http, 400);
    assert.strictEqual((await at('2026-05-01T20:00')).http, 200);
    assert.strictEqual((await api('GET', base + 'buddy')).rounds[0].startedAt, '2026-05-01T20:00');
    assert.strictEqual((await at('')).http, 200);
  });

  await t.test('undo restores, but keeps what was edited after the import', async () => {
    const n1 = `${ex.exchangeId}-n1`;
    await write('update', 'items/' + n1, { text: 'nachgebessert' });
    const u = await api('POST', base + 'buddy/undo');
    assert.strictEqual(u.kept, 1);
    const now = await items();
    assert.strictEqual(now.c2.text, 'zwei');
    assert.strictEqual(now.c3.text, 'drei');
    assert.strictEqual(now.h3.quote, 'drei');
    assert.strictEqual(now[n1].text, 'nachgebessert');
    assert.ok(!now[`${ex.exchangeId}-n2`]);
    assert.strictEqual((await api('GET', base + 'buddy')).rounds[0].status, 'new');
    assert.strictEqual((await api('POST', base + 'buddy/undo')).error, 'nothing_to_undo');
  });

  await t.test('wrong files change nothing', async () => {
    const card = { id: 'n9', by: 'a', ord: 9 },
      add = { cards: [card] };
    assert.strictEqual((await load({ ...changes({ add }), boardId: 'anderes' })).error, 'other_board');
    assert.strictEqual((await load({ ...changes({ add }), exchangeId: '__proto__' })).error, 'unknown_exchange');
    assert.strictEqual((await load(changes({ add: { cards: [card, card] } }))).error, 'duplicate_ids');
    assert.strictEqual((await load(ex)).error, 'bad_file');
    assert.ok(!(await items())[`${ex.exchangeId}-n9`]);
  });

  await t.test('strangers get nothing, and the data goes with the board', async () => {
    const mine = cookie;
    cookie = '';
    assert.strictEqual((await api('GET', base + 'buddy/export')).http, 404);
    cookie = mine;
    await api('DELETE', 'boards/' + id);
    const left = require('fs').readdirSync(require('path').join(srv.data, 'boards', 'temp'));
    assert.deepStrictEqual(left, []);
  });
});
