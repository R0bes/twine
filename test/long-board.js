'use strict';
/* A long, invented conversation in a real browser, for the tests of navigation and of the Buddy workspace. */
const { setup } = require('./browser-harness');

const CARDS = 720, NOTES = 90, TALK = CARDS - 8;
const shot = (page, name) => process.env.TWINE_SHOTS && page.screenshot({ path: `${process.env.TWINE_SHOTS}/${name}.png` });

async function longBoard(t) {
  const { rawBoard } = await setup(t);
  const { page, frame } = await rawBoard('Long');
  await frame.evaluate(async (CARDS, NOTES) => {
    window.copied = [];
    copyText = async v => { window.copied.push(v); };
    toast = (text) => { (window.toasts ||= []).push(text); };
    const wait = [];
    for (let i = 1; i <= CARDS; i++) {
      const section = i % 90 === 1;
      wait.push(put('c' + i, section
        ? { ...newCard({ mode: 'flow', ord: i }, 'abschnitt'), title: 'Teil ' + ((i - 1) / 90 + 1), endOrd: i + 89 }
        : { ...newCard({ mode: 'flow', ord: i }), by: i % 4 < 2 ? 'a' : 'b', text: `Beitrag ${i}: ` + 'erfundene Worte über den Garten '.repeat(1 + i % 5) }));
      if (i % 120 === 0) await Promise.all(wait.splice(0));
    }
    for (let g = 0; g < 3; g++) wait.push(put('g' + g, { type: 'group', bid: cur, origin: 'buddy', title: 'Analyse ' + (g + 1), ts: g + 1 }));
    await Promise.all(wait.splice(0));
    const kinds = ['beobachtung', 'hypothese', 'klaerung', 'erkenntnis', 'vorschlag'];
    for (let i = 0; i < NOTES; i++) wait.push(put('n' + i, { type: 'meta', bid: cur, origin: 'buddy', group: 'g' + i % 3, kind: kinds[i % 5], text: `Hinweis ${i} zu dieser Stelle, ausführlich genug für mehrere Zeilen in der Notiz neben dem Gespräch.`,
      refs: ['c' + (5 + i * 7), 'c' + (9 + i * 7)], tags: i % 2 ? ['Garten'] : [], prio: i % 10 ? '' : 'hoch', ts: 100 + i }));
    await Promise.all(wait);
    sel = null;
    render();
  }, CARDS, NOTES);
  await frame.waitForFunction((c, n) => [...items.values()].filter(it => it.no).length >= c + n + 3, {}, CARDS, NOTES);
  const press = selector => frame.evaluate(s => document.querySelector(s).click(), selector);
  const settled = () => frame.evaluate(() => new Promise(r => setTimeout(r, 420)));
  // whether something is on the screen, free of the panels
  const visible = id => frame.evaluate(id => {
    const el = document.querySelector(`#flow .it[data-id="${id}"], #cmts .cb[data-cmt="${id}"]`);
    if (!el) return false;
    const r = el.getBoundingClientRect(), s = stage();
    return r.bottom > s.y0 && r.top < s.y1 && r.right > s.x0 && r.left < s.x1;
  }, id);
  const counter = () => frame.$eval('[data-act="cards"]', el => el.innerText.trim());
  return { page, frame, press, settled, visible, counter };
}
module.exports = { longBoard, shot, CARDS, NOTES, TALK };
