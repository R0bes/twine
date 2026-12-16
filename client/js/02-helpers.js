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
// who I am and which board was open last are remembered per session
const lsK = k => {
  const s = new URLSearchParams(location.search).get('s');
  return s && (k === 'tw-me' || k === 'tw-last') ? k + ':' + s : k;
};
const lsG = k => {
  try {
    return localStorage.getItem(lsK(k));
  } catch (e) {
    return null;
  }
};
const lsS = (k, v) => {
  try {
    localStorage.setItem(lsK(k), v);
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
// the same colour turned on the OKLCH hue circle (same lightness, chroma reduced until it fits sRGB); null for greys
function rotateHue(hex, deg) {
  const lin = [1, 3, 5].map(i => {
    const v = parseInt(hex.substr(i, 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = lin,
    l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b),
    L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    h = Math.atan2(B, A) + (deg * Math.PI) / 180;
  let C = Math.hypot(A, B);
  if (C < 0.04) return null;
  for (; ; C *= 0.96) {
    const a2 = C * Math.cos(h),
      b2 = C * Math.sin(h),
      l2 = (L + 0.3963377774 * a2 + 0.2158037573 * b2) ** 3,
      m2 = (L - 0.1055613458 * a2 - 0.0638541728 * b2) ** 3,
      s2 = (L - 0.0894841775 * a2 - 1.291485548 * b2) ** 3,
      out = [
        4.0767416621 * l2 - 3.3077115913 * m2 + 0.2309699292 * s2,
        -1.2684380046 * l2 + 2.6097574011 * m2 - 0.3413193965 * s2,
        -0.0041960863 * l2 - 0.7034186147 * m2 + 1.707614701 * s2
      ];
    if (C > 0.001 && out.some(v => v < -0.0005 || v > 1.0005)) continue;
    return (
      '#' +
      out
        .map(v => {
          v = Math.min(1, Math.max(0, v));
          v = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
          return Math.round(v * 255)
            .toString(16)
            .padStart(2, '0');
        })
        .join('')
    );
  }
}
// grey is the app's own colour, so a person can't have it
const isGrey = c => rotateHue(c, 0) === null;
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
