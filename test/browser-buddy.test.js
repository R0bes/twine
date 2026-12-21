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
  await page.browserContext().overridePermissions(new URL(page.url()).origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
  await frame.evaluate(() => window.focus());
  const clipboard = text => frame.evaluate(v => navigator.clipboard.writeText(v), text);
  const paste = async answer => {
    await clipboard('Gerne:\n```json\n' + JSON.stringify(answer) + '\n```\nMelde dich!');
    await press('[data-buddy="paste"]'); // one click, straight from the clipboard
    await frame.waitForSelector('#buddy-review:not([hidden]) .be');
  };
  const entries = () => frame.$$eval('#buddy-review .be', l => l.map(el => el.innerText.replace(/\s+/g, ' ').trim()));
  const act = (what, text) => frame.evaluate((what, text) => {
    [...document.querySelectorAll('#buddy-review .be')].find(el => el.textContent.includes(text)).querySelector(`[data-buddy="${what}"]`).click();
  }, what, text);
  const left = n => frame.waitForFunction(n => !reviewBusy && (review?.entries.length ?? 0) === n, {}, n);
  let ex;

  await t.test('settings belong to the board and go along with the prompt and every export', async () => {
    await press('[data-buddy="toggle"]');
    await press('[data-buddy="settings"]');
    await frame.waitForSelector('.bs');
    assert.equal(await frame.$$eval('.bs [data-area="analysis"]', l => l.length), 0, 'the analysis needs level 5');
    await press('[data-buddy="level"][data-v="5"]');
    await press('[data-buddy="strength"][data-area="analysis"][data-v="2"]');
    await press('[data-buddy="function"][data-v="solutions"]');
    await press('[data-buddy="choose"][data-v="board"][data-key="scope"]');
    await frame.type('#buddy-text', 'Achte auf offene Fragen.');
    await new Promise(r => setTimeout(r, 900)); await shot(page, 'buddy-settings');
    // it fits a phone as well, and its own look wins over the general menu
    await page.setViewport({ width: 390, height: 780 });
    await frame.waitForFunction(() => innerWidth === 390 && document.querySelector('#pop').getBoundingClientRect().right <= 390);
    const box = await frame.$eval('#pop .menu', el => { const r = el.getBoundingClientRect(); return [r.left >= 0 && r.right <= innerWidth, r.top >= 0 && r.bottom <= innerHeight, el.scrollWidth <= el.clientWidth + 1]; });
    assert.deepEqual(box, [true, true, true]);
    await shot(page, 'buddy-settings-phone');
    await page.setViewport({ width: 1400, height: 900 });
    ex = await exportBoard();
    assert.equal(ex.version, 3);
    assert.equal(ex.instructions, undefined, 'the prompt is copied on its own');
    assert.deepEqual([ex.settings.level, ex.settings.analysis.strength, ex.settings.analysis.on.includes('solutions'), ex.settings.scope, ex.settings.text],
      [5, 2, true, 'board', 'Achte auf offene Fragen.']);
    await press('[data-buddy="settings"]');
    await frame.waitForFunction(() => document.querySelector('#pop').hidden);
    assert.deepEqual([ex.cards[2].id, ex.notes[0].id, ex.notes[0].refs], ['K3', 'M1', ['K1']]);
    await press('[data-buddy="prompt"]');
    await frame.waitForFunction(() => window.copied.at(-1).startsWith('# Twine Buddy'));
    assert.ok((await copied()).includes(JSON.stringify(ex.settings)), 'the prompt starts with the same settings');
  });

  await t.test('only an answer is taken from the clipboard, and it brings the settings back', async () => {
    const toastSays = text => frame.waitForFunction(text => document.querySelector('#toast')?.textContent.includes(text), {}, text);
    await clipboard('Einkaufsliste');
    await press('[data-buddy="paste"]');
    await toastSays('keine Antwort von Buddy');
    await clipboard(JSON.stringify(ex));
    await press('[data-buddy="paste"]');
    await toastSays('noch der Board-Export');
    await clipboard(JSON.stringify({ format: 'twine-buddy-changes', version: 3, exchangeId: ex.exchangeId, boardId: ex.board.id, settings: { ...ex.settings, level: 3, output: 'board' } }));
    await press('[data-buddy="paste"]');
    await toastSays('Einstellungen aus dem Chat');
    assert.equal(await frame.$eval('#buddy-review', el => el.hidden), true, 'nothing to decide');
    const next = await exportBoard();
    assert.deepEqual([next.settings.level, next.settings.output, next.settings.text], [3, 'board', ex.settings.text]);
    // without access to the clipboard a field is offered
    await frame.evaluate(() => { window.realRead = navigator.clipboard.readText; navigator.clipboard.readText = () => Promise.reject(new Error('denied')); });
    await press('[data-buddy="paste"]');
    await frame.waitForSelector('#buddy-paste');
    await frame.evaluate(() => { navigator.clipboard.readText = window.realRead; document.querySelector('#pop').hidden = true; });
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
    assert.equal(await again.$$eval('#buddy-found [data-act="go"]', l => l.length), 2);
    assert.match(await again.$eval('#buddy-found', el => el.textContent), /K6 nicht auf diesem Board/);
    await page.keyboard.press('Enter');
    await again.waitForFunction(() => sel === 'c3');
    await shot(page, 'buddy-find');
    assert.deepEqual(page.errors, []);
  });
});
