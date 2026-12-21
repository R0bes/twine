'use strict';
/* A question answered on the board: two people with browsers of their own, one goes along with Buddy, the other does
   not. Over the real MCP endpoint. All data is made up. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, skip, sleep } = require('./browser-harness');
const { shot } = require('./long-board');

test('browser: an answer shown as a scene', { skip }, async t => {
  const { rawBoard, person, boardOf } = await setup(t);
  const { page, frame } = await rawBoard('Ada');
  const id = await frame.evaluate(async () => {
    for (let i = 1; i <= 40; i++) await put('c' + i, { ...newCard({ mode: 'flow', ord: i }), by: i % 2 ? 'a' : 'b', text: `Erfundener Beitrag ${i} über den Garten. ` + (i === 5 ? 'Du 🌱 gießt nie, wirklich nie.' : 'Noch ein Satz.') });
    await put('g1', { type: 'group', bid: cur, origin: 'buddy', title: 'Gießen', ts: 1 });
    await put('g2', { type: 'group', bid: cur, origin: 'buddy', title: 'Beete', ts: 2 });
    for (let i = 1; i <= 4; i++) await put('n' + i, { type: 'meta', bid: cur, origin: 'buddy', group: i < 3 ? 'g1' : 'g2', kind: 'beobachtung', text: 'Bemerkung ' + i, refs: ['c' + i * 6, 'c' + (i * 6 + 3)], weights: { ['c' + i * 6]: 3 }, tags: [], prio: '', ts: 10 + i });
    sel = null;
    render();
    return cur;
  });
  await frame.waitForFunction(() => [...items.values()].filter(it => it.no).length >= 46);
  // the second person with a browser of their own
  await frame.evaluate(() => openInvite());
  await frame.waitForFunction(() => seatInfo.invites?.[0]?.icons);
  const icons = await frame.evaluate(() => seatInfo.invites[0].icons), second = await person('Bo');
  await second.click('#join');
  await sleep(500);
  for (const i of icons) await second.click(`#grid [data-i="${i}"]`);
  await frame.waitForFunction(() => document.querySelector('#seat .who'), { timeout: 10000 });
  await frame.$eval('#seat [data-i="0"]', e => e.click());
  const other = await boardOf(second);
  await other.waitForFunction(() => typeof me !== 'undefined' && me && items.size > 45, { timeout: 10000 });

  const token = await frame.evaluate(async () => {
    lsS('tw-buddy-follow', '1');
    publishEditorProfile();
    await api('POST', 'boards/' + cur + '/buddy/link', { action: 'set', on: true, mode: 'direct' });
    return (await api('POST', 'boards/' + cur + '/buddy/link', { action: 'token', name: 'Test', write: true })).token;
  });
  const call = async (name, args) => (await (await fetch(new URL('/mcp', page.url()), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json()).result.structuredContent;
  const cards = f => f.$$eval('#flow .it.k-card:not(.draft)', l => l.map(el => el.dataset.id)), saved = f => f.evaluate(() => JSON.stringify([...items].sort()));
  const no = await frame.evaluate(() => Object.fromEntries([...items].map(([id, it]) => [id, noLabel(it)])));
  const place = f => f.evaluate(() => [Math.round(view.x), Math.round(view.y), Math.round(view.s * 100), sel]);
  await sleep(400);
  await frame.evaluate(() => { focusF.add('b'); sel = 'c20'; render(); goTo(['c20'], { mark: false }); });
  await sleep(500);
  const before = await saved(frame), stood = await place(frame), otherStood = await place(other);

  await t.test('one call shows the whole answer, only to those who go along, and stores nothing', async () => {
    const shown = await call('present_scene', { title: 'Anders gesagt', stations: [
      { title: 'Die Stelle', text: `In ${no.c5} steckt ein Vorwurf.`, refs: [no.c5, no.c18, no.c33], marks: [{ id: 'm1', ref: no.c5, quote: 'nie', nth: 2, color: 1 }],
        notes: [{ id: 'n1', kind: 'vorschlag', text: 'Ich wünsche mir, dass du öfter gießt.', refs: ['m1', no.c18] }], links: [{ src: no.c5, dst: no.c18, weight: 3, line: 'arrow', label: 'Anlass' }, { src: no.c18, dst: no.c33, weight: 1 }] },
      { title: 'Dazu', refs: [no.c7], others: 'dim' }] });
    assert.deepEqual(shown.clients.map(c => [c.follows, c.state.replace('background', 'shown')]).sort(), [[false, 'offered'], [true, 'shown']], JSON.stringify(shown));
    await sleep(600);
    assert.deepEqual(await cards(frame), ['c5', 'c18', 'c33']);
    assert.ok((await cards(other)).length > 30, 'nothing changes for the other person');
    assert.deepEqual(await place(other), otherStood);
    assert.match(await other.$eval('#buddy-hint', el => el.innerText), /^Buddy möchte etwas zeigen/);
    const seen = await frame.evaluate(() => {
      const r = el => el?.getBoundingClientRect(), inside = b => b && b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= document.querySelector('#scene-bar').getBoundingClientRect().top + 2;
      const lines = [...document.querySelectorAll('#lunder .rvis')].map(p => [+p.getAttribute('stroke-width'), !!p.getAttribute('marker-end')]);
      return { bar: document.querySelector('#scene-bar').innerText.replace(/\s+/g, ' '), mark: [...document.querySelectorAll('#flow .it[data-id="c5"] .tx mark, #flow .it[data-id="c5"] .tx [data-hl]')].map(e => e.textContent),
        note: document.querySelector('#cmts').innerText, notes: document.querySelectorAll('#cmts .mnote').length, fits: ['c5', 'c18', 'c33'].map(id => inside(r(document.querySelector(`#flow .it[data-id="${id}"]`)))), noteFits: inside(r(document.querySelector('#cmts .mnote'))), lines, clash: [...document.querySelectorAll('#lines .pill rect')].some(p => { const a = r(p), b = r(document.querySelector('#cmts .mnote')); return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom; }), buttons: document.querySelectorAll('#cmts .prop-act').length };
    });
    assert.match(seen.bar, /Die Stelle.*1 \/ 2.*3\/40.*steckt ein Vorwurf/);
    assert.deepEqual([seen.mark, seen.notes, seen.fits, seen.noteFits, seen.buttons, seen.clash], [['nie'], 1, [true, true, true], true, 0, false], JSON.stringify(seen));
    assert.deepEqual(seen.lines.sort(), [[1.3, false], [4.2, true]], 'how much it counts and which way it goes can be told apart');
    assert.equal(await frame.$eval('#flow .it[data-id="c18"]', el => el.classList.contains('fdim')), false, 'a filter of this device does not get in the way');
    assert.ok(await frame.$eval('#now-card', el => el.offsetHeight > 0), 'the input stays');
    await shot(page, 'scene');
    assert.equal(await saved(frame), before);
    assert.deepEqual((await call('get_board_context', {})).windows.find(w => w.follows).scene, { title: 'Anders gesagt', station: 1, of: 2 });
  });

  await t.test('people and Buddy step through it, new cards are not lost, and leaving restores the view', async () => {
    await frame.click('[data-scene="next"]');
    await frame.waitForFunction(() => /2 \/ 2/.test(document.querySelector('#scene-bar').innerText));
    assert.equal((await cards(frame)).length, 40);
    assert.equal(await frame.$$eval('#flow .it.k-card.fdim', l => l.length), 39);
    assert.equal(await frame.$$eval('#cmts .mnote:not(.fdim)', l => l.length), 0);
    assert.equal((await call('execute_actions', { actions: [{ do: 'next' }] })).clients.find(c => c.follows).state, 'partial', 'there is no third one');
    await call('execute_actions', { actions: [{ do: 'previous' }] });
    await frame.waitForFunction(() => /1 \/ 2/.test(document.querySelector('#scene-bar').innerText));
    await other.evaluate(() => put('c41', { ...newCard({ mode: 'flow', ord: 41 }), by: 'b', text: 'Inzwischen gesagt' }));
    await frame.waitForFunction(() => items.has('c41') && /3\/41/.test(document.querySelector('#scene-bar').innerText));
    assert.equal((await cards(frame)).length, 3);
    await call('execute_actions', { actions: [{ do: 'reset' }] });
    await sleep(700);
    assert.deepEqual([await place(frame), (await cards(frame)).length, await frame.evaluate(() => [...focusF])], [stood, 41, ['b']]);
    assert.equal(await frame.$eval('#scene-bar', el => el.hidden), true);
    assert.equal(await frame.$$eval('#cmts .mnote', l => l.length), 4, 'the note of the scene is gone');
    // the other one looks on request, and going somewhere else ends it there
    await other.$eval('[data-space="look"]', el => el.click());
    await other.waitForFunction(() => document.querySelectorAll('#flow .it.k-card').length === 3);
    await other.evaluate(() => goTo(['c30']));
    await other.waitForFunction(() => document.querySelector('#scene-bar').hidden && document.querySelectorAll('#flow .it.k-card').length === 41);
  });

  await t.test('an analysis can be walked through with only what belongs to it', async () => {
    await frame.evaluate(() => { focusF.clear(); startTour('g1'); });
    await frame.$eval('[data-space="tourOnly"]', el => el.click());
    await frame.waitForFunction(() => document.querySelectorAll('#flow .it.k-card').length === 2);
    assert.deepEqual(await cards(frame), ['c6', 'c9']);
    assert.deepEqual(await frame.$$eval('.tether', l => l.map(p => /w\d/.exec(p.className.baseVal)[0])), ['w3', 'w2']);
    await frame.$eval('[data-space="tourStep"][data-v="1"]', el => el.click());
    await frame.waitForFunction(() => document.querySelector('#flow .it[data-id="c12"]') && !document.querySelector('#flow .it[data-id="c6"]'));
    await sleep(500);
    assert.ok(await frame.evaluate(() => { const p = document.querySelector('#buddy-space').getBoundingClientRect(); return [...document.querySelectorAll('#flow .it.k-card, #cmts .mnote')].every(el => el.getBoundingClientRect().right <= p.left + 1); }), 'nothing is under the panel');
    await shot(page, 'scene-tour');
    await frame.$eval('[data-space="tourEnd"]', el => el.click());
    await frame.waitForFunction(() => document.querySelectorAll('#flow .it.k-card').length === 41);
  });

  await t.test('what should stay is stored once, and shown at once', async () => {
    const ex = await call('get_board_exchange', { refs: [no.c5] });
    const changes = { format: 'twine-buddy-changes', version: 3, exchangeId: ex.exchangeId, boardId: id, analysis: { title: 'Formulierungen' },
      add: { notes: [{ id: 'n1', kind: 'vorschlag', text: 'Ich wünsche mir, dass du öfter gießt.', refs: [no.c5] }] }, actions: [{ do: 'focus', refs: ['n1'] }] };
    const [one, two] = [await call('apply_changes', { changes }), await call('apply_changes', { changes })];
    assert.deepEqual([one.applied, two.repeated, one.numbers.n1], [['n1'], true, 'M5']);
    await frame.waitForFunction(() => items.get(sel)?.text === 'Ich wünsche mir, dass du öfter gießt.');
    assert.equal(await frame.evaluate(() => byType('meta').filter(m => m.text.startsWith('Ich wünsche')).length), 1);
  });

  await t.test('marked words may overlap and stand behind an emoji, and nothing is marked by guessing', async () => {
    const marks = [{ id: 'm1', ref: no.c5, quote: 'gießt nie, wirklich', color: 1 }, { id: 'm2', ref: no.c5, quote: 'wirklich nie', color: 2 }];
    await call('present_scene', { title: 'Wörter', stations: [{ refs: [no.c5], marks }] });
    await frame.waitForFunction(() => document.querySelectorAll('#flow .it.k-card').length === 1);
    const words = await frame.$eval('#flow .it[data-id="c5"] .tx', el => ({ text: el.textContent, marked: [...el.querySelectorAll('.hl')].map(e => e.textContent).join('') }));
    assert.deepEqual([words.text.includes('🌱 gießt nie, wirklich nie.'), words.marked], [true, 'gießt nie, wirklich nie']);
    const twice = await call('present_scene', { title: 'x', stations: [{ refs: [no.c5], marks: [{ id: 'm1', ref: no.c5, quote: 'nie' }] }] });
    assert.match(JSON.stringify(twice), /ambiguous|several|nth/, JSON.stringify(twice));
    assert.equal(await frame.evaluate(() => document.querySelector('#scene-bar').innerText.includes('Wörter')), true, 'a scene that is wrong replaces nothing');
    await call('execute_actions', { actions: [{ do: 'reset' }] });
    await frame.waitForFunction(() => document.querySelector('#scene-bar').hidden);
  });

  await t.test('Buddy plays the recording of a card, says so when the browser refuses, and never by itself again', async () => {
    await frame.evaluate(async () => {
      window.heard = [];
      window.refuse = true;
      window.Audio = class extends EventTarget {
        play() { window.heard.push(this.src); return window.refuse ? Promise.reject(new DOMException('', 'NotAllowedError')) : Promise.resolve(); }
        pause() {} load() {} removeAttribute() {}
      };
      await put('spoken', { ...newCard({ mode: 'flow', ord: 60 }), by: 'a', text: 'Erfunden gesprochen.', source: { recordingId: 'r1', wordStart: 0, wordEnd: 1 } });
    });
    await frame.waitForFunction(() => items.get('spoken')?.no);
    const number = await frame.evaluate(() => noLabel(items.get('spoken'))), play = () => call('execute_actions', { actions: [{ do: 'play', refs: [number] }] });
    const state = r => r.clients.find(c => c.follows).state;
    assert.equal(state(await play()), 'blocked');
    assert.match(await frame.$eval('#buddy-hint', el => el.innerText), /Aufnahme abspielen/);
    await frame.evaluate(() => { window.refuse = false; document.querySelector('#buddy-hint [data-space="look"]').click(); });
    await frame.waitForFunction(() => sourcePlayback?.cardId === 'spoken');
    assert.ok(['shown', 'background'].includes(state(await call('execute_actions', { actions: [{ do: 'stop' }] }))));
    assert.equal(await frame.evaluate(() => sourcePlayback), null);
    assert.ok(['shown', 'background'].includes(state(await play())));
    assert.match(JSON.stringify(await call('execute_actions', { actions: [{ do: 'play', refs: [no.c5] }] })), /no_audio/);
    // the page comes back: what was asked for before is not done again
    await frame.evaluate(() => { stopSourceAudio(); return del('spoken'); });
    await frame.waitForFunction(() => !items.has('spoken'));
    await call('present_scene', { title: 'Vor dem Neuladen', stations: [{ refs: [no.c5] }] });
    await frame.waitForFunction(() => !document.querySelector('#scene-bar').hidden);
    await frame.evaluate(() => { window.before = true; setTimeout(() => location.reload(), 0); });
    await frame.waitForFunction(() => !window.before && typeof me !== 'undefined' && me && items.size > 45, { timeout: 10000 });
    await sleep(400);
    assert.deepEqual(await frame.evaluate(() => [sourcePlayback, document.querySelector('#scene-bar').hidden, document.querySelector('#buddy-hint').hidden]), [null, true, true]);
  });

  await t.test('it fits a phone', async () => {
    await page.setViewport({ width: 390, height: 780 });
    await frame.waitForFunction(() => innerWidth === 390);
    await call('present_scene', { title: 'Klein', stations: [{ refs: [no.c5, no.c18], text: 'Zwei Stellen dazu.' }, { refs: [no.c7] }] });
    await sleep(700);
    const box = await frame.evaluate(() => { const b = document.querySelector('#scene-bar').getBoundingClientRect(); return [document.querySelector('#buddy-space').hidden, b.left >= 0, b.right <= innerWidth, b.bottom <= innerHeight, document.documentElement.scrollWidth <= innerWidth]; });
    assert.deepEqual(box, [true, true, true, true, true]);
    await shot(page, 'scene-phone');
    assert.deepEqual([page.errors, second.errors], [[], []]);
  });
});
