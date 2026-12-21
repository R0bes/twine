'use strict';
/* Meta objects: everything that is said *about* the conversation - human comments and Buddy's analyses - is one item
   type next to the cards, never a card itself.

   { type:'meta', bid, origin:'human'|'buddy', by?:'a'|'b' (human ones only), kind, text,
     refs:[item ids], tags:[…], prio:''|'hoch'|'mittel'|'niedrig', group?:id of a group item, ts, px?, py? }
   refs point to cards, highlights, references or other meta objects; a reply refers to exactly one meta object.
   px/py exist only once somebody has placed the object by hand.

   { type:'group', bid, origin:'buddy', title, ts }   the results of one analysis

   Numbers: every accepted card, reference, meta object and group gets a number that it keeps for good and that is
   never given out again (field `no`, shown as K12, R3, M7, A2). They are the ids in the Buddy exchange as well. */
const PREFIX = { card: 'K', ref: 'R', meta: 'M', group: 'A' };
const KINDS = ['kommentar', 'beobachtung', 'hypothese', 'klaerung', 'erkenntnis', 'vorschlag'];
const PRIOS = ['', 'hoch', 'mittel', 'niedrig'];
const MAX_NO = 1e6;

// Proposals are not part of the conversation yet, and the section that holds a recording together is never seen.
const unnumbered = d => !!d.draft || d.transcription === true;
const label = it => (PREFIX[it?.type] && Number.isInteger(it.no) ? PREFIX[it.type] + it.no : '');

// Comments (cmt) and the first Buddy notes (cardIds) from before the common model. Id, text, author, time and a
// position chosen by hand stay as they are. Anything else is returned untouched.
function upgradeItem(it) {
  if (it?.type === 'cmt') {
    const { on, type, ...rest } = it;
    return { ...rest, type: 'meta', origin: 'human', kind: 'kommentar', refs: typeof on === 'string' && on ? [on] : [] };
  }
  if (it?.type === 'meta' && !Array.isArray(it.refs)) {
    const { cardIds, ...rest } = it;
    return { ...rest, origin: it.origin || 'buddy', kind: it.kind || 'beobachtung', refs: Array.isArray(cardIds) ? cardIds : [] };
  }
  return it;
}

// Brings the documents of a board up to date in memory; returns whether anything changed.
function upgradeDocs(docs, seq) {
  let changed = false;
  for (const [p, d] of docs) {
    if (!p.startsWith('items/')) continue;
    const next = upgradeItem(d);
    if (next !== d) {
      docs.set(p, next);
      changed = true;
    }
  }
  const items = [...docs].filter(([p, d]) => p.startsWith('items/') && PREFIX[d.type]);
  for (const [, d] of items) if (Number.isInteger(d.no)) seq[d.type] = Math.max(seq[d.type] || 0, d.no);
  // in the order in which people read them, so that the first numbers mean something
  const open = items.filter(([, d]) => !d.no && !unnumbered(d))
    .sort(([, a], [, b]) => (a.ord ?? a.ts ?? 0) - (b.ord ?? b.ts ?? 0));
  for (const [p, d] of open) docs.set(p, { ...d, no: (seq[d.type] = (seq[d.type] || 0) + 1) });
  return changed || open.length > 0;
}

// The number of a document that is about to be written: once given, it cannot be changed from outside.
function numbered(doc, before, seq, taken) {
  if (!PREFIX[doc?.type]) return doc;
  if (before?.type === doc.type && before.no) return doc.no === before.no ? doc : { ...doc, no: before.no };
  const { no, ...rest } = doc;
  if (unnumbered(doc)) return no === undefined ? doc : rest;
  // something that was deleted comes back, or a board is imported
  if (Number.isInteger(no) && no > 0 && no <= MAX_NO && !taken(doc.type, no)) {
    seq[doc.type] = Math.max(seq[doc.type] || 0, no);
    return doc;
  }
  return { ...rest, no: (seq[doc.type] = (seq[doc.type] || 0) + 1) };
}

module.exports = { PREFIX, KINDS, PRIOS, label, upgradeItem, upgradeDocs, numbered };
