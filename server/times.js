'use strict';
/* When was a card said? Every transcribed word has a time within its recording. The card texts are corrected
   versions of those words, so they can be found again: runs of three words that occur exactly once on both sides
   are fixed points, and the longest chain of them that is in order on both sides places the cards. */

const tokens = s =>
  String(s || '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) || [];
const GRAM = 3;

// position of every run of words that occurs exactly once
function unique(list) {
  const at = new Map();
  for (let i = 0; i + GRAM <= list.length; i++) {
    const k = list.slice(i, i + GRAM).join(' ');
    at.set(k, at.has(k) ? -1 : i);
  }
  return at;
}

// longest chain of pairs that rises in both positions (pairs come sorted by the first)
function chain(pairs) {
  const tails = [],
    back = [];
  pairs.forEach(([, y], i) => {
    let lo = 0,
      hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      pairs[tails[mid]][1] < y ? (lo = mid + 1) : (hi = mid);
    }
    back[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
  });
  const out = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = back[i]) out.unshift(pairs[i]);
  return out;
}

/* words: the transcript as tokens. cards: token lists in board order.
   Returns for each card the position in the transcript where it starts, or null. */
function align(words, cards) {
  const all = [],
    first = [];
  for (const c of cards) {
    first.push(all.length);
    all.push(...c);
  }
  const inWords = unique(words),
    pairs = [];
  for (const [k, i] of unique(all)) if (i >= 0 && inWords.get(k) >= 0) pairs.push([i, inWords.get(k)]);
  pairs.sort((a, b) => a[0] - b[0]);
  const fixed = chain(pairs);
  const out = cards.map((c, n) => {
    const hit = fixed.find(([i]) => i >= first[n] && i + GRAM <= first[n] + c.length);
    return hit ? Math.max(0, hit[1] - (hit[0] - first[n])) : null;
  });
  // short or heavily corrected cards: look for them between their neighbours
  out.forEach((pos, n) => {
    const c = cards[n];
    if (pos !== null || !c.length) return;
    let lo = 0,
      hi = words.length;
    for (let i = n - 1; i >= 0; i--)
      if (out[i] !== null) {
        lo = out[i] + 1;
        break;
      }
    for (let i = n + 1; i < cards.length; i++)
      if (out[i] !== null) {
        hi = out[i];
        break;
      }
    // without a neighbour on one side there is nothing to hold on to
    if (lo === 0 || hi === words.length || hi - lo > 400) return;
    let best = 0;
    for (let at = lo; at < hi; at++) {
      const near = new Set(words.slice(at, at + c.length + 2));
      const score = c.filter(w => near.has(w)).length / c.length;
      if (score > best && near.has(c[0])) [best, out[n]] = [score, at];
    }
    if (best < 0.6) out[n] = null;
  });
  return out;
}

const stamp = w => `${w.d} ${w.tm}`;
// set by this module and not touched by hand since
const fromAudio = w => !!w && !!w.src && w.src === stamp(w);
const free = w => !w || (!w.d && !w.tm) || fromAudio(w);

/* rounds: with startedAt ("2026-12-18T19:59", local time) and words [word, start, …].
   cards: [id, item] in any order. Returns [id, when] for every card whose time changes. */
function cardTimes(rounds, cards) {
  const words = [],
    times = [];
  for (const r of [...rounds].sort((a, b) => a.n - b.n)) {
    if (!r.startedAt) continue;
    // calendar arithmetic only, so the server's time zone does not matter
    const t0 = Date.parse(r.startedAt + 'Z');
    for (const [word, start] of r.words)
      for (const t of tokens(word)) {
        words.push(t);
        times.push(t0 + start * 1000);
      }
  }
  const spoken = cards
    .filter(([, c]) => c.type === 'card' && c.mode !== 'free' && !['abschnitt', 'zeitpunkt'].includes(c.role))
    .sort(([, a], [, b]) => a.ord - b.ord);
  const at = align(
      words,
      spoken.map(([, c]) => tokens(c.text))
    ),
    out = [];
  spoken.forEach(([id, c], n) => {
    if (!free(c.when)) return;
    let when = { d: '', tm: '', ca: false };
    if (at[n] !== null) {
      const iso = new Date(times[at[n]]).toISOString(),
        w = { d: iso.slice(0, 10), tm: iso.slice(11, 16) };
      when = { ...w, ca: false, src: stamp(w) };
    } else if (!fromAudio(c.when)) return;
    if (!c.when || stamp(c.when) !== stamp(when)) out.push([id, when]);
  });
  return out;
}

module.exports = { cardTimes, align, tokens, free };
