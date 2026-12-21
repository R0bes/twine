/* ================= Twine Buddy: clipboard exchange ================= */
const buddyPath = p => `boards/${cur}/${p}`;
const BUDDY_ERRORS = {
  bad_file: 'Diese Datei passt hier nicht.',
  other_board: 'Die Antwort gehört zu einem anderen Board.',
  unknown_exchange: 'Zu dieser Antwort gibt es keinen Export (mehr). Bitte neu exportieren.',
  duplicate_ids: 'In der Antwort kommt eine id doppelt vor.',
  duplicate: 'Diese Aufnahme ist schon im Board.',
  too_large: 'Zu groß für dieses Board.',
  nothing_to_undo: 'Es gibt keinen Import zum Zurücknehmen.'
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
  invalid: 'ungültig'
};
const buddyFail = e => toast(BUDDY_ERRORS[e] || 'Das hat nicht geklappt.', 6000, true);

function buddyShow(html) {
  const pop = $('#pop');
  pop.innerHTML = `<div class="menu bmenu2">${html}</div>`;
  pop.dataset.kind = 'buddy';
  pop.hidden = false;
  const r = $('#buddy-dock').getBoundingClientRect();
  pop.style.left = Math.max(8, r.left - pop.offsetWidth - 8) + 'px';
  pop.style.top = Math.max(8, Math.min(r.top, innerHeight - pop.offsetHeight - 8)) + 'px';
}
const bb = (act, label, extra = '') => `<button data-buddy="${act}" ${extra}>${label}</button>`;
const bicon = (act, icon, label, extra = '') => bb(act, ic(icon), `title="${label}" aria-label="${label}" ${extra}`);

const dock = $('#buddy-dock');
dock.innerHTML = `<button data-buddy="toggle" aria-label="Twine Buddy" title="Twine Buddy" aria-expanded="false">${ic('bot')}<b class="bcount" hidden></b></button>
  <div id="buddy-actions" hidden>${[['prompt', 'promptcopy', 'Initialprompt kopieren'], ['order', 'msg', 'Auftrag für den nächsten Export'], ['copy', 'boardcopy', 'Board kopieren'],
    ['paste', 'paste', 'Buddy-Antwort einfügen'], ['find', 'search', 'Nummer aus dem Chat finden']].map(x => bicon(...x)).join('')}</div>`;

/* ---- the order that goes along with the next export; kept per board on this device ---- */
const BUDDY_LEVELS = ['Korrektur', 'Struktur', 'Semantik', 'Kontext', 'Reflexion'];
function buddyOrder() {
  try { return { level: 0, text: '', ...JSON.parse(lsG('tw-buddy-order-' + cur) || '{}') }; } catch (e) { return { level: 0, text: '' }; }
}
function showOrder() {
  const o = buddyOrder();
  buddyShow(`<div class="fchips">${BUDDY_LEVELS.map((t, i) => bb('level', `${i + 1} ${t}`, `class="fchip" data-v="${i + 1}" aria-pressed="${o.level === i + 1}"`)).join('')}</div>
    <label class="border">${ic('msg')}<textarea id="buddy-order" rows="3" maxlength="4000" aria-label="Individueller Auftrag" placeholder="Individueller Auftrag …">${esc(o.text)}</textarea></label>`);
}
function saveOrder(change) {
  lsS('tw-buddy-order-' + cur, JSON.stringify({ ...buddyOrder(), ...change }));
  renderDock();
}

/* ---- the proposals of an answer, decided one by one ---- */
/* The answer stays on this device until everything in it has been decided, so it survives a reload. What can be done
   with it is worked out by the server against the board as it is now. */
let review = null; // { board, changes, rejected: [key], entries, skipped, rounds, stateChanged }
let reviewOpen = false, reviewBusy = false;
const reviewKey = () => 'tw-buddy-review-' + cur;
const keepReview = () => lsS(reviewKey(), review ? JSON.stringify({ changes: review.changes, rejected: review.rejected }) : '');
const proposalFor = id => (review?.board === cur ? review.entries.find(e => e.key === id && e.action !== 'add') : null);

async function loadReview(changes, rejected = []) {
  const board = cur;
  const p = await api('POST', buddyPath('buddy/import'), { changes, apply: false });
  if (cur !== board) return;
  review = { board, changes, rejected, entries: p.entries.filter(e => !rejected.includes(e.key)), skipped: p.skipped, rounds: p.rounds, stateChanged: p.stateChanged };
}
// after an undo, or when somebody else has changed the board
async function refreshReview() {
  if (!review || review.board !== cur) return;
  await loadReview(review.changes, review.rejected);
  render();
}
async function restoreReview() {
  review = null;
  reviewOpen = false;
  let saved = null;
  try { saved = JSON.parse(lsG(reviewKey()) || 'null'); } catch (e) {}
  if (saved?.changes) try { await loadReview(saved.changes, saved.rejected || []); } catch (e) { lsS(reviewKey(), ''); }
  renderReview();
}
async function sendReview(only, finish) {
  const board = cur;
  const p = await api('POST', buddyPath('buddy/import'), { changes: review.changes, apply: true, only, finish });
  if (cur !== board) return null;
  if (p.historyId) recordBuddyHistory(p.historyId);
  return p;
}
async function decide(keys, accept) {
  if (reviewBusy || !review || review.board !== cur) return;
  reviewBusy = true;
  try {
    const by = new Map(review.entries.map(e => [e.key, e])), chosen = new Set();
    // accepting an entry accepts the new ones it needs; rejecting one rejects those that need it
    const take = key => {
      if (chosen.has(key) || !by.has(key)) return;
      chosen.add(key);
      if (accept) by.get(key).needs.forEach(take);
      else for (const e of review.entries) if (e.needs.includes(key)) take(e.key);
    };
    keys.forEach(take);
    const rest = review.entries.filter(e => !chosen.has(e.key));
    let done = null;
    if (accept || !rest.length) done = await sendReview(accept ? [...chosen] : [], !rest.length);
    if (!accept) review.rejected.push(...chosen);
    review.entries = rest;
    if (chosen.size > keys.length) toast(`${chosen.size - keys.length} zugehörige ${accept ? 'mit übernommen' : 'mit abgelehnt'}`);
    if (accept && done && done.summary.add + done.summary.update + done.summary.delete < chosen.size)
      toast('Ein Teil wurde inzwischen bearbeitet und bleibt unverändert.', 5000, true);
    if (!rest.length) {
      review = null;
      reviewOpen = false;
    }
    keepReview();
  } finally {
    reviewBusy = false;
    render();
  }
}

const ENTRY_TYPES = { card: 'Karte', ref: 'Referenz', meta: 'Metaobjekt' };
const FIELD_NAMES = { title: 'Titel', role: 'Art', kind: 'Art', flags: 'Markierungen', by: 'Sprecher', tags: 'Tags', prio: 'Priorität', refs: 'Bezüge', group: 'Analyse',
  label: 'Beschriftung', when: 'Zeit', ord: 'Reihenfolge', endOrd: 'Ende', color: 'Farbe', c: 'Farbe', src: 'Von', dst: 'Zu', mark: 'Textmarke', bi: 'Beidseitig' };
// Words that were taken out and put in; long texts only show the changed part.
function wordDiff(before, after) {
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
  if (k === 'group') return items.get(v)?.title || '';
  return Array.isArray(v) ? v.join(', ') : isObj(v) ? '' : String(v ?? '');
}
function entryHTML(e) {
  const what = e.type === 'meta' ? META_KINDS[e.kind] || META_KINDS.beobachtung
    : e.type === 'ref' ? ['Referenz', 'bez'] : [KINDS[e.kind]?.[0] || 'Karte', KINDS[e.kind]?.[1] || 'card'];
  const text = e.changes.find(c => c.field === 'text');
  const body = e.action === 'update'
    ? (text ? `<p>${wordDiff(text.before, text.after)}</p>` : `<p class="dim">${esc(e.about.slice(0, 120))}</p>`) +
      e.changes.filter(c => c.field !== 'text').map(c => `<p><span class="dim">${FIELD_NAMES[c.field] || c.field}:</span> <del>${esc(fieldText(c.field, c.before))}</del> <ins>${esc(fieldText(c.field, c.after))}</ins></p>`).join('')
    : `<p>${esc(e.about.length > 600 ? e.about.slice(0, 600) + '…' : e.about)}</p>`;
  const refs = e.action === 'add' && e.refs.length ? `<p class="dim">${e.refs.map(entryName).map(esc).join(e.type === 'ref' ? ' → ' : ' · ')}</p>` : '';
  return `<li class="be ${e.action}" data-buddy="goto" data-key="${esc(e.key)}"><div class="beh">${ic({ add: 'plus', update: 'pen', delete: 'trash' }[e.action])}<b>${what[0]}</b>${
    e.type === 'card' && e.by ? `<i class="pdot" style="--pc:${pc(ab(e.by))}"></i>` : ''}${/^[KRMA]\d/.test(e.id) ? `<span class="no">${esc(e.id)}</span>` : ''}<span class="sp"></span>${
    bicon('reject', 'x', 'Ablehnen', `data-key="${esc(e.key)}"`)}${bicon('accept', 'check', 'Übernehmen', `data-key="${esc(e.key)}"`)}</div>${body}${refs}</li>`;
}
function renderDock() {
  const n = review?.board === cur ? review.entries.length : 0, badge = dock.querySelector('.bcount'), o = buddyOrder();
  badge.hidden = !n;
  badge.textContent = n > 99 ? '99+' : n;
  dock.querySelector('[data-buddy="order"]').classList.toggle('set', !!(o.level || o.text.trim()));
  dock.querySelector('[data-buddy="toggle"]').setAttribute('aria-expanded', String(!$('#buddy-actions').hidden));
}
function renderReview() {
  renderDock();
  const el = $('#buddy-review'), show = reviewOpen && review?.board === cur && !!me;
  el.hidden = !show;
  if (!show) return;
  const { entries, skipped, rounds, stateChanged } = review, MAX = 200;
  const count = a => entries.filter(e => e.action === a).length;
  const nothing = !entries.length && !rounds && !stateChanged;
  setMarkup(el, `<header>${ic('bot')}<b>${esc(review.changes.analysis?.title || 'Vorschläge')}</b><span class="dim">${
    [['add', 'neu'], ['update', 'geändert'], ['delete', 'gelöscht']].map(([a, t]) => count(a) && `${count(a)} ${t}`).filter(Boolean).join(' · ')}</span><span class="sp"></span>${bicon('close', 'x', 'Später entscheiden')}</header>
    <ul>${entries.slice(0, MAX).map(entryHTML).join('')}${entries.length > MAX ? `<li class="dim">… und ${entries.length - MAX} weitere</li>` : ''}${nothing ? '<li class="dim">Nichts zu übernehmen.</li>' : ''}</ul>
    ${skipped.length ? `<details><summary>${skipped.length} ausgelassen</summary>${skipped.slice(0, 50).map(s => `<p><b>${esc(s.id)}</b> ${esc(s.about || '')} <span class="dim">${SKIPPED[s.reason] || esc(s.reason)}</span></p>`).join('')}</details>` : ''}
    <footer>${bb('rejectAll', nothing ? 'Schließen' : 'Alle ablehnen')}<span class="sp"></span>${nothing ? '' : bb('acceptAll', `${ic('doublecheck')} ${entries.length ? 'Alle übernehmen' : 'Übernehmen'}`)}</footer>`);
}

const buddyActions = {
  toggle: () => {
    const actions = $('#buddy-actions'), waiting = review?.board === cur;
    // with proposals waiting, the first press leads straight to them
    if (waiting && !reviewOpen && actions.hidden) reviewOpen = true;
    else if (reviewOpen && !actions.hidden) reviewOpen = false;
    actions.hidden = !actions.hidden;
    if (actions.hidden && $('#pop').dataset.kind === 'buddy') $('#pop').hidden = true;
    renderReview();
  },
  prompt: async () => {
    const d = await api('GET', buddyPath('buddy'));
    await copyText(d.instructions || '', 'Buddy-Initialprompt kopiert');
  },
  order: () => {
    if (!$('#pop').hidden && $('#buddy-order')) $('#pop').hidden = true;
    else {
      showOrder();
      $('#buddy-order').focus();
    }
  },
  level: b => {
    const v = Number(b.dataset.v);
    saveOrder({ level: buddyOrder().level === v ? 0 : v, text: $('#buddy-order').value });
    showOrder();
  },
  copy: async () => {
    const { instructions, ...data } = await api('GET', buddyPath('buddy/export'));
    const { level, text } = buddyOrder();
    if (level || text.trim()) data.request = { ...(level ? { level } : {}), ...(text.trim() ? { text: text.trim() } : {}) };
    await copyText(JSON.stringify(data), data.request ? 'Board-JSON mit Auftrag kopiert' : 'Board-JSON kopiert');
  },
  paste: () => {
    buddyShow('<textarea id="buddy-paste" rows="8" aria-label="Buddy-JSON" placeholder="JSON-Antwort hier einfügen"></textarea>' + bb('previewPaste', `${ic('check')} Vorschläge ansehen`));
    $('#buddy-paste').focus();
  },
  previewPaste: async () => {
    let changes;
    try {
      // the answer may stand in a code block or between a few sentences
      const text = $('#buddy-paste').value;
      changes = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    } catch (e) { return buddyFail('bad_file'); }
    await loadReview(changes);
    if (!review) return;
    keepReview();
    reviewOpen = true;
    $('#pop').hidden = true;
    render();
  },
  accept: b => decide([b.dataset.key], true),
  reject: b => decide([b.dataset.key], false),
  acceptAll: () => decide(review.entries.map(e => e.key), true),
  rejectAll: async () => {
    if (review.entries.length) return decide(review.entries.map(e => e.key), false);
    review = null;
    keepReview();
    render();
  },
  close: () => {
    reviewOpen = false;
    renderReview();
  },
  goto: b => {
    const e = review?.entries.find(x => x.key === b.dataset.key);
    const id = e && [e.key, ...e.refs].find(x => items.has(x));
    if (!id) return;
    sel = id;
    render();
    center(id);
  },
  find: () => {
    buddyShow('<input id="buddy-find" aria-label="Nummer oder Text aus dem Chat" placeholder="K12, M7 …"><ul class="pl" id="buddy-found"></ul>');
    $('#buddy-find').focus();
  }
};
function foundHTML(text) {
  const ids = [...new Set((text.match(/\b[KRMA]\d{1,6}\b/gi) || []).map(x => x.toUpperCase()))].slice(0, 30);
  return ids.map(no => {
    const id = findByNo(no);
    return id ? `<li><button class="rl" data-act="go" data-id="${esc(id)}"><b>${no}</b><span class="x">${esc(excerpt(id))}</span></button></li>` : `<li class="dim"><b>${no}</b> nicht auf diesem Board</li>`;
  }).join('');
}
document.addEventListener('input', e => {
  if (e.target.id === 'buddy-order') saveOrder({ text: e.target.value });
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
