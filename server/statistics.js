'use strict';
/* Words and speech time per person, counted rather than estimated by a language model. Nothing here says what the
   shares mean.

   Words: runs of letters and digits in the text of a card as it stands on the board.
   Speech time: from the time stamps of the transcribed words behind a card. Pauses of up to BRIDGE seconds between two
   words belong to speaking, longer ones do not. Where a person's parts overlap they count once; where both speak at
   the same time it counts for both, and `overlap` says how much that was. Cards without usable time stamps have no
   speech time; `coverage` is the share of a person's words that has one. Below MIN_COVERAGE there is no time at all,
   because the shares would mislead. */
const fs = require('fs');
const { flowOf, sectionsOf, label } = require('./meta-objects');
const { segments } = require('./merge');

const BRIDGE = 1;
const MIN_COVERAGE = 0.8;
const words = text => (String(text || '').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
const round = (n, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

function union(spans) {
  const out = [];
  for (const [s, e] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}
const total = spans => spans.reduce((n, [s, e]) => n + e - s, 0);
function common(a, b) {
  let n = 0;
  for (const [s, e] of a) for (const [t, f] of b) n += Math.max(0, Math.min(e, f) - Math.max(s, t));
  return n;
}

// when the words behind a card were spoken, in seconds within the recording; null if that is not known for sure
function spansOf(card, state) {
  const parts = segments(card.source);
  if (!parts.length || !state) return null;
  const spans = [];
  for (const { recordingId, wordStart, wordEnd } of parts) {
    if (recordingId !== state.id || !Number.isInteger(wordStart) || !Number.isInteger(wordEnd)) return null;
    for (let i = wordStart; i <= wordEnd; i++) {
      const w = state.words?.[i];
      if (!Array.isArray(w) || !Number.isFinite(w[2]) || !Number.isFinite(w[3]) || w[3] < w[2]) return null;
      const last = spans.at(-1);
      // input boundaries and jumps backwards start over
      if (last && w[2] >= last[0] && w[2] - last[1] <= BRIDGE) last[1] = Math.max(last[1], w[3]);
      else spans.push([w[2], w[3]]);
    }
  }
  return spans;
}

function count(cards, state) {
  const people = {};
  for (const by of ['a', 'b']) {
    const mine = cards.filter(c => c.by === by).map(c => ({ words: words(c.text), spans: spansOf(c, state) })).filter(c => c.words);
    const all = mine.reduce((n, c) => n + c.words, 0), timed = mine.filter(c => c.spans);
    people[by] = { contributions: mine.length, words: all, wordsPerContribution: mine.length ? round(all / mine.length) : 0,
      coverage: all ? round(timed.reduce((n, c) => n + c.words, 0) / all, 2) : 0, spans: union(timed.flatMap(c => c.spans)), timed: timed.length };
  }
  const sum = f => f(people.a) + f(people.b), share = (n, of) => (of ? round((100 * n) / of) : 0);
  const reliable = ['a', 'b'].every(p => !people[p].words || people[p].coverage >= MIN_COVERAGE) && sum(p => p.timed) > 0;
  const allWords = sum(p => p.words), seconds = sum(p => total(p.spans));
  const overlap = reliable ? round(common(people.a.spans, people.b.spans)) : null;
  for (const p of Object.values(people)) {
    p.wordShare = share(p.words, allWords);
    if (reliable) {
      p.speechSeconds = round(total(p.spans));
      p.speechShare = share(total(p.spans), seconds);
      p.secondsPerContribution = p.timed ? round(total(p.spans) / p.timed) : 0;
    }
    delete p.spans;
    delete p.timed;
  }
  return { people, words: allWords, contributions: sum(p => p.contributions),
    speechTime: reliable ? { seconds: round(seconds), overlap } : null };
}

/* cards: ids to count, by default everything that is visible and not in a technical or meta section. */
function statistics(file, store, { cards = null, sections = false, hidden = false, leaveOut = ['meta_conversation', 'transcription_review', 'technical', 'pause'] } = {}) {
  const items = new Map(store.query('items').map(x => [x.id, x.data])), flow = flowOf(items), within = sectionsOf(flow);
  const wanted = cards && new Set(cards);
  const spoken = flow.filter(([id, c]) => !['abschnitt', 'zeitpunkt'].includes(c.role) &&
    (wanted ? wanted.has(id) : (hidden || !c.hidden) && !leaveOut.includes(items.get(within.get(id))?.sect)));
  let state = null;
  try { state = JSON.parse(fs.readFileSync(file.replace(/\.buddy\.json$/, '.transcription.json'), 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const out = count(spoken.map(([, c]) => c), state);
  const names = store.get('meta/people') || {};
  for (const p of ['a', 'b']) out.people[p] = { name: names[p]?.n || p.toUpperCase(), color: names[p]?.c || '', ...out.people[p] };
  const notes = [];
  if (!out.speechTime && out.words) notes.push('Keine Redezeit: für zu viele Beiträge fehlen verlässliche Zeitstempel.');
  const guessed = (state?.inputs || []).some(i => i.speakers === 'assumed');
  if (guessed) notes.push('Bei mindestens einer Aufnahme wurden die Sprecher vermutet. Die Anteile sind so verlässlich wie die Zuordnung auf den Karten.');
  if (out.speechTime?.overlap) notes.push('Gleichzeitiges Sprechen zählt bei beiden Personen.');
  return {
    ...out,
    scope: { cards: spoken.length, leftOut: flow.filter(([, c]) => !['abschnitt', 'zeitpunkt'].includes(c.role)).length - spoken.length },
    method: { words: 'Wörter im Kartentext', speechTime: `Zeitstempel der Transkriptwörter, Pausen bis ${BRIDGE} s zählen mit`, minCoverage: MIN_COVERAGE },
    notes,
    ...(sections ? { sections: [...new Set([...within.values()])].map(sec => {
      const part = spoken.filter(([id]) => within.get(id) === sec).map(([, c]) => c);
      return part.length ? { id: label(items.get(sec)), title: items.get(sec).title || '', ...count(part, state) } : null;
    }).filter(Boolean) } : {})
  };
}

module.exports = { statistics, words };
