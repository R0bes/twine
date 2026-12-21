/* ================= meta objects: comments and analyses beside the conversation ================= */
/* They are not conversation cards and never take part in the chronological order. The data model is described in
   server/meta-objects.js. Unless somebody has placed a note by hand (px/py), its position is worked out here from
   the cards it refers to, on every render and without being stored. */
const META_KINDS = {
  kommentar: ['Kommentar', 'l:message-square'],
  beobachtung: ['Beobachtung', 'l:eye'],
  hypothese: ['Hypothese', 'l:brain'],
  klaerung: ['Klärungsfrage', 'l:circle-help'],
  erkenntnis: ['Erkenntnis', 'l:lightbulb'],
  vorschlag: ['Handlungsvorschlag', 'l:route']
};
// Where something stands in the talk between the two people; "Besprochen" does not mean that they agree.
const STATUSES = {
  open: ['Offen', 'l:circle'],
  discussing: ['In Besprechung', 'l:messages-square'],
  discussed: ['Besprochen', 'l:circle-check'],
  archived: ['Archiviert', 'l:archive']
};
const statusOf = it => (STATUSES[it?.status] ? it.status : 'open');
const statusIcon = s => `<span class="stat s-${s}" title="${STATUSES[s][0]}">${ic(STATUSES[s][1])}</span>`;
const META_PRIOS = { hoch: ['Hoch', 3], mittel: ['Mittel', 2], niedrig: ['Niedrig', 1] };
// Suggestions only: a tag is any short text.
const META_TAGS = ['Kommunikation', 'Bedürfnisse', 'Emotionen', 'Konfliktdynamik', 'Missverständnisse', 'Gemeinsamkeiten',
  'Widersprüche', 'Vereinbarungen', 'Offene Punkte'];
const NOTE_W = 230;
const metaKind = n => (META_KINDS[n.kind] ? n.kind : 'kommentar');
const isBuddy = n => n.origin === 'buddy';
const refsOf = n => (Array.isArray(n.refs) ? n.refs : []);
const tagsOf = n => (Array.isArray(n.tags) ? n.tags.filter(t => typeof t === 'string' && t) : []);
const groupOf = n => (items.get(n.group)?.type === 'group' ? n.group : '');
const notesOn = id => byType('meta').filter(n => refsOf(n).includes(id)).sort(byAge);
const byAge = (a, b) => num(a.ts) - num(b.ts) || num(a.no) - num(b.no);
// a reply belongs to exactly one other note and stands below it
const parentOf = n => (refsOf(n).length === 1 && items.get(n.refs[0])?.type === 'meta' ? n.refs[0] : '');
const prioIcon = p => `<span class="prio p${META_PRIOS[p][1]}" title="Priorität: ${META_PRIOS[p][0]}"><i></i><i></i><i></i></span>`;

/* ---- permanent numbers: K12 card, R3 reference, M7 note, A2 analysis, T4 topic ---- */
const NO_PREFIX = { card: 'K', ref: 'R', meta: 'M', group: 'A', topic: 'T' };
const noLabel = it => (it && NO_PREFIX[it.type] && it.no ? NO_PREFIX[it.type] + it.no : '');
function findByNo(text) {
  const m = /^\s*([KRMAT])(\d{1,7})\s*$/i.exec(text || '');
  if (!m) return null;
  const type = Object.keys(NO_PREFIX).find(k => NO_PREFIX[k] === m[1].toUpperCase());
  const no = Number(m[2]);
  return [...items].find(([, it]) => it.type === type && it.no === no)?.[0] ||
    // a card that was joined with another one is found there
    (type === 'card' && [...items].find(([, it]) => Array.isArray(it.merged) && it.merged.some(x => x.no === no))?.[0]) || null;
}
const withRefLinks = html => html.replace(/(^|[^\w&#;/])([KMRAT]\d{1,6})(?![\w;])/g, (all, before, no) => {
  const id = findByNo(no);
  return id ? `${before}<button class="nolink" data-act="go" data-id="${esc(id)}" title="${esc(excerpt(id))}">${no}</button>` : all;
});

/* ---- what is shown: kept per board and device, never part of the board ---- */
const META_VIEW = { off: false, dim: false, lines: 'all', size: 'auto', origin: [], kind: [], prio: [], tag: [], status: [], group: [], sect: [], hide: [], fold: [] };
let metaViewOf = null, metaViewNow = null;
function metaView() {
  if (metaViewOf !== cur || !metaViewNow) {
    let saved = {};
    try { saved = JSON.parse(lsG('tw-meta-' + cur) || '{}') || {}; } catch (e) {}
    metaViewNow = Object.fromEntries(Object.entries(META_VIEW).map(([k, v]) =>
      [k, typeof saved[k] === typeof v && Array.isArray(saved[k]) === Array.isArray(v) ? saved[k] : clone(v)]));
    metaViewOf = cur;
  }
  return metaViewNow;
}
function setMetaView(change) {
  Object.assign(metaView(), change);
  lsS('tw-meta-' + cur, JSON.stringify(metaViewNow));
}
const META_FACETS = {
  origin: n => [isBuddy(n) ? 'buddy' : 'human'],
  kind: n => [metaKind(n)],
  prio: n => [META_PRIOS[n.prio] ? n.prio : 'none'],
  tag: tagsOf,
  status: n => [statusOf(n)],
  group: n => [groupOf(n) || 'none'],
  sect: n => [...new Set(refsOf(n).map(id => sectionIdOf(cardOf(id))).filter(Boolean))]
};
// the card something hangs on
function cardOf(id, depth = 0) {
  const it = items.get(id);
  if (!it || depth > 5) return '';
  if (it.type === 'card') return id;
  if (it.type === 'hl') return it.on;
  if (it.type === 'ref') return cardOf(it.src?.id, depth + 1);
  return refsOf(it).map(x => cardOf(x, depth + 1)).find(Boolean) || '';
}
// Many notes are easier to survey when only the one that is being read is shown in full.
const metaCompact = () => metaView().size === 'compact' || (metaView().size === 'auto' && byType('meta').length > 30);
const metaFiltered = v => Object.keys(META_FACETS).some(f => v[f].length);
const metaMatches = (n, v) => Object.entries(META_FACETS).every(([f, of]) => !v[f].length || of(n).some(x => v[f].includes(x)));

// Threads with their state: 'on', 'dim', or left out. The selected note is always there, so that it can be found.
function visibleThreads() {
  const v = metaView(), notes = byType('meta').sort(byAge), byId = new Map(notes.map(n => [n.id, n]));
  const rootOf = n => {
    const seen = new Set();
    while (parentOf(n) && byId.has(parentOf(n)) && !seen.has(n.id)) {
      seen.add(n.id);
      n = byId.get(parentOf(n));
    }
    return n;
  };
  const threads = new Map();
  for (const n of notes) {
    const root = rootOf(n);
    if (!threads.has(root.id)) threads.set(root.id, { root, list: [] });
    if (n !== root) threads.get(root.id).list.push(n);
  }
  const out = [];
  for (const { root, list } of threads.values()) {
    const all = [root, ...list], shown = all.some(n => sceneShows(n.id)), chosen = shown || all.some(n => n.id === sel || navShown.has(n.id));
    if (all.every(n => sceneHides(n.id))) continue;
    const matches = all.some(n => metaMatches(n, v)), group = groupOf(root);
    const away = v.off || (!v.status.includes('archived') && all.every(n => statusOf(n) === 'archived')) || (group && (v.hide.includes(group) || v.fold.includes(group))) || (!matches && !v.dim);
    if (away && !chosen) continue;
    // replies in the order of the conversation: each directly after what it answers
    const ordered = [], add = (id, seen) => list.filter(n => parentOf(n) === id && !seen.has(n.id)).forEach(n => {
      seen.add(n.id);
      ordered.push(n);
      add(n.id, seen);
    });
    add(root.id, new Set([root.id]));
    out.push({ root, replies: ordered, dim: (!matches && !chosen) || (!shown && sceneDims(root.id) === true) });
  }
  return out;
}
const metaShown = () => !metaView().off && byType('meta').length > 0;

/* ---- placement ---- */
/* Puts blocks beside the board: { id, h, ideal (wished top edge), fixed?: {x, y} }. Columns alternate between the right
   and the left side; one further away costs as much as standing that much higher or lower than wished. Blocks are
   placed one after the other, so a later one takes what is free and never moves an earlier one. `memory` holds the
   column of every block and how far from its wished height it stood: what was there before keeps its place, whatever
   a filter takes away or brings back in between. */
function layoutNotes(blocks, { left, right, width = NOTE_W, indent = 24, gap = 10, top = 0, memory = new Map() }) {
  const step = width + indent + 16, columns = [];
  for (let i = 0; i < 8; i++) {
    const far = Math.floor(i / 2);
    columns.push({ x: i % 2 ? left - width - indent - far * step : right + far * step, cost: far * 420 + (i % 2 ? 320 : 0), taken: [] });
  }
  const at = new Map(), yields = new Set(); // yields: only out of the way of something placed by hand, goes back later
  for (const b of blocks) if (b.fixed) {
    at.set(b.id, { x: b.fixed.x, y: b.fixed.y });
    for (const c of columns)
      if (b.fixed.x < c.x + width + indent && c.x < b.fixed.x + width + indent) c.taken.push([b.fixed.y, b.fixed.y + b.h, true]);
  }
  const nearest = (taken, ideal, h) => {
    const free = y => y >= top && taken.every(([a, z]) => y >= z + gap || y + h + gap <= a);
    const options = [Math.max(top, ideal), ...taken.flatMap(([a, z]) => [z + gap, a - gap - h])].filter(free);
    return options.sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal) || b - a)[0];
  };
  const put = (b, i, y) => {
    if (!yields.has(b.id)) memory.set(b.id, { i, off: y - b.ideal });
    columns[i].taken.push([y, y + b.h]);
    at.set(b.id, { x: Math.round(columns[i].x), y: Math.round(y) });
  };
  for (const b of blocks) if (!b.fixed && memory.has(b.id)) {
    const { i, off } = memory.get(b.id), y = Math.max(top, b.ideal + off);
    const clash = columns[i].taken.find(([a, z]) => y < z + gap && y + b.h + gap > a);
    if (!clash) put(b, i, y);
    else if (clash[2]) yields.add(b.id);
  }
  for (const b of blocks) if (!b.fixed && !at.has(b.id)) {
    let best = null;
    columns.forEach((c, i) => {
      const y = nearest(c.taken, b.ideal, b.h);
      const cost = Math.abs(y - b.ideal) + c.cost - (memory.get(b.id)?.i === i ? 160 : 0);
      if (!best || cost < best.cost) best = { i, y, cost };
    });
    put(b, best.i, best.y);
  }
  return at;
}

/* ---- lines ---- */
function tetherD(r, x, y) {
  const sy = r.y + Math.min(r.h / 2, 18), ey = y + 14;
  const [sx, ex] = x >= r.x + r.w ? [r.x + r.w, x] : x + NOTE_W <= r.x ? [r.x, x + NOTE_W] : [r.x + r.w / 2, x + NOTE_W / 2];
  const mx = (sx + ex) / 2;
  return `M${sx},${sy} C${mx},${sy} ${mx},${ey} ${ex},${ey}`;
}

/* ---- markup ---- */
let metaPane = ''; // what is open in the selected note: 'kind' or 'tags'
function noteHTML(n) {
  const prop = propOf.get(n.id), own = sel === n.id && !prop, kind = metaKind(n), [name, icon] = META_KINDS[kind], edit = own && me;
  const chip = `<span class="mi mk-${kind}" title="${name}">${ic(icon)}</span>`;
  const who = isBuddy(n) ? `${chip}<b>${name}</b><span class="from" title="Von Buddy">${ic('bot')}</span>`
    : `${chip}<b>${esc(pname(ab(n.by)))}</b>${kind === 'kommentar' ? '' : `<span class="mk">${name}</span>`}`;
  const act = (a, i, t, x = '') => `<button data-act="${a}" data-id="${esc(n.id)}" title="${t}" aria-label="${t}" ${x}>${ic(i)}</button>`;
  let h = `<div class="mh">${who}<span class="sp"></span>${statusOf(n) === 'open' ? '' : statusIcon(statusOf(n))}${
    META_PRIOS[n.prio] ? prioIcon(n.prio) : ''}${noLabel(n) ? `<button class="no" data-act="copyNo" data-id="${esc(n.id)}" title="Nummer kopieren">${noLabel(n)}</button>` : ''}</div>`;
  h += edit
    ? `<div class="ctx" data-cedit="${esc(n.id)}" data-key="cedit:${esc(n.id)}" contenteditable="${CE}" role="textbox" aria-multiline="true" aria-label="Text">${esc(n.text)}</div>`
    : `<div class="ctx">${withRefLinks(esc(n.text))}</div>`;
  const tags = tagsOf(n);
  if (tags.length || (edit && metaPane === 'tags'))
    h += `<div class="tags">${tags.map(t => `<span class="tag">${esc(t)}${edit && metaPane === 'tags'
      ? `<button data-act="metaTag" data-id="${esc(n.id)}" data-v="${esc(t)}" aria-label="${esc(t)} entfernen">${ic('x')}</button>` : ''}</span>`).join('')}</div>`;
  if (prop) return h + `<div class="prop-row">${proposalButtons(prop)}</div>`;
  if (!own) return h;
  // one reply target needs no list, several references do
  const refs = refsOf(n).filter(id => items.has(id));
  if (refs.length && !parentOf(n))
    h += `<ul class="mrefs">${refs.map(id => `<li><button data-act="go" data-id="${esc(id)}" title="Hingehen"><b>${esc(noLabel(items.get(id)))}</b> ${esc(excerpt(id))}</button>${
      me ? `<button data-act="metaUnref" data-id="${esc(n.id)}" data-v="${esc(id)}" title="Bezug entfernen" aria-label="Bezug entfernen">${ic('x')}</button>` : ''}</li>`).join('')}</ul>`;
  if (!me) return h;
  if (metaPane === 'kind')
    h += `<div class="mp">${Object.entries(META_KINDS).map(([k, [t, i]]) => act('metaKind', i, t, `data-v="${k}" aria-pressed="${k === kind}"`)).join('')}</div>` +
      `<div class="mp">${Object.keys(META_PRIOS).map(p => `<button data-act="metaPrio" data-id="${esc(n.id)}" data-v="${p}" aria-pressed="${n.prio === p}" aria-label="Priorität ${META_PRIOS[p][0]}">${prioIcon(p)}</button>`).join('')}</div>` +
      `<div class="mp">${Object.entries(STATUSES).map(([k, [t, i]]) => act('metaStatus', i, t, `data-v="${k}" aria-pressed="${k === statusOf(n)}"`)).join('')}</div>`;
  if (metaPane === 'tags') {
    const known = [...new Set([...META_TAGS, ...byType('meta').flatMap(tagsOf)])].filter(t => !tags.includes(t));
    h += `<div class="tags add">${known.map(t => `<button class="tag" data-act="metaTag" data-id="${esc(n.id)}" data-v="${esc(t)}">${esc(t)}</button>`).join('')}</div>` +
      `<input class="tagin" data-key="mtag" data-tagin="${esc(n.id)}" maxlength="40" placeholder="Eigener Tag …" aria-label="Eigener Tag">`;
  }
  h += `<div class="cacts">${act('metaPane', 'pen', 'Art, Priorität und Stand', `data-v="kind" aria-expanded="${metaPane === 'kind'}"`)}${
    act('metaPane', 'tag', 'Tags', `data-v="tags" aria-expanded="${metaPane === 'tags'}"`)}${
    act('metaLink', 'bez', 'Bezug hinzufügen')}${act('creply', 'msg', 'Antworten')}${
    act('ctx', 'l:ellipsis', 'Mehr')}${
    Number.isFinite(n.px) ? act('cback', 'revert', 'Wieder automatisch anordnen') : ''}<span class="sp"></span>${act('cdel', 'trash', 'Löschen')}</div>`;
  if (cmOpen === 'reply')
    h += `<textarea data-key="cm" data-cm="${esc(n.id)}" rows="1" placeholder="Antwort …" aria-label="Antwort"></textarea>`;
  return h;
}
function groupHTML(g, count, folded) {
  const prop = propOf.get(g.id);
  const act = (op, i, t) => prop ? '' : `<button data-act="metaGroup" data-op="${op}" data-id="${esc(g.id)}" title="${t}" aria-label="${t}">${ic(i)}</button>`;
  return `<div class="mh">${ic('bot')}<b>${esc(g.title || 'Analyse')}</b><span class="sp"></span><span class="mcount">${count}</span>${
    noLabel(g) ? `<button class="no" data-act="copyNo" data-id="${esc(g.id)}" title="Nummer kopieren">${noLabel(g)}</button>` : ''}${
    act('fold', folded ? 'cr' : 'cd', folded ? 'Aufklappen' : 'Einklappen')}${act('hide', 'eyeoff', 'Ausblenden')}${prop ? proposalButtons(prop) : ''}</div>`;
}

const cmtAnch = new Map(); // note id -> rectangles of what it refers to, as far as it is on the board
let noteColumns = new Map(), noteColumnsOf = null;
const propClass = id => { const p = propOf.get(id); return p ? ` bprop${p.isNew ? ' prop-new' : ''}${p.del ? ' prop-del' : ''}` : ''; };
const renderComments = () => withProposals(drawComments);
function drawComments() {
  const box = $('#cmts'), old = new Map([...box.children].filter(el => el.dataset.cmt).map(el => [el.dataset.cmt, el]));
  let count = 0;
  const finish = () => { while (box.children.length > count) box.lastChild.remove(); };
  cmtAnch.clear();
  world.querySelectorAll('.it.mref').forEach(el => el.classList.remove('mref'));
  if (noteColumnsOf !== cur) {
    noteColumnsOf = cur;
    noteColumns = new Map();
  }
  const v = metaView(), threads = visibleThreads();
  const members = new Map();
  for (const n of byType('meta')) if (groupOf(n)) members.set(groupOf(n), (members.get(groupOf(n)) || 0) + 1);
  const groups = byType('group').filter(g => members.has(g.id) && ((!v.off && !v.hide.includes(g.id)) || navShown.has(g.id)) && !sceneHides(g.id)).sort(byAge);
  box.classList.toggle('compact', metaCompact());
  if (!threads.length && !groups.length) return finish();

  // A line starts at the card itself; of several references the middle one decides where the note stands.
  const lineRects = n => refsOf(n).map(id => anchorRect(id, new Set())).filter(Boolean);
  const anchorOf = (n, seen = new Set()) => {
    if (seen.has(n.id)) return null;
    seen.add(n.id);
    const tops = refsOf(n).map(id => {
      const it = items.get(id);
      return it?.type === 'meta' ? anchorOf({ id, ...it }, seen) : it ? anchorRect(id, new Set())?.y : null;
    }).filter(Number.isFinite);
    // the most important reference comes first; it decides where the others are too far apart for one place
    if (tops.length && Math.max(...tops) - Math.min(...tops) > 900) return tops[0];
    tops.sort((a, b) => a - b);
    return tops.length ? tops[(tops.length - 1) >> 1] : null;
  };
  const placed = n => Number.isFinite(n.px) && Number.isFinite(n.py) ? { x: n.px, y: n.py } : null;
  const element = (id, cls, html, color) => {
    // a note that looks the same stays the same element: nothing is lost between pressing and releasing a button
    let el = old.get(id);
    if (!el || el.html !== html) {
      el = document.createElement('div');
      el.dataset.cmt = id;
      el.innerHTML = el.html = html;
    }
    el.className = 'cb ' + cls;
    el.style.setProperty('--pc', color);
    const there = box.children[count++];
    if (there !== el) box.insertBefore(el, there || null);
    return el;
  };
  let sv = box.querySelector('.ctl-lines');
  if (!sv) {
    sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sv.setAttribute('class', 'ctl-lines');
    box.prepend(sv);
  }
  count++;
  const blocks = [], parts = [];
  const block = (id, order, ideal, fixed) => {
    const b = { id, order, ideal, fixed, list: [], h: 0 };
    blocks.push(b);
    return b;
  };
  const add = (b, id, el, dx = 0) => {
    const part = { id, el, dx };
    b.list.push(part);
    parts.push(part);
  };
  const heads = new Map();
  for (const g of groups) {
    // all of its notes count, so that the title stays where it is whatever a filter shows
    const tops = groupMembers(g.id).map(id => anchorOf({ id, ...items.get(id) })).filter(Number.isFinite);
    const b = block(g.id, num(g.ts), tops.length ? Math.min(...tops) - 44 : FY, placed(g));
    add(b, g.id, element(g.id, 'mgroup meta-note' + propClass(g.id), groupHTML(g, members.get(g.id), v.fold.includes(g.id)), 'var(--buddy-green)'));
    heads.set(g.id, b);
  }
  for (const { root, replies, dim } of threads) {
    const y = anchorOf(root), fixed = placed(root);
    // what concerns the whole conversation stands together under the title of its analysis
    const b = !fixed && y === null && heads.get(groupOf(root)) || block(root.id, num(root.ts), y ?? FY, fixed);
    for (const n of [root, ...replies]) {
      const cards = refsOf(n).map(id => items.get(id)).filter(it => it?.type === 'card');
      const off = dim || (focusF.size > 0 && cards.length > 0 && cards.every(filtDim));
      const el = element(n.id, `mnote${isBuddy(n) ? ' meta-note' : ''}${sel === n.id ? ' csel' : ''}${off ? ' fdim' : ''}${propClass(n.id)}${
        refsOf(n).includes(sel) ? ' mrel' : ''}`, noteHTML(n), isBuddy(n) ? 'var(--buddy-green)' : pc(ab(n.by)));
      if (n !== root && placed(n)) add(block(n.id, num(n.ts), 0, placed(n)), n.id, el);
      else add(b, n.id, el, n === root ? 0 : 24);
    }
  }
  finish();
  // read all heights at once, then write all positions
  for (const p of parts) p.h = p.el.offsetHeight;
  for (const b of blocks) for (const p of b.list) {
    p.dy = b.h ? b.h + 6 : 0;
    b.h = p.dy + p.h;
  }
  blocks.sort((a, b) => a.order - b.order || a.ideal - b.ideal);
  const at = layoutNotes(blocks, { left: 0, right: FX + FW + 24 + sceneRoom(), top: FY, memory: noteColumns });
  const pos = new Map();
  for (const b of blocks) for (const p of b.list) {
    const { x, y } = at.get(b.id);
    pos.set(p.id, { x: x + p.dx, y: y + p.dy });
    p.el.style.left = x + p.dx + 'px';
    p.el.style.top = y + p.dy + 'px';
  }
  // the boxes are in place now, so notes about notes find their target too
  let lines = '';
  for (const p of parts) {
    const n = items.get(p.id);
    if (n.type !== 'meta') continue;
    const anchors = lineRects(n), { x, y } = pos.get(p.id);
    cmtAnch.set(p.id, anchors);
    const strong = sel === p.id || refsOf(n).includes(sel);
    if (sel === p.id) for (const id of refsOf(n))
      world.querySelector(`.it[data-id="${CSS.escape(items.get(id)?.on || id)}"]`)?.classList.add('mref');
    if (p.dx || (v.lines === 'sel' && !strong)) continue;
    // how much each reference counts here; without a word about it all count the same
    const weights = refsOf(n).filter(id => anchorRect(id, new Set())).map(id => Math.min(3, Math.max(0, num(n.weights?.[id]))) || 2);
    const near = anchors.reduce((best, r, i) => (Math.abs(r.y - y) < Math.abs(anchors[best].y - y) ? i : best), 0);
    anchors.forEach((r, i) => {
      const look = strong ? ' on' : i === near ? '' : ' far';
      lines += `<path class="tether w${weights[i] || 2}${look}${sceneShows(p.id) ? ' shown' : ''}${p.el.classList.contains('fdim') ? ' fdim' : ''}" data-teth="${esc(p.id)}" data-anchor="${i}" d="${tetherD(r, x, y)}" style="stroke:${isBuddy(n) ? 'var(--buddy-green)' : pc(ab(n.by))}"/>`;
    });
  }
  sv.innerHTML = lines;
}

/* ---- changes ---- */
function sendComment() {
  const t = document.querySelector('[data-key="cm"]');
  if (!t || !me) return;
  const text = t.value.trim();
  if (!text) return;
  t.value = '';
  cmOpen = false;
  const id = uid();
  put(id, { type: 'meta', bid: cur, origin: 'human', kind: 'kommentar', by: author(), text, refs: [t.dataset.cm], tags: [], prio: '', ts: Date.now() });
  if (metaView().off) setMetaView({ off: false });
  render();
}
// Connecting a note with something adds a reference to the note itself, there is no separate line to manage.
function addNoteRef(a, b) {
  const [note, target] = items.get(a)?.type === 'meta' ? [a, b] : [b, a];
  const n = items.get(note);
  if (items.get(target)?.type === 'group' || note === target) return null;
  if (!refsOf(n).includes(target)) patch(note, { refs: [...refsOf(n), target].slice(0, 30) });
  return note;
}
// Lets notes find their place again: those given, or everything that is visible.
function arrangeNotes(ids) {
  begin();
  for (const id of ids) {
    noteColumns.delete(id);
    if (Number.isFinite(items.get(id)?.px)) patch(id, { px: null, py: null });
  }
  commit();
  render();
}
const groupMembers = id => byType('meta').filter(n => n.group === id).map(n => n.id);
function metaAction(act, b) {
  const id = b.dataset.id, n = items.get(id), v = b.dataset.v, view = metaView();
  const toggle = (list, x) => (list.includes(x) ? list.filter(y => y !== x) : [...list, x]);
  if (act === 'copyNo') return void copyText(noLabel(n), noLabel(n) + ' kopiert');
  if (act === 'metaView') {
    const f = b.dataset.f;
    setMetaView(Array.isArray(view[f]) ? { [f]: toggle(view[f], v) } : { [f]: f === 'lines' ? (view.lines === 'all' ? 'sel' : 'all') : !view[f] });
  } else if (act === 'metaReset') setMetaView(clone(META_VIEW));
  else if (act === 'metaArrange') return arrangeNotes([...document.querySelectorAll('#cmts .cb:not(.fdim)')].map(el => el.dataset.cmt));
  else if (act === 'metaGroup') {
    const op = b.dataset.op;
    if (op === 'hide' || op === 'fold') setMetaView({ [op]: toggle(view[op], id) });
    else if (op === 'show') {
      setMetaView({ off: false, hide: view.hide.filter(x => x !== id) });
      return goTo([id]);
    } else if (op === 'arrange') return arrangeNotes([id, ...groupMembers(id)]);
    else if (op === 'del' && me) cascadeDelete(id);
  } else if (!me || n?.type !== 'meta') return;
  else if (act === 'metaPane') metaPane = metaPane === v ? '' : v;
  else if (act === 'metaKind') patch(id, { kind: v });
  else if (act === 'metaPrio') patch(id, { prio: n.prio === v ? '' : v });
  else if (act === 'metaStatus') patch(id, { status: v });
  else if (act === 'metaTag') patch(id, { tags: toggle(tagsOf(n), v).slice(0, 12) });
  else if (act === 'metaUnref') patch(id, { refs: refsOf(n).filter(x => x !== v) });
  else if (act === 'metaLink') return startLink(id);
  render();
}
