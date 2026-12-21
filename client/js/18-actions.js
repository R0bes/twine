/* ================= actions ================= */
function needMe() {
  if (!me) {
    toast('Dieses Board ist noch nicht verbunden.', 4000, true);
    return false;
  }
  return true;
}
function ordBetween(a, b) {
  a = a === '' || a == null ? null : +a;
  b = b === '' || b == null ? null : +b;
  if (a != null && b != null) return (a + b) / 2;
  if (a != null) return a + 1;
  if (b != null) return b - 1;
  return 1;
}
function ordAtY(y, skip) {
  const els = [...$('#flow').querySelectorAll('.it')].filter(
    el => el.dataset.id !== skip && !el.classList.contains('ghost') && el.offsetParent
  );
  let prev = null;
  for (const el of els) {
    const r = wrect(el);
    if (y < r.y + r.h / 2) return { ord: ordBetween(prev, el.dataset.ord), el, before: true };
    prev = el.dataset.ord;
  }
  return { ord: ordBetween(prev, null), el: els[els.length - 1] || null, before: false };
}
function newCard(place, role = '') {
  const d = {
    type: 'card',
    role,
    bid: cur,
    by: author(),
    ts: Date.now(),
    title: '',
    text: '',
    when: { d: '', tm: '', ca: false },
    v: 1,
    ...place
  };
  if (place.mode === 'free') d.w = 280;
  return d;
}
function create(role, place) {
  if (!needMe() || !cur) return null;
  if (role === 'card') role = '';
  if (role === 'abschnitt') place = { mode: 'flow', ord: place.ord ?? ordAtY(0).ord };
  const id = uid();
  fresh.add(id);
  put(id, newCard(place, role));
  sel = id;
  tool = 'sel';
  if (role === 'zeitpunkt' || role === 'abschnitt') {
    editingId = null;
    focusEd = 'ptitle';
  } else {
    focusEd = 'ce:' + id;
  }
  render();
  return id;
}
const SESSION_GAP = 3 * 36e5;
function appendLive(text, role = '', opt = {}) {
  if (!needMe() || !cur) return null;
  const f = flowItems(),
    last = f[f.length - 1];
  let ord = last ? num(last.ord) + 1 : 1;
  const lastLive = [...f].reverse().find(x => x.live && x.type === 'card');
  const host = last ? (last.role === 'abschnitt' ? last : sectionOf(num(last.ord))) : null;
  const id = uid();
  begin();
  if (host && host.session && lastLive && Date.now() - num(lastLive.ts) < SESSION_GAP) {
    put(id, { ...newCard({ mode: 'flow', ord }, role), text, live: true, by: author() });
    patch(host.id, { endOrd: ord });
  } else {
    const sid = uid(),
      now = new Date();
    put(sid, {
      ...newCard({ mode: 'flow', ord }, 'abschnitt'),
      title: 'Twine Session',
      color: '',
      when: { d: iso(now), tm: hm(now), ca: false, cad: false },
      session: true,
      endOrd: ord + 1
    });
    put(id, { ...newCard({ mode: 'flow', ord: ord + 1 }, role), text, live: true, by: author() });
  }
  if (opt.ref) {
    if (opt.ref.kind === 'ans') createRef(opt.ref.to, id, 'ans');
    else createRef(id, opt.ref.to, '');
  }
  commit();
  return id;
}
function appendCard(text, role = '') {
  text = (text || '').trim();
  if (!text) return null;
  const flow = flowItems();
  const section = flow.find(item => item.transcription);
  if (section) {
    const end = num(section.endOrd ?? section.ord);
    const next = flow.find(item => num(item.ord) > end);
    const ord = next ? ordBetween(end, num(next.ord)) : end + 1;
    const id = uid();
    begin();
    put(id, { ...newCard({ mode: 'flow', ord }, role), text, live: true, by: author() });
    patch(section.id, { endOrd: ord });
    commit();
    return id;
  }
  return appendLive(text, role);
}
const ceText = el => (el.innerText || '').replace(/\u00a0/g, ' ').replace(/\n$/, '');
function saveEdit(id, val) {
  const it = items.get(id);
  editingId = null;
  if (!it) {
    safeRender();
    return;
  }
  val = (val || '').replace(/\s+$/, '');
  if (val !== (it.text || '')) bump(id, { text: val });
  safeRender();
}
let hlMerge = null,
  insT = 0;
new MutationObserver(() => {
  const P = $('#pop');
  if (P.hidden) document.querySelectorAll('.ins.open').forEach(x => x.classList.remove('open'));
  const f = $('[data-act="focusm"]');
  if (f) f.classList.toggle('open', !P.hidden && P.dataset.kind === 'focus');
  const rm = $('[data-act="refm"]');
  if (rm) rm.classList.toggle('open', !P.hidden && P.dataset.kind === 'refs');
  const mm = $('[data-act="metam"]');
  if (mm) mm.classList.toggle('open', !P.hidden && P.dataset.kind === 'meta');
}).observe($('#pop'), { attributes: true, attributeFilter: ['hidden'] });
document.addEventListener('pointerover', e => {
  const bt = e.target.closest && e.target.closest('.ins button[data-act="ins"]');
  if (!bt || !me) return;
  clearTimeout(insT);
  insT = setTimeout(() => {
    if (bt.matches(':hover')) bt.click();
  }, 280);
});
document.addEventListener('pointerout', e => {
  if (e.target.closest && e.target.closest('.ins button')) clearTimeout(insT);
});
let insOutT = 0;
document.addEventListener('pointermove', e => {
  const P = $('#pop');
  if (P.hidden || P.dataset.kind !== 'ins') {
    clearTimeout(insOutT);
    insOutT = 0;
    return;
  }
  const inside = e.target.closest && e.target.closest('#pop,.ins.open');
  if (inside) {
    clearTimeout(insOutT);
    insOutT = 0;
  } else if (!insOutT)
    insOutT = setTimeout(() => {
      insOutT = 0;
      const P2 = $('#pop');
      if (!P2.hidden && P2.dataset.kind === 'ins') {
        P2.hidden = true;
        document.querySelectorAll('.ins.open').forEach(x => x.classList.remove('open'));
      }
    }, 450);
});
function createRef(src, dst, kind = '') {
  if (!needMe() || src === dst) return null;
  if ([src, dst].some(id => items.get(id)?.type === 'group')) return null;
  if ([src, dst].some(id => items.get(id)?.type === 'meta')) return addNoteRef(src, dst);
  if (kind !== 'ans') focusEd = 'rl';
  const merge = hlMerge === src && !txBuf;
  hlMerge = null;
  const id = uid();
  put(id, {
    type: 'ref',
    kind,
    bid: cur,
    by: author(),
    ts: Date.now(),
    src: { id: src },
    dst: { id: dst },
    label: '',
    bi: false,
    c: 0,
    v: 1
  });
  if (merge && undoStack.length > 1) {
    const a = undoStack.pop(),
      b = undoStack.pop();
    undoStack.push([...b, ...a]);
  }
  return id;
}
function newAnswer(qid) {
  replyTo(qid, 'ans');
}
/* a new entry at "now" that refers back to an existing element */
function replyTo(target, kind) {
  if (!needMe() || !items.has(target)) return;
  const id = appendLive('', kind === 'ans' ? ansRole(target) : '', { ref: { to: target, kind } });
  if (id) {
    sel = id;
    fresh.add(id);
    focusEd = 'ce:' + id;
    render();
    ensureVisible(id);
  }
}
function ceOffset(ce) {
  const s = getSelection();
  if (!s.rangeCount) return -1;
  const r = s.getRangeAt(0),
    pre = document.createRange();
  pre.selectNodeContents(ce);
  try {
    pre.setEnd(r.startContainer, r.startOffset);
  } catch (e) {
    return -1;
  }
  return pre.toString().length;
}
function ceSelect(ce, a, b = a) {
  const w = document.createTreeWalker(ce, NodeFilter.SHOW_TEXT);
  let n,
    pos = 0,
    sa = null,
    sb = null;
  while ((n = w.nextNode())) {
    const L = n.data.length;
    if (!sa && a <= pos + L) sa = [n, a - pos];
    if (!sb && b <= pos + L) {
      sb = [n, b - pos];
      break;
    }
    pos += L;
  }
  if (!sa) return false;
  const r = document.createRange();
  r.setStart(sa[0], sa[1]);
  r.setEnd((sb || sa)[0], (sb || sa)[1]);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
  return true;
}
function ceReplace(ce, a, b, str) {
  if (!ce.firstChild) ce.appendChild(document.createTextNode(''));
  if (!ceSelect(ce, a, b)) return;
  const r = getSelection().getRangeAt(0);
  r.deleteContents();
  if (str) {
    const n = document.createTextNode(str);
    r.insertNode(n);
  }
  ce.normalize();
  ceSelect(ce, a + str.length);
  relayoutSoon();
}
const LIST = /^([ ]*)(?:([•◦▪])|([☐☑])|(\d+(?:\.\d+)*)\.|([A-Z](?:[&,][A-Z])*):|([a-z])\)) /;
const BUL = '•◦▪';
const lkind = m => (m[2] ? 'bul' : m[3] ? 'chk' : m[4] ? 'num' : m[5] ? 'AU' : 'al');
// normalise every list block: bullet shape per level, numbers 1. / 2.1., letters A: / a)
function renumber(tx) {
  const lines = tx.split('\n');
  let st = [];
  for (let i = 0; i < lines.length; i++) {
    const m = LIST.exec(lines[i]);
    if (!m) {
      st = [];
      continue;
    }
    const L = Math.floor(m[1].length / 2),
      k = lkind(m);
    st = st.slice(0, L + 1);
    while (st.length < L + 1) st.push(null);
    const c = st[L] && st[L].k === k ? st[L].n + 1 : 1;
    st[L] = { k, n: c };
    let mk;
    if (k === 'bul') mk = BUL[L % 3];
    else if (k === 'chk') mk = m[3];
    else if (k === 'num') {
      const path = [];
      for (let j = 0; j <= L; j++) if (st[j] && st[j].k === 'num') path.push(st[j].n);
      mk = path.join('.') + '.';
    } else if (k === 'AU') {
      if (m[5].length > 1) {
        mk = m[5] + ':';
        st[L].n = c + m[5].split(/[&,]/).length - 1;
      } else mk = String.fromCharCode(64 + Math.min(26, c)) + ':';
    } else mk = String.fromCharCode(96 + Math.min(26, c)) + ')';
    lines[i] = ' '.repeat(L * 2) + mk + ' ' + lines[i].slice(m[0].length);
  }
  return lines.join('\n');
}
function ceRebuild(ce) {
  const id = ce.dataset.tx,
    o = ceOffset(ce),
    tx = (ce.innerText || '').replace(/\u00a0/g, ' '),
    it = items.get(id);
  if (!it) return;
  ce.innerHTML = textHTML(id, { ...it, text: tx });
  ceSelect(ce, o);
}
function ceRenumber(ce) {
  const tx = ceText(ce),
    o = ceOffset(ce),
    nt = renumber(tx);
  if (nt === tx) {
    ceRebuild(ce);
    return;
  }
  // keep the caret at the same place within its line, relative to the line end
  const li = tx.slice(0, o).split('\n').length - 1,
    ol = tx.split('\n'),
    nl = nt.split('\n'),
    fromEnd = ol[li].length - (o - (tx.lastIndexOf('\n', o - 1) + 1));
  let no = 0;
  for (let j = 0; j < li; j++) no += nl[j].length + 1;
  no += Math.max(0, nl[li].length - fromEnd);
  ce.textContent = nt;
  ceSelect(ce, no);
  ceRebuild(ce);
  relayoutSoon();
}
function lineAt(tx, o) {
  const a = tx.lastIndexOf('\n', o - 1) + 1;
  let b = tx.indexOf('\n', o);
  if (b < 0) b = tx.length;
  return { a, b, line: tx.slice(a, b) };
}
function makeHl(info, c) {
  if (!needMe()) return null;
  const ce = world.querySelector(`.ce[data-tx="${CSS.escape(info.id)}"]`),
    host = items.get(info.id);
  if (ce && host) {
    const v = ceText(ce);
    if (v !== (host.text || '')) saveEdit(info.id, v);
  }
  const id = uid();
  put(id, { type: 'hl', bid: cur, by: author(), ts: Date.now(), on: info.id, s: info.s, e: info.e, quote: info.q, c });
  getSelection().removeAllRanges();
  $('#selbar').hidden = true;
  return id;
}
// while a reference is being drawn, marking text makes the marking its target
function linkToNewHl(c) {
  const from = linkFrom;
  begin();
  const hid = makeHl(lastSel, c);
  if (hid) {
    const rid = createRef(from, hid);
    if (rid) sel = rid;
  }
  commit();
  linkFrom = null;
  linkKind = '';
  tool = 'sel';
  setCand(null);
  toast('');
  render();
}
function startLink(from, kind = '') {
  if ((items.get(from) || {}).type === 'ref') return;
  linkFrom = from;
  linkKind = kind;
  tool = 'ref';
  toast(kind === 'ans' ? 'Karte wählen, die die Frage beantwortet · Esc bricht ab' : 'Ziel wählen · Esc bricht ab', 0);
  render();
}
function cancelLink() {
  linkFrom = null;
  linkKind = '';
  setCand(null);
  railHover = null;
  if (tool === 'ref') tool = 'sel';
  toast('');
  render();
}
function setTool(t) {
  tool = t;
  if (t !== 'ref') {
    linkFrom = null;
    linkKind = '';
  }
  if (t === 'ref' && !linkFrom) toast('Quelle wählen', 2000);
  render();
}
function setWhen(f) {
  const it = items.get(sel);
  if (!it || !me || fixedConversationTime(it)) return;
  const w = { d: '', tm: '', ca: false, cad: false, ...(it.when || {}), ...f };
  if (JSON.stringify(w) === JSON.stringify({ d: '', tm: '', ca: false, cad: false, ...(it.when || {}) })) return;
  {
    const nC = m => {
        let n = 0;
        m.forEach(v => {
          if (v.conflict) n++;
        });
        return n;
      },
      before = nC(times);
    items.set(sel, { ...it, when: w });
    const after = resolveTimes();
    items.set(sel, it);
    if (nC(after) > before) {
      toast('Diese Zeit passt nicht zur Reihenfolge – erst verschieben oder andere Zeit wählen.', 4500, true);
      setTimeout(() => {
        rendering = false;
        render();
      }, 0);
      return;
    }
  }
  bump(sel, { when: w });
}

