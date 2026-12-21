/* ================= Twine Buddy: settings, exchange, open proposals ================= */
const buddyPath = p => `boards/${cur}/${p}`;
const BUDDY_ERRORS = {
  bad_file: 'Diese Datei passt hier nicht.',
  other_board: 'Die Antwort gehört zu einem anderen Board.',
  unknown_exchange: 'Zu dieser Antwort gibt es keinen Export (mehr). Bitte neu exportieren.',
  duplicate_ids: 'In der Antwort kommt eine id doppelt vor.',
  duplicate: 'Diese Aufnahme ist schon im Board.',
  too_large: 'Zu groß für dieses Board.',
  nothing_to_undo: 'Dieser Schritt lässt sich nicht (mehr) zurücknehmen.',
  too_many_open: 'Es sind schon zu viele Antworten offen. Bitte erst entscheiden.',
  no_target: 'Dazu gibt es auf dem Board nichts (mehr).'
};
const SKIPPED = {
  changed: 'seit dem Export bearbeitet',
  commented: 'kommentiert, wird nicht gelöscht',
  exists: 'id schon vergeben',
  deleted_since: 'inzwischen gelöscht',
  missing: 'nicht (mehr) vorhanden',
  no_target: 'Ziel fehlt oder ausgelassen',
  human: 'von einem Menschen, bleibt unverändert',
  stale: 'bezieht sich auf eine inzwischen geänderte Karte',
  invalid: 'ungültig',
  not_exported: 'war nicht im Export enthalten',
  merged: 'inzwischen mit einer anderen Karte zusammengeführt',
  not_neighbours: 'Karten folgen nicht direkt aufeinander',
  other_speaker: 'Karten sind von verschiedenen Personen',
  other_section: 'Karten liegen in verschiedenen Abschnitten',
  other_visibility: 'nur ein Teil ist ausgeblendet',
  other_role: 'Karten haben verschiedene Arten',
  not_joinable: 'lässt sich nicht zusammenführen',
  linked_together: 'zwischen den Karten gibt es eine beschriftete Referenz',
  too_long: 'zusammen zu lang'
};
const buddyFail = e => toast(BUDDY_ERRORS[e] || 'Das hat nicht geklappt.', 6000, true);

function buddyShow(html) {
  const pop = $('#pop');
  pop.innerHTML = `<div class="menu bmenu2">${html}</div>`;
  pop.dataset.kind = 'buddy';
  pop.hidden = false;
  placeBuddyPop();
}
function placeBuddyPop() {
  const pop = $('#pop'), r = $('#buddy-dock').getBoundingClientRect();
  if (pop.hidden || pop.dataset.kind !== 'buddy') return;
  pop.style.left = Math.max(8, r.left - pop.offsetWidth - 8) + 'px';
  pop.style.top = Math.max(60, Math.min(r.top, innerHeight - pop.offsetHeight - 8)) + 'px'; // below the profile
}
addEventListener('resize', placeBuddyPop); // turned phone, on-screen keyboard
const bb = (act, label, extra = '') => `<button data-buddy="${act}" ${extra}>${label}</button>`;
const bicon = (act, icon, label, extra = '') => bb(act, ic(icon), `title="${label}" aria-label="${label}" ${extra}`);

const dock = $('#buddy-dock');
dock.innerHTML = `<button data-buddy="toggle" aria-label="Twine Buddy" title="Twine Buddy" aria-expanded="false">${ic('bot')}<b class="bcount" hidden></b></button>
  <div id="buddy-actions" hidden>${[['space', 'l:layout-dashboard', 'Buddy-Bereich'], ['prompt', 'promptcopy', 'Initialprompt kopieren'], ['settings', 'l:sliders-horizontal', 'Buddy-Einstellungen'], ['copy', 'boardcopy', 'Board kopieren'],
    ['paste', 'paste', 'Buddy-Antwort einfügen'], ['find', 'search', 'Nummer aus dem Chat finden']].map(x => bicon(...x)).join('')}</div>`;

/* ---- settings: kept with the board, shared with the interface in the chat ---- */
/* What can be set comes from the server (buddy-settings.js), which describes the same choices to the chat. The values
   travel with every copied board and come back with the answer. */
let buddySet = null; // { board, options, tasks, settings, saving }
const buddyOpen = new Set(['editing']);

async function loadBuddySettings() {
  const board = cur, { options, tasks, settings } = await api('GET', buddyPath('buddy'));
  if (cur === board) buddySet = { board, options, tasks, settings, saving: null };
}
// One write after the other; what is copied next waits for the last one.
function saveBuddySettings(change) {
  const set = buddySet, path = buddyPath('buddy/settings');
  set.settings = { ...set.settings, ...change };
  const sent = Promise.resolve(set.saving).then(() => api('POST', path, { settings: change }));
  set.saving = sent.catch(e => {
    if (buddySet === set) buddySet = null;
    buddyFail(e);
  });
}
let buddyTyping = 0;
function buddyTyped(text) {
  buddySet.settings.text = text;
  clearTimeout(buddyTyping);
  buddyTyping = setTimeout(() => void buddySaved(), 500);
}
// everything that was set is stored on the server
async function buddySaved() {
  if (buddyTyping) {
    clearTimeout(buddyTyping);
    buddyTyping = 0;
    if (buddySet?.board === cur) saveBuddySettings({ text: buddySet.settings.text });
  }
  await buddySet?.saving;
}
function settingsHTML() {
  const { options: o, settings: s } = buddySet;
  const one = (act, value, icon, name, on, extra = '') =>
    bicon(act, icon, name, `data-v="${value}" class="bs-key${on ? ' on' : ''}" aria-pressed="${on}" ${extra}`);
  const bars = n => `<svg class="i bars" viewBox="0 0 24 24" aria-hidden="true">${[1, 2, 3].map(k => `<path class="${k <= n ? 'full' : ''}" d="M${6 * k} 19v-${5 * k - 1}"/>`).join('')}</svg>`;
  const area = a => {
    if (s.level < (a.level || 1)) return '';
    const { strength, on } = s[a.id], open = strength && buddyOpen.has(a.id);
    return `<section><div class="bs-head">${bb('area', `${ic('l:' + a.icon)}<b>${esc(a.name)}</b>`, `data-v="${a.id}" class="bs-name" aria-expanded="${!!open}"`)}${o.strengths.map((name, n) =>
      bb('strength', bars(n), `data-v="${n}" data-area="${a.id}" class="bs-key bs-small${n === strength ? ' on' : ''}" aria-pressed="${n === strength}" title="${name}" aria-label="${esc(a.name)}: ${name}"`)).join('')}</div>${
      !open ? '' : a.functions.filter(f => f.level <= s.level).map(f =>
        bb('function', `<i class="bs-key${on.includes(f.id) ? ' on' : ''}">${ic('l:' + f.icon)}</i><span>${esc(f.name)}<small>${esc(f.hint)}</small></span>`,
          `data-v="${f.id}" data-area="${a.id}" class="bs-row" aria-pressed="${on.includes(f.id)}"`)).join('')}</section>`;
  };
  const choice = (key, icon, name, list) => `<div class="bs-head"><span class="bs-name">${ic('l:' + icon)}<b>${name}</b></span>${list.map(x =>
    one('choose', x.id, 'l:' + x.icon, x.name, s[key] === x.id, `data-key="${key}"`)).join('')}</div>`;
  return `<div class="bs"><div class="bs-levels" role="group" aria-label="KI-Level">${o.levels.map((l, i) =>
    bicon('level', 'l:' + l.icon, `${i + 1} ${l.name}`, `data-v="${i + 1}" class="bs-key${i < s.level ? ' on' : ''}${i + 1 === s.level ? ' max' : ''}" aria-pressed="${i + 1 === s.level}"`)).join('<i></i>')}</div>
    ${o.areas.map(area).join('')}
    <section>${choice('scope', 'scan', 'Umfang', o.scopes)}${choice('output', 'arrow-right-left', 'Ausgabe', o.outputs)}
      <div class="bs-head"><span class="bs-name" title="Was in einem Export für Buddy fehlt">${ic('eyeoff')}<b>Weglassen</b></span>${o.leaveOut.map(x =>
        one('leaveOut', x.id, 'l:' + x.icon, x.name, s.leaveOut.includes(x.id))).join('')}${one('hiddenOut', '', 'eyeoff', 'Ausgeblendete Karten', !s.hidden)}</div>
      ${bb('link', `${ic('l:plug')}<b>Direkte Verbindung</b>${ic('cr')}`, 'class="bs-name"')}</section>
    <label class="bs-text">${ic('l:message-square')}<textarea id="buddy-text" rows="2" maxlength="4000" aria-label="Individueller Auftrag" placeholder="Individueller Auftrag …">${esc(s.text)}</textarea></label></div>`;
}
function showSettings() {
  // the keyboard stays on the button that was just used
  const at = document.activeElement?.closest?.('.bs [data-buddy]')?.dataset;
  buddyShow(settingsHTML());
  if (at) [...document.querySelectorAll('.bs [data-buddy]')].find(b =>
    ['buddy', 'v', 'area', 'key'].every(k => b.dataset[k] === at[k]))?.focus({ preventScroll: true });
}
function changeBuddySetting(change) {
  saveBuddySettings(change);
  showSettings();
}
// The answer brings back what was set in the chat, unless something was changed in Twine since that export.
async function takeSettings(changes) {
  if (!isObj(changes.settings)) return false;
  await buddySaved();
  const board = cur, { settings, changed } = await api('POST', buddyPath('buddy/settings'), { settings: changes.settings, answered: changes.settings.rev ?? -1 });
  if (cur === board && buddySet) buddySet.settings = settings;
  return changed;
}

/* ---- the proposals of an answer, decided one by one ---- */
/* Open answers are kept by the server, whether they were pasted or came over the direct connection. They survive a
   reload and are the same on every device; what can be done with them is worked out against the board as it is now. */
let review = null; // { board, id, title, from, name, entries, skipped, rounds, stateChanged }: the one being looked at
let openAnswers = [], buddySteps = [];
// 'all' or 'twine' while the inbox is open, which also lists the drafts of Twine's own transcription; true shows Buddy's
let reviewOpen = false, reviewBusy = false;
const draftsShown = () => reviewOpen === 'all' || reviewOpen === 'twine';
const reviewDone = () => { if (!draftsShown() || !draftCards().length) reviewOpen = false; };
const proposedCount = () => openAnswers.board === cur ? openAnswers.reduce((sum, p) => sum + (p.preview.entries.length || 1), 0) : 0;
const proposalFor = id => (review?.board === cur ? review.entries.find(e => (e.key === id && e.action !== 'add') || (['visibility', 'merge'].includes(e.type) && e.refs.includes(id))) : null);
const asReview = (board, p) => ({ board, id: p.id, title: p.title || '', from: p.from, name: p.name, ...(p.preview || { entries: [], skipped: [], rounds: 0, stateChanged: false }) });

async function loadProposals(want) {
  const board = cur;
  if (!board) return;
  const { proposals, steps } = await api('GET', buddyPath('buddy/proposals'));
  if (cur !== board) return;
  openAnswers = Object.assign(proposals.filter(p => p.preview), { board });
  buddySteps = steps;
  const p = openAnswers.find(x => x.id === (want || review?.id)) || openAnswers[0];
  review = p ? asReview(board, p) : null;
  if (!review) reviewDone();
}
// after an undo, or when somebody else has changed the board
async function refreshReview() {
  if (reviewBusy) return;
  await loadProposals();
  render();
}
async function restoreReview() {
  review = null;
  openAnswers = [];
  reviewOpen = false;
  // an answer that an earlier version kept on this device
  const key = 'tw-buddy-review-' + cur;
  try {
    const old = JSON.parse(lsG(key) || 'null');
    if (old?.changes) {
      const { proposal } = await api('POST', buddyPath('buddy/proposals'), { changes: old.changes });
      if (old.rejected?.length && !proposal.closed) await api('POST', buddyPath('buddy/decide'), { id: proposal.id, reject: old.rejected });
    }
  } catch (e) {}
  lsS(key, '');
  await loadProposals().catch(() => {});
  safeRender();
}
async function decide(keys, accept) {
  if (reviewBusy || !review || review.board !== cur) return;
  reviewBusy = true;
  const board = cur, before = review;
  try {
    const done = await api('POST', buddyPath('buddy/decide'), { id: before.id, [accept ? 'accept' : 'reject']: keys });
    if (cur !== board) return;
    if (done.historyId) recordBuddyHistory(done.historyId);
    const p = done.proposal, left = p.preview?.entries.length || 0, more = before.entries.length - left - (keys === 'all' ? before.entries.length : keys.length);
    if (more > 0) toast(`${more} zugehörige ${accept ? 'mit übernommen' : 'mit abgelehnt'}`);
    if (accept && p.closed && p.skipped?.length > before.skipped.length) toast('Ein Teil wurde inzwischen bearbeitet und bleibt unverändert.', 5000, true);
    review = p.closed ? null : asReview(board, p);
    await loadProposals();
    if (p.closed && !openAnswers.length) reviewDone();
    else if (p.closed && !draftsShown()) reviewOpen = false;
  } finally {
    reviewBusy = false;
    render();
  }
}
// What is proposed is compared with the board, so it is read again once the board has come to rest.
let movedT = 0;
function boardMoved() {
  clearTimeout(movedT);
  if (openAnswers.length) movedT = setTimeout(() => refreshReview().catch(() => {}), 700);
}
// Settings were changed, perhaps by this very device: what is being typed or stored here comes first.
let settingsT = 0;
function settingsNews() {
  clearTimeout(settingsT);
  settingsT = setTimeout(async () => {
    if (!buddySet || buddyTyping) return;
    const before = JSON.stringify(buddySet.settings);
    await buddySaved();
    if (!$('#pop .bs')) return void (buddySet = null);
    await loadBuddySettings().catch(() => {});
    if ($('#pop .bs') && document.activeElement?.id !== 'buddy-text' && JSON.stringify(buddySet?.settings) !== before) showSettings();
  }, 400);
}
/* What the server says about Buddy: new or decided proposals, other settings, something to look at. */
let newsT = 0;
function buddyNews(m, shown) {
  if (m.actions || m.scene) {
    const what = m.scene || m.actions, tell = state => m.act && shown?.(m.act, state === 'shown' && document.hidden ? 'background' : state);
    try {
      if (followBuddy()) Promise.resolve(showOffered(what)).then(tell, () => tell('failed'));
      else { offerActions(what); tell('offered'); }
    } catch (e) { tell('failed'); }
  }
  if (m.settings) void settingsNews();
  if (m.link) spaceLink = null;
  if (m.proposals || m.link) {
    clearTimeout(newsT);
    newsT = setTimeout(() => (reviewBusy ? buddyNews(m) : loadProposals().then(render).catch(() => {})), 60);
  }
}

/* ---- the same proposals in place, each with its own check and cross ---- */
proposedDrawings = () => (cur && openAnswers.board === cur ? openAnswers.map(p => ({ pid: p.id, entries: p.preview.entries, draw: p.preview.draw || [] })) : []);
// what a proposal does, in a few words
function proposalText(e) {
  if (e.type === 'visibility') return `${e.action === 'hide' ? 'Ausblenden' : 'Einblenden'}${e.count > 1 ? ` (${e.count} Karten zusammen)` : ''}`;
  if (e.type === 'merge') return 'Zusammengeführt aus ' + e.id;
  if (e.action === 'delete') return 'Löschen';
  if (e.action === 'add') return 'Neu';
  return e.changes.map(c => `${FIELD_NAMES[c.field] || c.field}: ${String(fieldText(c.field, c.before) || '–').slice(0, 120)} → ${String(fieldText(c.field, c.after) || '–').slice(0, 120)}`).join(' · ');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act="propYes"],[data-act="propNo"]');
  if (!b || reviewBusy) return;
  const p = openAnswers.find(x => x.id === b.dataset.pid);
  if (!p) return;
  review = asReview(cur, p);
  decide(b.dataset.keys.split(' '), b.dataset.act === 'propYes').catch(buddyFail);
});

const ENTRY_TYPES = { card: 'Karte', ref: 'Referenz', meta: 'Metaobjekt', topic: 'Gesprächsthema', visibility: 'Sichtbarkeit', merge: 'Zusammenführen' };
const FIELD_NAMES = { title: 'Titel', role: 'Art', kind: 'Art', flags: 'Markierungen', by: 'Sprecher', tags: 'Tags', prio: 'Priorität', refs: 'Bezüge', group: 'Analyse',
  label: 'Beschriftung', when: 'Zeit', ord: 'Reihenfolge', endOrd: 'Ende', color: 'Farbe', c: 'Farbe', src: 'Von', dst: 'Zu', mark: 'Textmarke', bi: 'Beidseitig', status: 'Stand', note: 'Notiz', sect: 'Abschnittsart' };
// Words that were taken out and put in; long texts only show the changed part.
function wordDiff(before, after, whole = false) {
  const a = String(before).split(/(\s+)/), b = String(after).split(/(\s+)/);
  let s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const x = a.slice(s, a.length - e), y = b.slice(s, b.length - e);
  let mid;
  if (x.length * y.length > 250000) mid = `<del>${esc(x.join(''))}</del><ins>${esc(y.join(''))}</ins>`;
  else {
    const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--)
      L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    mid = '';
    for (let i = 0, j = 0; i < x.length || j < y.length;) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        mid += esc(x[i++]);
        j++;
      } else if (j >= y.length || (i < x.length && L[i + 1][j] >= L[i][j + 1])) mid += `<del>${esc(x[i++])}</del>`;
      else mid += `<ins>${esc(y[j++])}</ins>`;
    }
  }
  const head = a.slice(0, s).join(''), tail = e ? a.slice(-e).join('') : '';
  if (whole) return esc(head) + mid + esc(tail);
  return (head.length > 60 ? '…' + esc(head.slice(-50)) : esc(head)) + mid + (tail.length > 60 ? esc(tail.slice(0, 50)) + '…' : esc(tail));
}
function entryName(key) {
  const e = review?.entries.find(x => x.key === key && x.action === 'add');
  return e ? 'neu: ' + (e.about.length > 30 ? e.about.slice(0, 30) + '…' : e.about || ENTRY_TYPES[e.type]) : noLabel(items.get(key)) || excerpt(key);
}
function fieldText(k, v) {
  if (k === 'flags') return (v || []).map(f => FLAGS[f]?.[0] || f).join(', ');
  if (k === 'refs') return (v || []).map(entryName).join(', ');
  if (k === 'src' || k === 'dst') return entryName(v?.id);
  if (k === 'role') return ROLES[v] || v;
  if (k === 'kind') return META_KINDS[v]?.[0] || (v === 'ans' ? 'Antwort' : v);
  if (k === 'prio') return META_PRIOS[v]?.[0] || '';
  if (k === 'by') return pname(ab(v));
  if (k === 'when') return whenLbl(v || {});
  if (k === 'status') return STATUSES[v || 'open']?.[0] || '';
  if (k === 'sect') return SECTS[v || 'conversation']?.[0] || '';
  if (k === 'group') return items.get(v)?.title || '';
  return Array.isArray(v) ? v.join(', ') : isObj(v) ? '' : String(v ?? '');
}
function entryHTML(e) {
  const special = { visibility: [e.action === 'hide' ? 'Ausblenden' : 'Einblenden'], merge: ['Zusammenführen'], topic: ['Gesprächsthema'] }[e.type];
  const what = special || (e.type === 'meta' ? META_KINDS[e.kind] || META_KINDS.beobachtung
    : e.type === 'ref' ? ['Referenz', 'bez'] : [KINDS[e.kind]?.[0] || 'Karte', KINDS[e.kind]?.[1] || 'card']);
  const text = e.changes.find(c => c.field === 'text');
  const body = e.type === 'visibility' ? `<p><b>${e.count} ${e.count === 1 ? 'Karte' : 'Karten'}</b>${e.hidden ? ' · ' + (e.hidden === 'other' ? 'ohne Angabe' : HIDE_REASONS[e.hidden]) : ''} <span class="dim">${esc(e.id)}</span></p><p class="dim">${esc(e.about)}</p>`
    : e.type === 'merge' ? `<p>${esc(text.after.length > 600 ? text.after.slice(0, 600) + '…' : text.after)}</p>`
    : e.action === 'update'
    ? (text ? `<p>${wordDiff(text.before, text.after)}</p>` : `<p class="dim">${esc(e.about.slice(0, 120))}</p>`) +
      e.changes.filter(c => c.field !== 'text').map(c => `<p><span class="dim">${FIELD_NAMES[c.field] || c.field}:</span> <del>${esc(fieldText(c.field, c.before))}</del> <ins>${esc(fieldText(c.field, c.after))}</ins></p>`).join('')
    : `<p>${esc(e.about.length > 600 ? e.about.slice(0, 600) + '…' : e.about)}</p>`;
  const refs = e.action === 'add' && e.refs.length ? `<p class="dim">${e.refs.map(entryName).map(esc).join(e.type === 'ref' ? ' → ' : ' · ')}</p>` : '';
  return `<li class="be ${e.action}" data-buddy="goto" data-key="${esc(e.key)}"><div class="beh">${ic({ add: 'plus', update: 'pen', delete: 'trash', hide: 'eyeoff', show: 'eye', merge: 'l:merge' }[e.action])}<b>${what[0]}</b>${
    e.type === 'card' && e.by ? `<i class="pdot" style="--pc:${pc(ab(e.by))}"></i>` : ''}${e.type !== 'visibility' && /^[KRMAT]\d/.test(e.id) ? `<span class="no">${esc(e.id)}</span>` : ''}${e.unsure ? `<span class="unsure" title="Buddy ist hier nicht sicher">${ic('l:circle-help')}</span>` : ''}<span class="sp"></span>${
    bicon('reject', 'x', 'Ablehnen', `data-key="${esc(e.key)}"`)}${bicon('accept', 'check', 'Übernehmen', `data-key="${esc(e.key)}"`)}</div>${body}${refs}</li>`;
}
function renderDock() {
  const n = review?.board === cur ? openAnswers.reduce((sum, p) => sum + p.preview.entries.length, 0) : 0, badge = dock.querySelector('.bcount');
  badge.hidden = !n;
  badge.textContent = n > 99 ? '99+' : n;
  dock.querySelector('[data-buddy="toggle"]').setAttribute('aria-expanded', String(!$('#buddy-actions').hidden));
}
// A draft of the transcription: what was heard, not yet part of the conversation.
const draftHTML = it => `<li class="be draft" data-buddy="gotoDraft" data-key="${esc(it.id)}"><div class="beh">${ic('mic')}<b>${esc(pname(ab(it.by)))}</b><i class="pdot" style="--pc:${pc(ab(it.by))}"></i>${
  it.role && ROLES[it.role] ? `<span class="dim">${esc(ROLES[it.role])}</span>` : ''}<span class="sp"></span>${
  bicon('dropDraft', 'x', 'Verwerfen', `data-key="${esc(it.id)}"`)}${bicon('takeDraft', 'check', 'Übernehmen', `data-key="${esc(it.id)}"`)}</div><p>${esc((it.text || it.title || '').slice(0, 600))}</p></li>`;
// Both sources in one place: Twine's drafts and Buddy's proposals, each recognisable by icon, name and colour.
function inboxHTML(drafts, buddy) {
  const tab = (key, icon, name, n) => bb('source', `${ic(icon)}<span>${name}</span><b>${n}</b>`, `data-v="${key}" class="src-${key}${reviewOpen === key || (key === 'buddy' && reviewOpen === true) ? ' on' : ''}" aria-pressed="${reviewOpen === key || (key === 'buddy' && reviewOpen === true)}"`);
  return `<div class="sources" role="group" aria-label="Quelle der Vorschläge">${tab('all', 'l:layers', 'Alle', drafts + buddy)}${tab('twine', 'mic', 'Twine', drafts)}${tab('buddy', 'bot', 'Buddy', buddy)}${bicon('close', 'x', 'Schließen')}</div>`;
}
function renderReview() {
  renderDock();
  const el = $('#buddy-review'), drafts = draftCards(), buddy = review?.board === cur;
  const show = !!reviewOpen && !!me && (buddy || (draftsShown() && !!drafts.length));
  el.hidden = !show;
  if (!show) return;
  const tabs = drafts.length || reviewOpen !== true ? inboxHTML(drafts.length, proposedCount()) : '';
  const own = draftsShown() && drafts.length ? `<ul class="own">${drafts.slice(0, 200).map(draftHTML).join('')}${drafts.length > 200 ? `<li class="dim">… und ${drafts.length - 200} weitere</li>` : ''}</ul>
    <footer class="own"><span class="sp"></span>${bb('takeDrafts', `${ic('doublecheck')} Alle ${drafts.length} aus Twine übernehmen`)}</footer>` : '';
  if (!buddy || reviewOpen === 'twine') return setMarkup(el, tabs + (own || '<p class="dim none">Keine Entwürfe aus der Aufnahme.</p>'));
  const { entries, skipped, rounds, stateChanged } = review, MAX = 200, at = openAnswers.findIndex(p => p.id === review.id);
  const count = a => entries.filter(e => e.action === a).length;
  const nothing = !entries.length && !rounds && !stateChanged;
  setMarkup(el, tabs + own + `<header>${ic('bot')}<b>${esc(review.title || 'Vorschläge')}</b><span class="dim">${
    [['add', 'neu'], ['update', 'geändert'], ['delete', 'gelöscht'], ['hide', 'ausblenden'], ['show', 'einblenden'], ['merge', 'zusammenführen']].map(([a, t]) => count(a) && `${count(a)} ${t}`).filter(Boolean).join(' · ')}</span><span class="sp"></span>${openAnswers.length > 1 ? `<span class="dim">${at + 1}/${openAnswers.length}</span>${bicon('nextAnswer', 'cr', 'Nächste Antwort')}` : ''}${bicon('close', 'x', 'Später entscheiden')}</header>
    <ul>${entries.slice(0, MAX).map(entryHTML).join('')}${entries.length > MAX ? `<li class="dim">… und ${entries.length - MAX} weitere</li>` : ''}${nothing ? '<li class="dim">Nichts zu übernehmen.</li>' : ''}</ul>
    ${skipped.length ? `<details><summary>${skipped.length} ausgelassen</summary>${skipped.slice(0, 50).map(s => `<p><b>${esc(s.id)}</b> ${esc(s.about || '')} <span class="dim">${SKIPPED[s.reason] || esc(s.reason)}${s.field ? ` (${esc(s.field)})` : ''}</span></p>`).join('')}</details>` : ''}
    <footer>${bb('rejectAll', nothing ? 'Schließen' : 'Alle ablehnen')}<span class="sp"></span>${nothing ? '' : bb('acceptAll', `${ic('doublecheck')} ${entries.length ? 'Alle übernehmen' : 'Übernehmen'}`)}</footer>`);
}

async function readAnswer(text) {
  let changes;
  // the answer may stand in a code block or between a few sentences
  try { changes = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch (e) {}
  if (changes?.format === 'twine-buddy-exchange') return toast('In der Zwischenablage liegt noch der Board-Export, nicht Buddys Antwort.', 5000, true);
  if (changes?.format !== 'twine-buddy-changes') return toast('In der Zwischenablage liegt keine Antwort von Buddy.', 5000, true);
  const board = cur, { proposal, actions = [], rejectedActions = [] } = await api('POST', buddyPath('buddy/proposals'), { changes });
  if (cur !== board) return;
  const updated = await takeSettings(changes), empty = proposal.closed, left = proposal.preview?.skipped || [];
  await loadProposals(proposal.id);
  if (empty && left.length) review = asReview(board, proposal); // only to read why nothing is left
  if (updated) toast('Buddy-Einstellungen aus dem Chat übernommen');
  else if (empty && !left.length && !actions.length) toast(rejectedActions.length ? 'Buddy wollte etwas zeigen, das es hier nicht gibt.' : 'In dieser Antwort ist nichts Neues.', 4000);
  if (empty && !left.length) {
    $('#pop').hidden = true;
    render();
    return runBuddyActions(actions);
  }
  if (actions.length) setTimeout(() => runBuddyActions(actions), 0);
  reviewOpen = !!review;
  if (reviewOpen) closeSpace();
  $('#pop').hidden = true;
  render();
}

const buddyActions = {
  toggle: () => {
    const actions = $('#buddy-actions'), waiting = review?.board === cur;
    // with proposals waiting, the first press leads straight to them
    if (waiting && !reviewOpen && actions.hidden && $('#buddy-space').hidden) reviewOpen = true;
    else if (reviewOpen && !actions.hidden) reviewOpen = false;
    actions.hidden = !actions.hidden;
    if (actions.hidden && $('#pop').dataset.kind === 'buddy') $('#pop').hidden = true;
    if (actions.hidden) closeSpace();
    renderReview();
  },
  prompt: async () => {
    await buddySaved();
    const d = await api('GET', buddyPath('buddy'));
    await copyText(d.instructions || '', 'Buddy-Initialprompt kopiert');
  },
  settings: async () => {
    if (!$('#pop').hidden && $('#pop .bs')) return void ($('#pop').hidden = true);
    await buddySaved();
    await loadBuddySettings(); // somebody else may have changed them
    if (buddySet) showSettings();
  },
  level: b => changeBuddySetting({ level: Number(b.dataset.v) }),
  area: b => {
    const id = b.dataset.v;
    if (!buddyOpen.delete(id)) buddyOpen.add(id);
    showSettings();
  },
  strength: b => {
    const id = b.dataset.area, strength = Number(b.dataset.v);
    if (strength && !buddySet.settings[id].strength) buddyOpen.add(id);
    changeBuddySetting({ [id]: { ...buddySet.settings[id], strength } });
  },
  function: b => {
    const { area, v } = b.dataset, { strength, on } = buddySet.settings[area];
    changeBuddySetting({ [area]: { strength, on: on.includes(v) ? on.filter(f => f !== v) : [...on, v] } });
  },
  choose: b => changeBuddySetting({ [b.dataset.key]: b.dataset.v }),
  leaveOut: b => {
    const { leaveOut } = buddySet.settings, v = b.dataset.v;
    changeBuddySetting({ leaveOut: leaveOut.includes(v) ? leaveOut.filter(x => x !== v) : [...leaveOut, v] });
  },
  hiddenOut: () => changeBuddySetting({ hidden: !buddySet.settings.hidden }),
  link: () => {
    $('#pop').hidden = true;
    openSpace('link');
  },
  space: () => ($('#buddy-space').hidden ? openSpace() : closeSpace()),
  copy: async () => {
    await buddySaved();
    const { instructions, ...data } = await api('GET', buddyPath('buddy/export'));
    await copyText(JSON.stringify(data), 'Board-JSON kopiert');
  },
  paste: async () => {
    let text;
    try { text = await navigator.clipboard.readText(); } catch (e) {
      // the browser does not let the page read the clipboard: paste by hand
      buddyShow('<textarea id="buddy-paste" rows="8" aria-label="Buddy-JSON" placeholder="Zwischenablage nicht lesbar. Antwort hier einfügen."></textarea>' + bb('previewPaste', `${ic('check')} Vorschläge ansehen`));
      return $('#buddy-paste').focus();
    }
    return readAnswer(text);
  },
  previewPaste: () => readAnswer($('#buddy-paste').value),
  accept: b => decide([b.dataset.key], true),
  reject: b => decide([b.dataset.key], false),
  acceptAll: () => decide('all', true),
  rejectAll: async () => {
    if (openAnswers.some(p => p.id === review.id)) return decide('all', false);
    review = null; // nothing was kept of it
    reviewOpen = false;
    await loadProposals();
    render();
  },
  nextAnswer: () => {
    const at = openAnswers.findIndex(p => p.id === review.id);
    review = asReview(cur, openAnswers[(at + 1) % openAnswers.length]);
    render();
  },
  inbox: () => {
    reviewOpen = reviewOpen ? false : 'all';
    if (reviewOpen) closeSpace();
    if (reviewOpen) $('#pop').hidden = true;
    renderReview();
  },
  source: b => {
    reviewOpen = b.dataset.v === 'buddy' && review ? true : b.dataset.v === 'buddy' ? 'all' : b.dataset.v;
    renderReview();
  },
  takeDraft: b => acceptDrafts([b.dataset.key]),
  takeDrafts: () => acceptDrafts(draftCards().map(it => it.id)),
  dropDraft: b => {
    if (!needMe() || !items.get(b.dataset.key)?.draft) return;
    deleteBoardItem(b.dataset.key);
    render();
  },
  gotoDraft: b => goTo([b.dataset.key]),
  close: () => {
    reviewOpen = false;
    renderReview();
  },
  goto: b => {
    const e = review?.entries.find(x => x.key === b.dataset.key);
    const ids = e ? ([...(['visibility', 'merge'].includes(e.type) ? e.refs : [e.key, ...e.refs])]).filter(x => items.has(x)) : [];
    if (ids.length) goTo(['visibility', 'merge'].includes(e.type) ? ids : ids.slice(0, 1));
  },
  find: () => {
    buddyShow('<input id="buddy-find" aria-label="Nummer oder Text aus dem Chat" placeholder="K12, M7 …"><ul class="pl" id="buddy-found"></ul>');
    $('#buddy-find').focus();
  }
};
function foundHTML(text) {
  const { ids, missing } = parseRefs(text), more = ids.length > 1 ? `<li><button class="rl" data-act="goAll" data-ids="${esc(ids.join(' '))}"><b>${ids.length}</b><span class="x">Alle zeigen</span></button></li>` : '';
  return ids.slice(0, 30).map(id => `<li><button class="rl" data-act="go" data-id="${esc(id)}"><b>${noLabel(items.get(id))}</b><span class="x">${esc(excerpt(id))}</span></button></li>`).join('') + more +
    missing.map(no => `<li class="dim"><b>${no}</b> nicht auf diesem Board</li>`).join('');
}
document.addEventListener('input', e => {
  if (e.target.id === 'buddy-text' && buddySet?.board === cur) buddyTyped(e.target.value);
  if (e.target.id === 'buddy-find') $('#buddy-found').innerHTML = foundHTML(e.target.value);
});
document.addEventListener('keydown', e => {
  if (e.target.id !== 'buddy-find' || e.key !== 'Enter') return;
  e.preventDefault();
  $('#buddy-found button')?.click();
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-buddy]');
  if (b?.dataset.buddy === 'goto' && !getSelection().isCollapsed) return;
  if (b && buddyActions[b.dataset.buddy]) Promise.resolve(buddyActions[b.dataset.buddy](b)).catch(buddyFail);
});
