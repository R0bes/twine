/* ================= render: chrome ================= */
function renderTools() {
  const n = me && !shared ? agreeables().filter(x => !x.del && !accepted(x, me)).length : 0,
    dl = agreeables().filter(x => isObj(x.del)),
    dn = me && !shared ? dl.filter(x => ab(x.del.by) !== me).length : 0;
  $('#ctl1').innerHTML =
    btn('undo', 'undo', 'Rückgängig (Strg+Z)', undoStack.length ? '' : 'disabled') +
    btn('redo', 'redo', 'Wiederherstellen (Strg+Shift+Z)', redoStack.length ? '' : 'disabled');
  $('#ctl2').innerHTML =
    `<button data-act="refm" class="${refFiltered() ? 'on' : ''}" data-tip="Referenzlinien (L)" aria-label="Referenzlinien">${ic(anyRef() ? 'eye' : 'eyeoff')}</button>` +
    `<button data-act="focusm" class="${focusF.size ? 'on' : ''}" data-tip="${focusF.size ? 'Fokus: ' + esc([...focusF].map(k => FILTERS()[k]).join(' · ')) : 'Fokusfilter'}" aria-label="Fokusfilter">${ic('filter')}${focusF.size ? `<span class="badge">${focusF.size}</span>` : ''}</button>` +
    `<button data-act="buddy" data-tip="Twine Buddy" aria-label="Twine Buddy">${ic('bot')}</button>`;
  $('#ctl3').innerHTML =
    (me ? `<button data-act="shared" class="${shared ? 'on' : ''}" data-tip="${shared ? 'Gemeinsames Gerät' : 'Gemeinsam benutzen'}" aria-label="Gemeinsam benutzen" aria-pressed="${shared}">${ic('both')}${sharedWaiting() ? '<span class="badge">1</span>' : ''}</button>` : '') +
    `<button data-act="agp" data-m="agree" class="${showAgp === 'agree' ? 'on' : ''}" data-tipk="agree" aria-label="Zustimmungen" aria-pressed="${showAgp === 'agree'}">${ic('yy')}${n ? `<span class="badge">${n > 99 ? ':D' : n}</span>` : ''}</button>` +
    `<button data-act="agp" data-m="del" class="${showAgp === 'del' ? 'on' : ''}" data-tipk="del" aria-label="Löschanträge" aria-pressed="${showAgp === 'del'}">${ic('trash')}${dn ? `<span class="badge">${dn}</span>` : dl.length ? `<span class="badge del">${dl.length}</span>` : ''}</button>`;
  vp.className = linkFrom || tool === 'ref' ? 'mk' : 'pan';
  vp.classList.toggle('redit', !!(me && sel && refEdit === sel));
  applyPanMode();
}
function renderTop() {
  const b = boards.find(x => x.id === cur);
  renderTitle(b);
  const root = document.documentElement.style;
  root.setProperty('--arm-me', me ? pc(me) : 'var(--acc)');
  root.setProperty('--arm-other', me && claimed(other(me)) ? pc(other(me)) : 'var(--acc)');
  renderCard();
  document.documentElement.style.setProperty('--mc', me ? pc(me) : 'var(--acc)');
}
// on a shared device both people see what is open, but answer it as themselves
function sharedAgpHTML(list, icon, title, mode) {
  return `<div class="ph">${ic(icon)}<b style="color:var(--ink)">${title}</b><span class="dim">${list.length}</span><span class="sp"></span>${btn('agp', 'x', 'Schließen', `data-m="${mode}"`)}</div>` +
    `<ul>${list.map(x => `<li><button data-act="go" data-id="${esc(x.id)}">${yyHTML(x.id, x, false)}<span class="x">${esc(excerpt(x.id))}</span></button></li>`).join('')}</ul>`;
}
function agpHTML() {
  const all = agreeables(),
    o = other(me),
    dels = me ? all.filter(x => isObj(x.del) && ab(x.del.by) !== me) : [],
    mine = me ? all.filter(x => !x.del && !accepted(x, me)) : [];
  const waiting = me ? all.filter(x => accepted(x, me) && !accepted(x, o)) : [],
    ok = all.filter(x => agState(x) === 'ok');
  const li = x =>
    `<li><button data-act="go" data-id="${esc(x.id)}">${yyHTML(x.id, x, false)}<span class="x">${esc(excerpt(x.id))}</span></button></li>`;
  let h = `<div class="ph">${ic('yy')}<b style="color:var(--ink)">Zustimmungen</b><span class="dim">${ok.length}/${all.length} beidseitig</span><span class="sp"></span>${btn('agp', 'x', 'Schließen', 'data-m="agree"')}</div>`;
  if (!me) return h + `<p class="dim">Wähle oben rechts, wer du bist.</p>`;
  if (showAgp === 'del') {
    const myReq = all.filter(x => isObj(x.del) && ab(x.del.by) === me);
    const dli = x =>
      `<li class="dl"><button data-act="go" data-id="${esc(x.id)}">${ic('trash')}<span class="x">${esc(excerpt(x.id))}</span></button>${ab(x.del.by) === me ? btn('delno', 'revert', 'Antrag zurücknehmen', `data-id="${esc(x.id)}"`) : btn('delok', 'check', 'Löschen bestätigen', `data-id="${esc(x.id)}"`) + btn('delno', 'x', 'Behalten', `data-id="${esc(x.id)}"`)}</li>`;
    if (shared) return sharedAgpHTML(all.filter(x => isObj(x.del)), 'trash', 'Löschanträge', 'del');
    h = `<div class="ph">${ic('trash')}<b style="color:var(--ink)">Löschanträge</b><span class="sp"></span>${btn('agp', 'x', 'Schließen', 'data-m="del"')}</div>`;
    if (!dels.length && !myReq.length)
      return h + '<p class="dim" style="margin:8px 4px">Keine offenen Löschanträge.</p>';
    if (dels.length) h += `<h3>Warten auf dich <b>${dels.length}</b></h3><ul>${dels.map(dli).join('')}</ul>`;
    if (myReq.length) h += `<h3>Von dir beantragt <b>${myReq.length}</b></h3><ul>${myReq.map(dli).join('')}</ul>`;
    return h;
  }
  if (shared) return sharedAgpHTML(all.filter(x => agState(x) !== 'ok'), 'yy', 'Zustimmung offen', 'agree');
  h += `<h3>Von dir zu bestätigen <b>${mine.length}</b></h3><ul>${mine.map(li).join('') || '<li class="dim" style="padding:4px">Alles bestätigt.</li>'}</ul>`;
  if (waiting.length)
    h += `<h3>Wartet auf ${esc(pname(o))} <b>${waiting.length}</b></h3><ul>${waiting.map(li).join('')}</ul>`;
  if (ok.length)
    h += `<details><summary><h3 style="display:inline-flex;cursor:pointer">Beidseitig zugestimmt <b>${ok.length}</b></h3></summary><ul>${ok.map(li).join('')}</ul></details>`;
  return h;
}
