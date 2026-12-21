'use strict';
/* A long board: where notes stand, finding one's way, hiding and joining. */
const test = require('node:test');
const assert = require('node:assert');
const { skip } = require('./browser-harness');
const { longBoard, shot, NOTES, TALK } = require('./long-board');

test('browser: navigation, hiding and joining on a long board', { skip }, async t => {
  const { page, frame, press, settled, visible, counter } = await longBoard(t);

  await t.test('notes stand near what they are about, without covering each other', async () => {
    const at = await frame.evaluate(() => {
      const boxes = [...document.querySelectorAll('#cmts .cb')].map(el => ({ id: el.dataset.cmt, x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
      const hit = boxes.filter((a, i) => boxes.some((b, j) => j > i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)).length;
      const far = boxes.filter(b => items.get(b.id).type === 'meta').map(b => Math.min(...refsOf(items.get(b.id)).map(id => Math.abs(anchorRect(id, new Set()).y - b.y))));
      return { hit, far: Math.max(...far), columns: new Set(boxes.map(b => b.x)).size, tall: Math.max(...boxes.map(b => b.h)) };
    });
    assert.equal(at.hit, 0);
    assert.ok(at.far < 700, 'farthest note: ' + at.far);
    assert.ok(at.tall < 120, 'many notes are drawn compactly');
    const pos = () => frame.evaluate(() => Object.fromEntries([...document.querySelectorAll('#cmts .cb.mnote')].map(el => [el.dataset.cmt, el.offsetLeft + ',' + el.offsetTop])));
    const before = await pos();
    await frame.evaluate(() => { setMetaView({ tag: ['Garten'] }); render(); });
    const some = await pos();
    assert.equal(Object.keys(some).length, NOTES / 2);
    for (const id in some) assert.equal(some[id], before[id], 'a filter moves nothing');
    await frame.evaluate(() => { setMetaView({ tag: [] }); render(); });
    assert.deepEqual(await pos(), before);
  });

  await t.test('every kind of reference leads to its place and back again', async () => {
    const start = await frame.evaluate(() => ({ ...view }));
    for (const [no, id] of [['K400', 'c400'], ['M50', 'n49']]) {
      await frame.evaluate(no => goTo(parseRefs(no).ids), no);
      await settled();
      assert.equal(await visible(id), true, no);
      assert.equal(await frame.evaluate(() => navHits.size), 1);
    }
    await frame.evaluate(() => { const { ids, missing } = parseRefs('K300-K306, K9999'); goTo(ids, { missing }); });
    await settled();
    assert.deepEqual([await visible('c300'), await visible('c306')], [true, true]);
    assert.equal(await frame.$$eval('#hits i', l => l.length), 7);
    assert.match(await frame.evaluate(() => toasts.at(-1)), /K9999 gibt es auf diesem Board nicht/);
    await shot(page, 'nav-range');
    for (let i = 0; i < 3; i++) await press('#navback');
    await settled();
    assert.deepEqual(await frame.evaluate(() => ({ ...view })), start);
    assert.equal(await frame.$eval('#navback', el => el.hidden), true);
    // what a filter took away is shown for as long as it is looked at
    await frame.evaluate(() => { setMetaView({ kind: ['vorschlag'] }); render(); goTo(['n0']); });
    await settled();
    assert.equal(await visible('n0'), true);
    await frame.evaluate(() => { setMetaView({ kind: [] }); goBack(); });
  });

  await t.test('hiding keeps everything, folds runs into one line and can be taken back', async () => {
    assert.equal(await counter(), String(TALK));
    await frame.evaluate(() => { pick('c100'); pick('c111', true); });
    assert.equal(await frame.$eval('#pickbar b', el => el.textContent), '12');
    await press('[data-act="pickHide"]');
    await press('[data-act="ctxDo"][data-v="transcription_review"]');
    assert.match(await frame.$eval('.hidrun', el => el.innerText), /Transkriptionsreview · 12 ausgeblendete Karten/);
    assert.equal(await counter(), `${TALK - 12} / ${TALK}`);
    assert.equal(await frame.$('.it[data-id="c105"]'), null);
    assert.deepEqual(await frame.evaluate(() => [items.get('c105').ord, items.get('c105').by, !!items.get('c105').text]), [105, 'a', true]);
    await frame.evaluate(() => { view = { s: 1, x: 200, y: 0 }; center('c99'); });
    await settled();
    await shot(page, 'hidden-run');
    // looking does not lift it
    await press('.hidrun [data-act="hidrun"]');
    assert.ok(await frame.$('.it.hid[data-id="c105"]'));
    assert.equal(await counter(), `${TALK - 12} / ${TALK}`);
    await press('.hidrun [data-act="hidrun"]');
    assert.equal(await frame.$('.it[data-id="c105"]'), null);
    // a reference to a hidden card still leads there
    await frame.evaluate(() => goTo(['c108']));
    await settled();
    assert.equal(await visible('c108'), true);
    await frame.evaluate(() => { peeked.clear(); sel = null; render(); doUndo(); });
    assert.equal(await counter(), String(TALK));
    await frame.evaluate(() => doRedo());
    assert.equal(await counter(), `${TALK - 12} / ${TALK}`);
    // a whole section, and all of it back
    await frame.evaluate(() => openCtx(['c181'], 100, 100));
    await press('[data-act="ctxDo"][data-op="sectMenu"]');
    await press('[data-act="ctxDo"][data-op="sect"][data-v="meta_conversation"]');
    assert.equal(await frame.evaluate(() => items.get('c181').sect), 'meta_conversation');
    await frame.evaluate(() => { openCtx(['c181'], 100, 100); });
    await press('[data-act="ctxDo"][data-op="hideMenu"]');
    await press('[data-act="ctxDo"][data-v="meta_conversation"]');
    assert.equal(await counter(), `${TALK - 12 - 89} / ${TALK}`);
    await press('[data-act="cards"]');
    assert.match(await frame.$eval('.cardmenu', el => el.innerText), /Metagespräch\s+89/);
    await shot(page, 'card-menu');
    await press('[data-act="showHidden"]');
    assert.ok(await frame.$('.it.hid[data-id="c200"]'));
    await press('[data-act="showHidden"]');
    await frame.evaluate(() => { $('#pop').hidden = true; document.querySelector('[data-act="unhiderun"][data-id="c181"]').click(); });
    assert.equal(await counter(), `${TALK - 12} / ${TALK}`);
  });

  await t.test('neighbours are joined without loss, and old numbers still lead there', async () => {
    // c4 is by a, c5 too (i % 4 < 2)
    await frame.evaluate(() => { pick('c4'); pick('c5'); });
    const [a, b] = await frame.evaluate(() => [items.get('c4').text, items.get('c5').text]);
    await press('[data-act="pickMerge"]');
    await frame.waitForFunction(() => !items.has('c5'));
    const joined = await frame.evaluate(() => items.get('c4'));
    assert.ok(joined.text.includes(a) && joined.text.includes(b));
    assert.equal(await frame.evaluate(() => findByNo('K5')), 'c4');
    assert.deepEqual(await frame.evaluate(() => items.get('n0').refs), ['c4', 'c9'], 'what pointed to it follows');
    await frame.evaluate(() => doUndo());
    await frame.waitForFunction(() => items.has('c5') && items.get('n0').refs[0] === 'c5');
    await frame.evaluate(() => { pickNone(); sel = null; pick('c5'); pick('c6'); });
    assert.equal(await frame.$eval('[data-act="pickMerge"]', el => el.disabled), true, 'never across speakers');
    await press('[data-act="pickCompare"]');
    assert.equal(await frame.$$eval('#compare .said', l => l.length), 2);
    await frame.evaluate(() => { $('#compare').hidden = true; openCompare(['c5', 'c6', 'n0']); });
    await shot(page, 'compare');
    assert.equal(await frame.$eval('#compare .about h3', el => /Buddy/.test(el.textContent)), true);
    await press('[data-act="compareClose"]');
    await frame.evaluate(() => pickNone());
    assert.deepEqual(page.errors, []);
  });
});
