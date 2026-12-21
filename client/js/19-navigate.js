/* ================= navigation: the one way to go to something on the board ================= */
/* goTo() leads to cards, notes, references, analyses, sections, topics and to several of them at once. Everything that
   refers to something uses it: links in texts, the address of the page, the workspace, and what Buddy wants to show.
   It never changes the board: what is hidden or filtered out is shown on this device for as long as it is looked at. */
let navShown = new Set(); // shown in spite of filters
let navHits = new Map(); // id -> true while it is highlighted
let navSticky = false, navT = 0;
const navBack = [];

/* "K12", "K12-K20", "M7, A2" -> { ids, missing } */
function parseRefs(text) {
  const ids = new Set(), missing = [];
  const flow = () => flowItems().filter(it => !it.draft && !it.transcription).map(it => it.id);
  for (const m of String(text || '').matchAll(/\b([KMRAT])(\d{1,7})(?:\s*(?:-|–|—|bis)\s*K?(\d{1,7}))?\b/gi)) {
    const id = findByNo(m[1] + m[2]), end = m[3] && m[1].toUpperCase() === 'K' ? findByNo('K' + m[3]) : null;
    if (!id) missing.push(m[1].toUpperCase() + m[2]);
    else if (end) {
      const all = flow(), [a, b] = [all.indexOf(id), all.indexOf(end)].sort((x, y) => x - y);
      all.slice(a, b + 1).forEach(x => ids.add(x));
    } else ids.add(id);
    if (m[3] && !end) missing.push('K' + m[3]);
  }
  return { ids: [...ids], missing };
}
// what the address of the page names: a number, a range, or the id of older links
function resolveTarget(text) {
  if (items.has(text)) return { ids: [text], missing: [] };
  for (const [id, it] of items) if (Array.isArray(it.merged) && it.merged.some(m => m.id === text)) return { ids: [id], missing: [] };
  const { ids, missing } = parseRefs(text);
  return { ids, missing: ids.length || missing.length ? missing : [text] };
}
const goneText = missing => missing.length === 1 ? `${missing[0].slice(0, 20)} gibt es auf diesem Board nicht (mehr).`
  : `${missing.slice(0, 5).map(x => x.slice(0, 20)).join(', ')}${missing.length > 5 ? ' …' : ''} gibt es auf diesem Board nicht (mehr).`;

// the part of the screen that is not covered by bars and open panels
function stage() {
  const box = { x0: miniInset, y0: BAR, x1: vp.clientWidth, y1: vp.clientHeight };
  for (const sel of ['#buddy-space', '#buddy-review']) {
    const el = $(sel);
    if (!el || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (r.width > innerWidth * 0.7) box.y1 = Math.min(box.y1, r.top);
    else box.x1 = Math.min(box.x1, r.left);
  }
  const bar = $('#scene-bar');
  if (bar && !bar.hidden) box.y1 = Math.min(box.y1, bar.getBoundingClientRect().top);
  return box;
}

/* options: mark (highlight, default yes), hold (until the next one), back (remember where we were), missing (numbers
   that lead nowhere) */
function goTo(ids, { mark = true, hold = false, back = true, missing = [], select = ids.length === 1 } = {}) {
  const found = ids.filter(id => items.has(id));
  const gone = [...missing, ...ids.filter(id => !items.has(id)).map(() => 'Der Eintrag')];
  if (gone.length) toast(goneText(gone), 4500, true);
  if (!found.length) return false;
  if (found.length === 1 && items.get(found[0]).type === 'topic') {
    openSpace('agenda', { topic: found[0] });
    return true;
  }
  if (back) {
    navBack.push({ view: { ...view }, sel });
    if (navBack.length > 30) navBack.shift();
  }
  const wanted = new Set();
  for (const id of found) {
    const it = items.get(id);
    if (it.type === 'topic') refsOf(it).forEach(x => items.has(x) && wanted.add(x));
    else wanted.add(id);
    // an analysis is where its notes are
    if (it.type === 'group') groupMembers(id).forEach(x => wanted.add(x));
  }
  // whoever wants to see something else leaves the scene
  if (sceneNow() && [...wanted].some(id => sceneHides(id) || sceneHides(cardOf(id)))) endScene({ stay: true });
  navShown = new Set([...wanted].filter(id => ['meta', 'group'].includes(items.get(id).type)));
  for (const id of wanted) {
    const ends = it => (it?.type === 'ref' ? [cardOf(it.src?.id), cardOf(it.dst?.id)] : [cardOf(id)]);
    if (!['meta', 'group'].includes(items.get(id).type)) for (const c of ends(items.get(id))) if (items.get(c)?.hidden) (runOf.has(c) ? runCards(runOf.get(c)) : [c]).forEach(x => peeked.add(x));
  }
  if (select) sel = found[0];
  else if (sel && !wanted.has(sel)) sel = null;
  clearTimeout(navT);
  navHits = new Map(mark ? [...wanted].map(id => [id, true]) : []);
  navSticky = hold;
  if (mark && !hold) navT = setTimeout(() => { navHits.clear(); drawHits(); }, 3500);
  render();
  const go = () => showRects([...wanted]);
  go();
  // heights and lines settle with the next picture
  requestAnimationFrame(() => { if ([...wanted].every(id => items.has(id))) go(); });
  renderBack();
  return true;
}
function showRects(ids) {
  const rects = ids.map(id => (items.get(id)?.role === 'abschnitt' && sel !== id && ids.length === 1
    ? sectionRect(id) : anchorRect(id, new Set()))).filter(Boolean);
  if (!rects.length) return;
  const box = { x0: Math.min(...rects.map(r => r.x)), y0: Math.min(...rects.map(r => r.y)), x1: Math.max(...rects.map(r => r.x + r.w)), y1: Math.max(...rects.map(r => r.y + r.h)) };
  const s = stage(), W = s.x1 - s.x0 - 32, H = s.y1 - s.y0 - 48, w = box.x1 - box.x0, h = box.y1 - box.y0;
  // closer only from far away, further out only as far as needed and as long as it can still be read
  let z = view.s < 0.45 ? 0.8 : view.s;
  if (rects.length > 1) z = Math.min(z, Math.max(0.35, Math.min(W / w, H / h)));
  else if (w * z > W && w <= NOTE_W + 40) z = W / w;
  const x = w * z <= W ? (s.x0 + s.x1) / 2 - (box.x0 + w / 2) * z : s.x0 + 16 - box.x0 * z;
  const y = h * z <= H ? (s.y0 + s.y1) / 2 - (box.y0 + h / 2) * z : s.y0 + 28 - (rects.length > 1 ? rects[0].y : box.y0) * z;
  cancelAnimationFrame(animT);
  animateTo({ s: z, x, y });
}
function sectionRect(id) {
  const el = world.querySelector(`.secw[data-sec="${CSS.escape(id)}"]`);
  return el ? wrect(el) : anchorRect(id, new Set());
}
/* The highlight is drawn on top, so that neither a new rendering nor an edit takes it away or restarts it. */
function drawHits() {
  let box = $('#hits');
  if (!box) {
    if (!navHits.size) return;
    box = document.createElement('div');
    box.id = 'hits';
    world.append(box);
  }
  box.classList.toggle('hold', navSticky);
  const rects = [...navHits.keys()].filter(id => items.has(id)).map(id => (items.get(id).role === 'abschnitt' ? sectionRect(id) : anchorRect(id, new Set()))).filter(Boolean);
  while (box.children.length > rects.length) box.lastChild.remove();
  rects.forEach((r, i) => {
    const el = box.children[i] || box.appendChild(document.createElement('i'));
    el.style.cssText = `left:${r.x - 4}px;top:${r.y - 4}px;width:${r.w + 8}px;height:${r.h + 8}px`;
  });
}
function clearHits() {
  navHits.clear();
  navSticky = false;
  drawHits();
}
function goBack() {
  const last = navBack.pop();
  if (!last) return;
  clearHits();
  navShown.clear();
  sel = items.has(last.sel) ? last.sel : null;
  render();
  animateTo(last.view);
  renderBack();
}
function renderBack() {
  const b = $('#navback');
  if (b) b.hidden = !navBack.length;
}

/* ---- several cards side by side ---- */
function openCompare(ids) {
  const cards = [...new Set(ids.map(id => (items.get(id)?.type === 'meta' ? id : cardOf(id))).filter(id => items.has(id)))].slice(0, 6);
  if (cards.length < 2) return toast('Zum Vergleichen braucht es zwei Karten.', 4000, true);
  const el = $('#compare');
  el.innerHTML = `<header>${ic('l:columns-2')}<b>Vergleich</b><span class="sp"></span><button data-act="compareGo" title="Auf dem Board zeigen" aria-label="Auf dem Board zeigen">${ic('go')}</button><button data-act="compareClose" title="Schließen" aria-label="Schließen">${ic('x')}</button></header><div class="cols">${cards.map(id => {
    const it = items.get(id), said = it.type === 'card';
    const who = said ? pname(ab(it.by)) : `${META_KINDS[metaKind(it)][0]} · ${isBuddy(it) ? 'Buddy' : pname(ab(it.by))}`;
    // what was said and what was written about it never look the same
    return `<article class="${said ? 'said' : 'about'}" style="--pc:${said ? pc(ab(it.by)) : isBuddy(it) ? 'var(--buddy-green)' : pc(ab(it.by))}"><h3>${said ? '' : ic(META_KINDS[metaKind(it)][1])}<b>${esc(who)}</b><button class="no" data-act="go" data-id="${esc(id)}" title="Hingehen">${noLabel(it)}</button></h3>${it.title ? `<h4>${esc(it.title)}</h4>` : ''}<p>${esc(it.text || '')}</p></article>`;
  }).join('')}</div>`;
  el.dataset.ids = cards.join(' ');
  el.hidden = false;
}

/* ---- choosing several cards ---- */
let pickMode = false, pickLast = null;
function pick(id, range = false) {
  const it = items.get(id);
  if (it?.type !== 'card' || it.draft || it.transcription) return;
  if (range && (pickLast || sel)) {
    const all = flowItems().filter(x => !x.draft && !x.transcription).map(x => x.id), [a, b] = [all.indexOf(pickLast || sel), all.indexOf(id)].sort((x, y) => x - y);
    all.slice(Math.max(0, a), b + 1).forEach(x => picked.add(x));
  } else {
    if (!picked.size && sel && sel !== id && isTalk(items.get(sel) || {})) picked.add(sel);
    if (!picked.delete(id)) picked.add(id);
  }
  pickLast = id;
  sel = null;
  pickMode = picked.size > 0;
  render();
}
function pickNone() {
  picked.clear();
  pickMode = false;
  pickLast = null;
  render();
}
const inOrder = ids => { const at = new Map(flowItems().map((it, i) => [it.id, i])); return [...ids].sort((a, b) => at.get(a) - at.get(b)); };
function renderPicked() {
  for (const id of picked) if (!items.has(id)) picked.delete(id);
  const el = $('#pickbar');
  el.hidden = !picked.size;
  if (!picked.size) return void (pickMode = false);
  const all = [...picked], hidden = all.some(id => items.get(id).hidden), b = (a, i, t, x = '') => `<button data-act="${a}" title="${t}" aria-label="${t}" ${x}>${ic(i)}</button>`;
  setMarkup(el, `<b>${all.length}</b>${b('pickAsk', 'bot', 'Buddy fragen')}${b('pickCompare', 'l:columns-2', 'Vergleichen', all.length > 1 && all.length < 7 ? '' : 'disabled')}${
    b('pickMerge', 'l:merge', 'Zusammenführen', joinProblem(inOrder(all)) ? 'disabled' : '')}${b('pickTopic', 'l:list-checks', 'Als Gesprächsthema vormerken')}${
    b('pickHide', 'eyeoff', 'Ausblenden')}${hidden ? b('pickShow', 'eye', 'Einblenden') : ''}${b('pickNone', 'x', 'Auswahl aufheben')}`);
}
// a quick look; the server checks everything again
function joinProblem(ids) {
  if (ids.length < 2) return 'invalid';
  const cards = ids.map(id => items.get(id)), flow = flowItems().filter(x => !x.draft && !x.transcription).map(x => x.id), at = flow.indexOf(ids[0]);
  if (!cards.every(isTalk) || ids.some((id, i) => flow[at + i] !== id)) return 'not_neighbours';
  if (cards.some(c => ab(c.by) !== ab(cards[0].by))) return 'other_speaker';
  return cards.some(c => (c.hidden || '') !== (cards[0].hidden || '')) ? 'other_visibility' : '';
}
const JOIN_PROBLEMS = {
  not_neighbours: 'Nur Karten, die direkt aufeinander folgen, lassen sich zusammenführen.', other_speaker: 'Die Karten sind von verschiedenen Personen.',
  other_section: 'Die Karten liegen in verschiedenen Abschnitten.', other_visibility: 'Ein Teil der Karten ist ausgeblendet.',
  other_role: 'Die Karten haben verschiedene Arten.', not_joinable: 'Abschnitte und Zeitpunkte lassen sich nicht zusammenführen.',
  linked_together: 'Zwischen den Karten gibt es eine beschriftete Referenz. Sie ginge verloren.', too_long: 'Zusammen wären die Karten zu lang.'
};
async function mergeCards(ids) {
  const board = cur;
  try {
    const { id, historyId } = await api('POST', `boards/${board}/merge`, { ids });
    if (cur !== board) return;
    recordBuddyHistory(historyId);
    picked.clear();
    sel = id;
    render();
  } catch (e) {
    toast(JOIN_PROBLEMS[e] || 'Zusammenführen hat nicht geklappt.', 5000, true);
  }
}

/* ---- the menu of an entry: right click, long press or the button with the three dots ---- */
let ctx = null; // { ids, kind }
function openCtx(ids, x, y) {
  const it = items.get(ids[0]);
  if (!it || !me) return;
  const kind = ids.length > 1 ? 'cards' : it.type === 'card' ? (it.role === 'abschnitt' ? 'section' : 'card') : it.type;
  if (!['card', 'cards', 'section', 'meta', 'group', 'topic'].includes(kind)) return;
  ctx = { ids, kind, x, y };
  drawCtx();
}
function drawCtx(part = '') {
  const { ids, kind, x, y } = ctx, it = items.get(ids[0]), pop = $('#pop');
  if (!it) return void (pop.hidden = true);
  const row = (op, i, t, v = '', x2 = '') => `<button data-act="ctxDo" data-op="${op}" data-v="${v}" ${x2}><i class="chk">${ic(i)}</i>${t}</button>`;
  const flow = flowItems().filter(c => !c.draft && !c.transcription), at = flow.findIndex(c => c.id === ids[0]);
  const near = d => { const n = flow[at + d]; return kind === 'card' && n && !joinProblem(d < 0 ? [n.id, ids[0]] : [ids[0], n.id]) ? n : null; };
  let h = '';
  if (part === 'hide') h = Object.entries(HIDE_REASONS).map(([k, t]) => row('hide', k === 'other' ? 'eyeoff' : { meta_conversation: 'l:message-circle-question', transcription_review: 'l:spell-check', technical: 'l:settings-2', invalid_transcription: 'broken', off_topic: 'x' }[k], k === 'other' ? 'Ohne Angabe' : t, k)).join('');
  else if (part === 'sect') h = Object.entries(SECTS).map(([k, [t, i]]) => row('sect', i, t, k, `aria-pressed="${sectOf(it) === k}"`)).join('');
  else if (part === 'ask') h = `${buddyTasks(kind).map(t => row('task', 'l:' + t.icon, esc(t.name), t.id)).join('')}<textarea id="ctx-task" rows="2" maxlength="4000" placeholder="Eigener Auftrag …" aria-label="Eigener Auftrag"></textarea>${row('ownTask', 'boardcopy', 'Für Buddy kopieren')}`;
  else {
    const topic = !['topic'].includes(kind) && row('topic', 'l:list-checks', 'Als Gesprächsthema vormerken');
    h = (kind === 'group' ? row('tour', 'l:footprints', 'Schrittweise ansehen') : '') + row('ask', 'bot', 'Buddy fragen …') + (topic || '');
    if (['card', 'cards', 'section'].includes(kind)) {
      h += '<hr>' + (kind === 'card' ? row('pick', 'doublecheck', 'Mehrere auswählen') : '') +
        (near(-1) ? row('join', 'l:merge', 'Mit voriger zusammenführen', '-1') : '') + (near(1) ? row('join', 'l:merge', 'Mit nächster zusammenführen', '1') : '') +
        (kind === 'section' ? row('sectMenu', SECTS[sectOf(it)][1], 'Art: ' + SECTS[sectOf(it)][0]) : '') +
        (it.hidden ? row('show', 'eye', 'Einblenden') : row('hideMenu', 'eyeoff', kind === 'section' ? 'Abschnitt ausblenden …' : 'Ausblenden …'));
    }
    if (noLabel(it) && ids.length === 1) h += '<hr>' + row('link', 'link', `Link zu ${noLabel(it)} kopieren`);
  }
  pop.innerHTML = `<div class="menu ctxmenu">${h}</div>`;
  pop.dataset.kind = 'ctx';
  pop.hidden = false;
  pop.style.left = clamp(x, 8, Math.max(8, innerWidth - pop.offsetWidth - 8)) + 'px';
  pop.style.top = clamp(y, 8, Math.max(8, innerHeight - pop.offsetHeight - 8)) + 'px';
}
const ctxActions = {
  hideMenu: () => drawCtx('hide'),
  sectMenu: () => drawCtx('sect'),
  ask: () => { buddyTaskList().then(() => drawCtx('ask')).catch(buddyFail); },
  hide: v => { hideCards(ctx.ids, v); },
  show: () => hideCards(ctx.ids, ''),
  sect: v => { patch(ctx.ids[0], { sect: v === 'conversation' ? '' : v }); render(); },
  pick: () => { sel = null; pick(ctx.ids[0]); },
  join: v => {
    const flow = flowItems().filter(c => !c.draft && !c.transcription), at = flow.findIndex(c => c.id === ctx.ids[0]);
    void mergeCards(v === '1' ? [ctx.ids[0], flow[at + 1].id] : [flow[at - 1].id, ctx.ids[0]]);
  },
  topic: () => addTopic({ refs: ctx.ids, title: excerpt(ctx.ids[0]) }),
  tour: () => startTour(ctx.ids[0]),
  task: v => askBuddy(ctx.ids, v),
  ownTask: () => askBuddy(ctx.ids, $('#ctx-task').value.trim()),
  link: () => copyLink(ctx.ids[0])
};
function copyLink(id) {
  const url = new URL('/', location.origin);
  url.searchParams.set('b', cur);
  url.searchParams.set('c', noLabel(items.get(id)) || id);
  void copyText(url.href, 'Direktlink kopiert');
}

/* ---- the number of cards in the header ---- */
function openCardMenu() {
  const { total, visible, hidden } = cardCount(), pop = $('#pop');
  const why = new Map();
  for (const it of hidden) why.set(reasonOf(it), (why.get(reasonOf(it)) || 0) + 1);
  const line = (t, n) => `<li><span>${t}</span><b>${n}</b></li>`;
  pop.innerHTML = `<div class="menu cardmenu"><ul>${line('Sichtbar', visible)}${[...why].map(([k, n]) => line(k === 'other' ? 'Ausgeblendet, ohne Angabe' : HIDE_REASONS[k], n)).join('')}${
    total - visible - hidden.length ? line('Vom Fokusfilter abgeschwächt', total - visible - hidden.length) : ''}${line('Gesamt', total)}</ul>${
    hidden.length || showHidden ? `<hr><button data-act="showHidden" aria-pressed="${showHidden}"><i class="chk">${showHidden ? ic('check') : ''}</i>Ausgeblendete hier anzeigen</button>` : ''}${
    focusF.size ? `<button data-act="focus" data-v=""><i class="chk">${ic('filter')}</i>Fokusfilter aufheben</button>` : ''}</div>`;
  pop.dataset.kind = 'cards';
  pop.hidden = false;
  placePop($('[data-act="cards"]'));
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const id = b.dataset.id, near = b.getBoundingClientRect();
  switch (b.dataset.act) {
    case 'navback': return goBack();
    case 'hidrun': {
      const ids = runCards(id), open = b.getAttribute('aria-expanded') === 'true';
      if (open && showHidden) showHidden = false;
      ids.forEach(x => (open ? peeked.delete(x) : peeked.add(x)));
      if (open && ids.includes(cardOf(sel))) sel = null;
      return render();
    }
    case 'unhiderun': return hideCards(runCards(id), '');
    case 'cards': return !$('#pop').hidden && $('#pop').dataset.kind === 'cards' ? void ($('#pop').hidden = true) : openCardMenu();
    case 'showHidden':
      showHidden = !showHidden;
      if (!showHidden) peeked.clear();
      render();
      return openCardMenu();
    case 'ctx': return !$('#pop').hidden && $('#pop').dataset.kind === 'ctx' ? void ($('#pop').hidden = true) : openCtx([id], near.left, near.bottom + 6);
    case 'ctxDo': {
      const keep = ['hideMenu', 'sectMenu', 'ask'].includes(b.dataset.op);
      if (!keep) $('#pop').hidden = true;
      return ctxActions[b.dataset.op]?.(b.dataset.v);
    }
    case 'pickNone': return pickNone();
    case 'pickMerge': return void mergeCards(inOrder(picked));
    case 'pickCompare': return openCompare(inOrder(picked));
    case 'pickTopic': addTopic({ refs: inOrder(picked), title: excerpt(inOrder(picked)[0]) }); return pickNone();
    case 'pickHide': ctx = { ids: inOrder(picked), kind: 'cards', x: near.left, y: near.top - 230 }; return drawCtx('hide');
    case 'pickShow': return hideCards([...picked], '');
    case 'pickAsk': ctx = { ids: inOrder(picked), kind: 'cards', x: near.left, y: near.top - 330 }; return ctxActions.ask();
    case 'compareClose': return void ($('#compare').hidden = true);
    case 'compareGo': {
      const ids = $('#compare').dataset.ids.split(' ');
      $('#compare').hidden = true;
      return goTo(ids);
    }
  }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#compare').hidden) $('#compare').hidden = true;
  else if (picked.size) pickNone();
  else if (navSticky) clearHits();
});
// what a press on the canvas is about
const entryAt = t => t.closest('.cb')?.dataset.cmt || t.closest('.it')?.dataset.id || '';
function ctxAt(target, x, y) {
  const id = entryAt(target);
  if (id && !items.get(id)?.draft) openCtx(picked.has(id) && picked.size > 1 ? inOrder(picked) : [id], x, y);
}
let pressT = 0;
vp.addEventListener('pointerdown', e => {
  clearTimeout(pressT);
  if (e.pointerType !== 'touch' || !e.isPrimary || !entryAt(e.target) || e.target.closest('button,[contenteditable],textarea,input')) return;
  const { clientX: x, clientY: y, target } = e;
  pressT = setTimeout(() => {
    if (moved || pinch) return;
    cancelDrag?.();
    ctxAt(target, x, y);
  }, 550);
}, true);
for (const type of ['pointerup', 'pointercancel']) vp.addEventListener(type, () => clearTimeout(pressT), true);
vp.addEventListener('pointermove', () => { if (moved) clearTimeout(pressT); }, true);
// choosing with Shift, or with every press while something is chosen already
vp.addEventListener('pointerdown', e => {
  if (e.button !== 0 || linkFrom || !(e.shiftKey || pickMode)) return;
  const el = e.target.closest('#flow .it'), id = el?.dataset.id;
  // Shift extends the selection of the text that is being written
  if (e.target.closest('[contenteditable],textarea,input')?.contains(document.activeElement)) return;
  if (!id || (e.target.closest('button,[contenteditable],textarea,input') && !e.shiftKey) || !isTalk(items.get(id) || {})) return;
  e.preventDefault();
  e.stopPropagation();
  pick(id, e.shiftKey);
}, true);
