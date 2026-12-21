/* ================= scenes: something shown for the moment ================= */
/* What Buddy shows in answer to a question, or somebody looks at by themselves: chosen cards, the others out of view or
   dimmed, with notes, marked words and lines laid over the board. It lives in this window only. The board is not
   changed: overlay entries exist only while drawing (withProposals), and leaving brings the former view back.

   scene: { board, title, at, tour, stations: [{ title, text, others, show: [ids], notes, marks, links }], before } */
let scene = null;
const sceneNow = () => (scene && scene.board === cur ? scene.stations[scene.at] : null);
const sceneOut = id => { const s = sceneNow(); return !!s && s.others === 'hide' && !s.shown.has(id); };
sceneDims = id => { const s = sceneNow(); return s ? s.others === 'dim' && !s.shown.has(id) : null; };
sceneShows = id => !!sceneNow()?.shown.has(id);
sceneHides = sceneOut;
sceneEntries = () => sceneNow()?.overlay || null;
// lines between cards run where the notes begin; in a scene both have to be readable
sceneRoom = () => (sceneNow()?.links?.length ? 130 : 0);

function prepareStation(s) {
  const base = { bid: cur, origin: 'buddy', ts: 0 }, overlay = new Map();
  for (const n of s.notes || []) overlay.set(n.id, { ...base, type: 'meta', kind: n.kind, text: n.text, refs: n.refs, tags: [], prio: '' });
  for (const m of s.marks || []) overlay.set(m.id, { ...base, type: 'hl', on: m.on, quote: m.quote, s: m.s, e: m.e, c: m.c, by: 'a' });
  for (const l of s.links || []) overlay.set(l.id, { ...base, type: 'ref', src: { id: l.src }, dst: { id: l.dst }, kind: '', weight: l.weight, line: l.line, label: l.label, by: 'a' });
  return { ...s, overlay, shown: new Set([...(s.show || []), ...overlay.keys()]) };
}
/* Returns whether everything in the station is there. */
function startScene({ title, stations }, { at = 0, tour = false } = {}) {
  const before = scene?.board === cur ? scene.before : { view: { ...view }, sel, peeked: [...peeked], navShown: [...navShown] };
  scene = { board: cur, title, tour, at: clamp(at, 0, stations.length - 1), stations: stations.map(prepareStation), before };
  $('#compare').hidden = true;
  $('#buddy-hint').hidden = true;
  // no room for both on a phone
  if (!tour && innerWidth <= 700 && !$('#buddy-space').hidden) closeSpace();
  return showStation();
}
function showStation() {
  const s = sceneNow();
  if (!s) return false;
  clearHits();
  sel = null;
  render();
  fitScene();
  // heights and lines settle with the next picture
  requestAnimationFrame(() => { if (sceneNow() === s) fitScene(); });
  publishScene();
  return s.show.every(id => items.has(id));
}
function fitScene() {
  const s = sceneNow();
  if (s) withProposals(() => showRects([...s.shown].filter(id => items.has(id) && !['ref', 'hl', 'topic'].includes(items.get(id).type))));
}
function stepScene(by) {
  if (!sceneNow() || !scene.stations[scene.at + by]) return false;
  scene.at += by;
  return showStation();
}
// `stay`: somebody goes on from here by themselves, so the view is not taken back
function endScene({ stay = false } = {}) {
  if (!scene) return false;
  const { before, board } = scene;
  scene = null;
  if (tour) tour.only = false;
  if (board !== cur) return true;
  if (!stay) {
    peeked.clear();
    before.peeked.forEach(id => peeked.add(id));
    navShown = new Set(before.navShown);
    sel = items.has(before.sel) ? before.sel : null;
  }
  render();
  if (!stay) animateTo(before.view);
  publishScene();
  return true;
}
// a note of the board with what it is about, for looking at it alone
function sceneAround(ids) {
  const show = new Set();
  const add = (id, depth = 0) => {
    const it = items.get(id);
    if (!it || show.has(id) || depth > 5) return;
    show.add(id);
    (it.type === 'ref' ? [it.src?.id, it.dst?.id] : it.type === 'hl' ? [it.on] : it.type === 'card' ? [] : refsOf(it)).forEach(x => add(x, depth + 1));
  };
  ids.forEach(id => add(id));
  return { title: '', text: '', others: 'hide', show: [...show] };
}
function publishScene() {
  const s = sceneNow();
  room?.presence({ scene: s && !scene.tour ? { title: scene.title, station: scene.at + 1, of: scene.stations.length } : null }).catch(() => {});
}

// several chosen cards, so that Buddy can be asked about "these here"; the single selection is published by render()
let pickedSent = '';
function publishPicked() {
  const now = [...picked].slice(0, 60).join(' ');
  if (now === pickedSent) return;
  pickedSent = now;
  room?.presence({ picked: now ? now.split(' ') : [] }).catch(() => {});
}

function renderScene() {
  const bar = $('#scene-bar'), s = sceneNow();
  // the walk through an analysis has its own buttons
  bar.hidden = !s || (scene.tour && !$('#buddy-space').hidden);
  if (bar.hidden) return;
  const all = byType('card').filter(isTalk), n = all.filter(it => s.shown.has(it.id)).length, many = scene.stations.length > 1;
  const b = (op, icon, t, x = '') => `<button data-scene="${op}" title="${t}" aria-label="${t}" ${x}>${ic(icon)}</button>`;
  setMarkup(bar, `<header>${ic(scene.tour ? 'filter' : 'bot')}<b>${esc(s.title || scene.title || (scene.tour ? 'Nur Zugehöriges' : 'Buddy zeigt'))}</b><span class="sp"></span>${
    many ? `${b('previous', 'l:chevron-left', 'Vorige Station', scene.at ? '' : 'disabled')}<span class="num" aria-live="polite">${scene.at + 1} / ${scene.stations.length}</span>${b('next', 'l:chevron-right', 'Nächste Station', scene.at < scene.stations.length - 1 ? '' : 'disabled')}` : ''}${
    b('others', s.others === 'show' ? 'eye' : 'eyeoff', s.others === 'hide' ? 'Übrige Karten blass zeigen' : s.others === 'dim' ? 'Übrige Karten normal zeigen' : 'Übrige Karten ausblenden')}<span class="num" title="${n} von ${all.length} Karten gehören dazu">${n}/${all.length}</span>${
    b('fit', 'l:scan', 'Wieder alles davon zeigen')}${b('end', 'x', 'Zurück zur vorigen Ansicht')}</header>${s.text ? `<p>${withRefLinks(esc(s.text))}</p>` : ''}`);
}
const sceneActions = {
  previous: () => stepScene(-1),
  next: () => stepScene(1),
  others: () => { const s = sceneNow(); s.others = { hide: 'dim', dim: 'show', show: 'hide' }[s.others]; render(); requestAnimationFrame(fitScene); },
  fit: fitScene,
  end: () => endScene()
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-scene]');
  if (b && sceneNow()) sceneActions[b.dataset.scene]?.();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && sceneNow() && $('#compare').hidden && !picked.size && !e.target.closest?.('input,textarea,[contenteditable]')) endScene();
});
