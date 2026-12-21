/* ================= render: cards ================= */
// width of indent + marker in em, so wrapped lines of a list item hang under its text
const hangCtx = document.createElement('canvas').getContext('2d');
function hangEm(prefix) {
  const ff = getComputedStyle(document.body).fontFamily || 'sans-serif';
  hangCtx.font = `400 100px ${ff}`;
  const sp = (prefix.match(/^ */) || [''])[0].length;
  return (hangCtx.measureText(prefix).width + sp * 55) / 100;
}
function textHTML(id, it) {
  const text = it.text || '';
  const hs = hlsOf(id)
    .map(h => {
      const r = resolveHl(h, text);
      return r ? { id: h.id, s: r[0], e: r[1], c: HC[num(h.c) % HC.length] } : null;
    })
    .filter(Boolean);
  const fs = (Array.isArray(it.fmt) ? it.fmt : [])
    .map(f => {
      const r = resolveHl(f, text);
      return r ? { s: r[0], e: r[1], k: f.k } : null;
    })
    .filter(x => x && 'bius'.includes(x.k));
  const cks = [],
    ind = [];
  text.replace(/(^|\n)[ ]*([☐☑])/g, (m0, a, b, o) => {
    cks.push(o + m0.length - 1);
    return m0;
  });
  text.replace(/(^|\n)( +)(?=[•◦▪☐☑]|\d+(?:\.\d+)*\.|[A-Za-z][:)] )/g, (m0, a, sp, o) => {
    ind.push([o + a.length, o + a.length + sp.length]);
    return m0;
  });
  const lis = [];
  {
    let pos = 0,
      blk = 0,
      prev = false;
    const wmax = new Map();
    for (const ln of text.split('\n')) {
      const m = LIST.exec(ln);
      if (m && ln.length) {
        if (!prev) blk++;
        const lv = Math.floor(m[1].length / 2),
          mw = hangEm(m[0].slice(m[1].length)),
          key = blk + ':' + lv + ':' + lkind(m);
        wmax.set(key, Math.max(wmax.get(key) || 0, mw * 1.1 + 0.15));
        lis.push({
          a: pos,
          b: pos + ln.length,
          ia: pos + m[1].length,
          ma: pos + m[0].length,
          ie: hangEm(m[1]) - hangEm(''),
          key
        });
        prev = true;
      } else prev = false;
      pos += ln.length + 1;
    }
    lis.forEach(l => {
      l.w = wmax.get(l.key);
      l.h = l.ie + l.w;
    });
  }
  if (!hs.length && !fs.length && !cks.length && !ind.length && !lis.length) return esc(text);
  const cut = new Set([0, text.length]);
  cks.forEach(i => {
    cut.add(i);
    cut.add(i + 1);
  });
  ind.forEach(([x, y]) => {
    cut.add(x);
    cut.add(y);
  });
  lis.forEach(l => {
    cut.add(l.a);
    cut.add(l.b);
    cut.add(l.ia);
    cut.add(l.ma);
  });
  hs.forEach(h => {
    cut.add(h.s);
    cut.add(h.e);
  });
  fs.forEach(h => {
    cut.add(h.s);
    cut.add(h.e);
  });
  const pts = [...cut].sort((a, b) => a - b);
  let out = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i],
      b = pts[i + 1];
    if (a === b) continue;
    {
      const lo = lis.find(l => l.a === a);
      if (lo) out += `<span class="li" style="--h:${lo.h.toFixed(3)}em">`;
      const lm = lis.find(l => l.ia === a && l.ma > a);
      if (lm) out += `<span class="lm" style="min-width:${lm.w.toFixed(3)}em">`;
    }
    const close =
      (lis.some(l => l.ma === b && l.ia < b) ? '</span>' : '') + (lis.some(l => l.b === b) ? '</span>' : '');
    const cov = hs.filter(h => h.s <= a && h.e >= b);
    let seg = esc(text.slice(a, b));
    for (const k of 'bius') if (fs.some(f => f.k === k && f.s <= a && f.e >= b)) seg = `<${k}>${seg}</${k}>`;
    if (ind.some(([x, y]) => a >= x && b <= y)) seg = `<span class="ind">${seg}</span>`;
    if (cks.includes(a) && b === a + 1)
      seg = `<span class="ck${text[a] === '☑' ? ' on' : ''}" data-ck="${a}" data-id="${esc(id)}">${seg}</span>`;
    if (!cov.length) {
      out += seg + close;
      continue;
    }
    cov.sort((x, y) => x.e - x.s - (y.e - y.s));
    out +=
      `<span class="hl${cov.some(h => h.id === sel) ? ' hs' : ''}" data-hl="${esc(cov.map(h => h.id).join(' '))}" style="--hc:${cov[0].c}">${seg}</span>` +
      close;
  }
  return out;
}
/* ---- card categories: free icon + color (cosmetic, no agreement needed) ---- */
const ICONS = {
  aussage: [
    'Aussage',
    'M4.5 6.5h5.5v5.8c0 3-1.6 5-4.4 6.1l-.8-1.5c1.6-.8 2.4-2 2.5-4H4.5zM14 6.5h5.5v5.8c0 3-1.6 5-4.4 6.1l-.8-1.5c1.6-.8 2.4-2 2.5-4H14z'
  ],
  ereignis: ['Ereignis', 'M13 2L4 14h7l-1 8 9-12h-7z'],
  handlung: [
    'Handlung',
    'M18 11V6a2 2 0 00-4 0v5M14 10V4a2 2 0 00-4 0v2M10 10.5V6a2 2 0 00-4 0v8M18 8a2 2 0 114 0v6a8 8 0 01-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 012.8-2.8L7 15'
  ],
  beschreibung: ['Beschreibung', 'M4 6h16M4 10h16M4 14h10M4 18h12'],
  sichtung: ['Beobachtung', 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z'],
  gefuehl: ['Gefühl', 'M12 20s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.5-7 10-7 10z'],
  gedanke: ['Gedanke', 'M9 18h6M10 21h4M12 3a6 6 0 00-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0012 3z'],
  beduerfnis: ['Bedürfnis', 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z'],
  ort: ['Ort', 'M12 21s-7-6-7-11a7 7 0 0114 0c0 5-7 11-7 11zM12 12a2 2 0 100-4 2 2 0 000 4z'],
  person: ['Person', 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0'],
  wichtig: ['Wichtig', 'M12 4.6v10M12 18.6a.9.9 0 100 1.8.9.9 0 100-1.8z'],
  schluessel: [
    'Schlüsselmoment',
    'M2.6 17.4A2 2 0 002 18.8V21a1 1 0 001 1h3a1 1 0 001-1v-1a1 1 0 011-1h1a1 1 0 001-1v-1a1 1 0 011-1h.2a2 2 0 001.4-.6l.8-.8a6.5 6.5 0 10-4-4zM16.5 7.5h.01'
  ]
};
for (const [k, [, d]] of Object.entries(ICONS)) P['i_' + k] = d;
// surface colours for sections and cards; OLDC maps values stored by older versions
const COLORS = ['', ...TINTS, '#dee2e6', '#ffffff'];
const OLDC = {
  '#ffd43b': TINTS[0],
  '#ffe066': TINTS[0],
  '#ffa94d': TINTS[0],
  '#e9fac8': TINTS[1],
  '#69db7c': TINTS[1],
  '#b2f2bb': TINTS[1],
  '#74c0fc': TINTS[2],
  '#a5d8ff': TINTS[2],
  '#f783ac': TINTS[3],
  '#fcc2d7': TINTS[3],
  '#b197fc': TINTS[4],
  '#d0bfff': TINTS[4],
  '#eebefa': TINTS[4],
  '#96f2d7': TINTS[5],
  '#c5f6fa': TINTS[5],
  '#868e96': '#dee2e6'
};
const colorOf = it => {
  const c = OLDC[it.color] || it.color;
  return COLORS.includes(c) ? c : '';
};
// background beyond the pastels: other person's tint, plain white, none
const bgOf = it => (['pa', 'pb', 'none'].includes(it.color) ? it.color : '');
function deleteBoardItem(id) {
  if (!me || !items.has(id)) return;
  cascadeDelete(id);
  if (sel === id) sel = null;
}

function speakerInitial(p) {
  const name = p ? pname(p) : '';
  return p ? (/^Person [AB]$/.test(name) ? p.toUpperCase() : Array.from(name.trim())[0]?.toUpperCase() || p.toUpperCase()) : '?';
}
function speakerAppearance(p) {
  const next = p === 'a' ? 'b' : 'a';
  return `style="--speaker:${esc(p ? pc(p) : 'var(--mute)')};--next-speaker:${esc(pc(next))}" data-next-initial="${esc(speakerInitial(next))}"`;
}
function speakerButton(id, it) {
  const speaker = ab(it.by);
  const name = speaker ? pname(speaker) : 'Nicht zugeordnet';
  return me
    ? `<button class="mini card-speaker composer-speaker" ${speakerAppearance(speaker)} data-act="speaker" data-id="${esc(id)}" aria-label="Sprecher wechseln, aktuell ${esc(name)}" title="Sprecher wechseln">${esc(speakerInitial(speaker))}</button>`
    : `<span class="mini card-speaker composer-speaker" ${speakerAppearance(speaker)} title="${esc(name)}">${esc(speakerInitial(speaker))}</span>`;
}

// The notes themselves stand beside the cards. The card lists those that cannot be seen there right now.
function cardNotes(id, notes) {
  const away = notes.filter(n => vp.clientWidth < 800 || !document.querySelector(`#cmts .cb[data-cmt="${CSS.escape(n.id)}"]`));
  return (away.length ? `<ul class="pl card-notes">${away.map(n => `<li style="--pc:${isBuddy(n) ? 'var(--buddy-green)' : pc(ab(n.by))}"><button class="rl" data-act="go" data-id="${esc(n.id)}" title="Hingehen">${ic(isBuddy(n) ? 'bot' : META_KINDS[metaKind(n)][1])}<span class="x">${esc(excerpt(n.id))}</span></button></li>`).join('')}</ul>` : '') +
    (me && cmOpen ? `<div class="card-comment-input"><textarea data-key="cm" data-cm="${esc(id)}" rows="2" placeholder="Kommentar …" aria-label="Kommentar"></textarea>${btn('csend', 'check', 'Kommentar hinzufügen')}</div>` : '');
}

const flagIcon = (k, size = 13) => (k === 'wichtig' ? BANG : icN(FLAGS[k][1], size, 2.4));
function pickerHTML(it, mode) {
  if (mode === 'art') {
    const ro = kindOf(it),
      tr = ro === 'zeitpunkt' || ro === 'abschnitt';
    const chip = (act, attrs, on, lab, icn, k) =>
      `<button class="achip" data-act="${act}" ${attrs} aria-pressed="${on}" style="--ak:${k}">${icN(icn, 15, 2)}<span>${lab}</span></button>`;
    return (
      `<div class="picker art"><div class="pg">${Object.entries(KINDS)
        .filter(([k]) => k !== 'abschnitt' && (!AUTOK.includes(k) || ro === k))
        .map(([k, [n, i]]) =>
          chip(
            'art',
            `data-r="${k}"${AUTOK.includes(k) ? ' disabled' : ''}`,
            ro === k || (k === 'zeitpunkt' && ro === 'abschnitt'),
            k === 'zeitpunkt' ? 'Zeit' : n,
            i,
            AK[k]
          )
        )
        .join('')}</div>` +
      (tr ? pickerHTML(it, 'color').replace('<div class="picker">', '').slice(0, -6) : '') +
      `</div>`
    );
  }
  // several can be on at once; what is on also shows as a tab on the closed card
  if (mode === 'mark') {
    const on = flagsOf(it);
    return `<div class="picker marks" role="group" aria-label="Markierungen">${Object.entries(FLAGS).map(([k, [name, , c]]) =>
      `<button data-act="flag" data-v="${k}" aria-pressed="${on.includes(k)}" aria-label="${name}" title="${name}" style="--fk:${c}">${flagIcon(k, 17)}</button>`).join('')}</div>`;
  }
  if (mode === 'color') {
    const own = ab(it.by) || 'a',
      oth = own === 'a' ? 'b' : 'a',
      cur = colorOf(it) || bgOf(it) || '';
    const sw = (v, hc, t, x = '') =>
      `<button class="sw${x}${cur === v ? ' on' : ''}" style="--hc:${hc}" data-act="color" data-v="${v}" title="${t}" aria-label="${t}"></button>`;
    const tk = it.role === 'zeitpunkt' || it.role === 'abschnitt';
    return `<div class="picker"><div class="pg sw8">${tk ? sw('', 'transparent', 'Keine Farbe', ' nobg') : sw('', `color-mix(in srgb,${pc(own)} 22%,var(--card))`, 'Standard (Sprecher:in)', ' pers') + sw('p' + oth, `color-mix(in srgb,${pc(oth)} 22%,var(--card))`, 'Andere Person', ' pers') + sw('none', 'transparent', 'Kein Hintergrund', ' nobg')}<i class="sep"></i>${COLORS.filter(
      Boolean
    )
      .map(c => sw(c, c, 'Farbe'))
      .join('')}</div></div>`;
  }
  return '';
}
function conversationCardHeader({ badge, title, controls = '', between = '', className = '' }) {
  return `<div class="ih${className ? ' ' + className : ''}"><span class="kz">${badge}</span><span class="tz">${title}</span>${between}<span class="bd">${controls}</span></div>`;
}

function cardHTML(it) {
  const id = it.id,
    p = ab(it.by),
    role = it.role || '',
    editing = editingId === id;
  const sIt = sel ? items.get(sel) : null,
    hlSel = sIt && sIt.type === 'hl' && sIt.on === id;
  const exp = sel === id || hlSel,
    own = sel === id,
    timeRole = role === 'zeitpunkt' || role === 'abschnitt',
    col = timeRole ? colorOf(it) : '';
  const cls = ['it', 'k-card', 'r-' + (role || 'karte')];
  if (!timeRole && !it.transcriptionInput) cls.push('p-' + (p || 'a'));
  if (col && role !== 'abschnitt') cls.push('cc');
  const bg = timeRole ? bgOf(it) : '';
  if (bg) cls.push('bg-' + (bg[0] === 'p' ? 'p' : bg));
  if (role === 'aufgabe' && it.done) cls.push('done');
  if (it.draft) cls.push('draft');
  if (!timeRole && flagsOf(it).length) cls.push('hasfl');
  if (filtDim(it)) cls.push('fdim');
  if (it.hidden) cls.push('hid');
  if (picked.has(id)) cls.push('picked');
  const prop = propOf.get(id), fixed = !!prop && (prop.isNew || prop.text);
  if (prop) cls.push('bprop', ...(prop.isNew ? ['prop-new'] : []), ...(prop.del ? ['prop-del'] : []));
  const lk = lockedBy(id);
  if (lk) cls.push('locked');
  if (own) cls.push('sel');
  if (hvKeep === id && !own) cls.push('hvnow');
  if (refFocus === id) cls.push('rfoc');
  if (exp) cls.push('exp');
  if (it.mode === 'free') cls.push('free');
  let style =
    `--rk:${AK[kindOf(it)]};` +
    (!timeRole && p && !it.transcriptionInput ? `--pc:${pc(p)};` : '') +
    (bg && bg[0] === 'p' && !timeRole ? `--pt:${pc(bg[1])};` : '') +
    (col ? `--cc:${col};` : '') +
    (lk ? `--lk:${editorColor(lk)};` : '');
  if (it.mode === 'free')
    style += `left:${num(it.x)}px;top:${num(it.y)}px;width:${Math.max(exp ? 360 : 180, num(it.w) || 280)}px;`;
  const rs = byType('ref').filter(r => r.kind !== 'ans'),
    hids = new Set([id, ...hlsOf(id).map(h => h.id)]);
  const nOut = rs.filter(r => r.src && hids.has(r.src.id)).length,
    nIn = rs.filter(r => r.dst && hids.has(r.dst.id)).length;
  // kind badge: filled in the kind colour; openers (Frage/Bitte) show their answer state, Vereinbarung whether it holds
  const kd = kindOf(it),
    fl0 = flagsOf(it);
  let bcls = '',
    bic = artIcon(it),
    btip = artName(it);
  if (OPENERS.includes(kd)) {
    const q = qState(id);
    bcls = q === 'open' ? ' dash' : '';
    btip += q === 'open' ? ' · offen' : ' · beantwortet';
  }
  if (it.draft) btip += ' · automatisch erkannter Vorschlag';
  else if (it.source?.recordingId) btip += ' · aus ' + (inputOf(it)?.fileName ? `„${inputOf(it).fileName}“` : 'einer Aufnahme');
  const badge = (x = '') => `<span class="ab${bcls}" style="--rk:${AK[kd]}" data-tip="${esc(btip)}"${x}>${icN(bic)}</span>`;
  let icon = '';
  icon = own && me ? '' : badge(` data-artopen="${esc(id)}"`);
  if (own && me)
    icon = `<button class="mini typebtn" data-act="roles" data-m="art" aria-label="Art ändern, aktuell ${esc(artName(it))}" aria-expanded="${roleOpen === 'art'}" style="--rk:${AK[kd]}">${badge()}<span class="tbl">${esc(artName(it))}</span></button>`;
  let cat = role === 'abschnitt' && sectOf(it) !== 'conversation' ? `<span class="sectb" title="${SECTS[sectOf(it)][0]}">${ic(SECTS[sectOf(it)][1])}</span>` : '',
    sym = '';
  const when = '';
  const tc = times.get(id);
  const tabs = timeRole
    ? ''
    : flagsOf(it)
        .map(
          k =>
            `<span class="ftab" data-f="${k}" data-tip="${FLAGS[k][0]}" data-tipc="${FLAGS[k][2]}" style="--fk:${FLAGS[k][2]}">${flagIcon(k)}</span>`
        )
        .join('');
  let badges =
    (tc && tc.conflict
      ? `<span class="tconf" data-tip="Die Zeit passt nicht zur Reihenfolge">${ic('broken')}</span>`
      : '') +
    (!(exp || refsHidden())
      ? ''
      : nIn
        ? `<span class="rio" data-rio="${esc(id)}" data-dir="in" title="${nIn} eingehende Referenz${nIn > 1 ? 'en' : ''}">${ic('rin')}<b class="cnt">${nIn > 99 ? ':D' : nIn}</b></span>`
        : '') +
    (!(exp || refsHidden())
      ? ''
      : nOut
        ? `<span class="rio" data-rio="${esc(id)}" data-dir="out" title="${nOut} ausgehende Referenz${nOut > 1 ? 'en' : ''}">${ic('rout')}<b class="cnt">${nOut > 99 ? ':D' : nOut}</b></span>`
        : '');
  // points in time and sections are not said by anybody
  const speaker = timeRole ? '' : speakerButton(id, it);
  // header buttons (date, time, history); answer + reference anchors sit right in the middle, delete bottom right.
  // Expanded: always visible. Collapsed: they fade in after a longer hover. Same buttons, same tooltips in both.
  let side = '';
  if (me && !editing) {
    const w0 = it.when || {};
    let hb = '',
      mid = '',
      bot = '';
    if (!fixedConversationTime(it) && !timeRole && !w0.d && !(own && whenOpen.d))
      hb += `<button class="mini" data-act="when" data-f="d" title="Datum" aria-label="Datum angeben">${ic('cal')}</button>`;
    if (!fixedConversationTime(it) && !timeRole && !w0.tm && !(own && whenOpen.t))
      hb += `<button class="mini" data-act="when" data-f="t" title="Uhrzeit" aria-label="Uhrzeit angeben">${ic('hist')}</button>`;

    if (!timeRole)
      hb += `<button class="mini markb${flagsOf(it).length ? ' has' : ''}" data-act="roles" data-m="mark" title="Markierungen" aria-label="Markierungen" aria-expanded="${own && roleOpen === 'mark'}">${ic('merken')}</button>`;
    if (OPENERS.includes(role)) {
      const a0 = answersOf(id)[0];
      mid += a0
        ? `<button class="mini" data-act="go" data-id="${esc(a0.dst.id)}" title="Zur ${role === 'wunsch' ? 'Reaktion' : 'Antwort'}" aria-label="Zur Antwort">${ic(role === 'wunsch' ? 'rea' : 'ans')}</button>`
        : `<span class="rh ah hb${linkFrom === id && linkKind === 'ans' ? ' on' : ''}" data-rh="${esc(id)}" data-ans="1" data-tipk="ah">${ic(role === 'wunsch' ? 'rea' : 'ans')}</span>`;
    }
    mid += `<span class="rh hb${linkFrom === id && !linkKind ? ' on' : ''}" data-rh="${esc(id)}" data-tipk="rh">${ic('bez')}</span>`;
    bot = `<button class="mini" data-act="del" title="Löschen (Entf)" aria-label="Löschen">${ic('trash')}</button>`;
    if (it.draft) bot = draftSplitButton(id, it) + bot;
    const hv = own || draftSplit?.id === id ? '' : ' hv';
    badges += `<span class="hbx${hv}">${hb}${mid}${bot}</span>`;
  }
  if (me && typeof it.source?.recordingId === 'string') badges += sourceAudioButton(id);
  const notes = notesOn(id);
  if (!it.draft && (me || notes.length)) badges += `<button class="mini card-comment-button" data-act="cmopen" data-id="${esc(id)}" title="Kommentieren" aria-label="Kommentieren${notes.length ? ', ' + notes.length + ' vorhanden' : ''}">${ic('msg')}${notes.length ? `<b class="cnt">${notes.length}</b>` : ''}</button>`;
  if (noLabel(it)) badges += `<button class="mini no" data-act="copyNo" data-id="${esc(id)}" title="Nummer kopieren">${noLabel(it)}</button>`;
  if (!it.draft) badges += `<button class="mini card-link-button" data-act="copyCardLink" data-id="${esc(id)}" title="${noLabel(it) ? noLabel(it) + ' · ' : ''}Direktlink kopieren" aria-label="Direktlink kopieren">${ic('link')}</button>`;
  if (own && me && !it.draft) badges += `<button class="mini" data-act="ctx" data-id="${esc(id)}" title="Mehr" aria-label="Mehr">${ic('l:ellipsis')}</button>`;
  // a proposed entry can only be taken or left
  if (prop?.isNew) badges = '';
  badges += speaker;
  const ttl =
    own && me && !fixed
      ? `<input class="ttl-in" data-key="ptitle" data-pf="title" value="${esc(it.title === '–' ? '' : it.title)}" placeholder="" aria-label="Titel">`
      : it.title && it.title !== '–'
        ? `<span class="ttl">${esc(it.title)}</span>`
        : '<span class="ttl"></span>';
  const showTx = (it.text || '').trim() || (!it.title && !timeRole) || (own && me);
  // a changed wording shows what goes and what comes, the rest of the text stays readable
  const rewritten = prop?.was && prop.what.includes('text') && prop.was.text !== it.text;
  const body = rewritten ? `<div class="tx diff" data-tx="${esc(id)}">${wordDiff(prop.was.text || '', it.text || '', true)}</div>` : draftSplit?.id === id ? draftSplitHTML(it) : own && me && !fixed
        ? `<div class="tx ce" data-tx="${esc(id)}" data-key="ce:${esc(id)}" contenteditable="${CE}" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Inhalt">${textHTML(id, it)}</div>`
        : showTx
          ? `<div class="tx" data-tx="${esc(id)}">${textHTML(id, it)}</div>`
          : '';
  let x = '';
  if (exp) {
    if (own && roleOpen && me) x += pickerHTML(it, roleOpen);
    if (hlSel) {
      const h = sIt,
        host = it,
        r = resolveHl(h, host.text || ''),
        hm_ = !!me;
      x += `<div class="xrow" style="--pc:${pc(ab(h.by))}">${ic('hl')}<span class="x${r ? '' : ' brk'}">${r ? '' : ic('broken')}„${esc(h.quote)}“</span>${hm_ ? `<span class="swg">${HC.map((c, i) => `<button class="sw sm${num(h.c) === i ? ' on' : ''}" style="--hc:${c}" data-act="hcol" data-c="${i}" aria-label="Farbe ${i + 1}"></button>`).join('')}</span>` : ''}${hm_ ? btn('del', 'trash', 'Markierung entfernen') : ''}</div>`;
    }
  }
  let after = '';
  if (own) {
    const w = it.when || {},
      showD = !!w.d || whenOpen.d || timeRole,
      showT = !!w.tm || whenOpen.t || timeRole;
    if (!fixedConversationTime(it) && (showD || showT)) {
      const t = times.get(id),
        ro = me ? '' : ' readonly',
        dis = me ? '' : ' disabled';
      const gD = !w.d && Number.isFinite(t?.ts) ? iso(new Date(t.ts)) : '',
        gT = !w.tm && t?.auto && Number.isFinite(t.ts) ? hm(new Date(t.ts)) : '';
      after += `<div class="wrow">`;
      const chip = (act, icn, v, txt, guess, apF, ap, dF, lab) =>
        `<span class="wpill${guess ? ' guess' : ''}"><button class="wopen" data-act="${act}" data-v="${esc(v)}" aria-label="${lab} wählen"${dis}>${ic(icn)}<span>${ap ? '~' : ''}${esc(txt)}</span></button></span>`;
      if (showD)
        after += chip(
          'cal',
          'cal',
          w.d || gD,
          w.d || gD ? fmtD(w.d || gD) : 'Datum',
          !!gD,
          'cad',
          !!w.cad,
          'd',
          'Datum'
        );
      if (showT) after += chip('clock', 'hist', w.tm || gT, w.tm || gT || '--:--', !!gT, 'ca', !!w.ca, 'tm', 'Uhrzeit');
      if (role === 'abschnitt') {
        const du = num(it.dur);
        after += `<span class="wf">${ic('hist')}<input class="dur" data-key="wdu" data-du="1" value="${du ? Math.floor(du / 60) + ':' + String(du % 60).padStart(2, '0') : ''}" placeholder="Dauer" aria-label="Dauer (h:mm)" size="5"${ro}></span>`;
      }
      after += `</div>`;
    }
    after += listRefs(id);
    if (!it.draft) after += cardNotes(id, notes);
    const hs = hlsOf(id).filter(h => !resolveHl(h, it.text || ''));
    if (hs.length)
      after += `<ul class="pl">${hs.map(h => `<li class="brk">${ic('broken')}<span class="x">„${esc(h.quote)}“ nicht mehr auffindbar</span><button data-act="go" data-id="${esc(h.id)}" title="Markierung wählen" aria-label="Markierung wählen">${ic('go')}</button></li>`).join('')}</ul>`;
    if (histOk(it).length) {
      after += `<div class="revision-footer"><button data-act="histo" class="mini${histOpen === id ? ' on' : ''}" title="Änderungsverlauf" aria-label="Änderungsverlauf" aria-expanded="${histOpen === id}">${ic('histo')}</button></div>`;
    }
    if (histOpen === id && histOk(it).length) {
      const vs = [
        ...histOk(it),
        { title: it.title || '', text: it.text || '', when: it.when || {}, role: it.role || '', dur: it.dur, by: it.by, flags: flagsOf(it) }
      ];
      const diff = (o, n) => {
        const c = [];
        if (ab(o.by) !== ab(n.by) && o.by && n.by) c.push(`Sprecher: ${esc(pname(ab(o.by)))}`);
        if ((o.role || '') !== (n.role || '')) c.push(`Art: ${esc(ROLES[o.role || ''] || '')}`);
        if (Array.isArray(o.flags) && JSON.stringify(o.flags) !== JSON.stringify(n.flags || [])) c.push(`Markierungen: ${esc(o.flags.map(k => FLAGS[k]?.[0] || k).join(', ') || '–')}`);
        if ((o.title || '') !== (n.title || '')) c.push(`Titel: ${esc(o.title || '–')}`);
        if ((o.text || '') !== (n.text || '')) c.push(esc(o.text || '–'));
        if (whenLbl(o.when || {}) !== whenLbl(n.when || {})) c.push(`Zeit: ${esc(whenLbl(o.when || {}) || '–')}`);
        if (num(o.dur) !== num(n.dur)) c.push(`Dauer: ${num(o.dur) ? num(o.dur) + ' min' : '–'}`);
        return c;
      };
      after += `<ul class="pl hist">${histOk(
        it
      )
        .map((v, i) => ({ v, c: diff(v, vs[i + 1]) }))
        .reverse()
        .map(({ v, c }) => {
          return `<li><span class="x"><span class="dim">${fmtTs(v.ts)}</span><br>${c.join('<br>') || '<span class="dim">unverändert</span>'}</span></li>`;
        })
        .join('')}</ul>`;
    }
  }
  const lkb = lk
    ? `<span class="lkb" data-tip="${esc(pname(lk))} bearbeitet gerade">${esc(initials(pname(lk)))}</span>`
    : '';
  const header = conversationCardHeader({ badge: icon, title: sym + ttl, between: when, controls: cat + badges });
  return `<div class="${cls.join(' ')}" data-id="${esc(id)}" data-ord="${num(it.ord)}" style="${style}">${lkb}${tabs ? `<span class="ftabs">${tabs}</span>` : ''}${header}${side}${x}${body}${after}${it.draft ? `<div class="draft-footer">${draftAcceptHTML(id)}</div>` : prop ? `${changedFields(prop, it)}<div class="draft-footer">${proposalButtons(prop)}</div>` : ''}</div>`;
}
/* ---- what Buddy proposes, shown as if it were there already ---- */
/* Only while drawing: `items` stays what the board really holds, so nothing that reads or writes it can mistake a
   proposal for a fact. */
let propOf = new Map(); // id -> { pid, keys, isNew, del, text, what:[fields], tip }
// what else a proposal changes on a card, former value and new one side by side
function changedFields(prop, it) {
  if (!prop.was || prop.del) return '';
  const rows = ['title', 'by', 'role'].filter(k => prop.what.includes(k) && (prop.was[k] || '') !== (it[k] || ''));
  return rows.length ? `<div class="prop-what">${rows.map(k => `<span>${FIELD_NAMES[k]}: <del>${esc(fieldText(k, prop.was[k]) || '–')}</del> <ins>${esc(fieldText(k, it[k]) || '–')}</ins></span>`).join('')}</div>` : '';
}
let proposedDrawings = () => []; // [{ pid, entries, draw }], see 27-buddy.js
let drawingProposals = false;
function withProposals(draw) {
  if (drawingProposals) return draw();
  const open = proposedDrawings(), laid = sceneEntries();
  propOf = new Map();
  if (!open.length && !laid?.size) return draw();
  const real = items, was = lookups, out = new Map(items);
  for (const { pid, entries, draw } of open) for (const { id, keys, item, set, del, gone } of draw) {
    const now = real.get(id);
    // the first answer counts, and what has changed meanwhile is worked out anew soon
    if (propOf.has(id) || (item ? now : !now)) continue;
    if (item) out.set(id, item);
    else if (gone) out.delete(id);
    else if (set) out.set(id, { ...now, ...set });
    const what = set ? Object.keys(set) : [], mine = entries.filter(e => keys.includes(e.key));
    propOf.set(id, { pid, keys, isNew: !!item, del: !!del, was: now, what, text: del || what.some(k => ['text', 'title'].includes(k)), tip: mine.map(proposalText).filter(Boolean).join(' · ').slice(0, 300) });
  }
  if (laid) for (const [id, item] of laid) {
    out.set(id, item);
    propOf.set(id, { pid: '', keys: [], isNew: true, del: false, was: null, what: [], text: true, tip: '' });
  }
  items = out;
  lookups = was && (was.get('with proposals') || was.set('with proposals', new Map()).get('with proposals'));
  drawingProposals = true;
  try { return draw(); } finally {
    items = real;
    lookups = was;
    drawingProposals = false;
  }
}
const proposalButtons = ({ pid, keys, tip }) => !me || !keys.length ? '' : ['No:x:Ablehnen', 'Yes:check:Übernehmen'].map(b => {
  const [act, icon, t] = b.split(':');
  return `<button class="mini prop-act" data-act="prop${act}" data-pid="${esc(pid)}" data-keys="${esc(keys.join(' '))}" title="${t}${tip ? ': ' + esc(tip) : ''}" aria-label="${t}">${ic(icon)}</button>`;
}).join('');

/* ---- hidden cards ---- */
/* They stay in their place in the flow as one narrow line per run of cards with the same reason. Opening a line shows
   the cards here and now (`peeked`), it does not lift the hiding for anybody. */
const HIDE_REASONS = {
  meta_conversation: 'Metagespräch',
  transcription_review: 'Transkriptionsreview',
  technical: 'Technische Störung',
  invalid_transcription: 'Fehlerhafte Transkription',
  off_topic: 'Nicht relevant',
  other: 'Ausgeblendet'
};
const reasonOf = it => (HIDE_REASONS[it.hidden] ? it.hidden : 'other');
const peeked = new Set();
let showHidden = false; // all of them, on this device, until it is turned off
let runOf = new Map(); // hidden card -> first card of its run, as drawn
let picked = new Set(); // several cards chosen at once
function hiddenRuns(flow) {
  const out = new Map();
  runOf = new Map();
  let run = null;
  for (const it of flow) {
    // a card that is only proposed to be hidden stays in view until that is decided
    if (!it.hidden || it.transcription || propOf.get(it.id)?.what.includes('hidden') || sceneShows(it.id)) { run = null; continue; }
    if (!run || run.reason !== reasonOf(it)) run = { reason: reasonOf(it), ids: [], open: showHidden, last: 0, talk: 0 };
    run.ids.push(it.id);
    run.last = num(it.ord);
    if (isTalk(it)) run.talk++;
    if (peeked.has(it.id)) run.open = true;
    out.set(it.id, run);
    runOf.set(it.id, run.ids[0]);
  }
  return out;
}
function hiddenRunHTML({ ids, reason, open, last, talk }) {
  const n = talk || ids.length;
  return `<div class="hidrun${open ? ' open' : ''}" data-run="${esc(ids[0])}" data-ord="${num(items.get(ids[0]).ord)}" data-last="${last}"><button data-act="hidrun" data-id="${esc(ids[0])}" aria-expanded="${open}" title="${open ? 'Einklappen' : 'Vorübergehend anzeigen'}">${ic('eyeoff')}<span>${HIDE_REASONS[reason]} · ${n} ausgeblendete ${n === 1 ? 'Karte' : 'Karten'}</span>${ic('cd')}</button>${
    me ? `<button class="mini" data-act="unhiderun" data-id="${esc(ids[0])}" title="Für alle wieder einblenden" aria-label="Für alle wieder einblenden">${ic('eye')}</button>` : ''}</div>`;
}
const runCards = first => [...runOf].filter(([, f]) => f === first).map(([id]) => id);
// hides or shows for everybody; a section brings its cards along
function hideCards(ids, reason) {
  const all = new Set();
  for (const id of ids) {
    all.add(id);
    if (items.get(id)?.role === 'abschnitt') sectionCards(id).forEach(x => all.add(x));
  }
  begin();
  for (const id of all) {
    const it = items.get(id);
    if (it?.type === 'card' && !it.draft && !it.transcription && (it.hidden || '') !== reason) patch(id, { hidden: reason });
    peeked.delete(id);
  }
  commit();
  if (reason && all.has(sel)) sel = null;
  picked.clear();
  render();
}
/* sections: a Zeitabschnitt holds the cards after it up to endOrd; without endOrd it is empty */
const renderFlow = () => withProposals(drawFlow);
function drawFlow() {
  const all = flowItems();
  const drafts = all.filter(it => it.draft);
  const f = all.filter(it => !it.draft);
  let h = '',
    open = null;
  const closeSec = () => {
    h += '</div>';
    open = null;
  };
  const spkP = author();
  const nowCard = `<div id="now-card" class="now">${me ? `<button class="spkb composer-speaker" data-act="spkt" ${speakerAppearance(spkP)} aria-label="Sprecher wechseln, aktuell ${esc(pname(spkP))}">${esc(speakerInitial(spkP))}</button>` : ''}<textarea id="comp" data-key="comp" rows="1" placeholder="Text eingeben …" aria-label="Text eingeben" title="Enter: Karte anlegen und Details öffnen · Strg+Enter: anlegen und weiterschreiben"${me ? '' : ' disabled'}></textarea>${me ? `<button class="micb" data-act="audiofile" aria-label="Audiodatei öffnen" data-tip="Audiodatei öffnen">${ic('audiofile')}</button><button class="micb" data-act="mic" aria-label="Live-Transkription starten" data-tip="Live-Transkription starten">${ic('mic')}</button><button class="micb comp-send" data-act="compsend" aria-label="Text senden" data-tip="Text senden">➤</button>` : ''}<section id="transcription-card" aria-label="Input-Bereich" hidden></section></div>`;
  let lastTs = null;
  const airy = (() => {
    const seq = f.map(x => x.id),
      ix = new Map(seq.map((x, i) => [x, i])),
      host = id => {
        const it = items.get(id);
        return !it ? null : it.type === 'hl' ? it.on : it.type === 'card' ? id : null;
      },
      o = new Set();
    for (const r of byType('ref')) {
      const s0 = r.src && r.src.id,
        d0 = r.dst && r.dst.id;
      if ((items.get(s0) || {}).type !== 'hl' && (items.get(d0) || {}).type !== 'hl') continue;
      const a = ix.get(host(s0)),
        b = ix.get(host(d0));
      if (a == null || b == null || Math.abs(a - b) !== 1) continue;
      o.add(seq[Math.max(a, b)]);
    }
    return o;
  })();
  const runs = hiddenRuns(f);
  f.forEach(it => {
    const o = num(it.ord), run = runs.get(it.id);
    if (open && (it.role === 'abschnitt' || o > num(open.endOrd ?? open.ord))) {
      closeSec();
    }
    if (sceneHides(it.id)) return;
    if (run && run.ids[0] === it.id) h += hiddenRunHTML(run);
    if (run && !run.open) return;
    // longer pauses get a little air, growing slowly and capped
    const tt = times.get(it.id);
    if (Number.isFinite(tt?.ts) && !tt.conflict) {
      if (lastTs != null) {
        const hrs = (tt.ts - lastTs) / 36e5;
        if (hrs > 6)
          h += `<div class="tgap" style="height:${Math.round(Math.min(72, 12 * Math.log2(hrs / 4)))}px"></div>`;
      }
      lastTs = tt.ts;
    }
    if (it.role === 'abschnitt') {
      const c = colorOf(it);
      h +=
        `<div class="secw${sel === it.id ? ' sel' : ''}${c ? ' sb' : ''}" data-sec="${esc(it.id)}" style="${c ? '--sb:' + c : ''}">` +
        (it.transcription ? '' : cardHTML(it));
      open = it;
    } else {
      if (airy.has(it.id)) h += '<div class="rgap"></div>';
      h += cardHTML(it);
    }
  });
  if (open) closeSec();
  if (drafts.length) {
    h += `<div class="draft-area" aria-label="Vorschläge">${draftToolbar('top')}${drafts.map((it, i) => draftInputHeader(drafts[i - 1], it) + (i ? draftMergeButton(drafts[i - 1], it) : '') + cardHTML(it)).join('')}${draftToolbar('bottom')}</div>`;
  }
  h += nowCard;
  morph($('#flow'), h);
  syncTranscriptionCard();
  morph($('#free'), freeItems().map(cardHTML).join(''));
}
/* Like innerHTML, but elements that would come out exactly the same stay where they are: the browser then only lays
   out what changed. An element that was altered since it was rendered is not equal any more and gets replaced, as do
   those with form fields (their content is not part of the markup). */
const morphKey = n =>
  n.nodeType === 1
    ? n.id === 'now-card' ? n.id : `${n.className}|${n.dataset.id || n.dataset.sec || ''}|${n.dataset.a}|${n.dataset.b}|${n.dataset.close}`
    : '';
const sameShell = (a, b) => a.cloneNode(false).isEqualNode(b.cloneNode(false));
function reconcile(target, fresh) {
  const old = new Map();
  for (const n of target.children) old.set(morphKey(n), n);
  let at = target.firstChild;
  for (const n of [...fresh.childNodes]) {
    let use = n;
    const had = old.get(morphKey(n));
    if (had && had.parentNode === target) {
      // a section is kept as a shell, its cards are compared one by one
      if (had.id === 'now-card' && had.classList.contains('transcribing') && tr?.board === cur) use = had;
      else if ((had.classList.contains('secw') || had.classList.contains('draft-area')) && sameShell(had, n)) {
        reconcile(had, n);
        use = had;
      } else if (had.isEqualNode(n) && !had.querySelector('textarea,input')) use = had;
      old.delete(morphKey(n));
    }
    if (use === at) at = at.nextSibling;
    else target.insertBefore(use, at);
  }
  while (at) {
    const next = at.nextSibling;
    at.remove();
    at = next;
  }
}
function morph(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  // The composer stays at the end of the timeline, outside recording sections.
  if (el.id === 'flow') {
    const currentNow = el.querySelector('#now-card');
    if (currentNow && currentNow.parentElement !== el) el.append(currentNow);
  }
  reconcile(el, t.content);
}
function sectionOf(ord, skip) {
  let s0 = null;
  for (const it of flowItems()) {
    if (it.id === skip) continue;
    if (num(it.ord) >= ord) break;
    if (it.role === 'abschnitt') s0 = it;
  }
  if (!s0 || ord > num(s0.endOrd ?? s0.ord)) return null;
  return s0;
}
/* keep section membership consistent with where something was dropped/inserted */
function fitSection(id, ord, want) {
  const have = sectionOf(ord, id);
  if (want && (!have || have.id !== want)) {
    const s0 = items.get(want);
    if (s0 && ord > num(s0.endOrd ?? s0.ord)) patch(want, { endOrd: ord });
  } else if (!want && have) {
    const inside = flowItems().filter(
      x =>
        x.id !== id &&
        num(x.ord) > num(have.ord) &&
        num(x.ord) < ord &&
        (sectionOf(num(x.ord), id) || {}).id === have.id
    );
    patch(have.id, { endOrd: inside.length ? num(inside[inside.length - 1].ord) : num(have.ord) });
  }
}
// where a drop lands: inside a section, or (in the gap under its last card) just below it
function dropSec(y, skip) {
  for (const e of $('#flow').querySelectorAll('.secw')) {
    const r = wrect(e);
    if (y < r.y || y > r.y + r.h + 8) continue;
    const cards = [...e.querySelectorAll('.it')].filter(x => x.dataset.id !== skip && x.dataset.id !== e.dataset.sec);
    const last = cards[cards.length - 1],
      lb = last ? wrect(last) : null;
    {
      const hd = e.querySelector(`.it[data-id="${CSS.escape(e.dataset.sec)}"]`);
      if (hd && y < wrect(hd).y) return { sec: null, above: r, el: e };
    }
    if (lb && y > lb.y + lb.h + 2) return { sec: null, below: r, el: e };
    if (y > r.y + r.h) return { sec: null, below: r, el: e };
    return { sec: e.dataset.sec, el: e };
  }
  return { sec: null };
}
function secAtY(y) {
  const el = [...$('#flow').querySelectorAll('.secw')].find(e => {
    const r = wrect(e);
    return y >= r.y && y <= r.y + r.h;
  });
  return el ? el.dataset.sec : null;
}

