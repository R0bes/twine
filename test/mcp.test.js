'use strict';
/* The direct Buddy connection with the official MCP client, over HTTP, against a real server. All data is made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const WebSocket = require('ws');
const { startServer } = require('./server');

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function setup(t, env) {
  const srv = await startServer(env);
  t.after(() => srv.stop());
  let cookie = '';
  const api = async (method, p, body, as) => {
    const r = await fetch(srv.url + '/api/' + p, { method, headers: { cookie: as ?? cookie }, body: body && JSON.stringify(body) });
    if (as === undefined) cookie = r.headers.get('set-cookie').split(';')[0];
    return { http: r.status, ...(await r.json()) };
  };
  const { id } = await api('POST', 'boards');
  // a browser that has the board open
  const heard = [];
  const ws = new WebSocket(srv.url.replace('http', 'ws') + '/ws?b=' + id, { headers: { cookie } });
  const acks = new Map();
  ws.on('message', raw => { const m = JSON.parse(raw); heard.push(m); if (m.t === 'ack') acks.get(m.id)?.(m); });
  await new Promise(r => ws.once('open', r));
  t.after(() => ws.close());
  let n = 0;
  const write = (op, path, data) => new Promise((res, rej) => { acks.set(++n, m => (m.ok ? res() : rej(new Error(m.error)))); ws.send(JSON.stringify({ t: 'write', id: n, op, path, data })); });
  ws.send(JSON.stringify({ t: 'sub', id: 's', kind: 'query', col: 'items' }));
  const card = (by, text, ord, x) => ({ type: 'card', bid: id, by, role: '', title: '', text, mode: 'flow', ord, v: 1, ...x });
  const items = async () => Object.fromEntries((await api('GET', `boards/${id}/export`)).items.map(x => [x.id, x]));
  const link = body => api('POST', `boards/${id}/buddy/link`, body);
  return { srv, id, api, ws, heard, write, card, items, link, cookie: () => cookie };
}
const raw = (srv, token, body, headers = {}) => fetch(srv.url + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: JSON.stringify(body) });
const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

test('off until somebody turns it on; read, propose, direct; revoked at once', async t => {
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
  const { srv, id, api, heard, write, card, items, link, ws } = await setup(t);
  await write('set', 'items/c1', card('a', 'eins', 1));
  await write('set', 'items/c2', card('b', 'geheime Störung', 2, { hidden: 'technical' }));
  await write('set', 'items/c3', card('a', 'drei', 3));
  assert.equal((await raw(srv, '', list)).status, 404, 'nothing is there');
  assert.equal((await fetch(srv.url + '/.well-known/oauth-protected-resource')).status, 404);
  assert.equal((await link({ action: 'token', name: 'x' })).error, 'link_off');
  await link({ action: 'set', on: true, mode: 'direct' });
  const read = (await link({ action: 'token', name: 'Lesen' })).token, made = await link({ action: 'token', name: 'Chat', write: true }), full = made.token;
  assert.ok(!JSON.stringify(await api('GET', `boards/${id}/buddy/link`)).includes('hash'));
  assert.ok(!JSON.stringify([await api('GET', `boards/${id}/export`), await api('GET', `boards/${id}/buddy/export`)]).includes('grant'));

  assert.equal((await raw(srv, '', list)).status, 401);
  assert.match((await raw(srv, 'twb_' + 'x'.repeat(43), list)).headers.get('www-authenticate'), /resource_metadata=.*invalid_token/);
  assert.equal((await raw(srv, full, list, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(srv.url + '/mcp', { headers: { authorization: 'Bearer ' + full } })).status, 405);

  const connect = async (token, mode) => {
    const c = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } });
    await c.connect(new StreamableHTTPClientTransport(new URL(srv.url + '/mcp'), { requestInit: { headers: { authorization: 'Bearer ' + token } } }));
    return { c, call: async (name, args = {}) => { const r = await c.callTool({ name, arguments: args }); return { ...r.structuredContent, isError: !!r.isError }; } };
  };
  const old = await connect(read, 'legacy'), now = await connect(full, 'auto');
  assert.equal(now.c.getNegotiatedProtocolVersion?.() ?? '2026-07-28', '2026-07-28');
  assert.ok(!(await old.c.listTools()).tools.some(x => x.name === 'submit_changes'), 'a reader sees no tools for writing');
  assert.equal((await now.c.listTools()).tools.length, 17);
  assert.deepEqual((await old.call('get_board_info')).boards.map(b => [b.id, b.mode, b.counts.cards, b.counts.hidden]), [[id, 'read', 3, 1]]);
  const seen = await old.call('get_board_exchange');
  assert.deepEqual([seen.cards.map(c => c.id), seen.omitted[0].cards, seen.instructions], [['K1', 'K3'], 'K2', undefined]);
  assert.match((await old.call('get_buddy_settings', { guide: true })).guide, /twine-buddy-changes/);

  // --- propose
  await link({ action: 'set', mode: 'propose' });
  const ex = await now.call('get_board_exchange');
  const changes = { format: 'twine-buddy-changes', version: 3, exchangeId: ex.exchangeId, boardId: id, add: { notes: [{ id: 'n1', text: 'Notiz', refs: ['K1'] }] }, update: { cards: [{ id: 'K3', text: 'DREI' }] }, actions: [{ do: 'focus', refs: ['K1'] }] };
  assert.equal((await old.call('submit_changes', { changes })).error, 'not_allowed');
  assert.equal((await now.call('apply_changes', { changes })).error, 'not_allowed');
  assert.equal((await now.call('preview_changes', { changes })).entries.length, 2);
  heard.length = 0;
  const sent = await now.call('submit_changes', { changes });
  assert.deepEqual([sent.pending.length, sent.applied, sent.state, sent.shown.shownTo, sent.shown.following, sent.shown.clients[0].state], [2, [], 'open', 1, 0, 'unknown']);
  await sleep(50);
  assert.ok(heard.some(m => m.t === 'buddy' && m.proposals) && heard.some(m => m.t === 'buddy' && m.actions?.[0].ids[0] === 'c1'), 'open browsers hear of it');
  assert.equal((await now.call('submit_changes', { changes })).repeated, true);
  assert.equal((await items()).c3.text, 'drei');
  const open = (await api('GET', `boards/${id}/buddy/proposals`)).proposals;
  assert.equal(open.length, 1);
  const note = open[0].preview.entries.find(e => e.id === 'n1').key, fix = open[0].preview.entries.find(e => e.id === 'K3').key;
  await api('POST', `boards/${id}/buddy/decide`, { id: open[0].id, accept: [note], reject: [fix] });
  const state = (await now.call('get_pending_changes', { proposal: sent.proposal })).proposals[0];
  assert.deepEqual([state.state, state.applied, state.declined, state.numbers.n1], ['closed', ['n1'], ['K3'], 'M1']);

  // --- direct
  await link({ action: 'set', mode: 'direct' });
  const ex2 = await now.call('get_board_exchange');
  await write('update', 'items/c1', { text: 'von Hand' });
  heard.length = 0;
  const direct = { ...changes, exchangeId: ex2.exchangeId, add: { notes: [{ id: 'n1', text: 'zweite', refs: ['K3'] }] }, update: { cards: [{ id: 'K1', text: 'überschrieben' }, { id: 'K3', text: 'Drei.' }] }, visibility: [{ refs: ['K3'], hidden: 'off_topic' }], actions: undefined };
  const done = await now.call('apply_changes', { changes: direct });
  assert.deepEqual([done.applied, done.conflicts.map(c => [c.id, c.reason]), done.numbers.n1], [['n1'], [['K1', 'changed']], 'M2']);
  assert.deepEqual(done.pending, [{ id: 'K3', type: 'card', action: 'update', needsPerson: true }, { id: 'K3', type: 'visibility', action: 'hide', needsPerson: true }], 'what somebody said is only changed by people');
  assert.equal((await items()).c3.text, 'drei');
  await sleep(50);
  assert.ok(heard.some(m => m.t === 'snap' && m.changed?.some(c => c.data.text === 'zweite')), 'without reloading');
  const count = Object.keys(await items()).length;
  assert.equal((await now.call('apply_changes', { changes: direct })).repeated, true);
  assert.deepEqual([Object.keys(await items()).length, (await items()).c1.text], [count, 'von Hand']);
  assert.equal((await now.call('undo_changes', { historyId: done.historyId })).kept, 0);
  assert.equal(Object.values(await items()).some(x => x.text === 'zweite'), false);
  assert.equal((await now.call('apply_changes', { changes: { ...direct, exchangeId: 'x-0' } })).error, 'unknown_exchange');

  // --- the rest
  ws.send(JSON.stringify({ t: 'presence', data: { followBuddy: true } }));
  ws.on('message', m => { m = JSON.parse(m); if (m.act) ws.send(JSON.stringify({ t: 'shown', act: m.act, state: 'shown' })); });
  await sleep(50);
  const before = JSON.stringify(await items());
  const pointed = await now.call('execute_actions', { actions: [{ do: 'focus', refs: ['K1-K3', 'M9'] }] });
  assert.match(pointed.clients[0].id, /^[a-f0-9]+$/);
  delete pointed.clients[0].id;
  assert.deepEqual(pointed, { accepted: 1, rejected: [{ do: 'focus', reason: 'no_target', refs: ['M9'] }], shownTo: 1, following: 1, clients: [{ follows: true, state: 'shown' }], isError: false });
  assert.equal(JSON.stringify(await items()), before);
  assert.equal((await now.call('execute_actions', { actions: [{ do: 'run', refs: ['K1'] }] })).error, 'invalid_arguments');
  assert.deepEqual((await now.call('get_objects', { refs: ['K2'], exchangeId: ex2.exchangeId })).cards[0].text, 'geheime Störung', 'asked for by its number');
  assert.equal((await now.call('get_board_statistics')).words, 3);
  const { settings } = await now.call('get_buddy_settings');
  assert.deepEqual((await now.call('update_buddy_settings', { settings: { level: 5, mode: 'direct' }, rev: settings.rev })).settings.mode, undefined);
  assert.equal((await now.call('update_buddy_settings', { settings: { level: 1 }, rev: settings.rev })).changed, false, 'an old rev changes nothing');

  await link({ action: 'revoke', grant: made.grants.find(g => g.name === 'Chat').id });
  await assert.rejects(now.call('get_board_info'));
  await link({ action: 'set', on: false });
  assert.equal((await raw(srv, read, list)).status, 404);
});

test('a long board comes in parts of one exchange', async t => {
  const { srv, id, write, card, link } = await setup(t);
  for (let i = 1; i <= 250; i++) await write('set', 'items/c' + i, card('a', 'Karte ' + i, i));
  await link({ action: 'set', on: true });
  const { token } = await link({ action: 'token', name: 'x' });
  const call = async args => (await (await raw(srv, token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_board_exchange', arguments: args } })).json()).result.structuredContent;
  const got = [];
  let r = await call({}), first = r.exchangeId;
  for (const cursor of [first + ':0', first + ':-120', first + ':1', first + ':360', first + ':120:extra', first + ':NaN'])
    assert.equal((await call({ cursor })).error, 'unknown_cursor');
  for (;;) { got.push(...r.cards); assert.equal(r.exchangeId, first); if (!r.nextCursor) break; r = await call({ cursor: r.nextCursor }); }
  assert.deepEqual([got.length, new Set(got.map(c => c.id)).size], [250, 250]);
  assert.equal((await call({ refs: ['K100'], context: 1 })).cards.length, 3);
  assert.deepEqual((await call({ refs: ['K100 bis K103 K110 – K111'], context: 0 })).cards.map(c => c.id), ['K100', 'K101', 'K102', 'K103', 'K110', 'K111']);
  // New numbers can appear anywhere in reading order, e.g. after a late transcription or an insertion.
  await write('set', 'items/c251', card('b', 'Late addition at the beginning', 0));
  const overview = async after => (await (await raw(srv, token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_board_overview', arguments: { after } } })).json()).result.structuredContent.since;
  const recent = [];
  let page = await overview('K150');
  for (;;) { recent.push(...page.cards.map(c => c.id)); if (!page.nextAfter) break; page = await overview(page.nextAfter); }
  assert.deepEqual(recent, Array.from({ length: 101 }, (_, i) => 'K' + (151 + i)));
});

test('signing in: registration, consent, PKCE, refresh, pairing code, revocation', async t => {
  const { srv, id, link, cookie } = await setup(t);
  await link({ action: 'set', on: true, mode: 'direct' });
  const get = p => fetch(srv.url + p).then(r => r.json());
  assert.deepEqual((await get('/.well-known/oauth-protected-resource/mcp')).authorization_servers, [srv.url]);
  const meta = await get('/.well-known/oauth-authorization-server');
  const redirect = 'https://chat.example/callback';
  const register = uris => fetch(meta.registration_endpoint, { method: 'POST', body: JSON.stringify({ client_name: '<b>Chat</b>', redirect_uris: uris }) });
  assert.equal((await register(['http://chat.example/x'])).status, 400);
  const client = await (await register([redirect, 'http://127.0.0.1/callback'])).json();
  const verifier = crypto.randomBytes(32).toString('base64url');
  const query = { client_id: client.client_id, redirect_uri: redirect, response_type: 'code', state: 's 1', scope: 'twine:read twine:write', resource: srv.url + '/mcp',
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' };
  const form = (o, headers = {}) => fetch(srv.url + '/oauth/authorize', { method: 'POST', redirect: 'manual', headers: { origin: srv.url, ...headers }, body: new URLSearchParams({ ...query, ...o }) });
  const page = await fetch(srv.url + '/oauth/authorize?' + new URLSearchParams(query), { headers: { cookie: cookie() } });
  const html = await page.text();
  assert.ok(html.includes(id) && !html.includes('<b>Chat</b>') && page.headers.get('x-frame-options') === 'DENY');
  assert.equal((await fetch(srv.url + '/oauth/authorize?' + new URLSearchParams({ ...query, redirect_uri: 'https://evil.example/' }), { redirect: 'manual' })).status, 400);
  assert.equal((await fetch(srv.url + '/oauth/authorize?' + new URLSearchParams({ ...query, client_id: client.client_id + 'x' }))).status, 400);
  assert.equal((await form({ answer: 'yes', board: id }, { cookie: cookie(), origin: 'https://evil.example' })).status, 403);
  assert.equal((await form({ answer: 'yes', board: id })).status, 403, 'not without access to the board');
  assert.match((await form({ answer: 'no' })).headers.get('location'), /error=access_denied/);

  const token = o => fetch(meta.token_endpoint, { method: 'POST', body: new URLSearchParams({ client_id: client.client_id, ...o }) }).then(async r => ({ http: r.status, ...(await r.json()) }));
  const codeOf = async (o, headers) => { const u = new URL((await form({ answer: 'yes', ...o }, headers)).headers.get('location')); assert.equal(u.searchParams.get('iss'), srv.url); assert.equal(u.searchParams.get('state'), 's 1'); return u.searchParams.get('code'); };
  const grab = code => token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
  const code = await codeOf({ board: id, write: '1' }, { cookie: cookie() });
  assert.equal((await token({ grant_type: 'authorization_code', code, code_verifier: 'x'.repeat(43), redirect_uri: redirect })).error, 'invalid_grant');
  assert.equal((await grab(code)).error, 'invalid_grant', 'a code works once');
  const one = await grab(await codeOf({ board: id, write: '1' }, { cookie: cookie() }));
  assert.equal(one.scope, 'twine:read twine:write');
  assert.equal((await raw(srv, one.access_token, list)).status, 200);
  const two = await token({ grant_type: 'refresh_token', refresh_token: one.refresh_token });
  assert.equal((await raw(srv, one.access_token, list)).status, 401);
  assert.equal((await raw(srv, two.access_token, list)).status, 200);
  assert.equal((await token({ grant_type: 'refresh_token', refresh_token: 'twr_' + 'x'.repeat(43) })).error, 'invalid_grant');

  // a browser without any access, as behind a tunnel
  const { code: pair } = await link({ action: 'code' });
  const read = await grab(await codeOf({ code: pair.toLowerCase() }));
  assert.equal(read.scope, 'twine:read');
  const tools = (await (await raw(srv, read.access_token, list)).json()).result.tools.map(x => x.name);
  assert.ok(tools.includes('get_board_exchange') && !tools.includes('submit_changes'));
  assert.equal((await form({ answer: 'yes', code: pair })).status, 403, 'the code is used up');
  await fetch(meta.revocation_endpoint, { method: 'POST', body: new URLSearchParams({ token: read.refresh_token }) });
  assert.equal((await raw(srv, read.access_token, list)).status, 401);
});

test('a link needs no speaker, and what is refused says which field is wrong', async t => {
  const { srv, write, card, link, api, id } = await setup(t);
  await write('set', 'items/c1', card('b', 'Kommst du?', 1));
  await write('set', 'items/c2', card('a', 'Ja', 2));
  await link({ action: 'set', on: true });
  const { token } = await link({ action: 'token', write: true });
  const call = async (name, args) => JSON.parse((await (await raw(srv, token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json()).result.content[0].text);
  const ex = await call('get_board_exchange', {});
  const add = { links: [{ id: 'n1', by: 'buddy', src: 'K1', dst: 'K2', kind: 'ans', label: '' }, { id: 'n2', src: 'K2', dst: 'K1' }, { id: 'n3', src: 'K1', dst: 'K2', kind: 'antwort' }],
    notes: [{ id: 'n4', kind: 'hypothese', text: 'x', refs: ['K1'], priority: 'sehr' }], cards: [{ id: 'n5', by: 'buddy', text: 'y', ord: 3 }] };
  const changes = { format: 'twine-buddy-changes', version: 3, exchangeId: ex.exchangeId, boardId: ex.board.id, add, update: { cards: [{ id: 'K1', role: 'frage', title: 'Treffen' }] } };
  const sent = await call('submit_changes', { changes });
  assert.deepEqual(sent.rejected.map(r => [r.id, r.field]).sort(), [['n3', 'kind'], ['n4', 'priority'], ['n5', 'by']]);
  // the browser gets what the board would look like, without anything being written
  const [{ preview }] = (await api('GET', `boards/${id}/buddy/proposals`)).proposals;
  const drawn = Object.fromEntries(preview.draw.map(d => [d.id.replace(/^x-\w+-/, ''), d]));
  assert.deepEqual([drawn.n1.item.by, drawn.n2.item.by, drawn.c1.set, drawn.c1.keys], ['b', 'a', { role: 'frage', title: 'Treffen' }, ['c1']]);
  assert.deepEqual((await api('GET', `boards/${id}/export`)).items.map(x => [x.id, x.role]), [['c1', ''], ['c2', '']]);
});

test('a scene is checked as a whole; context and search read only what is needed', async t => {
  const { srv, id, api, heard, write, card, items, link, ws } = await setup(t);
  await write('set', 'items/c1', card('a', 'Du 🌱 kommst immer zu spät, immer.', 1));
  await write('set', 'items/c2', card('b', 'Ich war im Garten.', 2));
  await write('set', 'items/c3', card('a', 'Der Garten ist schön', 3, { role: 'frage', flags: ['wichtig'] }));
  await write('set', 'items/c4', card('b', 'Garten, ausgeblendet', 4, { hidden: 'technical' }));
  await write('set', 'items/d1', card('b', 'noch nicht angenommen', 5, { draft: true }));
  await write('set', 'items/r1', { type: 'ref', bid: id, by: 'a', src: { id: 'c1' }, dst: { id: 'c2' }, kind: '', label: '' });
  await link({ action: 'set', on: true, mode: 'read' });
  const { token } = await link({ action: 'token', name: 'x' });
  const call = async (name, args = {}) => { const r = (await (await raw(srv, token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json()).result; return { ...r.structuredContent, isError: !!r.isError }; };
  const refused = async station => { const r = await call('present_scene', { stations: [station] }); assert.equal(r.error, 'invalid_scene'); return r.problems.map(p => [p.field, p.reason]); };
  const before = JSON.stringify(await items());
  heard.length = 0;
  assert.deepEqual(await refused({ refs: ['K1'], marks: [{ ref: 'K1', quote: 'immer' }] }), [['marks', 'quote_ambiguous']]);
  assert.deepEqual(await refused({ refs: ['K1'], marks: [{ ref: 'K1', quote: 'nie' }, { ref: 'R1', quote: 'x' }] }), [['marks', 'quote_not_found'], ['marks', 'not_a_card']]);
  assert.deepEqual(await refused({ refs: ['K99'], notes: [{ text: 'x', refs: ['n7'] }] }), [['refs', 'no_target'], ['notes', 'no_target']]);
  assert.deepEqual(await refused({ notes: [{ id: 'K1', text: 'x', refs: ['K1'] }] }), [['K1', 'bad_id']]);
  assert.equal((await call('present_scene', { stations: [] })).error, 'invalid_arguments');
  assert.equal(heard.filter(m => m.scene).length, 0, 'nothing half finished reaches a browser');

  ws.send(JSON.stringify({ t: 'presence', data: { followBuddy: true, sel: 'c3', picked: [] } }));
  ws.on('message', m => { m = JSON.parse(m); if (m.act) ws.send(JSON.stringify({ t: 'shown', act: m.act, state: 'shown' })); });
  const shown = await call('present_scene', { title: 'Anders gesagt', stations: [{ refs: ['R1'], marks: [{ id: 'm1', ref: 'K1', quote: 'immer', nth: 2, color: 3 }],
    notes: [{ id: 'n1', kind: 'vorschlag', text: 'Zuletzt kamst du später.', refs: ['m1'] }], links: [{ src: 'n1', dst: 'K3', weight: 3, line: 'dashed' }] }] });
  assert.deepEqual([shown.stations[0].shown.sort(), shown.clients.map(c => c.state)], [['K1', 'K2', 'K3', 'R1'], ['shown']], 'the ends of a relation come along');
  const [{ scene }] = heard.filter(m => m.scene), [m] = scene.stations[0].marks;
  assert.deepEqual([(await items()).c1.text.slice(m.s, m.e), m.s, scene.stations[0].notes[0].refs, scene.stations[0].links[0].src], ['immer', 28, [m.id], scene.stations[0].notes[0].id]);
  assert.equal(JSON.stringify(await items()), before, 'showing changes nothing');

  const context = await call('get_board_context');
  assert.deepEqual([context.windows.map(w => [w.follows, w.selected]), context.openDrafts, context.recording], [[[true, ['K3']]], 1, false]);
  ws.send(JSON.stringify({ t: 'presence', data: { followBuddy: false, sel: 'c3' } }));
  await sleep(50);
  assert.equal((await call('get_board_context')).windows[0].selected, undefined, 'a window that does not follow keeps its selection to itself');
  const find = async args => { const r = await call('search_cards', args); return [r.total, r.cards.map(c => c.id)]; };
  assert.deepEqual([await find({ text: 'GARTEN' }), await find({ text: 'garten', by: 'b' }), await find({ text: 'garten schön' }), await find({ role: 'frage', flag: 'wichtig' })], [[2, ['K2', 'K3']], [1, ['K2']], [1, ['K3']], [1, ['K3']]]);
  assert.deepEqual([await find({ text: 'garten', includeHidden: true, limit: 1 }), await find({ text: 'angenommen' }), await find({ within: ['K2-K3'], by: 'a' })], [[3, ['K2']], [0, []], [1, ['K3']]]);
  assert.deepEqual((await call('get_pending_changes', { drafts: true })).drafts, [{ id: 'd1', by: 'b', text: 'noch nicht angenommen' }]);
  await write('set', 'items/d2', card('a', 'noch ein Entwurf', 6, { draft: true }));
  const draftPage = await call('get_pending_changes', { drafts: true, draftLimit: 1 });
  assert.deepEqual([draftPage.draftTotal, draftPage.drafts[0].id, draftPage.nextDraftOffset], [2, 'd1', 1]);
  const nextDraft = await call('get_pending_changes', { drafts: true, draftOffset: draftPage.nextDraftOffset });
  assert.deepEqual([nextDraft.drafts[0].id, nextDraft.nextDraftOffset], ['d2', undefined]);
  assert.equal((await call('execute_actions', { actions: [{ do: 'play', refs: ['K1'] }] })).rejected[0].reason, 'no_audio');
  assert.equal((await call('execute_actions', { actions: [{ do: 'reset' }], client: 'nobody' })).error, 'unknown_client');
  assert.equal((await call('present_scene', { client: 'nobody', stations: [{ refs: ['K1'] }] })).error, 'unknown_client');
});

test('an overview instead of the whole board, and nothing of what is to stay out', async t => {
  const { srv, id, write, card, link } = await setup(t);
  await link({ action: 'set', on: true, mode: 'read' });
  const { token } = await link({ action: 'token', name: 'Test' });
  const call = async (name, args = {}) => (await (await raw(srv, token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json()).result.structuredContent;
  const put = (cid, data) => write('set', 'items/' + cid, data);
  await put('s1', card('a', '', 1, { role: 'abschnitt', title: 'Garten', endOrd: 3 }));
  await put('c1', card('a', 'Wer gießt?', 2, { role: 'frage' }));
  await put('c2', card('b', 'Ich gieße.', 3));
  await put('r1', { type: 'ref', bid: id, by: 'b', src: { id: 'c2' }, dst: { id: 'c1' }, kind: 'ans', label: '' });
  await put('s2', card('a', '', 4, { role: 'abschnitt', title: 'Technik', sect: 'technical', endOrd: 5 }));
  await put('c3', card('a', 'Geheimwort Mikrofon', 5));
  await put('c4', card('b', 'Und wer erntet?', 6, { role: 'frage' }));
  await put('c5', card('a', 'Geheimwort versteckt', 7, { hidden: 'other' }));
  await put('c6', card('a', 'Geheimwort Entwurf', 8, { draft: true }));
  const all = await call('get_board_overview');
  assert.ok(!JSON.stringify(all).includes('Geheimwort'), JSON.stringify(all));
  assert.deepEqual([all.cards.total, all.sections.map(s => [s.title, s.cards]), all.questionsWithoutAnswer.cards.map(c => c.excerpt), all.leftOut.hidden, all.leftOut.inSectionsLeftOut], [3, [['Garten', 2]], ['Und wer erntet?'], 1, 2]);
  const last = all.latest.at(-1).id;
  assert.equal((await call('get_board_overview', { after: last })).since.total, 0);
  assert.deepEqual((await call('get_board_overview', { after: all.latest[1].id })).since.cards.map(c => c.id), [last]);
  assert.equal((await call('get_board_overview', { after: 'M1' })).error, 'invalid_arguments');
  const found = await call('search_cards', { text: 'Geheimwort' });
  assert.deepEqual([found.total, found.notSearched], [0, { inSectionsLeftOut: 2 }]);
  const technical = JSON.parse(JSON.stringify(await call('search_cards', { text: 'Geheimwort', includeHidden: true }))).total;
  assert.equal(technical, 1, 'only the hidden one was asked for');
  const hidden = await call('search_cards', { text: 'Geheimwort', within: ['K7'] });
  assert.deepEqual(hidden.cards.map(c => c.id), ['K7'], 'a specifically named hidden card is searchable, like an explicit export');
});


test('changes since an exchange distinguish changed, new, removed and omitted entries', async t => {
  const { srv, id, write, card, link, items } = await setup(t);
  await link({ action: 'set', on: true, mode: 'read' });
  const { token } = await link({ action: 'token', name: 'Test' });
  const call = async (name, args = {}) => (await (await raw(srv, token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json()).result.structuredContent;
  const put = (cid, data) => write('set', 'items/' + cid, data);
  for (let i = 1; i <= 5; i++) await put('c' + i, card('a', 'Original ' + i, i, i === 4 ? { hidden: 'technical' } : {}));
  const ex = await call('get_board_exchange');
  assert.deepEqual((await call('get_changes_since', { exchangeId: ex.exchangeId })).changes, []);
  await write('update', 'items/c1', { text: 'Korrigiert' });
  await write('delete', 'items/c2');
  await write('update', 'items/c3', { text: 'Nicht wiedergeben', hidden: 'off_topic' });
  await put('c4', card('a', 'Wieder sichtbar', 4));
  await put('c6', card('b', 'Neue Karte', 0));
  await put('d1', card('b', 'Unbestätigt', 7, { draft: true }));
  await put('c7', card('a', 'Geheim', 8, { hidden: 'other' }));
  await put('m1', { type: 'meta', bid: id, origin: 'human', by: 'a', kind: 'kommentar', text: 'Neue Notiz', refs: ['c1'], ts: 1 });
  const before = JSON.stringify(await items());
  const all = await call('get_changes_since', { exchangeId: ex.exchangeId });
  assert.deepEqual(all.counts, { added: 2, changed: 1, removed: 1, omitted: 1, notReadBefore: 1 });
  assert.deepEqual(all.changes, [
    { id: 'K1', kind: 'changed' }, { id: 'K2', kind: 'removed' }, { id: 'K3', kind: 'omitted' },
    { id: 'K4', kind: 'notReadBefore' }, { id: 'K6', kind: 'added' }, { id: 'M1', kind: 'added' }
  ]);
  assert.equal(all.total, 6);
  assert.ok(!JSON.stringify(all).includes('Nicht wiedergeben'));
  assert.equal(JSON.stringify(await items()), before, 'checking changes does not write');
  const first = await call('get_changes_since', { exchangeId: ex.exchangeId, limit: 3 });
  const second = await call('get_changes_since', { exchangeId: ex.exchangeId, limit: 3, offset: first.nextOffset });
  assert.deepEqual([...first.changes, ...second.changes], all.changes);
  assert.equal(second.nextOffset, undefined);
  assert.equal((await call('get_changes_since', { exchangeId: 'unknown' })).error, 'unknown_exchange');
  await call('get_objects', { refs: ['K1'], exchangeId: ex.exchangeId });
  assert.ok(!(await call('get_changes_since', { exchangeId: ex.exchangeId })).changes.some(c => c.id === 'K1'));
});
