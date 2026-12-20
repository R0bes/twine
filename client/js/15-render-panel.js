/* ================= render: panel ================= */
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
    return `<li style="--rc:${refColor(r)}">${yyHTML(r.id, r)}<button class="rl" data-act="go" data-id="${esc(o || '')}" data-tip="Zum ${dir === 'out' ? 'Ziel' : 'Ursprung'}">${ic(r.kind === 'ans' ? (dir === 'out' ? 'ans' : 'rin') : dir === 'out' ? 'rout' : 'rin')}<span class="x">${esc(excerpt(o))}</span>${ok ? '' : ic('broken')}</button>${me && !r.del ? `<button class="mini rdel" data-act="rdel" data-id="${esc(r.id)}" title="Referenz entfernen" aria-label="Referenz entfernen">${ic('unlink')}</button>` : ''}</li>`;
  };
  return `<ul class="pl refl">${out.map(r => li(r, 'out')).join('')}${inn.map(r => li(r, 'inn')).join('')}</ul>`;
}
function listComments(id) {
  const cs = byType('cmt')
    .filter(c => c.on === id)
    .sort((a, b) => num(a.ts) - num(b.ts));
  return `<div class="pk">${ic('msg')}</div><ul class="pl">${cs
    .map(c => {
      const p = ab(c.by);
      return `<li style="--pc:${pc(p)}"><span class="x"><b>${esc(pname(p))}</b> ${esc(c.text)}</span>${p === me ? `<button data-act="cdel" data-id="${esc(c.id)}" title="Kommentar löschen" aria-label="Kommentar löschen">${ic('x')}</button>` : ''}</li>`;
    })
    .join(
      ''
    )}</ul>${me ? `<div class="cmt"><textarea data-key="cm" data-cm="${esc(id)}" rows="1" aria-label="Kommentar" placeholder="…"></textarea>${btn('csend', 'check', 'Kommentieren')}</div>` : ''}`;
}
function diffPanel(id, it) {
  const v = it.v || 1;
  for (const p of [me, other(me)].filter(Boolean)) {
    const x = num(it.acc && it.acc[p]);
    if (x > 0 && x < v) {
      const base = versionOf(it, x);
      if (!base) return '';
      const rows = [];
      if ((base.title || '') !== (it.title || '')) rows.push(wdiff(base.title || '', it.title || ''));
      const txc = (base.text || '') !== (it.text || '');
      if (txc && it.type !== 'card') rows.push(wdiff(base.text || '', it.text || ''));
      const bw = whenLbl(base.when),
        cw = whenLbl(it.when);
      if (it.type === 'card' && bw !== cw) rows.push(`<del>${esc(bw || '—')}</del> <ins>${esc(cw || '—')}</ins>`);
      if (it.type === 'card' && (base.role || '') !== (it.role || ''))
        rows.push(`<del>${esc(ROLES[base.role || ''])}</del> <ins>${esc(ROLES[it.role || ''])}</ins>`);
      if (it.type === 'ref' && (base.label || '') !== (it.label || ''))
        rows.push(`<del>${esc(base.label || '—')}</del> <ins>${esc(it.label || '—')}</ins>`);
      if (!rows.length && !txc) return '';
      const rv =
        ab(it.eb) === (shared ? '' : me)
          ? `<button class="mini" data-act="revert" data-v="${x}" data-tip="Änderung zurücknehmen" aria-label="Änderung zurücknehmen">${ic('revert')}</button>`
          : !shared && p === me
            ? `<button class="mini" data-act="acc" data-id="${esc(id)}" data-tip="Änderung zustimmen" aria-label="Änderung zustimmen">${ic('check')}</button>`
            : '';
      return `<div class="dfw" style="--pc:${pc(ab(it.eb))}"><div class="dfr">${rows.map(r => `<div class="df">${r}</div>`).join('')}</div>${rv}</div>`;
    }
  }
  return '';
}
function panelHTML() {
  const it = items.get(sel);
  if (!it) return '';
  const id = sel,
    k = it.type,
    p = ab(it.by),
    mine = p === me,
    dc = confirmDel === id,
    ro = me ? '' : ' readonly';
  const roleKey = k === 'card' ? it.role || 'card' : k;
  // header: type (collapsed role picker), author, actions
  let h = `<div class="ph" style="--pc:${p ? pc(p) : 'var(--ink)'}">`;
  h +=
    k === 'card' && me
      ? `<button class="rolebtn" data-act="roles" title="Art: ${esc(ROLES[it.role || ''])}" aria-label="Art ändern, aktuell ${esc(ROLES[it.role || ''])}" aria-expanded="${roleOpen}">${ic(roleKey)}</button>`
      : `<span class="rolebtn">${ic(roleKey === 'hl' ? 'hl' : roleKey)}</span>`;
  h += `<span class="who" title="${esc(fmtTs(it.ts))}">${esc(pname(p))}</span><span class="sp"></span>`;
  if (AGREEABLE.includes(k) && !it.draft) h += yyHTML(id, it);
  const timeRole = it.role === 'zeitpunkt' || it.role === 'abschnitt';
  if (k === 'card' && me && !hasWhen(it) && !timeRole)
    h += btn('when', 'cal', 'Datum und Uhrzeit', whenOpen ? 'class="on"' : '');
  if (me) h += btn('link', 'ref', 'Referenz setzen');
  if (canDelete(it)) h += btn('del', 'trash', dc ? 'Wirklich löschen?' : 'Löschen', dc ? 'class="warnb"' : '');
  h += btn('close', 'x', 'Schließen') + `</div>`;
  if (roleOpen && k === 'card')
    h += `<div class="rolepop">${Object.keys(ROLES)
      .map(
        r =>
          `<button data-act="role" data-r="${r}" title="${ROLES[r]}" aria-label="${ROLES[r]}" aria-pressed="${(it.role || '') === r}" style="--rk:${AK[r] || 'var(--ink)'}">${ic(r === 'aufgabe' ? 'k_aufgabe' : r || 'card')}</button>`
      )
      .join('')}</div>`;
  if (k === 'card') {
    h += `<input class="ptitle" data-key="ptitle" data-pf="title" value="${esc(it.title)}" placeholder="Titel" aria-label="Titel"${ro}>`;
    h += `<textarea class="ptext" data-key="ptext" data-pf="text" rows="2" placeholder="…" aria-label="Inhalt"${ro}>${esc(it.text)}</textarea>`;
    if (hasWhen(it) || whenOpen || timeRole) {
      const w = it.when || {},
        t = times.get(id);
      h += `<div class="wrow">${ic('cal')}<input type="date" data-key="wd" data-wf="d" value="${esc(w.d)}" aria-label="Datum"${ro}><input type="time" data-key="wt" data-wf="tm" value="${esc(w.tm)}" aria-label="Uhrzeit"${ro}><button data-act="ca" aria-pressed="${!!w.ca}" title="Ungefähr" aria-label="Ungefähr"${me ? '' : ' disabled'}>~</button>${btn('wclr', 'x', 'Zeit entfernen')}</div>`;
      if (t && !t.auto && t.inferred)
        h += `<div class="dim" style="font-size:12.5px;margin:-2px 0 4px 30px">→ ${esc(dayLbl(new Date(t.ts)))}</div>`;
    }
  }
  h += diffPanel(id, it);
  if (k === 'card' && it.role === 'frage') {
    const as = answersOf(id);
    h += `<ul class="pl">${as
      .map(r => {
        const t = items.get(r.dst.id),
          ok = agState(r) === 'ok' && agState(t) === 'ok',
          mineDone = accepted(r, me) && accepted(t, me);
        return `<li>${ic('ans')}<span class="x">${esc(excerpt(r.dst.id))}</span>${ok ? `<span title="beidseitig zugestimmt">${ic('agr')}</span>` : me && !mineDone ? btn('accans', 'check', 'Antwort annehmen', `data-id="${esc(r.id)}"`) : ''}<button data-act="go" data-id="${esc(r.dst.id)}" title="Zur Antwort" aria-label="Zur Antwort">${ic('go')}</button>${me ? btn('unans', 'unlink', 'Antwort-Verknüpfung lösen', `data-id="${esc(r.id)}"`) : ''}</li>`;
      })
      .join(
        ''
      )}${me && !as.length ? `<li>${ic('ans')}<span class="x dim">Antwort</span>${btn('answer', 'plus', 'Neue Antwort anlegen', `data-id="${esc(id)}"`)}${btn('linkans', 'ref', 'Bestehende Karte als Antwort verknüpfen', `data-id="${esc(id)}"`)}</li>` : ''}</ul>`;
  }
  if (k === 'ref') {
    h += `<input class="ptitle" data-key="rl" data-pf="label" value="${esc(it.label)}" placeholder="Beschriftung" aria-label="Beschriftung"${ro}>`;
    h += `<div class="prow">${[0, 1, 2, 3, 4, 5].map(c => `<button class="sw${num(it.c) === c ? ' on' : ''}" style="--hc:${c ? TINT_LINES[c % TINT_LINES.length] : 'var(--mute)'}" data-act="rcol" data-c="${c}" aria-label="Farbe ${c + 1}"></button>`).join('')}<span class="sp"></span>${me ? btn('dir', it.bi ? 'bi' : 'arrow', it.bi ? 'Beidseitig – auf gerichtet umstellen' : 'Gerichtet – auf beidseitig umstellen') : ''}</div>`;
    h += `<ul class="pl"><li>${ic('out')}<span class="x">${esc(excerpt(it.src && it.src.id))}</span><button data-act="go" data-id="${esc(it.src && it.src.id)}" title="Zur Quelle" aria-label="Zur Quelle">${ic('go')}</button></li><li>${ic('inn')}<span class="x">${esc(excerpt(it.dst && it.dst.id))}</span><button data-act="go" data-id="${esc(it.dst && it.dst.id)}" title="Zum Ziel" aria-label="Zum Ziel">${ic('go')}</button></li>${refGeo(id) ? '' : `<li class="brk">${ic('broken')}<span class="x">Anker nicht auflösbar</span></li>`}</ul>`;
  }
  if (k === 'hl') {
    const host = items.get(it.on),
      r = host ? resolveHl(it, host.text || '') : null;
    h += `<p class="${r ? '' : 'brk'}" style="margin:6px 0">${r ? '' : ic('broken')} „${esc(it.quote)}“</p>`;
    if (mine)
      h += `<div class="prow">${HC.map((c, i) => `<button class="sw${num(it.c) === i ? ' on' : ''}" style="--hc:${c}" data-act="hcol" data-c="${i}" aria-label="Farbe ${i + 1}"></button>`).join('')}</div>`;
    h += `<ul class="pl"><li>${ic('card')}<span class="x">${esc(excerpt(it.on))}</span><button data-act="go" data-id="${esc(it.on)}" title="Zum Text" aria-label="Zum Text">${ic('go')}</button></li></ul>`;
  }
  if (k === 'card') {
    const hs = byType('hl').filter(x => x.on === id);
    if (hs.length)
      h += `<ul class="pl">${hs
        .map(x => {
          const r = resolveHl(x, it.text || '');
          return `<li><i class="sw" style="--hc:${HC[num(x.c) % HC.length]};width:14px;height:14px;min-width:14px;min-height:14px;margin-top:4px"></i><span class="x${r ? '' : ' brk'}">${r ? '' : ic('broken')}„${esc(x.quote)}“</span><button data-act="go" data-id="${esc(x.id)}" title="Markierung wählen" aria-label="Markierung wählen">${ic('go')}</button></li>`;
        })
        .join('')}</ul>`;
  }
  h += listRefs(id);
  // comments: list + icon; field only on demand
  const cs = byType('cmt')
    .filter(c => c.on === id)
    .sort((a, b) => num(a.ts) - num(b.ts));
  h += `<ul class="pl">${cs
    .map(c => {
      const cp = ab(c.by);
      return `<li style="--pc:${pc(cp)}">${ic('msg')}<span class="x"><b>${esc(pname(cp))}</b> ${esc(c.text)}</span>${cp === me ? `<button data-act="cdel" data-id="${esc(c.id)}" title="Kommentar löschen" aria-label="Kommentar löschen">${ic('x')}</button>` : ''}</li>`;
    })
    .join('')}${me && !cmOpen ? `<li>${btn('cmopen', 'msg', 'Kommentieren')}</li>` : ''}</ul>`;
  if (me && cmOpen)
    h += `<div class="cmt"><textarea data-key="cm" data-cm="${esc(id)}" rows="1" aria-label="Kommentar" placeholder="…"></textarea></div>`;
  if (histOk(it).length)
    h += `<details class="hist"><summary title="Frühere Fassungen">${ic('hist')} ${histOk(it).length}</summary><ul class="pl">${histOk(
      it
    )
      .slice()
      .reverse()
      .map(x => {
        const hp = ab(x.by);
        return `<li style="--pc:${pc(hp)}"><span class="x"><b>${esc(pname(hp))}</b> <span class="dim">${fmtTs(x.ts)}</span><br>${x.title ? `<b style="color:var(--ink)">${esc(x.title)}</b> ` : ''}${esc(x.text || x.label || '')}${whenLbl(x.when) ? ` <span class="dim">· ${esc(whenLbl(x.when))}</span>` : ''}</span></li>`;
      })
      .join('')}</ul></details>`;
  return h;
}
