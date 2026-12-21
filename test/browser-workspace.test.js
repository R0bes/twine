'use strict';
/* A long board: the Buddy workspace, topics, tasks for Buddy and addresses. */
const test = require('node:test');
const assert = require('node:assert');
const { skip } = require('./browser-harness');
const { longBoard, shot, NOTES } = require('./long-board');

test('browser: workspace on a long board', { skip }, async t => {
  const { page, frame, press, settled, visible } = await longBoard(t);

  await t.test('the workspace leads through analyses, notes and topics', async () => {
    await press('[data-buddy="toggle"]');
    await press('[data-buddy="space"]');
    assert.equal(await frame.$$eval('#buddy-space .mgroups li', l => l.length), 3);
    await shot(page, 'space-groups');
    await press('[data-space="tour"][data-id="g1"]');
    assert.match(await frame.$eval('.tour nav', el => el.innerText), /1 \/ 30/);
    await press('[data-space="tourStep"][data-v="1"]');
    await press('[data-space="tourStep"][data-v="1"]');
    await frame.waitForFunction(() => /3 \/ 30/.test(document.querySelector('.tour nav').innerText));
    await settled();
    assert.equal(await visible('n7'), true);
    await shot(page, 'space-tour');
    await press('[data-space="tourStep"][data-v="-1"]');
    await frame.waitForFunction(() => /2 \/ 30/.test(document.querySelector('.tour nav').innerText));
    await press('[data-space="tourEnd"]');
    await press('[data-space="tab"][data-v="notes"]');
    await frame.waitForSelector('#space-q');
    await frame.type('#space-q', 'Hinweis 42');
    assert.equal(await frame.$$eval('.nlist li', l => l.length), 1);
    assert.equal(await frame.$$eval('#cmts .mnote', l => l.length), NOTES, 'searching leaves the board alone');
    await frame.evaluate(() => { const q = document.querySelector('#space-q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); q.blur(); });
    await press('.fchip[data-f="kind"][data-v="hypothese"]');
    await press('[data-space="keep"]');
    await frame.waitForSelector('[data-space="useView"]');
    await press('[data-act="metaReset"]');
    await press('[data-space="useView"]');
    await frame.waitForFunction(() => metaView().kind.join() === 'hypothese');
    await shot(page, 'space-notes');
    await press('[data-act="metaReset"]');

    // a topic from a card, talked through, with what stayed open
    await frame.evaluate(() => openCtx(['c300'], 200, 200));
    await press('[data-act="ctxDo"][data-op="topic"]');
    const id = await frame.waitForFunction(() => byType('topic').find(x => x.no)?.id).then(h => h.jsonValue());
    assert.deepEqual(await frame.evaluate(id => [items.get(id).refs, items.get(id).status], id), [['c300'], 'open']);
    await frame.evaluate(() => document.activeElement.blur());
    await press(`[data-space="guide"][data-id="${id}"]`);
    await frame.waitForSelector('.guide');
    for (let i = 0; i < 6; i++) { await press('[data-space="guideStep"][data-v="1"]'); await frame.evaluate(() => new Promise(r => setTimeout(r, 30))); }
    await frame.type('#guide-note', 'Wir gießen abwechselnd.');
    await frame.type('#guide-open', 'Wer kauft Samen?');
    await shot(page, 'space-guide');
    await press('[data-space="guideDone"]');
    await frame.waitForFunction(id => items.get(id).status === 'discussed' && byType('topic').length === 2, {}, id);
    assert.equal(await frame.evaluate(id => items.get(id).note, id), 'Wir gießen abwechselnd.');
    await frame.evaluate(() => { const open = byType('topic').find(x => x.title === 'Wer kauft Samen?'); moveTopic(open.id, -1); render(); });
    assert.equal(await frame.evaluate(() => topicsOf()[0].title), 'Wer kauft Samen?');
    await shot(page, 'space-agenda');
    // a task about one place takes only that place along
    await frame.evaluate(async () => { await buddyTaskList(); await askBuddy(['c300'], 'perspectives'); });
    const sent = await frame.evaluate(() => JSON.parse(copied.at(-1)));
    assert.equal(sent.scope.type, 'selection');
    assert.deepEqual(sent.scope.refs, ['K300']);
    assert.ok(sent.cards.length < 12);
    assert.equal(sent.task.id, 'perspectives');
    await frame.evaluate(() => closeSpace());
  });

  await t.test('an address opens its target, also after a reload, and says when it is gone', async () => {
    await frame.evaluate(() => copyLink('c500'));
    const link = await frame.evaluate(() => copied.at(-1));
    assert.match(link, /\/\?b=\w+&c=K500$/);
    const open = async url => {
      await page.goto(url);
      const f = await (await page.waitForSelector('#board.ready')).contentFrame();
      await f.waitForFunction(() => items.size > 700);
      await new Promise(r => setTimeout(r, 900));
      return f;
    };
    let f = await open(link);
    const seen = id => f.evaluate(id => { const r = document.querySelector(`.it[data-id="${id}"]`)?.getBoundingClientRect(); return !!r && r.bottom > 0 && r.top < innerHeight; }, id);
    assert.equal(await seen('c500'), true);
    // hidden cards open for the visitor
    await f.evaluate(() => hideCards(['c104', 'c105', 'c106'], 'technical'));
    await f.waitForFunction(() => !unanswered.size);
    f = await open(link.replace('K500', 'K105'));
    assert.equal(await seen('c105'), true);
    f = await open(link.replace('K500', 'A2'));
    assert.equal(await f.evaluate(() => sel), 'g1');
    f = await open(link.replace('K500', 'K4711'));
    assert.match(await f.$eval('#toast', el => el.textContent), /K4711 gibt es auf diesem Board nicht/);

    await page.setViewport({ width: 390, height: 780 });
    await f.waitForFunction(() => innerWidth === 390);
    await f.evaluate(() => startTour('g1'));
    await new Promise(r => setTimeout(r, 700));
    const box = await f.evaluate(() => {
      const s = document.querySelector('#buddy-space').getBoundingClientRect(), n = document.querySelector('#cmts .cb.csel').getBoundingClientRect();
      return { inside: s.left >= 0 && s.right <= innerWidth && s.bottom <= innerHeight, free: n.bottom <= s.top + 1 || n.top < s.top - 30, wide: document.documentElement.scrollWidth <= innerWidth };
    });
    assert.deepEqual(box, { inside: true, free: true, wide: true });
    await shot(page, 'space-phone');
    assert.deepEqual(page.errors, []);
  });
});
