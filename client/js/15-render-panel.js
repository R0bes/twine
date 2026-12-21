/* ================= render: references of an expanded card ================= */
function listRefs(id) {
  const rs = byType('ref');
  const out = rs.filter(r => r.src && r.src.id === id),
    inn = rs.filter(r => r.dst && r.dst.id === id);
  if (!out.length && !inn.length) return '';
  const li = (r, dir) => {
    const o = dir === 'out' ? r.dst && r.dst.id : r.src && r.src.id,
      ok = refGeo(r.id),
      oi = items.get(o) || {},
      sym = oi.type === 'hl' ? ic('hl') : oi.type === 'card' ? ic(artIcon(oi)) : '';
    return `<li style="--rc:${refColor(r)}"><button class="rl" data-act="go" data-id="${esc(o || '')}" data-tip="Zum ${dir === 'out' ? 'Ziel' : 'Ursprung'}">${ic(r.kind === 'ans' ? (dir === 'out' ? 'ans' : 'rin') : dir === 'out' ? 'rout' : 'rin')}<span class="x">${esc(excerpt(o))}</span>${ok ? '' : ic('broken')}</button>${me ? `<button class="mini rdel" data-act="rdel" data-id="${esc(r.id)}" title="Referenz entfernen" aria-label="Referenz entfernen">${ic('unlink')}</button>` : ''}</li>`;
  };
  return `<ul class="pl refl">${out.map(r => li(r, 'out')).join('')}${inn.map(r => li(r, 'inn')).join('')}</ul>`;
}
