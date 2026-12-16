/* ================= render: chrome ================= */
function renderTools() {
  const n = me ? agreeables().filter(x => !x.del && !accepted(x, me)).length : 0,
    dl = agreeables().filter(x => isObj(x.del)),
    dn = me ? dl.filter(x => ab(x.del.by) !== me).length : 0;
  $('#ctl1').innerHTML =
    btn('undo', 'undo', 'Rückgängig (Strg+Z)', undoStack.length ? '' : 'disabled') +
    btn('redo', 'redo', 'Wiederherstellen (Strg+Shift+Z)', redoStack.length ? '' : 'disabled');
  $('#ctl2').innerHTML =
    `<button data-act="refm" class="${refFiltered() ? 'on' : ''}" data-tip="Referenzlinien (L)" aria-label="Referenzlinien">${ic(anyRef() ? 'eye' : 'eyeoff')}</button>` +
    `<button data-act="focusm" class="${focusF.size ? 'on' : ''}" data-tip="${focusF.size ? 'Fokus: ' + esc([...focusF].map(k => FILTERS()[k]).join(' · ')) : 'Fokusfilter'}" aria-label="Fokusfilter">${ic('filter')}${focusF.size ? `<span class="badge">${focusF.size}</span>` : ''}</button>`;
  $('#ctl3').innerHTML =
    '' +
    `<button data-act="agp" data-m="agree" class="${showAgp === 'agree' ? 'on' : ''}" data-tipk="agree" aria-label="Zustimmungen" aria-pressed="${showAgp === 'agree'}">${ic('yy')}${n ? `<span class="badge">${n > 99 ? ':D' : n}</span>` : ''}</button>` +
    `<button data-act="agp" data-m="del" class="${showAgp === 'del' ? 'on' : ''}" data-tipk="del" aria-label="Löschanträge" aria-pressed="${showAgp === 'del'}">${ic('trash')}${dn ? `<span class="badge">${dn}</span>` : dl.length ? `<span class="badge del">${dl.length}</span>` : ''}</button>`;
  vp.className = linkFrom || tool === 'ref' ? 'mk' : 'pan';
  vp.classList.toggle('redit', !!(me && sel && refEdit === sel));
  applyPanMode();
}
function renderTop() {
  const b = boards.find(x => x.id === cur);
  $('#bmb').setAttribute('aria-expanded', String(!$('#bmenu').hidden));
  $('#btitle').classList.toggle('open', !$('#bmenu').hidden);
  // don't rebuild the list under a title that is being typed
  if (!document.activeElement?.classList.contains('bren'))
    $('#blist').innerHTML = boards
      .map(x => {
        const id = esc(x.id);
        if (x.id === renaming)
          return `<li><input class="bren" data-bren="${id}" value="${esc(x.title || '')}" placeholder="Ohne Titel" aria-label="Board-Titel"></li>`;
        const warn = confirmDel === 'board:' + x.id;
        return `<li class="${warn ? 'warn' : ''}"><button data-act="bgo" data-id="${id}" class="${x.id === cur ? 'on' : ''}">${esc(x.title || 'Ohne Titel')}</button><span class="bacts">${btn('bren', 'pen', 'Umbenennen', `data-id="${id}"`)}${btn('bdel', 'trash', warn ? 'Wirklich löschen?' : 'Löschen', `data-id="${id}"${warn ? ' class="warnb"' : ''}`)}</span></li>`;
      })
      .join('');
  $('#bt').textContent = (b && b.title) || 'Ohne Titel';
  $('#ppl').innerHTML = ['a', 'b']
    .map(x =>
      me && x !== me && !claimed(x) && new URLSearchParams(location.search).get('s')
        ? `<button class="pp share" data-act="share" title="Link kopieren" aria-label="Link kopieren"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button>`
        : `<button class="pp${me === x ? ' me' : ''}${online[x] || me === x ? ' on' : ''}" style="--pc:${pc(x)}" data-act="me" data-v="${x}" title="${esc(pname(x))}" data-tipc="${pc(x)}" aria-pressed="${me === x}">${esc(initials(pname(x)))}</button>`
    )
    .join('');
  for (const x of ['a', 'b']) {
    const ni = document.querySelector(`[data-pn="${x}"]`);
    if (document.activeElement !== ni) ni.value = pname(x);
    const d = document.querySelector(`.pdotb[data-p="${x}"]`),
      pl = document.querySelector(`[data-pal="${x}"]`);
    d.style.setProperty('--pc', pc(x));
    d.setAttribute('aria-expanded', String(!pl.hidden));
    const key = PCOLS.join() + pc(x);
    if (pl.dataset.k !== key) {
      pl.dataset.k = key;
      pl.innerHTML =
        PCOLS.map(
          c =>
            `<button class="${c === pc(x) ? 'on' : ''}" style="--hc:${c}" data-act="pcol" data-p="${x}" data-c="${c}" aria-label="Farbe ${c}"></button>`
        ).join('') +
        `<label title="Beliebige Farbe" style="--hc:${pc(x)}"><input type="color" data-pc="${x}" value="${pc(x)}" aria-label="Beliebige Farbe"></label>`;
    }
  }
  document.documentElement.style.setProperty('--mc', me ? pc(me) : 'var(--acc)');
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
    h = `<div class="ph">${ic('trash')}<b style="color:var(--ink)">Löschanträge</b><span class="sp"></span>${btn('agp', 'x', 'Schließen', 'data-m="del"')}</div>`;
    if (!dels.length && !myReq.length)
      return h + '<p class="dim" style="margin:8px 4px">Keine offenen Löschanträge.</p>';
    if (dels.length) h += `<h3>Warten auf dich <b>${dels.length}</b></h3><ul>${dels.map(dli).join('')}</ul>`;
    if (myReq.length) h += `<h3>Von dir beantragt <b>${myReq.length}</b></h3><ul>${myReq.map(dli).join('')}</ul>`;
    return h;
  }
  h += `<h3>Von dir zu bestätigen <b>${mine.length}</b></h3><ul>${mine.map(li).join('') || '<li class="dim" style="padding:4px">Alles bestätigt.</li>'}</ul>`;
  if (waiting.length)
    h += `<h3>Wartet auf ${esc(pname(o))} <b>${waiting.length}</b></h3><ul>${waiting.map(li).join('')}</ul>`;
  if (ok.length)
    h += `<details><summary><h3 style="display:inline-flex;cursor:pointer">Beidseitig zugestimmt <b>${ok.length}</b></h3></summary><ul>${ok.map(li).join('')}</ul></details>`;
  return h;
}
