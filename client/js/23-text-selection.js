/* ================= text selection ================= */
let lastSel = null,
  selbarT;
function selInfo() {
  const s = getSelection();
  if (!s || !s.rangeCount || s.isCollapsed) return null;
  const r = s.getRangeAt(0);
  const tx = n => (n.nodeType === 3 ? n.parentElement : n)?.closest('[data-tx]');
  const a = tx(r.startContainer);
  if (!a || !a.isConnected || a !== tx(r.endContainer)) return null;
  const pre = document.createRange();
  pre.selectNodeContents(a);
  pre.setEnd(r.startContainer, r.startOffset);
  const s0 = pre.toString().length,
    q = r.toString();
  if (!q.trim()) return null;
  return { id: a.dataset.tx, s: s0, e: s0 + q.length, q, rect: r.getBoundingClientRect() };
}
document.addEventListener('selectionchange', () => {
  clearTimeout(selbarT);
  selbarT = setTimeout(() => {
    const info = selInfo(),
      bar = $('#selbar');
    if (!info || !me) {
      bar.hidden = true;
      lastSel = null;
      flush();
      return;
    }
    lastSel = info;
    const own0 = shared || ((items.get(info.id) || {}).by && ab(items.get(info.id).by) === me);
    bar.innerHTML =
      (own0
        ? [
            ['b', 'Fett', 'B'],
            ['i', 'Kursiv', 'I'],
            ['u', 'Unterstrichen', 'U'],
            ['s', 'Durchgestrichen', 'S']
          ]
            .map(
              ([k, t, l]) =>
                `<button class="fmtb" data-act="fmt" data-k="${k}" aria-label="${t}" title="${t}"><${k}>${l}</${k}></button>`
            )
            .join('') + '<i class="sbsep"></i>'
        : '') +
      HC.map(
        (c, i) =>
          `<button class="sw" style="--hc:${c}" data-act="hlc" data-c="${i}" aria-label="Markieren, Farbe ${i + 1}"></button>`
      ).join('') +
      `<button data-act="hll" aria-label="Markieren und verknüpfen">${ic('ref')}</button>`;
    bar.hidden = false;
    bar.style.left = clamp(info.rect.left + info.rect.width / 2 - 150, 8, innerWidth - 340) + 'px';
    bar.style.top = Math.max(8, info.rect.top - 52) + 'px';
  }, 120);
});
$('#selbar').addEventListener('pointerdown', e => e.preventDefault());
document.addEventListener('paste', e => {
  const t = e.target;
  if (CE !== 'plaintext-only' && t.isContentEditable && t.closest('#world')) {
    e.preventDefault();
    document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
  }
});
let tipT = 0,
  tipEl = null;
let tipXY = null;
document.addEventListener(
  'pointermove',
  e => {
    tipXY = { x: e.clientX, y: e.clientY };
  },
  { passive: true }
);
function showTip(el, html) {
  const tip = $('#tip');
  tip.innerHTML = html;
  tip.hidden = false;
  const tw = tip.offsetWidth,
    th = tip.offsetHeight;
  let x, y;
  if (el instanceof SVGElement && tipXY) {
    x = tipXY.x + 14;
    y = tipXY.y + 16;
    if (y + th > innerHeight - 6) y = tipXY.y - th - 10;
  } else {
    const r = el.getBoundingClientRect();
    x = r.left + r.width / 2 - tw / 2;
    y = r.bottom + 8;
    if (y + th > innerHeight - 6) y = r.top - th - 8;
  }
  tip.style.left = clamp(x, 6, innerWidth - tw - 6) + 'px';
  tip.style.top = Math.max(6, y) + 'px';
}
document.addEventListener('pointerover', e => {
  const t = e.target;
  if (!t.closest) return;
  const el = t.closest('[data-yy],[data-tipk],[data-tip],[title]');
  if (el === tipEl) return;
  clearTimeout(tipT);
  tipEl = el;
  $('#tip').hidden = true;
  if (!el || el.closest('#tip')) return;
  if (el.hasAttribute('title')) {
    const v = el.getAttribute('title');
    el.removeAttribute('title');
    if (v && !el.dataset.tip) el.dataset.tip = v;
  }
  if (el.dataset.tipk) {
    const k = el.dataset.tipk;
    tipT = setTimeout(() => {
      if (tipEl === el && el.isConnected) {
        showTip(el, partyTip(k));
        $('#tip').classList.add('col');
      }
    }, 300);
    return;
  }
  if (el.dataset.yy) {
    const it = items.get(el.dataset.yy);
    if (!it) return;
    showTip(el, isObj(it.del) ? `<span>${ic('trash')} Löschung beantragt</span>` : yyTipHTML(it));
    $('#tip').classList.add('col');
    return;
  }
  if (!el.dataset.tip) return;
  $('#tip').classList.remove('col');
  tipT = setTimeout(() => {
    if (tipEl === el && el.isConnected)
      showTip(
        el,
        `<span${el.dataset.tipc ? ` style="color:${el.dataset.tipc};font-weight:600"` : ''}>${esc(el.dataset.tip)}</span>`
      );
  }, 380);
});
document.addEventListener('pointerover', e => {
  if (!e.target.closest) return;
  const k = e.target.closest('#rail [data-lk]')?.dataset.lk || e.target.closest('#flow .it')?.dataset.id || null;
  document.querySelectorAll('.lk').forEach(x => {
    if (x.dataset.lk !== k && x.dataset.id !== k) x.classList.remove('lk');
  });
  if (k) {
    document.querySelectorAll(`#rail [data-lk="${CSS.escape(k)}"]`).forEach(x => x.classList.add('lk'));
    const c = world.querySelector(`#flow .it[data-id="${CSS.escape(k)}"]`);
    if (c && e.target.closest('#rail')) c.classList.add('lk');
  }
});
document.addEventListener('pointerover', e => {
  const g = e.target.closest && e.target.closest('[data-rid]');
  document.querySelectorAll('[data-rid].hov').forEach(x => {
    if (!g || x.dataset.rid !== g.dataset.rid) x.classList.remove('hov');
  });
  if (g) document.querySelectorAll(`[data-rid="${CSS.escape(g.dataset.rid)}"]`).forEach(x => x.classList.add('hov'));
});
document.addEventListener('pointerout', e => {
  if (tipEl && !e.relatedTarget?.closest?.('[data-yy],[data-tipk],[data-tip],[title]')) {
    clearTimeout(tipT);
    tipEl = null;
    $('#tip').hidden = true;
  }
});
document.addEventListener(
  'pointerdown',
  () => {
    $('#tip').hidden = true;
  },
  true
);
