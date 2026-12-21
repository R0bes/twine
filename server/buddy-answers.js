'use strict';
/* Answers of Buddy that wait for the people. They live on the server (`answers` in <board>.buddy.json), so it does not
   matter whether one was pasted or came over the direct connection, and every device shows the same open proposals.

   { id, from:'paste'|'mcp', name?, at, digest, changes?, applied:{ key: name }, rejected:{ key: name }, numbers,
     history:[ids], closed? }
   `changes` is dropped once everything is decided; what remains lets a repeated answer be recognised. */
const buddy = require('./buddy');
const crypto = require('crypto');

const MAX_OPEN = 10;
const MAX_CLOSED = 30;
const MAX_KEYS = 6000;
const rnd = () => 'p-' + crypto.randomBytes(8).toString('hex');
const digestOf = changes => crypto.createHash('sha256').update(buddy.stable(changes)).digest('hex').slice(0, 32);
const fail = (status, error) => ({ status, error });

// what is still open in an answer, against the board as it is now
function preview(file, store, id, answer) {
  const decided = k => Object.hasOwn(answer.applied, k) || Object.hasOwn(answer.rejected, k);
  const out = buddy.importChanges(file, store, id, answer.changes, false, { finish: true, decided });
  if (out.status !== 200) return out;
  const names = new Set([...Object.values(answer.applied), ...Object.values(answer.rejected)]);
  const entries = out.entries.filter(e => !decided(e.key));
  // the rest of an accepted merge or correction is no news
  return { ...out, entries, skipped: out.skipped.filter(s => !names.has(s.id)) };
}
const view = (file, store, id, a) => {
  const base = { id: a.id, from: a.from, name: a.name, at: a.at, numbers: a.numbers, applied: Object.values(a.applied), rejected: Object.values(a.rejected) };
  if (a.closed) return { ...base, closed: a.closed, ...(a.skipped ? { skipped: a.skipped } : {}) };
  const { status, ...rest } = preview(file, store, id, a);
  return status === 200 ? { ...base, title: a.changes.analysis?.title || '', preview: rest } : { ...base, error: rest.error };
};

function list(file, store, id, { closed = false } = {}) {
  const { answers } = buddy.load(file);
  return { status: 200, proposals: answers.filter(a => closed || !a.closed).map(a => view(file, store, id, a)) };
}

function trim(d) {
  const done = d.answers.filter(a => a.closed);
  const gone = new Set(done.slice(0, Math.max(0, done.length - MAX_CLOSED)));
  d.answers = d.answers.filter(a => !gone.has(a));
}

/* Takes in an answer without changing the board. The same answer again leads to the same entry; pasted once more after
   it was done (and perhaps taken back), it is looked at anew. */
function submit(file, store, id, changes, { from = 'paste', name = '' } = {}) {
  const check = buddy.importChanges(file, store, id, changes, false, { finish: true });
  if (check.status !== 200) return check;
  const digest = digestOf(changes), d = buddy.load(file);
  const same = d.answers.findLast(a => a.digest === digest && (!a.closed || from !== 'paste'));
  if (same) return { status: 200, repeated: true, proposal: view(file, store, id, same), actions: check.actions, rejectedActions: check.rejectedActions };
  const base = { id: rnd(), from, name: String(name).slice(0, 80), at: Date.now(), digest, applied: {}, rejected: {}, numbers: {}, steps: {} };
  const empty = !check.entries.length && !check.rounds && !check.stateChanged;
  if (empty) {
    // nothing to decide: remembered only if something was left out, never as an open proposal
    const proposal = { id: base.id, from, at: base.at, closed: 'empty', applied: [], rejected: [], numbers: {}, preview: check };
    return { status: 200, proposal, actions: check.actions, rejectedActions: check.rejectedActions };
  }
  if (d.answers.filter(a => !a.closed).length >= MAX_OPEN) return fail(429, 'too_many_open');
  const answer = { ...base, changes };
  // actions happen when the answer arrives, they are never kept
  if (changes.actions) { const { actions, ...rest } = changes; answer.changes = rest; }
  d.answers.push(answer);
  trim(d);
  if (!buddy.save(file, d)) return fail(413, 'too_large');
  return { status: 200, proposal: view(file, store, id, answer), actions: check.actions, rejectedActions: check.rejectedActions };
}

const keysOf = (v, entries) => (v === 'all' ? entries.map(e => e.key) : Array.isArray(v) ? v.filter(k => typeof k === 'string').slice(0, MAX_KEYS) : []);

/* accept, reject: keys of entries or 'all'. close: whatever is left is not wanted. certain: only what needs no look by
   a person (direct mode). */
function decide(file, store, id, pid, { accept = [], reject = [], close = false, certain = false } = {}) {
  const found = buddy.load(file).answers.find(a => a.id === pid);
  if (!found) return fail(404, 'not_found');
  if (found.closed) return { status: 200, proposal: view(file, store, id, found), summary: { add: 0, update: 0, delete: 0 }, skipped: [] };
  const now = preview(file, store, id, found);
  if (now.status !== 200) return now;
  const by = new Map(now.entries.map(e => [e.key, e]));
  const no = new Set(keysOf(close ? 'all' : reject, now.entries).filter(k => by.has(k)));
  let yes = keysOf(accept, now.entries).filter(k => by.has(k) && !(certain && (by.get(k).unsure || by.get(k).asks)));
  if (Array.isArray(accept)) for (const k of accept) no.delete(k);
  else if (accept === 'all') for (const k of yes) no.delete(k);
  // whoever refuses a new entry refuses what points to it
  for (let grew = true; grew;) {
    grew = false;
    for (const e of now.entries) if (!no.has(e.key) && e.needs.some(k => no.has(k) || Object.hasOwn(found.rejected, k))) { no.add(e.key); grew = true; }
  }
  yes = yes.filter(k => !no.has(k));
  const left = now.entries.filter(e => !no.has(e.key) && !yes.includes(e.key));
  let result = { status: 200, summary: { add: 0, update: 0, delete: 0 }, skipped: [], keys: [], numbers: {} };
  // entries brought along by others may leave nothing open
  const run = finish => buddy.importChanges(file, store, id, found.changes, true, { only: yes, finish, from: found.name || found.from });
  if (yes.length || !left.length) result = run(!left.length);
  if (result.status !== 200) return result;
  const d = buddy.load(file), a = d.answers.find(x => x.id === pid);
  const nameOf = k => by.get(k)?.id || k;
  for (const k of result.keys || []) a.applied[k] = nameOf(k);
  for (const k of no) a.rejected[k] = nameOf(k);
  Object.assign(a.numbers, result.numbers);
  if (result.historyId) (a.steps ||= {})[result.historyId] = Object.fromEntries((result.keys || []).map(k => [k, nameOf(k)]));
  const open = now.entries.filter(e => !Object.hasOwn(a.applied, e.key) && !Object.hasOwn(a.rejected, e.key));
  // accepted, but nothing came of it: somebody was faster
  const lost = open.filter(e => yes.includes(e.key));
  const rest = open.filter(e => !yes.includes(e.key));
  if (!rest.length) {
    a.closed = 'done';
    a.skipped = [...now.skipped, ...lost.map(e => ({ id: e.id, reason: 'changed', about: e.about?.slice(0, 40) || '' }))].slice(0, 100);
    delete a.changes;
    trim(d);
  }
  buddy.save(file, d);
  // everything that was open came along with something else, but the rounds and the state are still waiting
  return { ...result, proposal: view(file, store, id, a) };
}

// the last steps Buddy made on this board, newest first
function steps(file) {
  const d = buddy.load(file);
  return { status: 200, steps: Object.entries(d.history).filter(([, h]) => h.exchangeId && h.at).slice(-20).reverse()
    .map(([id, h]) => ({ id, at: h.at, from: h.from || '', summary: h.summary, applied: h.applied })) };
}

module.exports = { submit, decide, list, steps, digestOf };
