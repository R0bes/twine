/* ================= the Buddy workspace: analyses, notes, topics to talk about, connection ================= */
/* One panel beside the board. What the filters of the notes choose is shown on the board as well (metaView); only the
   search is about the list alone. */
let space = { tab: 'groups', q: '' };
let tour = null; // { id, at }: an analysis looked at note by note
let guide = null; // { id, step }: a topic talked through together
let topicEdit = null, spaceMore = false;
let spaceLink = null, linkSecret = null, linkLoading = false; // linkSecret: a token or code just made, shown once

const SPACE_TABS = [['groups', 'l:layers', 'Analysen'], ['notes', 'l:messages-square', 'Metaobjekte'], ['agenda', 'l:list-checks', 'Gesprächsthemen'], ['link', 'l:plug', 'Direkte Verbindung']];
const sbtn = (op, icon, t, x = '') => `<button data-space="${op}" title="${t}" aria-label="${t}" ${x}>${ic(icon)}</button>`;
const topicsOf = () => byType('topic').sort((a, b) => num(a.ord) - num(b.ord) || byAge(a, b));
const refChip = id => {
  const it = items.get(id);
  return it ? `<button class="refchip${it.hidden ? ' hid' : ''}" data-act="go" data-id="${esc(id)}" title="${esc(excerpt(id))}"${it.type === 'card' ? ` style="--pc:${pc(ab(it.by))}"` : ''}>${noLabel(it) || '„…“'}</button>` : '';
};
const refChips = ids => {
  const h = ids.map(refChip).join('');
  return h && `<div class="refchips">${h}${ids.length > 1 ? `<button class="refchip all" data-act="goAll" data-ids="${esc(ids.join(' '))}" title="Alle zusammen zeigen">${ic('l:scan')}</button>` : ''}</div>`;
};

// Nothing of another board is carried over.
let spaceBoard = null;
function freshSpace() {
  if (spaceBoard === cur) return;
  spaceBoard = cur;
  tour = guide = topicEdit = spaceLink = linkSecret = null;
  space.q = '';
}
function openSpace(tab, { topic } = {}) {
  freshSpace();
  if (tab) space.tab = tab;
  if (topic) topicEdit = topic;
  reviewOpen = false;
  $('#buddy-actions').hidden = false;
  $('#buddy-space').hidden = false;
  $('#pop').hidden = true;
  render();
  if (topic) $(`#buddy-space [data-topic="${CSS.escape(topic)}"]`)?.scrollIntoView({ block: 'nearest' });
}
function closeSpace() {
  $('#buddy-space').hidden = true;
  linkSecret = null;
  renderDock();
}
function renderSpace() {
  const el = $('#buddy-space');
  if (el.hidden) return;
  if (!me || !cur) return void (el.hidden = true);
  freshSpace();
  // what is being typed stays
  const at = document.activeElement;
  if (el.contains(at) && at.matches('input,textarea') && at.id !== 'space-q' && el.dataset.tab === space.tab) return;
  if (el.dataset.tab !== space.tab || el.dataset.board !== cur) {
    el.dataset.tab = space.tab;
    el.dataset.board = cur;
    el.innerHTML = `<header><div class="stabs" role="tablist">${SPACE_TABS.map(([k, i, t]) => `<button role="tab" data-space="tab" data-v="${k}" aria-selected="${k === space.tab}" title="${t}" aria-label="${t}">${ic(i)}</button>`).join('')}</div><b>${SPACE_TABS.find(x => x[0] === space.tab)[2]}</b><span class="sp"></span>${sbtn('close', 'x', 'Schließen')}</header>${
      space.tab === 'notes' ? `<label class="ssearch">${ic('search')}<input id="space-q" value="${esc(space.q)}" placeholder="Text, Nummer, Tag …" aria-label="Metaobjekte durchsuchen"></label>` : ''}<div class="sbody"></div>`;
  }
  setMarkup(el.querySelector('.sbody'), { groups: groupsHTML, notes: notesHTML, agenda: agendaHTML, link: linkHTML }[space.tab]());
}

/* ---- analyses ---- */
function groupsHTML() {
  if (tour) {
    const h = tourHTML();
    if (h) return h;
    tour = null;
  }
  const v = metaView(), groups = byType('group').filter(g => groupMembers(g.id).length).sort(byAge).reverse();
  if (!groups.length) return '<p class="empty">Noch keine Analyse. Buddys Antworten landen hier.</p>';
  const op = (g, o, i, t) => `<button data-act="metaGroup" data-op="${o}" data-id="${esc(g.id)}" title="${t}" aria-label="${t}">${ic(i)}</button>`;
  return `<ul class="mgroups">${groups.map(g => {
    const notes = groupMembers(g.id).map(id => items.get(id)), off = v.hide.includes(g.id);
    const kinds = Object.entries(META_KINDS).map(([k, [t, i]]) => [t, i, notes.filter(n => metaKind(n) === k).length, k]).filter(x => x[2]);
    const done = notes.filter(n => ['discussed', 'archived'].includes(statusOf(n))).length;
    return `<li class="${off ? 'off' : ''}"><div class="gh"><button class="x" data-act="metaGroup" data-op="show" data-id="${esc(g.id)}" title="Hingehen"><b>${esc(noLabel(g))}</b> ${esc(g.title || 'Analyse')}</button>${sbtn('tour', 'l:footprints', 'Schrittweise ansehen', `data-id="${esc(g.id)}"`)}</div>
      <div class="gk">${kinds.map(([t, i, n, k]) => `<span class="mk-${k}" title="${n} × ${t}">${ic(i)}${n}</span>`).join('')}${done ? `<span title="${done} von ${notes.length} besprochen">${ic('l:circle-check')}${done}</span>` : ''}<span class="sp"></span>${
        op(g, 'hide', off ? 'eyeoff' : 'eye', off ? 'Einblenden' : 'Ausblenden')}${op(g, 'fold', v.fold.includes(g.id) ? 'cr' : 'cd', v.fold.includes(g.id) ? 'Aufklappen' : 'Einklappen')}${
        op(g, 'arrange', 'layout', 'Neu anordnen')}<button data-act="ctx" data-id="${esc(g.id)}" title="Mehr" aria-label="Mehr">${ic('l:ellipsis')}</button>${op(g, 'del', 'trash', 'Analyse löschen')}</div></li>`;
  }).join('')}</ul>`;
}
const tourNotes = id => byType('meta').filter(n => n.group === id).sort(byAge);
function tourHTML() {
  const g = items.get(tour.id), notes = g ? tourNotes(tour.id) : [];
  if (!notes.length) return '';
  tour.at = clamp(tour.at, 0, notes.length - 1);
  const n = notes[tour.at], [t, i] = META_KINDS[metaKind(n)], id = `data-id="${esc(n.id)}"`;
  return `<div class="tour"><div class="gh">${sbtn('tourEnd', 'l:arrow-left', 'Zurück zur Übersicht')}<b class="x">${esc(noLabel(g))} ${esc(g.title || 'Analyse')}</b></div>
    <article><h3><span class="mi mk-${metaKind(n)}">${ic(i)}</span>${t}${n.prio ? prioIcon(n.prio) : ''}<span class="sp"></span><button class="no" data-act="go" ${id} title="Hingehen">${noLabel(n)}</button></h3>
    <p>${withRefLinks(esc(n.text || ''))}</p>${refChips(refsOf(n))}</article>${statusRow(n.id)}
    <nav>${sbtn('tourOnly', 'filter', 'Nur Zugehöriges zeigen', `aria-pressed="${!!tour.only}"`)}${sbtn('tourStep', 'l:chevron-left', 'Vorige', `data-v="-1" ${tour.at ? '' : 'disabled'}`)}<span aria-live="polite">${tour.at + 1} / ${notes.length}</span>${sbtn('tourStep', 'l:chevron-right', 'Nächste', `data-v="1" ${tour.at < notes.length - 1 ? '' : 'disabled'}`)}</nav></div>`;
}
const statusRow = id => `<div class="strow" role="group" aria-label="Stand">${Object.entries(STATUSES).map(([k, [t, i]]) =>
  sbtn('status', i, t, `data-id="${esc(id)}" data-v="${k}" aria-pressed="${statusOf(items.get(id)) === k}"`)).join('')}</div>`;
function startTour(id, at = 0) {
  if (!tourNotes(id).length) return goTo([id]);
  freshSpace();
  tour = { id, at };
  guide = null;
  openSpace('groups');
  showStep();
}
function showStep() {
  const n = tour && tourNotes(tour.id)[tour.at];
  if (!n) return;
  if (tour.only) return void startScene({ title: '', stations: [sceneAround([n.id])] }, { tour: true });
  // the note together with what it is about, where there is room for both
  const near = innerWidth > 700 ? refsOf(n).slice(0, 1).filter(id => items.has(id)) : [];
  goTo([n.id, ...near], { select: true, back: tour.back !== true });
  tour.back = true;
}

/* ---- notes ---- */
const savedKey = () => 'tw-meta-saved-' + cur;
function savedViews() {
  try { const l = JSON.parse(lsG(savedKey()) || '[]'); return Array.isArray(l) ? l.filter(isObj) : []; } catch (e) { return []; }
}
function facetName(f, x) {
  if (f === 'origin') return x === 'buddy' ? 'Buddy' : 'Menschen';
  if (f === 'kind') return META_KINDS[x]?.[0];
  if (f === 'prio') return META_PRIOS[x]?.[0] || 'Ohne Priorität';
  if (f === 'status') return STATUSES[x]?.[0];
  if (f === 'group' || f === 'sect') return x === 'none' ? 'Ohne Analyse' : items.get(x)?.title || noLabel(items.get(x));
  return x;
}
function notesHTML() {
  const v = metaView(), notes = byType('meta');
  if (!notes.length) return '<p class="empty">Noch keine Kommentare oder Analysen.</p>';
  const count = (f, x) => notes.filter(n => META_FACETS[f](n).includes(x)).length;
  const chip = (f, x, html) => {
    const c = count(f, x);
    return c || v[f].includes(x) ? `<button class="fchip" data-act="metaView" data-f="${f}" data-v="${esc(x)}" aria-pressed="${v[f].includes(x)}">${html}<span class="fc">${c}</span></button>` : '';
  };
  const row = list => { const h = list.join(''); return h && `<div class="fchips">${h}</div>`; };
  const check = (f, on, t) => `<button class="schk" data-act="metaView" data-f="${f}" aria-pressed="${on}"><i class="chk">${on ? ic('check') : ''}</i>${t}</button>`;
  const cut = s => esc(s.length > 24 ? s.slice(0, 24) + '…' : s);
  const more = row([...Object.keys(META_PRIOS).map(p => chip('prio', p, prioIcon(p) + META_PRIOS[p][0])), v.prio.length || notes.some(n => n.prio) ? chip('prio', 'none', 'Ohne Priorität') : '']) +
    row(Object.entries(STATUSES).map(([k, [t, i]]) => chip('status', k, ic(i) + t))) +
    row([...new Set([...META_TAGS, ...notes.flatMap(tagsOf)])].map(t => chip('tag', t, esc(t)))) +
    row([...byType('group').sort(byAge).map(g => chip('group', g.id, `<b>${noLabel(g)}</b>${cut(g.title || 'Analyse')}`)), chip('group', 'none', 'Ohne Analyse')]) +
    row(flowItems().filter(c => c.role === 'abschnitt' && !c.transcription).map(c => chip('sect', c.id, ic('abschnitt') + cut(c.title || noLabel(c))))) +
    check('off', !v.off, 'Auf dem Board anzeigen') + check('dim', v.dim, 'Unpassende nur abschwächen') + check('lines', v.lines === 'sel', 'Linien nur bei Auswahl') +
    `<button class="schk" data-space="size" aria-pressed="${metaCompact()}"><i class="chk">${metaCompact() ? ic('check') : ''}</i>Kompakt</button>` +
    `<button class="schk" data-act="metaArrange"><i class="chk">${ic('layout')}</i>Sichtbare neu anordnen</button>`;
  const active = Object.keys(META_FACETS).reduce((n, f) => n + v[f].length, 0), saved = savedViews();
  const q = space.q.trim().toLowerCase(), byNo = findByNo(q);
  const list = notes.filter(n => metaMatches(n, v) && (statusOf(n) !== 'archived' || v.status.includes('archived') || q) &&
    (!q || n.id === byNo || `${n.text || ''} ${tagsOf(n).join(' ')} ${META_KINDS[metaKind(n)][0]} ${items.get(n.group)?.title || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (META_PRIOS[b.prio]?.[1] || 0) - (META_PRIOS[a.prio]?.[1] || 0) || num(b.ts) - num(a.ts) || num(a.no) - num(b.no));
  return `<div class="fchips">${chip('origin', 'human', ic('msg') + 'Menschen')}${chip('origin', 'buddy', ic('bot') + 'Buddy')}<span class="sp"></span>${
      active || v.hide.length || v.fold.length ? `<button data-act="metaReset" title="Filter zurücksetzen" aria-label="Filter zurücksetzen">${ic('revert')}</button>` : ''}${
      active ? sbtn('keep', 'l:bookmark', 'Filter merken') : ''}${sbtn('more', 'l:sliders-horizontal', 'Weitere Filter', `aria-expanded="${spaceMore}"`)}</div>` +
    `<div class="fchips kinds">${Object.entries(META_KINDS).map(([k, [t, i]]) => chip('kind', k, `<span class="mk-${k}">${ic(i)}</span>`).replace('<button ', `<button title="${t}" aria-label="${t}" `)).join('')}</div>` +
    (saved.length ? `<div class="fchips saved">${saved.map((s, i) => `<span class="fchip"><button data-space="useView" data-v="${i}" title="Filter anwenden">${ic('l:bookmark')}${esc(s.name)}</button>${sbtn('dropView', 'x', 'Vergessen', `data-v="${i}"`)}</span>`).join('')}</div>` : '') +
    (spaceMore ? `<div class="smore">${more}</div>` : '') +
    `<ul class="nlist">${list.slice(0, 200).map(n => {
      const text = (n.text || '').replace(/\s+/g, ' ');
      return `<li class="${sel === n.id ? 'on' : ''}"><button class="x" data-act="go" data-id="${esc(n.id)}"><span class="mi mk-${metaKind(n)}" title="${META_KINDS[metaKind(n)][0]}">${ic(META_KINDS[metaKind(n)][1])}</span><span class="t">${esc(text.length > 110 ? text.slice(0, 110) + '…' : text) || '…'}</span></button><div class="nm">${
        isBuddy(n) ? `<span class="from" title="Von Buddy">${ic('bot')}</span>` : `<i class="pdot" style="--pc:${pc(ab(n.by))}" title="${esc(pname(ab(n.by)))}"></i>`}<span class="no">${noLabel(n)}</span>${n.prio ? prioIcon(n.prio) : ''}${statusOf(n) === 'open' ? '' : statusIcon(statusOf(n))}${refsOf(n).slice(0, 4).map(refChip).join('')}${refsOf(n).length > 4 ? `<button class="refchip all" data-act="goAll" data-ids="${esc(refsOf(n).join(' '))}">+${refsOf(n).length - 4}</button>` : ''}</div></li>`;
    }).join('')}</ul>${list.length > 200 ? `<p class="empty">… und ${list.length - 200} weitere</p>` : ''}${list.length ? '' : '<p class="empty">Nichts passt zu dieser Auswahl.</p>'}`;
}

/* ---- topics to talk about ---- */
/* A topic is an entry of its own (type 'topic'): title, a short note, references, order and status. It never copies
   what it refers to. */
function addTopic({ refs = [], title = '', note = '' } = {}) {
  if (!me) return null;
  const last = topicsOf().at(-1), id = uid();
  put(id, { type: 'topic', bid: cur, title: String(title).slice(0, 200), note, refs: refs.filter(x => items.has(x)).slice(0, 30), ord: last ? num(last.ord) + 1 : 1, status: 'open', origin: 'human', by: author(), ts: Date.now() });
  guide = null;
  openSpace('agenda', { topic: id });
  const input = $('#buddy-space [data-tf="title"]');
  input?.focus();
  input?.select();
  return id;
}
/* Talking a topic through, one question at a time. Nothing here needs a connection to Buddy: every step can hand the
   matching question over by copy and paste. */
const GUIDE = [
  ['Thema', 'Worum geht es uns hier, in einem Satz?', ''],
  ['Zusammenhang', 'Was ist vorher passiert, und welche Stellen gehören dazu?', 'connection'],
  ['Sicht A', 'Was war {a} wichtig, und was wollte {a} sagen?', 'perspectives'],
  ['Sicht B', 'Was war {b} wichtig, und was wollte {b} sagen?', 'perspectives'],
  ['Verständnis', 'Was habe ich jetzt anders verstanden als vorher?', 'misunderstanding'],
  ['Lösungen', 'Was könnten wir beim nächsten Mal ausprobieren?', 'mediate'],
  ['Ergebnis', 'Was halten wir fest, und was bleibt offen?', '']
];
function guideHTML() {
  const t = items.get(guide.id);
  if (t?.type !== 'topic') return '';
  const [name, question, task] = GUIDE[guide.step], last = guide.step === GUIDE.length - 1;
  const ask = question.replaceAll('{a}', pname('a')).replaceAll('{b}', pname('b')), title = { 2: `Sicht von ${pname('a')}`, 3: `Sicht von ${pname('b')}` }[guide.step] || name;
  return `<div class="tour guide"><div class="gh">${sbtn('guideEnd', 'l:arrow-left', 'Zurück zu den Themen')}<b class="x">${esc(t.title || 'Thema')}</b></div>
    <ol class="dots" aria-hidden="true">${GUIDE.map((_, i) => `<li class="${i === guide.step ? 'on' : i < guide.step ? 'done' : ''}"></li>`).join('')}</ol>
    <article><h3>${esc(title)}</h3><p>${esc(ask)}</p>${refChips(refsOf(t))}${
      last ? `<textarea id="guide-note" rows="3" maxlength="4000" placeholder="Ergebnis …" aria-label="Ergebnis"></textarea><textarea id="guide-open" rows="1" maxlength="200" placeholder="Offener Punkt …" aria-label="Offener Punkt"></textarea>` : ''}${
      task ? `<button class="wide" data-space="guideAsk" data-v="${task}">${ic('bot')}Buddy dazu fragen</button>` : ''}</article>
    <nav>${sbtn('guideStep', 'l:chevron-left', 'Zurück', `data-v="-1" ${guide.step ? '' : 'disabled'}`)}<span aria-live="polite">${guide.step + 1} / ${GUIDE.length}</span>${
      last ? sbtn('guideDone', 'check', 'Festhalten und abschließen') : sbtn('guideStep', 'l:chevron-right', 'Weiter', 'data-v="1"')}</nav></div>`;
}
function agendaHTML() {
  if (guide) {
    const h = guideHTML();
    if (h) return h;
    guide = null;
  }
  const all = topicsOf(), live = all.filter(t => statusOf(t) !== 'archived'), old = all.filter(t => statusOf(t) === 'archived');
  const one = (t, i, list) => {
    const id = `data-id="${esc(t.id)}"`, open = topicEdit === t.id;
    return `<li class="topic s-${statusOf(t)}${open ? ' open' : ''}" data-topic="${esc(t.id)}"><div class="gh"><button class="x" data-space="topic" ${id} aria-expanded="${open}">${statusIcon(statusOf(t))}<span class="t">${esc(t.title || 'Ohne Titel')}</span></button><span class="no">${noLabel(t)}</span>${isBuddy(t) ? `<span class="from" title="Von Buddy">${ic('bot')}</span>` : ''}${sbtn('guide', 'l:footprints', 'Gemeinsam durchgehen', id)}</div>${
      open ? `<div class="tedit"><input data-tf="title" ${id} maxlength="200" value="${esc(t.title || '')}" placeholder="Thema" aria-label="Titel"><textarea data-tf="note" ${id} rows="2" maxlength="4000" placeholder="Notiz …" aria-label="Notiz">${esc(t.note || '')}</textarea>${refChips(refsOf(t))}<div class="gk">${statusRow(t.id)}<span class="sp"></span>${
        sbtn('move', 'l:arrow-up', 'Nach oben', `${id} data-v="-1" ${i ? '' : 'disabled'}`)}${sbtn('move', 'l:arrow-down', 'Nach unten', `${id} data-v="1" ${i < list.length - 1 ? '' : 'disabled'}`)}${
        sel || picked.size ? sbtn('addRef', 'bez', 'Ausgewähltes hinzufügen', id) : ''}<button data-act="ctx" ${id} title="Mehr" aria-label="Mehr">${ic('l:ellipsis')}</button>${sbtn('dropTopic', 'trash', 'Löschen', id)}</div></div>`
      : (t.note ? `<p class="dim">${esc(t.note.length > 120 ? t.note.slice(0, 120) + '…' : t.note)}</p>` : '') + refChips(refsOf(t))}</li>`;
  };
  return `<form class="addt"><input id="topic-new" maxlength="200" placeholder="Neues Thema …" aria-label="Neues Thema"><button title="Hinzufügen" aria-label="Hinzufügen">${ic('plus')}</button></form>${
    live.length ? `<ul class="topics">${live.map(one).join('')}</ul>` : '<p class="empty">Worüber wollt ihr sprechen? Karten, Abschnitte und Metaobjekte lassen sich über ihr Menü vormerken.</p>'}${
    old.length ? `<details><summary>${old.length} archiviert</summary><ul class="topics">${old.map(one).join('')}</ul></details>` : ''}`;
}
function moveTopic(id, by) {
  const list = topicsOf().filter(t => statusOf(t) !== 'archived'), at = list.findIndex(t => t.id === id), to = at + by;
  if (at < 0 || !list[to]) return;
  const near = list[to], next = list[to + by];
  // between two others only this one is written
  const ord = next ? (num(near.ord) + num(next.ord)) / 2 : num(near.ord) + by;
  if (ord !== num(near.ord)) return void patch(id, { ord });
  begin();
  list.splice(to, 0, ...list.splice(at, 1));
  list.forEach((t, i) => patch(t.id, { ord: i + 1 }));
  commit();
}

/* ---- the direct connection ---- */
const LINK_MODES = [['read', 'eye', 'Nur lesen', 'Buddy sieht das Board, ändert aber nichts.'], ['propose', 'l:message-square', 'Vorschlagen', 'Änderungen warten auf eure Entscheidung.'], ['direct', 'l:zap', 'Direkt eintragen', 'Eigene Ergänzungen von Buddy gelten sofort. Was eure Beiträge ändert, bleibt ein Vorschlag, alles lässt sich zurücknehmen.']];
async function loadLink() {
  if (linkLoading) return;
  linkLoading = true;
  const board = cur;
  try {
    const got = await api('GET', buddyPath('buddy/link'));
    if (cur === board) spaceLink = got;
  } catch (e) {
    spaceLink = { failed: true };
  } finally {
    linkLoading = false;
  }
  renderSpace();
}
async function changeLink(body) {
  const board = cur, got = await api('POST', buddyPath('buddy/link'), body);
  if (cur !== board) return;
  spaceLink = got;
  linkSecret = got.token ? { text: got.token, name: 'Zugangsschlüssel', hint: 'Er wird nur jetzt gezeigt.' } : got.code ? { text: got.code, name: 'Kopplungscode', hint: 'Er gilt zehn Minuten und nur einmal.' } : null;
  renderSpace();
}
const followBuddy = () => lsG('tw-buddy-follow') === '1';
const dayOf = ts => (ts ? new Date(ts).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
function linkHTML() {
  if (!spaceLink) {
    void loadLink();
    return '<p class="empty">…</p>';
  }
  if (spaceLink.failed) return `<p class="empty">Die Verbindung lässt sich gerade nicht abfragen.</p><button class="wide" data-space="linkAgain">${ic('revert')}Noch einmal</button>`;
  const { on, mode, grants, url } = spaceLink;
  const steps = buddySteps.length ? `<h4>Letzte Schritte</h4><ul class="steps">${buddySteps.slice(0, 8).map(s => `<li class="${s.applied ? '' : 'off'}"><span>${dayOf(s.at)}</span><span class="t">${[[s.summary?.add, 'neu'], [s.summary?.update, 'geändert'], [s.summary?.delete, 'gelöscht']].filter(x => x[0]).map(x => x.join(' ')).join(' · ') || 'Stand'}</span>${
    sbtn('step', s.applied ? 'undo' : 'redo', s.applied ? 'Zurücknehmen' : 'Wiederherstellen', `data-id="${esc(s.id)}" data-v="${s.applied ? 'undo' : 'redo'}"`)}</li>`).join('')}</ul>` : '';
  const toggle = (op, state, icon, t) => `<button class="swi" role="switch" data-space="${op}" aria-checked="${state}">${ic(icon)}<span>${t}</span><i></i></button>`;
  if (!on) return `${toggle('linkOn', false, 'l:plug', 'Direkte Verbindung')}<p class="empty">Damit kann ein KI-Client wie Claude dieses Board ohne Kopieren lesen und Vorschläge schicken. Auf dem Rechner, auf dem Twine liegt, geht es am einfachsten mit <code>make buddy</code> in der Konsole. Ohne sie bleibt alles beim Kopieren und Einfügen.</p>${steps}`;
  return `${toggle('linkOn', true, 'l:plug', 'Direkte Verbindung')}${toggle('follow', followBuddy(), 'l:footprints', 'Auf diesem Gerät mitgehen, wenn Buddy etwas zeigt')}${followBuddy() ? '<p class="dim">Buddy sieht dabei auch, welche Karten hier ausgewählt sind.</p>' : ''}
    <div class="modes" role="group" aria-label="Was Buddy darf">${LINK_MODES.map(([k, i, t, x]) => `<button data-space="mode" data-v="${k}" aria-pressed="${mode === k}" title="${x}">${ic(i)}<span>${t}</span></button>`).join('')}</div><p class="dim">${LINK_MODES.find(m => m[0] === mode)[3]}</p>
    <div class="curl"><code>${esc(url)}</code>${sbtn('copyUrl', 'boardcopy', 'Adresse kopieren')}</div>
    <div class="two"><button class="wide" data-space="code" title="Für Clients mit Anmeldung im Browser">${ic('link')}Kopplungscode</button><button class="wide" data-space="token" title="Für Clients, die einen festen Schlüssel erwarten">${ic('l:key-round')}Schlüssel</button></div>${
    linkSecret ? `<div class="secret"><b>${linkSecret.name}</b><div class="curl"><code>${esc(linkSecret.text)}</code>${sbtn('copySecret', 'boardcopy', 'Kopieren')}</div><small>${linkSecret.hint}</small></div>` : ''}
    <h4>Zugänge</h4>${grants.length ? `<ul class="grants">${grants.map(g => `<li>${ic(g.kind === 'token' ? 'l:key-round' : 'link')}<span class="t"><b>${esc(g.name)}</b><small>${g.write ? 'Lesen und schreiben' : 'Nur lesen'} · ${g.used ? 'zuletzt ' + dayOf(g.used) : 'noch nicht benutzt'}</small></span>${sbtn('revoke', 'x', 'Zugang widerrufen', `data-id="${esc(g.id)}"`)}</li>`).join('')}</ul>` : '<p class="empty">Noch keiner.</p>'}${steps}`;
}

/* ---- what Buddy wants to show ---- */
/* It only concerns this device and leaves nothing behind (see server/buddy-refs.js for what is allowed). */
// returns what became of it: 'shown', 'partial' (something is not there), or a promise if sound is involved
function runBuddyActions(list) {
  const known = (Array.isArray(list) ? list : []).filter(a => isObj(a) && Array.isArray(a.ids));
  let marked = null, moved = true, playing = null;
  $('#buddy-hint').hidden = true;
  for (const { do: what, ids } of known) {
    if (what === 'clear') {
      clearHits();
      marked = null;
      $('#compare').hidden = true;
      navShown.clear();
      peeked.clear();
      render();
    } else if (what === 'focus') goTo(ids);
    else if (what === 'highlight') {
      marked = ids;
      if (!known.some(a => ['focus', 'open'].includes(a.do))) goTo(ids, { hold: true, select: false });
    } else if (what === 'open') {
      const id = ids.find(x => items.has(x)), it = items.get(id);
      if (it?.type === 'group') startTour(id);
      else if (it) goTo([id]);
      else toast(goneText(['Der Eintrag']), 4500, true);
    } else if (what === 'compare') openCompare(ids);
    else if (what === 'next') moved = stepScene(1) && moved;
    else if (what === 'previous') moved = stepScene(-1) && moved;
    else if (what === 'reset') {
      clearHits();
      $('#compare').hidden = true;
      endScene();
    } else if (what === 'play') playing = playForBuddy(ids[0]);
    else if (what === 'stop') stopSourceAudio();
  }
  if (marked) {
    clearTimeout(navT);
    navHits = new Map(marked.filter(id => items.has(id)).map(id => [id, true]));
    navSticky = true;
    drawHits();
  }
  const there = moved && known.every(a => a.ids.every(id => items.has(id)));
  return playing ? playing.then(state => (state === 'shown' && !there ? 'partial' : state)) : there ? 'shown' : 'partial';
}
// what came over the connection: actions, or a scene with its stations
const showOffered = x => (Array.isArray(x) ? runBuddyActions(x) : startScene(x) ? 'shown' : 'partial');
/* Browsers play sound by themselves only after somebody has used the page. If this one refuses, a button is offered. */
async function playForBuddy(id) {
  if (!items.get(id)?.source) return 'partial';
  if (sourcePlayback?.cardId === id) return 'shown';
  toggleSourceAudio(id, true);
  const state = await sourcePlayback?.started;
  if (state === 'blocked') {
    offered = [{ do: 'play', ids: [id] }];
    hintHTML('Buddy möchte die Aufnahme abspielen', 'play', 'Abspielen');
  }
  return state || 'failed';
}
let offered = null, offerT = 0;
const QUIET_ACTIONS = ['clear', 'reset', 'next', 'previous', 'stop'];
function offerActions(actions) {
  // to move on only concerns those who are along
  if (Array.isArray(actions) && actions.every(a => QUIET_ACTIONS.includes(a.do))) return;
  offered = actions;
  hintHTML('Buddy möchte etwas zeigen', 'go', 'Ansehen');
}
function hintHTML(text, icon, label) {
  const el = $('#buddy-hint');
  el.innerHTML = `${ic('bot')}<span>${text}</span><button data-space="look">${ic(icon)}${label}</button>${sbtn('lookNot', 'x', 'Schließen')}`;
  el.hidden = false;
  clearTimeout(offerT);
  offerT = setTimeout(() => { el.hidden = true; }, 30000);
}

/* ---- a question about single places ---- */
async function buddyTaskList() {
  if (buddySet?.board !== cur) await loadBuddySettings();
}
const buddyTasks = kind => (buddySet?.tasks || []).filter(t => t.for.includes(kind));
async function askBuddy(ids, task) {
  if (!task) return toast('Bitte einen Auftrag eingeben.', 3000);
  try {
    await buddySaved();
    const { instructions, status, ...data } = await api('POST', buddyPath('buddy/export'), { refs: ids.map(id => noLabel(items.get(id)) || id), task });
    await copyText(JSON.stringify(data), `Auftrag mit ${data.scope.cards} ${data.scope.cards === 1 ? 'Karte' : 'Karten'} kopiert`);
  } catch (e) {
    buddyFail(e);
  }
}

const spaceActions = {
  tab: b => {
    space.tab = b.dataset.v;
    linkSecret = null;
    if (space.tab === 'link') spaceLink = null;
  },
  close: closeSpace,
  tour: b => startTour(b.dataset.id),
  tourStep: b => { tour.at += Number(b.dataset.v); showStep(); },
  tourEnd: () => { if (tour.only) endScene(); tour = null; clearHits(); },
  tourOnly: () => {
    tour.only = !tour.only;
    if (tour.only) showStep(); else endScene();
  },
  status: b => { patch(b.dataset.id, { status: b.dataset.v }); },
  more: () => { spaceMore = !spaceMore; },
  size: () => { setMetaView({ size: metaCompact() ? 'full' : 'compact' }); },
  keep: () => {
    const v = metaView(), set = Object.fromEntries(Object.keys(META_FACETS).filter(f => v[f].length).map(f => [f, v[f]]));
    const name = Object.entries(set).flatMap(([f, l]) => l.map(x => facetName(f, x))).filter(Boolean).join(' · ').slice(0, 60), list = savedViews();
    if (!list.some(s => s.name === name)) lsS(savedKey(), JSON.stringify([...list, { name, set }].slice(-8)));
  },
  useView: b => {
    const s = savedViews()[b.dataset.v];
    if (s) setMetaView({ ...Object.fromEntries(Object.keys(META_FACETS).map(f => [f, Array.isArray(s.set?.[f]) ? s.set[f] : []])), off: false });
  },
  dropView: b => { lsS(savedKey(), JSON.stringify(savedViews().filter((_, i) => i !== Number(b.dataset.v)))); },
  topic: b => { topicEdit = topicEdit === b.dataset.id ? null : b.dataset.id; },
  move: b => moveTopic(b.dataset.id, Number(b.dataset.v)),
  addRef: b => {
    const t = items.get(b.dataset.id), more = (picked.size ? inOrder(picked) : [sel]).filter(id => items.has(id) && id !== b.dataset.id && !refsOf(t).includes(id));
    if (more.length) patch(b.dataset.id, { refs: [...refsOf(t), ...more].slice(0, 30) });
    picked.clear();
  },
  dropTopic: b => cascadeDelete(b.dataset.id),
  guide: b => {
    guide = { id: b.dataset.id, step: 0 };
    const t = items.get(guide.id);
    if (statusOf(t) === 'open') patch(guide.id, { status: 'discussing' });
    const refs = refsOf(t).filter(id => items.has(id));
    if (refs.length) goTo(refs);
  },
  guideStep: b => { guide.step = clamp(guide.step + Number(b.dataset.v), 0, GUIDE.length - 1); },
  guideEnd: () => { guide = null; },
  guideAsk: b => askBuddy([guide.id], b.dataset.v),
  guideDone: () => {
    const { id } = guide, t = items.get(id), result = $('#guide-note').value.trim(), open = $('#guide-open').value.trim();
    begin();
    patch(id, { status: 'discussed', ...(result ? { note: [t.note, result].filter(Boolean).join('\n\n').slice(0, 4000) } : {}) });
    const last = topicsOf().at(-1);
    if (open) put(uid(), { type: 'topic', bid: cur, title: open, note: '', refs: refsOf(t), ord: num(last.ord) + 1, status: 'open', origin: 'human', by: author(), ts: Date.now() });
    commit();
    guide = null;
    topicEdit = id;
  },
  linkAgain: () => { spaceLink = null; },
  linkOn: () => changeLink({ action: 'set', on: !spaceLink.on }),
  mode: b => changeLink({ action: 'set', mode: b.dataset.v }),
  follow: () => {
    lsS('tw-buddy-follow', followBuddy() ? '' : '1');
    publishEditorProfile();
  },
  code: () => changeLink({ action: 'code' }),
  token: () => changeLink({ action: 'token', name: 'Schlüssel ' + (spaceLink.grants.length + 1), write: spaceLink.mode !== 'read' }),
  revoke: b => changeLink({ action: 'revoke', grant: b.dataset.id }),
  copyUrl: () => copyText(spaceLink.url, 'Adresse kopiert'),
  copySecret: () => copyText(linkSecret.text),
  step: async b => {
    const { id, v } = b.dataset, done = await api('POST', buddyPath('buddy/history'), { id, action: v });
    if (done.kept) toast(done.kept + ' inzwischen bearbeitete Einträge bleiben unverändert.', 4000);
    // the general undo knows this step too and must not offer it twice
    const mine = e => e.buddyHistory === id;
    if (v === 'undo') undoStack = undoStack.filter(e => !mine(e)); else redoStack = redoStack.filter(e => !mine(e));
    await loadProposals();
  },
  look: () => { showOffered(offered); },
  lookNot: () => { $('#buddy-hint').hidden = true; }
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-space]');
  if (!b || !spaceActions[b.dataset.space]) return;
  // the button may be gone with the next picture; whoever uses the keyboard goes on from its successor
  const same = `#buddy-space [data-space="${b.dataset.space}"]${b.dataset.v ? `[data-v="${CSS.escape(b.dataset.v)}"]` : ''}${b.dataset.id ? `[data-id="${CSS.escape(b.dataset.id)}"]` : ''}`;
  Promise.resolve().then(() => spaceActions[b.dataset.space](b)).then(() => {
    if (document.activeElement === b) b.blur();
    render();
    if (e.detail === 0) $(same)?.focus({ preventScroll: true });
  }).catch(buddyFail);
});
document.addEventListener('submit', e => {
  if (!e.target.matches('#buddy-space .addt')) return;
  e.preventDefault();
  const input = $('#topic-new'), title = input.value.trim();
  if (!title) return;
  input.value = '';
  input.blur();
  addTopic({ title });
  topicEdit = null;
  document.activeElement?.blur?.();
  render();
  $('#topic-new')?.focus();
});
document.addEventListener('input', e => {
  if (e.target.id !== 'space-q') return;
  space.q = e.target.value;
  renderSpace();
});
document.addEventListener('change', e => {
  const { tf, id } = e.target.dataset || {};
  if (!tf || !items.has(id)) return;
  const value = e.target.value.trim();
  if (value !== (items.get(id)[tf] || '')) patch(id, { [tf]: value });
});
document.addEventListener('focusout', e => { if (e.target.dataset?.tf || ['topic-new', 'guide-note', 'guide-open'].includes(e.target.id)) setTimeout(renderSpace, 0); });
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.dataset?.tf === 'title') e.target.blur();
});
