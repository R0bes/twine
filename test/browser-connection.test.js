'use strict';
/* Buddy connected directly: the official MCP client on one side, two open browsers on the other. All data is made up. */
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip } = require('./browser-harness');

const shot = (page, name) => process.env.TWINE_SHOTS && page.screenshot({ path: `${process.env.TWINE_SHOTS}/${name}.png` });

test('browser: a connected Buddy', { skip }, async t => {
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
  const { rawBoard, boardOf } = await setup(t);
  const { page, frame } = await rawBoard('Direct');
  const origin = new URL(page.url()).origin;
  await frame.evaluate(async () => {
    window.copied = [];
    copyText = async v => { window.copied.push(v); };
    for (let i = 1; i <= 8; i++) await put('c' + i, { ...newCard({ mode: 'flow', ord: i }), by: i < 5 ? 'a' : 'b', text: 'Erfundener Beitrag ' + i });
    sel = null;
    render();
  });
  // only one window is in front, so nothing may wait for its next picture
  const until = (f, fn) => f.waitForFunction(fn, { polling: 50, timeout: 8000 });
  const press = (f, selector) => f.evaluate(s => document.querySelector(s).click(), selector);
  // the same board once more, in another window of the same browser
  const second = await page.browserContext().newPage();
  second.errors = [];
  second.on('pageerror', e => second.errors.push(e.message));
  await second.goto(page.url());
  const other = await boardOf(second);
  await until(other, () => items.size >= 8);

  let c;
  const call = async (name, args = {}) => { const r = await c.callTool({ name, arguments: args }); return { ...r.structuredContent, isError: !!r.isError }; };
  const answer = (ex, rest) => ({ changes: { format: 'twine-buddy-changes', version: 3, exchangeId: ex.exchangeId, boardId: ex.board.id, ...rest } });

  await t.test('switched on in the workspace, with a key that is shown once', async () => {
    await frame.evaluate(() => openSpace('link'));
    await frame.waitForSelector('[data-space="linkOn"][aria-checked="false"]');
    await press(frame, '[data-space="linkOn"]');
    await frame.waitForSelector('[data-space="token"]');
    await press(frame, '[data-space="token"]');
    await frame.waitForSelector('.secret code');
    await shot(page, 'space-link');
    const [url, token] = await frame.evaluate(() => [spaceLink.url, linkSecret.text]);
    assert.equal(url, origin + '/mcp');
    c = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode: 'auto' } });
    await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: 'Bearer ' + token } } }));
    assert.equal((await call('get_board_info')).boards[0].counts.cards, 8);
    await press(frame, '[data-space="tab"][data-v="notes"]');
    await press(frame, '[data-space="tab"][data-v="link"]');
    assert.equal(await frame.evaluate(() => document.body.innerText.includes('twb_')), false, 'gone once looked away');
  });

  let ex;
  await t.test('proposals appear in every open browser and are decided there', async () => {
    ex = await call('get_board_exchange');
    const sent = await call('submit_changes', answer(ex, { analysis: { title: 'Gartenfragen' }, add: { notes: [{ id: 'n1', kind: 'hypothese', text: 'Vielleicht geht es um Zeit.', refs: ['K2'] }], topics: [{ id: 't1', title: 'Gießen', refs: ['K2'] }] },
      visibility: [{ refs: ['K7', 'K8'], hidden: 'technical' }], merge: [['K3', 'K4']] }));
    assert.equal(sent.isError, false, JSON.stringify(sent));
    for (const f of [frame, other]) await until(f, () => review?.entries.length === 4 && document.querySelector('#buddy-dock .bcount').textContent === '4');
    assert.equal(await frame.evaluate(() => byType('meta').length), 0, 'nothing is on the board yet');
    await frame.evaluate(() => { closeSpace(); reviewOpen = true; render(); });
    await shot(page, 'review-kinds');
    await frame.evaluate(() => [...document.querySelectorAll('#buddy-review .be')].find(el => el.textContent.includes('Ausblenden')).querySelector('[data-buddy="accept"]').click());
    for (const f of [frame, other]) await until(f, () => items.get('c7').hidden === 'technical' && review?.entries.length === 3);
    // taken back, the proposal is open again
    await frame.evaluate(() => doUndo());
    await until(other, () => !items.get('c7').hidden && review?.entries.length === 4);
    await until(frame, () => review?.entries.length === 4 && !reviewBusy);
    await press(frame, '[data-buddy="acceptAll"]');
    for (const f of [frame, other]) await until(f, () => !review && !items.has('c4') && items.get('c8').hidden && byType('topic').length === 1);
    const state = await call('get_pending_changes', { proposalId: sent.proposalId });
    assert.ok(JSON.stringify(state).includes('M1'), 'Buddy learns the numbers');
  });

  await t.test('entering directly shows at once, spares what people changed, and can be undone', async () => {
    await frame.evaluate(() => openSpace('link'));
    await frame.waitForSelector('[data-space="mode"][data-v="direct"]');
    await press(frame, '[data-space="mode"][data-v="direct"]');
    await frame.waitForSelector('[data-space="mode"][data-v="direct"][aria-pressed="true"]');
    ex = await call('get_board_exchange');
    await other.evaluate(() => patch('c1', { text: 'Inzwischen von Hand geändert' }));
    await until(frame, () => items.get('c1').text.startsWith('Inzwischen'));
    const args = answer(ex, { add: { notes: [{ id: 'n1', text: 'Direkt notiert', refs: ['K5-K6'] }] }, update: { cards: [{ id: 'K1', text: 'Von Buddy' }, { id: 'K2', text: 'Erfundener Beitrag zwei' }] }, actions: [{ do: 'focus', refs: ['n1'] }] });
    await frame.evaluate(() => { lsS('tw-buddy-follow', '1'); publishEditorProfile(); });
    const done = await call('apply_changes', args);
    assert.equal(done.isError, false, JSON.stringify(done));
    await until(other, () => byType('meta').some(m => m.text === 'Direkt notiert'));
    assert.deepEqual([done.pending.map(p => [p.id, p.needsPerson]), done.numbers.n1, done.shown.clients.map(c => c.state.replace('background', 'shown'))],
      [[['K2', true]], await other.evaluate(() => noLabel(byType('meta').find(m => m.text === 'Direkt notiert'))), ['shown', 'shown']], 'a new note is there at once and shown (both windows share one profile), words of people wait');
    assert.equal(await frame.evaluate(() => items.get(sel)?.text), 'Direkt notiert');
    assert.equal(await other.evaluate(() => items.get('c2').text), 'Erfundener Beitrag 2');
    await frame.evaluate(() => { lsS('tw-buddy-follow', ''); publishEditorProfile(); openSpace('link'); });
    assert.equal(await other.evaluate(() => items.get('c1').text), 'Inzwischen von Hand geändert');
    const n = await frame.evaluate(() => items.size);
    await call('apply_changes', args);
    assert.equal(await frame.evaluate(() => items.size), n);
    await until(frame, () => buddySteps[0]?.applied && buddySteps[0].summary.add === 1 && !buddySteps[0].summary.update && document.querySelector('#buddy-space .steps li [data-id="' + buddySteps[0].id + '"]'));
    await press(frame, '#buddy-space .steps [data-space="step"][data-v="undo"]');
    await until(other, () => !byType('meta').some(m => m.text === 'Direkt notiert'));
  });

  await t.test('what Buddy wants to show moves only those who follow', async () => {
    const before = await other.evaluate(() => JSON.stringify([...items]));
    await press(frame, '[data-space="follow"]');
    await new Promise(r => setTimeout(r, 200));
    await other.evaluate(() => { lsS('tw-buddy-follow', ''); clearHits(); });
    const shown = await call('execute_actions', { actions: [{ do: 'focus', refs: ['K5'] }, { do: 'highlight', refs: ['K5-K6'] }] });
    assert.equal(shown.following, 1, JSON.stringify(shown));
    await other.waitForSelector('#buddy-hint:not([hidden])');
    assert.equal(await other.evaluate(() => navHits.size), 0);
    await shot(second, 'buddy-hint');
    await press(other, '[data-space="look"]');
    await until(other, () => navHits.size === 2 && navSticky);
    assert.equal(await other.evaluate(() => JSON.stringify([...items])), before, 'looking changes nothing');
    await call('execute_actions', { actions: [{ do: 'clear' }] });
    // both windows share one local storage, so the first one goes along only if it still says so
    await other.evaluate(() => { lsS('tw-buddy-follow', '1'); });
    await call('execute_actions', { actions: [{ do: 'compare', refs: ['K1', 'K5'] }] });
    for (const f of [frame, other]) await f.waitForSelector('#compare:not([hidden]) .said');
    await call('execute_actions', { actions: [{ do: 'clear' }] });
    await frame.waitForSelector('#compare[hidden]');
  });

  await t.test('a withdrawn key stops working, and the pasted way goes on', async () => {
    await frame.evaluate(() => openSpace('link'));
    await frame.waitForSelector('[data-space="revoke"]');
    await press(frame, '[data-space="revoke"]');
    await until(frame, () => spaceLink?.grants.length === 0);
    await assert.rejects(call('get_board_info'));
    await press(frame, '[data-space="linkOn"]');
    await frame.waitForSelector('[data-space="linkOn"][aria-checked="false"]');
    await press(frame, '[data-buddy="copy"]');
    await until(frame, () => copied.length);
    const next = JSON.parse(await frame.evaluate(() => copied.at(-1)));
    await frame.evaluate(text => readAnswer(text), JSON.stringify(answer(next, { actions: [{ do: 'focus', refs: ['K6'] }], add: { notes: [{ id: 'x1', kind: 'erkenntnis', text: 'Eingefügt', refs: ['K6'] }] } }).changes));
    await until(frame, () => review?.entries.length === 1 && navHits.has('c6'));
    assert.deepEqual([page.errors, second.errors], [[], []]);
  });
});
