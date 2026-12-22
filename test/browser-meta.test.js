'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip, sleep } = require('./browser-harness');

const shot = (page, name) => process.env.TWINE_SHOTS && page.screenshot({ path: `${process.env.TWINE_SHOTS}/${name}.png` });

test('browser: meta objects', { skip }, async t => {
  const { rawBoard } = await setup(t);
  const { page, frame } = await rawBoard('Notes');
  const press = selector => frame.evaluate(s => document.querySelector(s).click(), selector); // in one step, whatever is drawn again meanwhile
  // a small conversation with two analyses, all made up
  await frame.evaluate(async () => {
    const line = i => ['Kannst du mir sagen, wann du heute kommst?', 'Ich weiß es noch nicht genau.', 'Mir wäre es wichtig, das früher zu wissen.',
      'Das verstehe ich, es war viel los.'][i % 4];
    const writes = [];
    for (let i = 0; i < 12; i++) writes.push(put('c' + i, { ...newCard({ mode: 'flow', ord: i + 1 }), by: i % 2 ? 'b' : 'a', text: line(i) }));
    const g = (id, title, ts) => put(id, { type: 'group', bid: cur, origin: 'buddy', title, ts });
    writes.push(g('g1', 'Missverständnisse', 1000), g('g2', 'Vereinbarungen', 2000));
    const n = (id, group, kind, refs, text, more) => put(id, { type: 'meta', bid: cur, origin: 'buddy', group, kind, refs, text, tags: [], prio: '', ts: group === 'g1' ? 1000 : 2000, ...more });
    writes.push(
      n('m1', 'g1', 'beobachtung', ['c0', 'c1'], 'Auf die Frage K1 folgt keine Uhrzeit.', { prio: 'hoch', tags: ['Kommunikation', 'Offene Punkte'] }),
      n('m2', 'g1', 'hypothese', ['c2'], 'Möglicherweise geht es weniger um die Uhrzeit als um Verlässlichkeit.', { tags: ['Bedürfnisse'] }),
      n('m3', 'g1', 'erkenntnis', [], 'Beide sprechen über Planung, aber mit unterschiedlichem Zeithorizont.'),
      n('m4', 'g2', 'vorschlag', ['c3', 'c4', 'c7'], 'Eine Uhrzeit nennen, ab der eine Nachricht kommt.', { prio: 'mittel', tags: ['Vereinbarungen'] }),
      n('m5', 'g2', 'klaerung', ['c3'], 'Was genau heißt „viel los“?'),
      n('m6', 'g2', 'beobachtung', ['c4'], 'Die Frage wird wiederholt.'));
    await Promise.all(writes);
    render();
  });
  await frame.waitForFunction(() => document.querySelectorAll('#cmts .mnote').length === 6);

  await t.test('notes stand beside their cards without covering anything', async () => {
    const overlaps = await frame.evaluate(() => {
      const r = [...document.querySelectorAll('#cmts .cb,#flow .it')].map(el => el.getBoundingClientRect());
      return r.flatMap((a, i) => r.slice(i + 1).filter(b => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)).length;
    });
    assert.equal(overlaps, 0);
    await shot(page, 'meta');
  });

  await t.test('commenting a card, replying, and changing kind, priority and tags', async () => {
    await frame.click('.it[data-id="c5"] [data-act="cmopen"]');
    await frame.type('.it[data-id="c5"] [data-key="cm"]', 'Das war anders gemeint');
    await page.keyboard.press('Enter');
    const id = await frame.waitForFunction(() => byType('meta').find(n => n.origin === 'human')?.id).then(h => h.jsonValue());
    const box = `#cmts .cb[data-cmt="${id}"]`;
    await frame.waitForFunction(id => items.get(id).no === 7, {}, id);
    await (await frame.waitForSelector(box)).click();
    await frame.click(`${box} [data-v="kind"]`);
    await frame.click(`${box} [data-act="metaKind"][data-v="klaerung"]`);
    await frame.click(`${box} [data-act="metaPrio"][data-v="niedrig"]`);
    await frame.click(`${box} [data-act="metaPane"][data-v="tags"]`);
    await frame.click(`${box} [data-act="metaTag"][data-v="Emotionen"]`);
    await frame.type(`${box} [data-tagin]`, 'Eigenes');
    await page.keyboard.press('Enter');
    await frame.waitForFunction(id => tagsOf(items.get(id)).length === 2, {}, id);
    assert.deepEqual(await frame.evaluate(id => [items.get(id).kind, items.get(id).prio, items.get(id).tags, items.get(id).refs], id),
      ['klaerung', 'niedrig', ['Emotionen', 'Eigenes'], ['c5']]);
    await shot(page, 'meta-edit');
    await frame.click(`${box} [data-act="creply"]`);
    await frame.type(`${box} [data-key="cm"]`, 'Wie denn?');
    await page.keyboard.press('Enter');
    const reply = await frame.waitForFunction(id => byType('meta').find(n => n.refs[0] === id)?.id, {}, id).then(h => h.jsonValue());
    assert.ok(await frame.$eval(box, (a, r) => document.querySelector(`#cmts .cb[data-cmt="${r}"]`).offsetTop > a.offsetTop, reply));
    // connecting it with another card adds a reference to the note itself
    await frame.click(`${box} [data-act="metaLink"]`);
    await frame.click('.it[data-id="c6"] .tx');
    await frame.waitForFunction(id => refsOf(items.get(id)).join() === 'c5,c6', {}, id);
    assert.equal(await frame.evaluate(() => byType('ref').length), 0);
    // a deleted card only takes away its reference, the last one takes the comment along; both can be undone
    await frame.evaluate(() => { deleteBoardItem('c6'); render(); });
    assert.deepEqual(await frame.evaluate(id => items.get(id).refs, id), ['c5']);
    await frame.evaluate(() => { deleteBoardItem('c5'); render(); });
    assert.equal(await frame.evaluate((a, b) => items.has(a) || items.has(b), id, reply), false);
    await frame.evaluate(() => { doUndo(); doUndo(); });
    assert.deepEqual(await frame.evaluate((a, b) => [items.get(a).refs, items.get(b).refs], id, reply), [['c5', 'c6'], [id]]);
    await frame.evaluate(() => { sel = null; render(); });
  });

  await t.test('an analysis can be moved, arranged again, folded and hidden as a whole', async () => {
    const pos = () => frame.evaluate(() => Object.fromEntries([...document.querySelectorAll('#cmts .cb')].map(el => [el.dataset.cmt, [el.offsetLeft, el.offsetTop]])));
    const before = await pos();
    const head = await (await frame.$('#cmts .cb[data-cmt="g2"] .mh b')).boundingBox();
    await page.mouse.move(head.x + 5, head.y + 5);
    await page.mouse.down();
    await page.mouse.move(head.x + 20, head.y + 45, { steps: 4 });
    await page.mouse.up();
    const moved = await pos();
    for (const id of ['g2', 'm4', 'm5', 'm6']) assert.deepEqual([moved[id][0] - before[id][0], moved[id][1] - before[id][1]], [15, 40], id);
    assert.deepEqual(moved.m1, before.m1);
    await frame.evaluate(() => doUndo());
    assert.deepEqual(await pos(), before, 'one step back');
    await frame.evaluate(() => doRedo());
    await frame.evaluate(() => openSpace('groups'));
    await shot(page, 'meta-menu');
    await press('.mgroups [data-op="arrange"][data-id="g2"]');
    assert.deepEqual(await frame.evaluate(() => items.get('m4').px), null);
    await press('.mgroups [data-op="fold"][data-id="g1"]');
    assert.deepEqual(await frame.evaluate(() => ['g1', 'm1', 'm3', 'm4'].map(id => !!document.querySelector(`#cmts .cb[data-cmt="${id}"]`))), [true, false, false, true]);
    await press('.mgroups [data-op="fold"][data-id="g1"]');
    await press('.mgroups [data-op="hide"][data-id="g2"]');
    await press('[data-space="tab"][data-v="notes"]');
    await press('[data-space="more"]');
    await press('.fchip[data-f="tag"][data-v="Bedürfnisse"]');
    assert.deepEqual(await frame.$$eval('#cmts .mnote', l => l.map(el => el.dataset.cmt)), ['m2']);
    // kept for this board on this device
    assert.deepEqual(await frame.evaluate(() => { metaViewNow = null; const v = metaView(); return [v.hide, v.tag]; }), [['g2'], ['Bedürfnisse']]);
    // a number finds its entry in spite of the filter
    assert.equal(await frame.evaluate(() => { const id = findByNo('M4'); sel = id; render(); return !!document.querySelector(`#cmts .cb.csel[data-cmt="${id}"]`); }), true);
    await press('[data-act="metaReset"]');
    assert.equal(await frame.$$eval('#cmts .mnote', l => l.length), 8);
    assert.deepEqual(page.errors, []);
  });

  await t.test('markings have a menu of their own, and time cards have no speaker', async () => {
    await frame.evaluate(() => { $('#pop').hidden = true; put('time', { ...newCard({ mode: 'flow', ord: 1.5 }, 'zeitpunkt') }); sel = 'c1'; render(); roleOpen = 'art'; render(); center('c1'); });
    await frame.waitForSelector('.it[data-id="c1"] .picker.art');
    assert.equal(await frame.$('.picker [data-act="flag"], .picker .pdot'), null, 'the kind menu only holds kinds');
    await press('.it[data-id="c1"] .markb');
    for (const flag of ['schluessel', 'klaeren']) await press(`.picker.marks [data-v="${flag}"]`);
    assert.deepEqual(await frame.$$eval('.picker.marks button', l => l.map(b => b.getAttribute('aria-pressed'))), ['false', 'true', 'false', 'true']);
    await shot(page, 'marks');
    await press('.picker.marks [data-v="schluessel"]');
    assert.deepEqual(await frame.evaluate(() => items.get('c1').flags), ['klaeren']);
    assert.equal(await frame.$('.it[data-id="time"] .card-speaker, .it[data-id="time"] .markb'), null);
    assert.ok(await frame.$('.it[data-id="c1"] .card-speaker'));
    // the closed card opens the same menu with one press
    await frame.evaluate(() => { sel = null; render(); center('c2'); });
    const b = await (await frame.$('.it[data-id="c2"] .markb')).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await sleep(900); // the buttons of a closed card fade in while the pointer rests on it
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await frame.waitForSelector('.it.sel[data-id="c2"] .picker.marks');
    await frame.evaluate(() => { cascadeDelete('time'); sel = null; render(); });
  });

  await t.test('on a phone the card leads to its notes', async () => {
    await page.setViewport({ width: 390, height: 780 });
    await frame.evaluate(() => { $('#pop').hidden = true; sel = 'c0'; render(); center('c0'); });
    await frame.waitForSelector('.it[data-id="c0"] .card-notes button');
    await shot(page, 'meta-phone');
    assert.deepEqual(await frame.$$eval('#flow .it', l => l.filter(el => [...el.querySelectorAll('.ih button')].some(b => b.offsetWidth && b.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)).map(el => el.dataset.id)), []);
    // Resizing the board triggers a layout pass. Click only once the target has a stable box.
    await frame.locator('.it[data-id="c0"] .card-notes button').click();
    await frame.waitForFunction(() => {
      const r = document.querySelector('#cmts .cb.csel')?.getBoundingClientRect();
      return sel === 'm1' && r && r.left >= 0 && r.right <= innerWidth;
    });
    await shot(page, 'meta-phone-note');
    assert.deepEqual(page.errors, []);
  });
});
