/* ================= helpers ================= */
const $ = s => document.querySelector(s);
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const ab = v => (v === 'a' || v === 'b' ? v : '');
const other = p => (p === 'a' ? 'b' : p === 'b' ? 'a' : '');
const clone = o => JSON.parse(JSON.stringify(o));
const lsG = k => {
  try {
    return localStorage.getItem(k);
  } catch (e) {
    return null;
  }
};
const lsS = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch (e) {}
};
const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);
const str = v => (typeof v === 'string' ? v : '');
const okColor = c => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : null);
const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
const HC = TINTS;
const FX = 120,
  FY = 60;
let FW = 930;
// one "Art" per card: content kinds (stored in icon) or conversation moves (stored in role); Wichtig/Schlüsselmoment are flags on top
const MOVES = {
  frage: ['Frage', 'qm'],
  antwort: ['Antwort', 'ans'],
  wunsch: ['Bitte', 'wunsch'],
  reaktion: ['Reaktion', 'rea'],
  regel: ['Vereinbarung', 'regel']
};
const AUTOK = ['antwort', 'reaktion'];
// kinds that matter while sorting; everything else (old content kinds, Aufgabe, Merken) shows as Aussage
const KINDS = {
  '': ['Aussage', 'i_aussage'],
  ...MOVES,
  zeitpunkt: ['Zeitpunkt', 'zeitpunkt'],
  abschnitt: ['Zeitabschnitt', 'abschnitt']
};
const AK = {
  '': KIND_COLORS.statement,
  frage: KIND_COLORS.question,
  antwort: KIND_COLORS.question,
  wunsch: KIND_COLORS.request,
  reaktion: KIND_COLORS.request,
  regel: KIND_COLORS.agreement,
  zeitpunkt: KIND_COLORS.time,
  abschnitt: KIND_COLORS.time
};
// icons inside round badges: centred and scaled to the same visual size, stroke kept equal
const BANG = `<svg class="i bang" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5v10" style="stroke-width:3.4;stroke-linecap:round"/><circle cx="12" cy="19.6" r="2.1" style="fill:currentColor;stroke:none"/></svg>`;
const NORM = {};
function icN(n, box = 15, sw = 2.2) {
  if (!P[n]) return '';
  if (!NORM[n]) {
    let bb = null;
    try {
      measP.setAttribute('d', P[n]);
      bb = measP.getBBox();
    } catch (e) {}
    if (!bb || (!bb.width && !bb.height)) NORM[n] = { t: '', k: 1 };
    else {
      const k = Math.min(1.6, box / Math.max(bb.width, bb.height, 1)),
        cx = bb.x + bb.width / 2,
        cy = bb.y + bb.height / 2;
      NORM[n] = { t: `translate(12 12) scale(${k.toFixed(3)}) translate(${(-cx).toFixed(2)} ${(-cy).toFixed(2)})`, k };
    }
  }
  const z = NORM[n];
  return `<svg class="i n" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}" transform="${z.t}" style="stroke-width:${(sw / z.k).toFixed(2)}"/></svg>`;
}
const ansRole = qid => ((items.get(qid) || {}).role === 'wunsch' ? 'reaktion' : 'antwort');
const kindOf = it => (KINDS[it.role || ''] ? it.role || '' : '');
const OPENERS = ['frage', 'wunsch'];
const FLAGS = {
  wichtig: ['Wichtig', 'i_wichtig', '#e03131'],
  schluessel: ['Schlüsselmoment', 'i_schluessel', '#f59f00'],
  merken: ['Merken', 'merken', '#7048e8'],
  klaeren: ['Noch klären', 'klaeren', '#0c8599']
};
const flagsOf = it => (Array.isArray(it.flags) ? it.flags.filter(x => FLAGS[x]) : []);
const artName = it => KINDS[kindOf(it)][0];
const artIcon = it => KINDS[kindOf(it)][1];
const ROLES = {
  '': 'Aussage',
  frage: 'Frage',
  antwort: 'Antwort',
  wunsch: 'Bitte',
  reaktion: 'Reaktion',
  regel: 'Vereinbarung',
  merken: 'Merken',
  aufgabe: 'Aufgabe',
  zeitpunkt: 'Zeitpunkt',
  abschnitt: 'Zeitabschnitt'
};
const DAY = 864e5;
const pad2 = n => String(n).padStart(2, '0');
const hm = d => pad2(d.getHours()) + ':' + pad2(d.getMinutes());
const iso = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const dayLbl = d =>
  d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }).replace(',', '');
const dayShort = d => d.getDate() + '.' + (d.getMonth() + 1) + '.';
const fmtTs = t => {
  if (!t) return '';
  const d = new Date(t);
  return dayShort(d) + ' ' + hm(d);
};
const dayStart = ts => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const parseD = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null;
};
const tmMin = s => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || '');
  return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
};
const atMin = (day, min) => {
  const d = new Date(day);
  d.setHours(0, min, 0, 0);
  return d.getTime();
};
const plusDays = (ts, n) => {
  const d = new Date(ts);
  d.setDate(d.getDate() + n);
  return d.getTime();
};


// Keep clipboard operations usable when access to the browser clipboard is denied.
async function copyText(value, success = 'Kopiert') {
  try {
    await navigator.clipboard.writeText(value);
    toast(success);
  } catch {
    const dialog = document.createElement('dialog');
    const label = document.createElement('p');
    label.textContent = 'Text kopieren (Strg+C oder Auswahl kopieren)';
    const area = document.createElement('textarea');
    area.readOnly = true;
    area.value = value;
    area.style.cssText = 'display:block;width:min(75vw,640px);height:45vh;max-height:420px;white-space:pre';
    const close = document.createElement('button');
    close.textContent = 'Schließen';
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.append(label, area, close);
    document.body.append(dialog);
    dialog.showModal();
    area.focus();
    area.select();
  }
}
