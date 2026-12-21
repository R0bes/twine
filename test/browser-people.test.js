'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip, sleep } = require('./browser-harness');

test('browser: people', { skip }, async t => {
  const { person, boardOf } = await setup(t);
  let mira, kai, miraB, kaiB;

  await t.test('a new board asks for nothing and shows the owner', async () => {
    mira = await person('Mira');
    await mira.$eval('#prof', e => (e.sameElement = true));
    await mira.$eval('#plus', e => e.click());
    miraB = await boardOf(mira);
    await miraB.waitForFunction(() => me === 'a' && people.a.n === 'Person A');
    await mira.waitForSelector('#prof[data-state="stack"]', { visible: true });
    assert.ok(await mira.$eval('#prof', e => e.sameElement), 'the visiting card is the same element on the board');
    await sleep(1200); // page transition and fade-in
    assert.deepStrictEqual(mira.errors, []);
  });

  await t.test('invite by icons, confirmed by the owner', async () => {
    await mira.waitForSelector('#prof .vc-dot.other.empty', { visible: true });
    await mira.$eval('#prof .vc-dot.other.empty', e => e.click());
    await miraB.waitForSelector('#seat .code');
    await mira.waitForSelector('#prof .vc-dot.other.empty.timing', { visible: true });
    assert.strictEqual(
      await miraB.$eval('#seat', e => e.textContent.replace(/\p{Extended_Pictographic}|\p{Join_Control}|\uFE0F/gu, '')),
      '',
      'icons only, no text'
    );
    const icons = await miraB.evaluate(() => seatInfo.invites[0].icons);
    kai = await person('Kai');
    await kai.click('#join');
    await sleep(400);
    for (const i of icons) await kai.click(`#grid [data-i="${i}"]`);
    // waiting can be called off, which frees the invite for another try
    await kai.waitForSelector('main.pending #cancel', { visible: true, timeout: 10000 });
    await miraB.waitForSelector('#seat .who');
    await sleep(500);
    await kai.click('#cancel');
    await miraB.waitForSelector('#seat .code');
    assert.ok(await kai.$eval('main', e => !e.classList.contains('coding') && !e.classList.contains('pending')));
    await kai.click('#join');
    await sleep(500);
    for (const i of icons) await kai.click(`#grid [data-i="${i}"]`);
    await miraB.waitForFunction(() => document.querySelector('#seat .who')?.textContent === 'Kai');
    await miraB.$eval('#seat [data-i="0"]', e => e.click());
    kaiB = await boardOf(kai);
    await kaiB.waitForFunction(() => typeof me !== 'undefined' && me === 'b', { timeout: 10000 });
    await miraB.waitForFunction(() => peers.some(p => p.presence?.name === 'Kai'));
  });

  await t.test('participants are edited apart from the profile and look the same for everybody', async () => {
    await miraB.click('[data-act="participants"]');
    await miraB.$eval('.participant-form [name="name-b"]', el => { el.value = 'Jo'; });
    await miraB.click('.participant-save');
    for (const frame of [miraB, kaiB])
      await frame.waitForFunction(() => people.b.n === 'Jo' && pname('b') === 'Jo' && people.a.n === 'Person A');
    const see = f => f.evaluate(() => [pc('a'), pc('b')]);
    assert.deepStrictEqual(await see(miraB), await see(kaiB));
  });

  await t.test('the visiting card opens with both editors, and a new name arrives at the other one', async () => {
    await kai.bringToFront();
    await kai.waitForSelector('#prof[data-state="stack"]', { visible: true });
    await sleep(800);
    await kai.$eval('#prof .vc-dot.own', e => e.click());
    await kai.waitForSelector('#prof[data-state="corner"]');
    await sleep(800);
    assert.ok(await kai.$eval('#prof .vc-caret', e => e.hidden), 'no caret before the name is clicked');
    await kai.$eval('#prof input', e => e.focus());
    assert.ok(await kai.$eval('#prof .vc-caret', e => !e.hidden));
    assert.strictEqual(await kai.$eval('#prof .vc-name.other', e => e.textContent), 'Mira');
    await kai.$eval('#prof input', e => e.select());
    await kai.keyboard.type('Kai C');
    await kai.keyboard.press('Enter');
    await kai.waitForSelector('#prof[data-state="stack"]');
    await miraB.waitForFunction(() => peers.some(p => p.presence?.name === 'Kai C'));
    assert.strictEqual(await miraB.evaluate(() => people.b.n), 'Jo', 'the participant keeps their name');
    assert.deepStrictEqual([...mira.errors, ...kai.errors], []);
  });

  await t.test('either editor can rename the board directly', async () => {
    await kaiB.$eval('#bt', e => {
      e.focus();
      e.select();
    });
    await kai.keyboard.type('Urlaub');
    await kai.keyboard.press('Enter');
    for (const frame of [miraB, kaiB])
      await frame.waitForFunction(() => document.querySelector('#bt').value === 'Urlaub');
  });

  await t.test('either editor can edit, reassign and delete an existing card with legacy metadata', async () => {
    const id = await miraB.evaluate(() => {
      const id = appendCard('Original');
      patch(id, { acc: { a: 1, b: -1 }, del: { by: 'a', ts: 1 } });
      return id;
    });
    await kaiB.waitForFunction(id => items.get(id)?.del, {}, id);
    assert.deepEqual(await kaiB.evaluate(id => {
      const before = items.get(id).by;
      document.querySelector(`[data-act="speaker"][data-id="${id}"]`).click();
      bump(id, { text: 'Corrected' });
      return [before, items.get(id).by, items.get(id).text];
    }, id), ['a', 'b', 'Corrected']);
    await miraB.waitForFunction(id => items.get(id)?.text === 'Corrected', {}, id);
    await kaiB.evaluate(id => deleteBoardItem(id), id);
    await miraB.waitForFunction(id => !items.has(id), {}, id);
  });
});
