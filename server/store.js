'use strict';
/* Document store: path -> JSON object ("boards/<id>", "items/<id>", "meta/people", …).
   Everything is kept in memory and written to one JSON file shortly after each change
   (write to a temp file, then rename, so a crash never leaves a half-written file). */
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const MAX_DOC_BYTES = 256 * 1024;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// update(): nested objects are merged, everything else is replaced (same rule as the client's local store)
function merge(a, b) {
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = isObj(b[k]) && isObj(out[k]) ? merge(out[k], b[k]) : b[k];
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
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const [p, d] of Object.entries(raw.docs || {})) {
        this.docs.set(p, d);
        this.bytes += size(p, d);
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }

  get(p) {
    return this.docs.get(p) || null;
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
    const grow = (after ? size(p, after) : 0) - (before ? size(p, before) : 0);
    if (grow > 0 && this.bytes + grow > this.maxBytes) throw code('quota');
    this.bytes += grow;
    if (after) this.docs.set(p, after);
    else this.docs.delete(p);
    this.persistSoon();
    this.emit('change', p, before, after);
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
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, docs: Object.fromEntries(this.docs) }));
    fs.renameSync(tmp, this.file);
  }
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
