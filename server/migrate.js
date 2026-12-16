'use strict';
/* One-time migration from the layout before boards had seats: twine.json (main board) and sessions/.
   Every board with content becomes a permanent board without members, so an unlocked admin finds it.
   The original files are moved, unchanged, to <data>/pre-rework/. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./store');

// old person colours -> nearest of the six
const COLORS = {
  '#7048e8': '#702abc',
  '#9c36b5': '#702abc',
  '#1c7ed6': '#254bb2',
  '#0ca678': '#00697b',
  '#1098ad': '#00697b',
  '#37b24d': '#337f1f',
  '#d6336c': '#a7207b',
  '#d41c5c': '#a7207b'
};

function migrate(data) {
  const sources = [path.join(data, 'twine.json')];
  for (const kind of ['keep', 'temp']) {
    const d = path.join(data, 'sessions', kind);
    if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (n.endsWith('.json')) sources.push(path.join(d, n));
  }
  const found = sources.filter(f => fs.existsSync(f));
  if (!found.length) return 0;
  const dir = path.join(data, 'boards', 'keep');
  fs.mkdirSync(dir, { recursive: true });
  let count = 0;
  for (const f of found) {
    const old = new Store(f);
    for (const { id: oldId, data: board } of old.query('boards')) {
      const items = old.query('items', [['bid', oldId]]);
      if (!items.length) continue;
      // derived from the source, so a migration that was interrupted can simply run again
      const id = crypto
        .createHash('sha256')
        .update(path.relative(data, f) + '\0' + oldId)
        .digest('hex')
        .slice(0, 16);
      const out = new Store(path.join(dir, id + '.json'));
      out.docs.clear();
      out.docs.set('boards/' + id, board);
      for (const it of items) out.docs.set('items/' + it.id, { ...it.data, bid: id });
      const people = JSON.parse(JSON.stringify(old.get('meta/people') || {}));
      for (const p of Object.values(people)) if (p && p.c) p.c = COLORS[String(p.c).toLowerCase()] || p.c;
      out.docs.set('meta/people', people);
      out.persist();
      count++;
    }
  }
  const keep = path.join(data, 'pre-rework');
  fs.mkdirSync(keep, { recursive: true });
  for (const n of ['twine.json', 'sessions', 'invite-key']) {
    if (!fs.existsSync(path.join(data, n))) continue;
    let to = path.join(keep, n);
    if (fs.existsSync(to)) to += '-' + Date.now();
    fs.renameSync(path.join(data, n), to);
  }
  return count;
}

module.exports = { migrate };
