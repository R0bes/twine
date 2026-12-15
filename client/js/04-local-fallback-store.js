/* ================= local fallback store ================= */
function memDB() {
  const data = new Map(),
    subs = new Set();
  const fire = () => queueMicrotask(() => subs.forEach(s => s()));
  const snap = (p, d) => ({
    id: p.split('/').pop(),
    exists: !!d,
    data: () => d,
    metadata: { fromCache: false, hasPendingWrites: false }
  });
  const merge = (a, b) => {
    const o = { ...a };
    for (const k in b) {
      o[k] = isObj(b[k]) && isObj(o[k]) ? merge(o[k], b[k]) : b[k];
    }
    return o;
  };
  const q = (col, f = [], ob = null) => ({
    where: (k, op, v) => q(col, [...f, [k, v]], ob),
    orderBy: (k, d) => q(col, f, [k, d]),
    onSnapshot(next) {
      const s = () => {
        let docs = [...data]
          .filter(([p]) => p.startsWith(col + '/') && p.split('/').length === col.split('/').length + 1)
          .map(([p, d]) => snap(p, d))
          .filter(x => f.every(([k, v]) => x.data()[k] === v));
        if (ob) docs.sort((a, b) => (a.data()[ob[0]] > b.data()[ob[0]] ? 1 : -1) * (ob[1] === 'desc' ? -1 : 1));
        next({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } });
      };
      subs.add(s);
      queueMicrotask(s);
      return () => subs.delete(s);
    }
  });
  const doc = p => ({
    set: async d => {
      data.set(p, clone(d));
      fire();
    },
    update: async d => {
      const o = data.get(p);
      if (!o) throw { code: 'invalid_argument' };
      data.set(p, merge(o, clone(d)));
      fire();
    },
    delete: async () => {
      data.delete(p);
      fire();
    },
    onSnapshot(next) {
      const s = () => next(snap(p, data.get(p)));
      subs.add(s);
      queueMicrotask(s);
      return () => subs.delete(s);
    }
  });
  return { doc, collection: c => q(c) };
}
