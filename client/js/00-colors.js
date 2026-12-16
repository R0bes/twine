/* All colour values of the app in one place (a theme would replace these), plus the browser's own profile.
   Values are fixed; the comments give the OKLCH definition they come from. */
const PERSON_COLORS = [
  '#86700a', // ochre  .55 .11 95
  '#337f1f', // moss   .53 .15 140
  '#00697b', // petrol .48 .10 215
  '#254bb2', // blue   .45 .17 265
  '#702abc', // violet .47 .21 300
  '#a7207b' //  berry  .50 .19 345
];
const KIND_COLORS = {
  statement: '#4c94ec', // .66 .15 255
  question: '#e3ae28', //  .78 .15 85
  request: '#ed5c9e', //   .68 .19 355
  agreement: '#21bfa0', // .72 .13 175
  time: '#495057'
};
// surfaces: section and card backgrounds, highlights, reference lines (.92 .07 h)
const TINTS = [
  '#f3e5b0', // 95
  '#c8f2c8', // 145
  '#d1e7ff', // 250
  '#ffd8e9', // 350
  '#e9deff', // 300
  '#adf4f3' //  195
];
// the same hues as strokes, for reference lines (.66 .12 h)
const TINT_LINES = ['#a9912b', '#60a563', '#5497d9', '#c8729c', '#9e80d1', '#0fa7a7'];

// name + colour of the person using this browser, asked once and carried into every board
function getProfile() {
  try {
    const p = JSON.parse(localStorage.getItem('tw-profile'));
    return p && p.n && PERSON_COLORS.includes(p.c) ? p : null;
  } catch (e) {
    return null;
  }
}
function setProfile(n, c, t = Date.now()) {
  try {
    localStorage.setItem('tw-profile', JSON.stringify({ n, c, t }));
  } catch (e) {}
}
async function api(method, path, body) {
  const r = await fetch('/api/' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw d.error || 'failed';
  return d;
}
// the 48 invite icons; an invite is a sequence of indexes into this list
// five columns; a code is one icon from each, in column order (an icon's index % 5 is its column)
const INVITE_ICONS = [
  '🌹',
  '🍋',
  '🍀',
  '🐬',
  '🐈‍⬛',
  '🍅',
  '⭐',
  '🌵',
  '🧢',
  '🎩',
  '🎈',
  '💡',
  '🐢',
  '🌀',
  '🐦‍⬛',
  '🧲',
  '🔑',
  '🍏',
  '🦋',
  '🕶️',
  '🚗',
  '🐤',
  '🌲',
  '🪣',
  '♟️'
];
