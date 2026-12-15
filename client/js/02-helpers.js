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
// personal theme: neutral (resting controls, secondary text) and accent (active, highlight, now)
const THC = {
  acc: ['#ff4f00', '#f03e3e', '#d6336c', '#ae3ec9', '#7048e8', '#1c7ed6', '#0ca678', '#f59f00'],
  neu: ['#71747c', '#868e96', '#5c677d', '#6b6f5c', '#7d6b5d', '#5f6f7a', '#495057', '#8a7f9a']
};
let theme = (() => {
    try {
      return JSON.parse(lsG('tw-theme') || '{}') || {};
    } catch (e) {
      return {};
    }
  })(),
  thOpen = null;
function applyTheme() {
  const r = document.documentElement.style;
  if (theme.acc) r.setProperty('--acc', theme.acc);
  else r.removeProperty('--acc');
  if (theme.neu) r.setProperty('--mute', theme.neu);
  else r.removeProperty('--mute');
  document
    .querySelectorAll('#cfg .thd')
    .forEach(d => d.style.setProperty('--pc', theme[d.dataset.k] || THC[d.dataset.k][0]));
  const pl = document.querySelector('[data-pal="th"]');
  if (pl) {
    pl.hidden = !thOpen;
    if (thOpen) {
      const cur = theme[thOpen] || THC[thOpen][0];
      pl.innerHTML = THC[thOpen]
        .map(
          c =>
            `<button class="${c === cur ? 'on' : ''}" style="--hc:${c}" data-act="thcol" data-c="${c}" aria-label="Farbe ${c}"></button>`
        )
        .join('');
    }
  }
}
applyTheme();
const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);
const str = v => (typeof v === 'string' ? v : '');
const okColor = c => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : null);
const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
const HC = ['#ffd43b', '#69db7c', '#74c0fc', '#f783ac', '#ffa94d'];
const FX = 120,
  FY = 60,
  FW = 930;
const RK = { frage: '#d9480f', wunsch: '#9c36b5', regel: '#2b8a3e', merken: '#1864ab', aufgabe: '#0b7285' };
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
  '': '#3b5bdb',
  frage: '#0ca678',
  antwort: '#0ca678',
  wunsch: '#d6336c',
  reaktion: '#d6336c',
  regel: '#74b816',
  zeitpunkt: '#495057',
  abschnitt: '#495057'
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
  merken: ['Merken', 'merken', '#7048e8']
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
const AGREEABLE = ['card', 'ref'];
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
