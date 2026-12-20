/* Side notes are not conversation cards and never participate in chronological ordering. */
const tetherD = (r, x, y) => {
  const sx = r.x + r.w, sy = r.y + Math.min(r.h / 2, 18);
  const ey = y + 12, mx = (sx + x) / 2;
  return `M${sx},${sy} C${mx},${sy} ${mx},${ey} ${x},${ey}`;
};
const cmtAnch = new Map();
function renderComments() {
  const box = $('#cmts');
  const notes = [...(sideComments ? byType('cmt') : []), ...byType('meta')].sort((a, b) => num(a.ts) - num(b.ts));
  box.innerHTML = '';
  cmtAnch.clear();
  if (!notes.length) return;
  const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sv.setAttribute('class', 'ctl-lines');
  box.appendChild(sv);
  const bottoms = new Map();
  let lines = '', pending = notes.slice(), guard = 0;
  while (pending.length && guard++ < 20) {
    const next = [], ready = [];
    for (const c of pending) {
      const meta = c.type === 'meta';
      const ids = meta ? (Array.isArray(c.cardIds) ? c.cardIds : []) : [c.on];
      // Replies follow their parent; never use the previous render's missing position.
      if (!meta && items.get(c.on)?.type === 'cmt' && !cmtAnch.has(c.on)) {
        next.push(c); continue;
      }
      const anchors = ids.map(id => anchorRect(id, new Set())).filter(Boolean).sort((a, b) => a.y - b.y);
      if (!meta && !anchors.length) continue;
      ready.push({ c, meta, anchors, r: anchors[0] });
    }
    ready.sort((a, b) => (a.r?.y ?? FY) - (b.r?.y ?? FY) || num(a.c.ts) - num(b.c.ts));
    for (const { c, meta, anchors, r } of ready) {
      const p = ab(c.by), isSel = sel === c.id, el = document.createElement('div');
      el.className = 'cb' + (meta ? ' meta-note' : '') + (isSel ? ' csel' : '') +
        (!meta && focusF.size && filtDim(items.get(c.on) || {}) ? ' fdim' : '');
      el.dataset.cmt = c.id;
      if (!meta) el.dataset.on = c.on;
      el.style.setProperty('--pc', meta ? 'var(--buddy-green)' : pc(p));
      const body = isSel && me && !meta
        ? `<div class="ctx" data-cedit="${esc(c.id)}" data-key="cedit:${esc(c.id)}" contenteditable="${CE}">${esc(c.text)}</div>`
        : `<span class="ctx">${esc(c.text)}</span>`;
      let acts = '';
      if (isSel && me) {
        if (!meta) acts += `<button data-act="creply" data-id="${esc(c.id)}" title="Antworten" aria-label="Antworten">${ic('msg')}</button>`;
        if (Number.isFinite(c.px)) acts += `<button data-act="cback" data-id="${esc(c.id)}" title="Position zurücksetzen" aria-label="Position zurücksetzen">${ic('revert')}</button>`;
        acts += `<button data-act="cdel" data-id="${esc(c.id)}" title="Löschen" aria-label="Löschen">${ic('trash')}</button>`;
      }
      const label = meta ? `<b class="meta-label">${ic('bot')} Buddy</b>` : `<b>${esc(pname(p))}</b>`;
      el.innerHTML = label + body + (acts ? `<div class="cacts">${acts}</div>` : '') +
        (isSel && !meta && cmOpen === 'reply' ? `<textarea data-key="cm" data-cm="${esc(c.id)}" rows="1" placeholder="Antwort …" aria-label="Antwort"></textarea>` : '');
      box.appendChild(el);
      let x, y;
      if (Number.isFinite(c.px) && Number.isFinite(c.py)) {
        x = c.px;
        y = c.py;
      } else {
        const isReply = !meta && items.get(c.on)?.type === 'cmt';
        x = Math.round(isReply ? r.x + 24 : FX + FW + 24);
        y = Math.max(r ? r.y + (isReply ? r.h + 6 : 0) : FY, (bottoms.get(x) ?? -1e9) + 8);
        bottoms.set(x, y + el.offsetHeight);
      }
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      cmtAnch.set(c.id, anchors);
      for (const [i, a] of anchors.entries()) {
        lines += `<path data-teth="${esc(c.id)}" data-anchor="${i}" d="${tetherD(a, x, y)}" fill="none" stroke="${meta ? 'var(--buddy-green)' : pc(p)}" stroke-opacity=".85" stroke-width="1.6" stroke-dasharray="4 4"/>`;
      }
    }
    if (!ready.length) break;
    pending = next;
  }
  sv.innerHTML = lines;
}
