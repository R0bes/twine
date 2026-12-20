/* ================= agreement primitive ================= */
// earlier versions count only once the change on top of them is agreed
function histOk(it) {
  const h = Array.isArray(it.hist) ? it.hist : [];
  return agState(it) === 'chg' ? h.slice(0, -1) : h;
}
function agState(it) {
  if (!it || it.draft || !AGREEABLE.includes(it.type)) return null;
  const v = it.v || 1,
    a = num(it.acc && it.acc.a),
    b = num(it.acc && it.acc.b);
  if (a === -v || b === -v) return 'rej';
  if (a === v && b === v) return 'ok';
  if ((a > 0 && a < v) || (b > 0 && b < v)) return 'chg';
  if (a === v || b === v) return 'half';
  return 'none';
}
const accepted = (it, p) => num(it.acc && it.acc[p]) === (it.v || 1);
const pState = (it, p) => {
  const x = num(it.acc && it.acc[p]),
    v = it.v || 1;
  return x === v ? 2 : x === -v ? 3 : x > 0 ? 1 : 0;
};
const answersOf = id =>
  byType('ref').filter(r => r.kind === 'ans' && r.src && r.src.id === id && items.has(r.dst && r.dst.id));
function qState(id) {
  const as = answersOf(id);
  if (!as.length) return 'open';
  return as.some(r => agState(r) === 'ok' && agState(items.get(r.dst.id)) === 'ok') ? 'ok' : 'ans';
}
function bump(id, f) {
  const it = items.get(id);
  if (!it) return;
  // New cards and proposals have no history yet: there is nothing anybody could have agreed to.
  if (fresh.has(id) || it.draft) {
    patch(id, f);
    return;
  }
  const nv = (it.v || 1) + 1;
  const h = {
    title: it.title || '',
    text: it.text || '',
    when: clone(it.when || {}),
    role: it.role || '',
    label: it.label || '',
    dur: it.dur ?? null,
    v: it.v || 1,
    by: ab(it.eb) || ab(it.by),
    ts: Date.now()
  };
  patch(id, {
    ...f,
    v: nv,
    eb: shared ? '' : me,
    acc: ownAcc(nv),
    hist: [...(Array.isArray(it.hist) ? it.hist : []), h].slice(-40)
  });
}
// one click cycles: open -> agreed -> rejected -> open
function toggleAccept(id) {
  const it = items.get(id);
  if (!it || !me || it.draft || notPersonal()) return;
  const s0 = pState(it, me),
    v = it.v || 1;
  patch(id, { acc: { [me]: s0 === 2 ? -v : s0 === 3 ? 0 : v } });
}
const versionOf = (it, v) => (v === (it.v || 1) ? it : Array.isArray(it.hist) ? it.hist.find(h => h.v === v) : null);
/* yin-yang (point-symmetric): left half (with lower lobe) + eye = person A, right half (with upper lobe) + eye = person B.
   half filled = agreed to an earlier version, half + eye filled = agreed to the current version */
function yySVG(it) {
  const A = pState(it, 'a'),
    B = pState(it, 'b'),
    ca = pc('a'),
    cb = pc('b'),
    mu = 'var(--mute)';
  const L = 'M12 2A10 10 0 0 0 12 22A5 5 0 0 0 12 12A5 5 0 0 1 12 2z',
    R = 'M12 2A10 10 0 0 1 12 22A5 5 0 0 0 12 12A5 5 0 0 1 12 2z';
  const fA = A === 2,
    fB = B === 2,
    rA = A === 3,
    rB = B === 3,
    RJ = 'light-dark(#1b1c1f,#000)';
  // empty parts get a neutral outline, filled parts none; the S-curve only where both sides are empty
  let h = `<circle cx="12" cy="12" r="10" fill="none" stroke="${mu}" stroke-width="1.2"/><path d="${L}" fill="${fA ? ca : rA ? RJ : 'none'}"/><path d="${R}" fill="${fB ? cb : rB ? RJ : 'none'}"/>`;
  if (rA) h += `<path d="M12 2A10 10 0 0 0 12 22" fill="none" stroke="${RJ}" stroke-width="1.6"/>`;
  if (rB) h += `<path d="M12 2A10 10 0 0 1 12 22" fill="none" stroke="${RJ}" stroke-width="1.6"/>`;
  if (fA) h += `<path d="M12 2A10 10 0 0 0 12 22" fill="none" stroke="${ca}" stroke-width="1.6"/>`;
  if (fB) h += `<path d="M12 2A10 10 0 0 1 12 22" fill="none" stroke="${cb}" stroke-width="1.6"/>`;
  if (!fA && !fB && !rA && !rB)
    h += `<path d="M12 22A5 5 0 0 0 12 12A5 5 0 0 1 12 2" fill="none" stroke="${mu}" stroke-width="1"/>`;
  // A's eye sits in B's lobe (top), B's eye in A's lobe (bottom)
  const eye = (cy, mine, col, hostFilled) =>
    mine === 3
      ? `<circle cx="12" cy="${cy}" r="2.2" fill="${RJ}"/>`
      : mine >= 1
        ? `<circle cx="12" cy="${cy}" r="2.2" fill="${col}"/>`
        : hostFilled
          ? `<circle cx="12" cy="${cy}" r="2.2" fill="var(--card)"/>`
          : `<circle cx="12" cy="${cy}" r="2" fill="none" stroke="${mu}" stroke-width="1"/>`;
  h += eye(7, A, ca, fB || rB) + eye(17, B, cb, fA || rA);
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${h}</svg>`;
}
const ST = ['offen', 'veraltet', 'bestätigt', 'abgelehnt'];
function partyTip(k) {
  const ag = agreeables(),
    dl = ag.filter(x => isObj(x.del));
  const line = (p, t) => `<span style="color:${pc(p)}"><i class="pdot" style="--pc:${pc(p)}"></i>${t}</span>`;
  if (k === 'ah') return `<span>Ziehen: Antwort wählen</span><span>Klick: Antwort anlegen</span>`;
  if (k === 'rh') return `<span>Ziehen: Referenz wählen</span><span>Klick: Referenz anlegen</span>`;
  if (k === 'agree')
    return (
      `<span>Zustimmung</span>` +
      ['a', 'b']
        .map(p => {
          const n = ag.filter(x => !x.del && !accepted(x, p) && pState(x, p) !== 3).length;
          return line(p, n ? `${n} offen` : 'alles bestätigt');
        })
        .join('')
    );
  return (
    `<span>Löschanträge</span>` +
    ['a', 'b']
      .map(p => {
        const n = dl.filter(x => ab(x.del.by) !== p).length;
        return line(p, n ? `${n} zu bestätigen` : 'nichts offen');
      })
      .join('')
  );
}
function yyTip(it) {
  return `${ST[pState(it, 'a')]} · ${ST[pState(it, 'b')]}`;
}
function yyTipHTML(it) {
  return ['a', 'b']
    .map(p => {
      const s0 = pState(it, p);
      return `<span style="color:${pc(p)}"><i class="td s${s0}" style="--pc:${pc(p)}"></i>${ST[s0]}</span>`;
    })
    .join('');
}
function yyHTML(id, it, click = true) {
  const tip = esc(yyTip(it)),
    g0 = agState(it),
    gc = g0 === 'rej' ? ' yrej' : g0 === 'ok' ? ' yok' : '';
  return me && click
    ? `<button class="yy${gc}" style="--ga:${pc('a')};--gb:${pc('b')}" data-act="acc" data-id="${esc(id)}" data-yy="${esc(id)}" aria-label="${tip}${shared ? '' : ' – Klicken: '}${shared ? '' : pState(it, me) === 2 ? 'ablehnen' : pState(it, me) === 3 ? 'zurücksetzen' : 'zustimmen'}">${yySVG(it)}</button>`
    : `<span class="yy${gc}" style="--ga:${pc('a')};--gb:${pc('b')}" data-yy="${esc(id)}" aria-label="${tip}">${yySVG(it)}</span>`;
}

/* word diff */
function wdiff(a, b) {
  const A = a.split(/(\s+)/),
    B = b.split(/(\s+)/);
  if (A.length * B.length > 250000) return `<del>${esc(a)}</del> <ins>${esc(b)}</ins>`;
  const n = A.length,
    m = B.length,
    L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0,
    j = 0,
    o = '';
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      o += esc(A[i]);
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) {
      o += `<del>${esc(A[i])}</del>`;
      i++;
    } else {
      o += `<ins>${esc(B[j])}</ins>`;
      j++;
    }
  }
  while (i < n) o += `<del>${esc(A[i++])}</del>`;
  while (j < m) o += `<ins>${esc(B[j++])}</ins>`;
  return o;
}
