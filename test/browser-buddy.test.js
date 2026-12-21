'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip } = require('./browser-harness');

const shot = (page, name) => process.env.TWINE_SHOTS && page.screenshot({ path: `${process.env.TWINE_SHOTS}/${name}.png` });

test('browser: buddy', { skip }, async t => {
  const { rawBoard } = await setup(t);
  const { page, frame } = await rawBoard('Exchange');
  const press = selector => frame.evaluate(s => document.querySelector(s).click(), selector);
  await frame.evaluate(async () => {
    window.copied = [];
    copyText = async v => { window.copied.push(v); };
    for (let i = 0; i < 6; i++) await put('c' + i, { ...newCard({ mode: 'flow', ord: i + 1 }), by: i % 2 ? 'b' : 'a', text: 'Beitrag Nummer ' + (i + 1) + ', erfunden für den Test.' });
    await put('h', { type: 'meta', bid: cur, origin: 'human', kind: 'kommentar', by: 'a', text: 'Mein Kommentar', refs: ['c0'], tags: [], prio: '', ts: 1 });
    render();
  });
  const copied = () => frame.evaluate(() => window.copied.at(-1));
  const exportBoard = async () => {
    const n = await frame.evaluate(() => window.copied.length);
    await press('[data-buddy="copy"]');
    await frame.waitForFunction(n => window.copied.length > n, {}, n);
    return JSON.parse(await copied());
  };
  const paste = async answer => {
    await press('[data-buddy="paste"]');
    await frame.$eval('#buddy-paste', (el, v) => { el.value = v; }, 'Gerne:\n```json\n' + JSON.stringify(answer) + '\n```\nMelde dich!');
    await press('[data-buddy="previewPaste"]');
    await frame.waitForSelector('#buddy-review:not([hidden]) .be');
  };
  const entries = () => frame.$$eval('#buddy-review .be', l => l.map(el => el.innerText.replace(/\s+/g, ' ').trim()));
  const act = (what, text) => frame.evaluate((what, text) => {
    [...document.querySelectorAll('#buddy-review .be')].find(el => el.textContent.includes(text)).querySelector(`[data-buddy="${what}"]`).click();
  }, what, text);
  const left = n => frame.waitForFunction(n => !reviewBusy && (review?.entries.length ?? 0) === n, {}, n);
  let ex;

  await t.test('an individual order goes along with the export', async () => {
    await press('[data-buddy="toggle"]');
    await press('[data-buddy="order"]');
    await press('[data-buddy="level"][data-v="5"]');
    await frame.type('#buddy-order', 'Achte auf offene Fragen.');
    await shot(page, 'buddy-order');
    await press('[data-buddy="order"]');
    ex = await exportBoard();
    assert.equal(ex.version, 3);
    assert.equal(ex.instructions, undefined, 'the prompt is copied on its own');
    assert.deepEqual(ex.request, { level: 5, text: 'Achte auf offene Fragen.' });
    assert.deepEqual([ex.cards[2].id, ex.notes[0].id, ex.notes[0].refs], ['K3', 'M1', ['K1']]);
    await press('[data-buddy="prompt"]');
    await frame.waitForFunction(() => window.copied.at(-1).startsWith('Du bist Twine Buddy'));
  });

  await t.test('proposals are decided one by one, survive a reload and can be undone', async () => {
    const answer = { format: 'twine-buddy-changes', version: 3, exchangeId: ex.exchangeId, boardId: ex.board.id, analysis: { title: 'Offene Fragen' },
      add: {
        cards: [{ id: 'n1', by: 'b', text: 'Ein neuer Beitrag', ord: 7 }],
        links: [{ id: 'n2', by: 'a', src: 'K1', dst: 'n1', label: 'dazu' }],
        notes: [
          { id: 'n3', kind: 'hypothese', text: 'Vielleicht ist K2 anders gemeint.', refs: ['K2', 'K4'], tags: ['Missverständnisse'], priority: 'hoch' },
          { id: 'n4', kind: 'klaerung', text: 'Wie geht es weiter?' }
        ]
      },
      update: { cards: [{ id: 'K3', text: 'Beitrag Nummer drei, erfunden für den Test.', role: 'frage' }], notes: [{ id: 'M1', text: 'überschrieben' }] },
      delete: ['K6'] };
    await paste(answer);
    assert.equal((await entries()).length, 6);
    assert.match((await entries()).join('\n'), /K3 Beitrag Nummer 3,drei,/);
    assert.match(await frame.$eval('#buddy-review details', el => el.textContent), /M1.*bleibt unverändert/);
    assert.equal(await frame.$$eval('.it.bprop', l => l.map(el => el.dataset.id).join()), 'c2,c5', 'what would change is marked on the board');
    await shot(page, 'buddy-review');
    assert.equal(await frame.evaluate(() => items.get('c2').text.includes('3')), true, 'nothing is written yet');
    await act('accept', 'Hypothese');
    await left(5);
    const note = await frame.waitForFunction(() => byType('meta').find(n => n.kind === 'hypothese' && n.no)).then(h => h.jsonValue());
    assert.deepEqual([note.refs, note.prio, note.no], [['c1', 'c3'], 'hoch', 2]);
    await act('reject', 'Ein neuer Beitrag'); // the reference to it falls with it
    await left(3);

    await page.reload();
    const again = await (await page.waitForSelector('#board.ready')).contentFrame();
    await again.waitForFunction(() => review?.entries.length === 3 && document.querySelector('#buddy-dock .bcount').textContent === '3');
    await again.evaluate(() => { window.copied = []; copyText = async v => { window.copied.push(v); }; });
    await again.evaluate(() => document.querySelector('[data-buddy="toggle"]').click());
    await again.waitForSelector('#buddy-review:not([hidden]) .be');
    await again.evaluate(() => document.querySelector('[data-buddy="acceptAll"]').click());
    await again.waitForFunction(() => !review && !items.has('c5') && items.get('c2').role === 'frage' && byType('meta').length === 3);
    assert.deepEqual(await again.evaluate(() => [byType('card').filter(c => !c.transcription).length, byType('ref').length, items.get('h').text, items.get('c2').hist.length]), [5, 0, 'Mein Kommentar', 1]);
    await again.evaluate(() => doUndo());
    await again.waitForFunction(() => items.has('c5') && byType('meta').length === 2 && items.get('c2').role === '');
    await again.evaluate(() => doRedo());
    await again.waitForFunction(() => !items.has('c5') && byType('meta').length === 3);

    // the numbers still fit in the next exchange, and in what is said in the chat
    const next = await again.evaluate(async () => {
      document.querySelector('[data-buddy="copy"]').click();
      while (!window.copied.length) await new Promise(r => setTimeout(r, 20));
      return JSON.parse(window.copied[0]);
    });
    assert.deepEqual(next.notes.map(n => n.id), ['M1', 'M2', 'M3']);
    assert.deepEqual(next.cards.map(c => c.id), ['K1', 'K2', 'K3', 'K4', 'K5']);
    assert.deepEqual(next.analyses, [{ id: 'A1', title: 'Offene Fragen' }]);
    await again.evaluate(() => document.querySelector('[data-buddy="find"]').click());
    await again.type('#buddy-find', 'Siehe k4, M2 und K6.');
    assert.equal(await again.$$eval('#buddy-found button', l => l.length), 2);
    assert.match(await again.$eval('#buddy-found', el => el.textContent), /K6 nicht auf diesem Board/);
    await page.keyboard.press('Enter');
    await again.waitForFunction(() => sel === 'c3');
    await shot(page, 'buddy-find');
    assert.deepEqual(page.errors, []);
  });
});
