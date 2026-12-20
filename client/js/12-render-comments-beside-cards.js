/* ================= render: comments beside cards ================= */
/* comments: side remarks tethered to a card (or to another comment = reply); own ones editable, others can be acknowledged or answered */
const tetherD = (r, x, y) => {
  const sx = r.x + r.w,
    sy = r.y + Math.min(r.h / 2, 18),
    ey = y + 12,
    mx = (sx + x) / 2;
  return `M${sx},${sy} C${mx},${sy} ${mx},${ey} ${x},${ey}`;
};
function renderComments() {
  const box = $('#cmts'),
    cm = [].sort((a, b) => num(a.ts) - num(b.ts));
  box.innerHTML = '';
  if (!cm.length) return;
  const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  sv.setAttribute('class', 'ctl-lines');
  box.appendChild(sv);
  const bulge = Math.max(0, ...[...geo.values()].filter(Boolean).map(g => g.outer || 0)),
    bottoms = new Map(),
    done = new Set();
  let lines = '',
    pending = cm.slice(),
    guard = 0;
  while (pending.length && guard++ < 20) {
    const next = [];
    const ready = pending
      .map(c => ({ c, r: anchorRect(c.on, new Set()) }))
      .filter(x => {
        if (!x.r) {
          if (items.has(x.c.on)) next.push(x.c);
          return false;
        }
        return true;
      })
      .sort((a, b) => a.r.y - b.r.y || num(a.c.ts) - num(b.c.ts));
    for (const { c, r } of ready) {
      const p = ab(c.by),
        mine = p === actor(),
        isSel = sel === c.id,
        el = document.createElement('div'),
        o = other(p);
      el.className = 'cb' + (isSel ? ' csel' : '') + (focusF.size && filtDim(items.get(c.on) || {}) ? ' fdim' : '');
      el.dataset.cmt = c.id;
      el.dataset.on = c.on;
      el.style.setProperty('--pc', pc(p));
      const ack =
        isObj(c.ack) && c.ack[o]
          ? `<span class="ack" style="color:${pc(o)}" data-tip="${esc(pname(o))} hat es gesehen">${ic('check')}</span>`
          : '';
      let body =
        isSel && mine
          ? `<div class="ctx" data-cedit="${esc(c.id)}" data-key="cedit:${esc(c.id)}" contenteditable="${CE}">${esc(c.text)}</div>`
          : `<span class="ctx">${esc(c.text)}</span>`;
      let acts = '';
      if (isSel && me) {
        if (!mine && !shared)
          acts += `<button data-act="cack" data-id="${esc(c.id)}" class="${isObj(c.ack) && c.ack[me] ? 'on' : ''}" data-tip="Gesehen">${ic('check')}</button>`;
        acts += `<button data-act="creply" data-id="${esc(c.id)}" data-tip="Antworten">${ic('msg')}</button>`;
        if (typeof c.px === 'number')
          acts += `<button data-act="cback" data-id="${esc(c.id)}" data-tip="Zurück an die Karte">${ic('revert')}</button>`;
        if (mine) acts += `<button data-act="cdel" data-id="${esc(c.id)}" data-tip="Löschen">${ic('trash')}</button>`;
      }
      el.innerHTML = `<b>${esc(pname(p))}</b>${body}${ack}${acts ? `<div class="cacts">${acts}</div>` : ''}${isSel && cmOpen === 'reply' ? `<textarea data-key="cm" data-cm="${esc(c.id)}" rows="1" placeholder="Antwort …" aria-label="Antwort"></textarea>` : ''}`;
      box.appendChild(el);
      let x, y;
      if (typeof c.px === 'number' && typeof c.py === 'number') {
        x = c.px;
        y = c.py;
      } else {
        const inF = r.x >= FX - 6 && r.x + r.w <= FX + FW + 6,
          isReply = (items.get(c.on) || {}).type === 'cmt';
        x = Math.round(inF ? FX + FW + Math.max(24, bulge + 18) : r.x + (isReply ? 24 : r.w + 24));
        y = isReply
          ? Math.max(r.y + r.h + 6, (bottoms.get(x) ?? -1e9) + 6)
          : Math.max(r.y, (bottoms.get(x) ?? -1e9) + 6);
        bottoms.set(x, y + el.offsetHeight);
      }
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      cmtAnch.set(c.id, r);
      lines += `<path data-teth="${esc(c.id)}" d="${tetherD(r, x, y)}" fill="none" stroke="${pc(p)}" stroke-opacity=".85" stroke-width="1.6" stroke-dasharray="4 4"/>`;
      done.add(c.id);
    }
    if (next.length === pending.length) break;
    pending = next;
  }
  sv.innerHTML = lines;
}
const cmtAnch = new Map();
