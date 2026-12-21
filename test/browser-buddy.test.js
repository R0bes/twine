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

  await t.test('a proposal is taken or left on the card, the link and the note themselves', async () => {
    const wait = f => frame.waitForFunction(f);
    await frame.evaluate(() => { put('p1', { ...newCard({ mode: 'flow', ord: 20 }), by: 'b', text: 'Warum eigentlich' }); put('p2', { ...newCard({ mode: 'flow', ord: 21 }), by: 'a', text: 'Darum' }); });
    await wait(() => items.get('p2')?.no);
    const now = await exportBoard(), [a, b] = now.cards.slice(-2).map(c => c.id);
    await paste({ format: 'twine-buddy-changes', version: 3, exchangeId: now.exchangeId, boardId: now.board.id, analysis: { title: 'Rollen' },
      add: { links: [{ id: 'n1', by: 'buddy', src: b, dst: a, kind: 'ans', label: '' }], notes: [{ id: 'n2', kind: 'klaerung', text: 'Erfundener Hinweis', refs: [a] }] },
      update: { cards: [{ id: a, role: 'frage' }, { id: b, role: 'antwort' }] } });
    await press('[data-buddy="toggle"]'); // the list is not needed for it
    await wait(() => document.querySelectorAll('#flow .it.bprop').length === 2 && document.querySelectorAll('g.prop-act').length === 2 && document.querySelector('#cmts .bprop .prop-row'));
    await frame.evaluate(() => { sel = 'p1'; render(); });
    assert.equal(await frame.$eval('.it[data-id="p1"]', el => el.classList.contains('r-frage')), true);
    await frame.evaluate(() => { ensureVisible('p1'); });
    await new Promise(r => setTimeout(r, 700)); await shot(page, 'buddy-in-place');
    // the page as it is: nothing may lie on top of the check
    const hit = await frame.$eval('.it[data-id="p1"] [data-act="propYes"]', el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
    assert.equal(hit, true);
    await (await frame.$('.it[data-id="p1"] [data-act="propYes"]')).click();
    await wait(() => !reviewBusy && items.get('p1').role === 'frage' && !document.querySelector('.it[data-id="p1"].bprop'));
    assert.equal(await frame.evaluate(() => items.get('p2').role), '', 'the other one is still open');
    await press('.it[data-id="p2"] [data-act="propNo"]');
    await wait(() => !reviewBusy && !document.querySelector('.it.bprop'));
    assert.equal(await frame.evaluate(() => items.get('p2').role), '');
    await frame.evaluate(() => document.querySelector('g.prop-act[data-act="propYes"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await wait(() => !reviewBusy && byType('ref').length === 1 && !document.querySelector('g.prop-act'));
    assert.deepEqual(await frame.evaluate(() => { const r = byType('ref')[0]; return [r.by, r.kind, r.src.id, r.dst.id]; }), ['a', 'ans', 'p2', 'p1'], 'the link belongs to whoever it starts from');
    await press('#cmts [data-act="propNo"]');
    await wait(() => !reviewBusy && !document.querySelector('.bprop') && !openAnswers.length);
    await frame.evaluate(async () => { sel = null; for (const id of [byType('ref')[0].id, 'p1', 'p2']) await del(id); });
    await wait(() => !items.has('p1') && !items.has('p2'));
    await press('[data-buddy="toggle"]');
  });

  await t.test('drafts of the transcription and proposals of Buddy wait in one inbox', async () => {
    const wait = (f, ...args) => frame.waitForFunction(f, {}, ...args);
    await frame.evaluate(async () => {
      await put('w1', { ...newCard({ mode: 'flow', ord: 30 }), by: 'a', text: 'Wir treffen uns am Montag im Garten.' });
      for (const n of [1, 2, 3]) await put('d' + n, { ...newCard({ mode: 'flow', ord: 40 + n }), by: n % 2 ? 'a' : 'b', draft: true, text: 'Erfundener Entwurf ' + n });
      render();
    });
    await wait(() => items.get('w1')?.no && items.get('d3'));
    const now = await exportBoard(), id = now.cards.find(c => c.text.startsWith('Wir treffen')).id;
    assert.ok(!JSON.stringify(now).includes('Erfundener Entwurf'), 'a draft is no part of the conversation');
    await paste({ format: 'twine-buddy-changes', version: 3, exchangeId: now.exchangeId, boardId: now.board.id, analysis: { title: 'Korrektur' },
      update: { cards: [{ id, text: 'Wir treffen uns am Dienstag im Garten.', by: 'b' }] } });
    await wait(() => document.querySelector('#ctl2 .inbox .src-twine')?.textContent === '3' && document.querySelector('#ctl2 .inbox .src-buddy')?.textContent === '1');
    // in place: what goes, what comes, and what else changes
    assert.deepEqual(await frame.$eval('.it[data-id="w1"]', el => [el.querySelector('.tx del').textContent, el.querySelector('.tx ins').textContent, el.querySelectorAll('.prop-what del').length, el.querySelector('.tx').textContent.startsWith('Wir treffen')]), ['Montag', 'Dienstag', 1, true]);
    assert.equal(await frame.evaluate(() => items.get('w1').text), 'Wir treffen uns am Montag im Garten.', 'only shown');
    await press('[data-buddy="close"]');
    await (await frame.$('#ctl2 .inbox')).click();
    await wait(() => document.querySelectorAll('#buddy-review .be.draft').length === 3 && document.querySelectorAll('#buddy-review .be.update').length === 1);
    await frame.evaluate(() => goTo(['w1']));
    await new Promise(r => setTimeout(r, 500)); await shot(page, 'inbox');
    await page.setViewport({ width: 390, height: 800 });
    await new Promise(r => setTimeout(r, 500)); await shot(page, 'inbox-phone');
    const box = await frame.evaluate(() => ['#ctl2 .inbox', '#buddy-review', '#ctl2 .participant-trigger'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 20; }));
    assert.deepEqual(box, [true, true, true], 'all of it fits a phone');
    await page.setViewport({ width: 1400, height: 900 });
    await press('#buddy-review .src-twine');
    assert.equal(await frame.evaluate(() => document.querySelectorAll('#buddy-review .be.update').length), 0);
    await press('#buddy-review [data-buddy="takeDraft"][data-key="d1"]');
    await press('#buddy-review [data-buddy="dropDraft"][data-key="d2"]');
    await wait(() => items.get('d1').draft === false && !items.has('d2') && document.querySelectorAll('#buddy-review .be.draft').length === 1);
    await press('#buddy-review .src-all');
    await press('#buddy-review [data-buddy="rejectAll"]');
    await wait(() => !reviewBusy && !openAnswers.length && document.querySelectorAll('#buddy-review .be.draft').length === 1, undefined);
    await press('#buddy-review [data-buddy="takeDrafts"]');
    await wait(() => document.querySelector('#buddy-review').hidden && !document.querySelector('#ctl2 .inbox'));
    await frame.evaluate(async () => { sel = null; for (const id of ['w1', 'd1', 'd3']) await del(id); });
    await wait(() => !items.has('w1') && !items.has('d3'));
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
    assert.equal(await frame.$$eval('.it.bprop', l => l.map(el => el.dataset.id.replace(/^x-\w+-/, '')).join()), 'c2,c5,n1', 'what would change is marked on the board');
    // it looks as it would be, and the board itself knows nothing of it
    const inPlace = await frame.evaluate(() => {
      const el = document.querySelector('.it[data-id="c2"]');
      return { asked: el.classList.contains('r-frage'), text: el.querySelector('.tx ins')?.textContent === 'drei,', real: [items.get('c2').role, items.get('c2').text.includes('3'), items.size], editable: !!document.querySelector('.bprop [contenteditable="true"]'),
        buttons: [...el.querySelectorAll('.prop-act')].map(b => b.dataset.act), green: getComputedStyle(el.querySelector('.prop-act')).color === getComputedStyle(document.querySelector('.it[data-id="c5"] .prop-act')).color, notes: document.querySelectorAll('#cmts .bprop').length, links: document.querySelectorAll('g.prop-act').length, gone: document.querySelector('.it[data-id="c5"]').classList.contains('prop-del') };
    });
    assert.deepEqual(inPlace, { asked: true, text: true, real: ['', true, inPlace.real[2]], editable: false, buttons: ['propNo', 'propYes'], green: true, notes: 3, links: 2, gone: true });
    await shot(page, 'buddy-review');
    assert.equal(await frame.evaluate(() => items.get('c2').text.includes('3')), true, 'nothing is written yet');
    const picked = await frame.evaluate(() => {
      document.activeElement?.blur();
      const seen = [];
      for (let i = 0; i < 12; i++) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); seen.push(sel); }
      sel = null; render();
      return seen;
    });
    assert.ok(picked.includes('c5') && picked.every(id => !id?.startsWith('x-')), 'what is only proposed cannot be selected: ' + picked);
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
