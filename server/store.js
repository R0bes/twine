'use strict';
/* Document store: path -> JSON object ("boards/<id>", "items/<id>", "meta/people", …).
   Everything is kept in memory and written to one JSON file shortly after each change
   (write to a temp file, then rename, so a crash never leaves a half-written file). */
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { upgradeItem, upgradeDocs, numbered } = require('./meta-objects');

const MAX_DOC_BYTES = 256 * 1024;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// update(): nested objects are merged, everything else is replaced (same rule as the client's local store)
function merge(a, b) {
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = isObj(b[k]) && isObj(out[k]) ? merge(out[k], b[k]) : b[k];
  return out;
}

/* Most entries of a transcribed board are highlights of single words. In the file they are packed per card,
   [key, by, start, end, colour, ts, quote?, ai?]; in memory and on the wire they stay ordinary documents.
   The quote is only written down if the card text no longer has it at that place. */
const PACKABLE = ['type', 'bid', 'on', 'by', 's', 'e', 'c', 'ts', 'quote', 'ai'];
function pack(docs, seq) {
  const plain = {},
    marks = {};
  for (const [p, d] of docs) {
    const card = d.type === 'hl' && p.startsWith('items/') && docs.get('items/' + d.on);
    if (
      !card ||
      d.bid !== card.bid ||
      !Object.keys(d).every(k => PACKABLE.includes(k)) ||
      !PACKABLE.slice(0, 9).every(k => k in d)
    ) {
      plain[p] = d;
      continue;
    }
    const row = [p.slice(6), d.by, d.s, d.e, d.c, d.ts],
      same = String(card.text).slice(d.s, d.e) === d.quote;
    if (!same || 'ai' in d) row.push(same ? null : d.quote);
    if ('ai' in d) row.push(d.ai);
    (marks[d.on] ||= []).push(row);
  }
  return { version: 3, docs: plain, marks, seq };
}
function unpack({ docs = {}, marks = {} }) {
  const out = new Map(Object.entries(docs));
  for (const [on, rows] of Object.entries(marks)) {
    const card = out.get('items/' + on) || {};
    for (const [key, by, s, e, c, ts, quote, ai] of rows) {
      const d = { type: 'hl', bid: card.bid, on, by, s, e, c, ts, quote: quote ?? String(card.text).slice(s, e) };
      if (ai !== undefined) d.ai = ai;
      out.set('items/' + key, d);
    }
  }
  return out;
}

class Store extends EventEmitter {
  constructor(file, { maxBytes = Infinity } = {}) {
    super();
    this.maxBytes = maxBytes;
    this.bytes = 0;
    this.file = file;
    this.docs = new Map();
    this.timer = null;
    this.seq = {}; // the highest number given out so far, per item type
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.docs = unpack(raw);
      Object.assign(this.seq, raw.seq);
      const changed = upgradeDocs(this.docs, this.seq);
      if (raw.version !== 3 && changed) keepOriginal(file);
      for (const [p, d] of this.docs) this.bytes += size(p, d);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }

  get(p) {
    return this.docs.get(p) || null;
  }

  // what is stored for a document that somebody wants to write
  prepare(p, doc, before) {
    if (!doc || !p.startsWith('items/')) return doc;
    return numbered(upgradeItem(doc), before, this.seq,
      (type, no) => [...this.docs].some(([q, d]) => q !== p && d.type === type && d.no === no));
  }

  write(op, p, data) {
    if (!validPath(p)) throw code('bad_path');
    if (op !== 'delete') {
      if (!isObj(data)) throw code('bad_data');
      if (Buffer.byteLength(JSON.stringify(data)) > MAX_DOC_BYTES) throw code('too_large');
    }
    const before = this.get(p);
    let after;
    if (op === 'set') after = data;
    else if (op === 'update') {
      if (!before) throw code('not_found');
      after = merge(before, data);
    } else if (op === 'delete') after = null;
    else throw code('bad_op');
    after = this.prepare(p, after, before);
    const grow = (after ? size(p, after) : 0) - (before ? size(p, before) : 0);
    if (grow > 0 && this.bytes + grow > this.maxBytes) throw code('quota');
    this.bytes += grow;
    if (after) this.docs.set(p, after);
    else this.docs.delete(p);
    this.persistSoon();
    this.emit('change', p, before, after);
  }

  // several documents at once (null deletes): all or nothing, and only one change event per collection
  batch(changes) {
    let bytes = this.bytes;
    for (const [p, d] of changes) {
      if (!validPath(p)) throw code('bad_path');
      if (d && Buffer.byteLength(JSON.stringify(d)) > MAX_DOC_BYTES) throw code('too_large');
      const before = this.get(p);
      bytes += (d ? size(p, d) : 0) - (before ? size(p, before) : 0);
    }
    if (bytes > this.bytes && bytes > this.maxBytes) throw code('quota');
    const seen = new Map();
    for (const [p, raw] of changes) {
      const before = this.get(p), d = this.prepare(p, raw, before);
      this.bytes += (d ? size(p, d) : 0) - (before ? size(p, before) : 0);
      if (d) this.docs.set(p, d);
      else this.docs.delete(p);
      const col = p.slice(0, p.lastIndexOf('/'));
      if (!seen.has(col)) seen.set(col, []);
      seen.get(col).push(p);
    }
    this.persist();
    for (const paths of seen.values()) this.emit('change', paths);
  }

  // documents directly inside a collection, filtered by equality, optionally sorted by one field
  query(col, where = [], order = null) {
    const depth = col.split('/').length + 1,
      prefix = col + '/';
    let docs = [];
    for (const [p, d] of this.docs) {
      if (!p.startsWith(prefix) || p.split('/').length !== depth) continue;
      if (where.every(([k, v]) => d[k] === v)) docs.push({ id: p.slice(prefix.length), data: d });
    }
    if (order) {
      const [k, dir] = order,
        s = dir === 'desc' ? -1 : 1;
      docs.sort((a, b) => (a.data[k] > b.data[k] ? 1 : a.data[k] < b.data[k] ? -1 : 0) * s);
    }
    return docs;
  }

  persistSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.persist(), 300);
  }
  persist() {
    clearTimeout(this.timer);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(pack(this.docs, this.seq)));
    fs.renameSync(tmp, this.file);
  }
}

// The file of a board as it was before its first conversion is kept once, in <data>/pre-meta/.
function keepOriginal(file) {
  const boards = path.dirname(path.dirname(file));
  if (path.basename(boards) !== 'boards') return;
  const to = path.join(path.dirname(boards), 'pre-meta', path.basename(file) + '.v2');
  if (fs.existsSync(to)) return;
  fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
  fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(to, 0o600);
}
const size = (p, d) => p.length + Buffer.byteLength(JSON.stringify(d));
function validPath(p) {
  return typeof p === 'string' && /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)+$/.test(p) && p.split('/').length % 2 === 0;
}
function code(c) {
  const e = new Error(c);
  e.code = c;
  return e;
}

module.exports = { Store, merge, validPath };
