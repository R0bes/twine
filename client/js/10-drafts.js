/* Proposals from a recording are ordinary cards with `draft: true`. Everything cards can do works for them as well;
   this file adds what only proposals need: accepting, dividing at a word and joining neighbours. */
let draftSplit = null; // { id, at }: the card being divided and the position in its text

const draftCards = () => byType('card').filter(it => it.draft);
const draftAcceptHTML = id => me
  ? `<button class="mini accept" data-act="draftAccept" data-id="${esc(id)}" aria-label="Vorschlag annehmen" title="Vorschlag annehmen">${ic('check')}</button>`
  : '';

// positions at which a text can be divided: the start of every word but the first
const wordStarts = text => [...text.matchAll(/\S+/g)].map(m => m.index).slice(1);
const draftSplitButton = (id, it) => draftSplit?.id === id
  ? `<button class="mini" data-act="draftSplitApply" data-id="${esc(id)}" aria-label="Hier teilen" title="Hier teilen">${ic('split')}</button>` +
    `<button class="mini" data-act="draftSplitCancel" data-id="${esc(id)}" aria-label="Nicht teilen" title="Nicht teilen">${ic('x')}</button>`
  : wordStarts(it.text || '').length && it.source?.wordEnd > it.source?.wordStart
    ? `<button class="mini" data-act="draftSplit" data-id="${esc(id)}" aria-label="Karte teilen" title="Karte teilen">${ic('split')}</button>` : '';

const splitLabel = (text, at) =>
  `Trennstelle nach Wort ${wordStarts(text).indexOf(at) + 1}. Mit den Pfeiltasten verschieben.`;
const draftSplitHTML = it => `<div class="tx split-editor" data-id="${esc(it.id)}"><span>${esc(it.text.slice(0, draftSplit.at))}</span>` +
  `<button type="button" class="split-marker" title="Trennstelle ziehen" aria-label="${splitLabel(it.text, draftSplit.at)}"></button>` +
  `<span>${esc(it.text.slice(draftSplit.at))}</span></div>`;

function moveDraftSplit(at) {
  const it = items.get(draftSplit?.id), editor = $('#flow .split-editor');
  if (!it || !editor) return;
  draftSplit.at = at;
  const [before, marker, after] = editor.children;
  before.textContent = it.text.slice(0, at);
  after.textContent = it.text.slice(at);
  marker.setAttribute('aria-label', splitLabel(it.text, at));
}

function draftSplitAtPointer(editor, { clientX: x, clientY: y }) {
  const caret = document.caretPositionFromPoint?.(x, y);
  const range = caret ? null : document.caretRangeFromPoint?.(x, y);
  const node = caret?.offsetNode ?? range?.startContainer;
  if (!node || !editor.contains(node)) return;
  const prefix = document.createRange();
  prefix.selectNodeContents(editor);
  prefix.setEnd(node, caret ? caret.offset : range.startOffset);
  const target = prefix.toString().length;
  moveDraftSplit(wordStarts(items.get(draftSplit.id).text)
    .reduce((best, at) => Math.abs(at - target) < Math.abs(best - target) ? at : best));
}

// The board must neither scroll nor select a card while the marker is moved.
document.addEventListener('pointerdown', e => {
  const editor = e.target.closest?.('.split-editor');
  if (!editor || e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.target.closest('.split-marker')) editor.setPointerCapture(e.pointerId);
  else draftSplitAtPointer(editor, e);
  editor.querySelector('.split-marker').focus({ preventScroll: true });
}, true);
document.addEventListener('pointermove', e => {
  const editor = e.target.closest?.('.split-editor');
  if (editor?.hasPointerCapture(e.pointerId)) draftSplitAtPointer(editor, e);
});
document.addEventListener('click', e => {
  if (e.target.closest?.('.split-editor')) e.stopPropagation();
}, true);
document.addEventListener('keydown', e => {
  if (!e.target.matches?.('.split-marker')) return;
  const it = items.get(draftSplit?.id);
  if (!it) return;
  const starts = wordStarts(it.text), i = starts.indexOf(draftSplit.at);
  const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: starts.length - 1 }[e.key];
  if (e.key === 'Enter') applyDraftSplit();
  else if (e.key === 'Escape') { draftSplit = null; render(); }
  else if (to === undefined) return;
  else moveDraftSplit(starts[Math.max(0, Math.min(starts.length - 1, to))]);
  e.preventDefault();
  e.stopPropagation();
}, true);

function startDraftSplit(id) {
  const it = items.get(id);
  if (!it?.draft || !needMe()) return;
  const starts = wordStarts(it.text);
  if (!starts.length) return;
  draftSplit = { id, at: starts[Math.floor((starts.length - 1) / 2)] };
  if (sel === id) sel = null; // the text is either edited or divided
  render();
  $('#flow .split-marker')?.focus({ preventScroll: true });
}

// Marks, references and comments stay with the text they belong to.
function moveAttachments(from, to, { after = 0, shift }) {
  for (const hl of hlsOf(from)) if (num(hl.s) >= after) patch(hl.id, { on: to, s: num(hl.s) + shift, e: num(hl.e) + shift });
}

function applyDraftSplit() {
  const { id, at } = draftSplit || {}, it = items.get(id);
  draftSplit = null;
  if (!it?.draft || !me || !wordStarts(it.text).includes(at)) return render();
  // Texts may have been edited, so the share of words decides where the recording is divided.
  const { wordStart, wordEnd } = it.source, spoken = wordEnd - wordStart + 1;
  const words = wordStarts(it.text), part = (words.indexOf(at) + 1) / (words.length + 1);
  const cut = wordStart + Math.max(1, Math.min(spoken - 1, Math.round(part * spoken)));
  const right = uid(), next = flowItems().find(card => num(card.ord) > num(it.ord));
  const section = sectionOf(num(it.ord));
  const ord = next ? ordBetween(it.ord, next.ord) : num(it.ord) + 1;
  begin();
  put(right, { ...clone(it), title: '', flags: [], ord, text: it.text.slice(at),
    role: OPENERS.includes(it.role) && !/\?\W*$/.test(it.text) ? '' : it.role || '',
    source: { ...it.source, wordStart: cut, split: true, manual: true } });
  moveAttachments(id, right, { after: at, shift: -at });
  patch(id, { text: it.text.slice(0, at).trimEnd(), source: { wordEnd: cut - 1, manual: true },
    ...(it.role === 'frage' && !/\?\W*$/.test(it.text.slice(0, at)) ? { role: '' } : {}) });
  if (section && ord > num(section.endOrd ?? section.ord)) patch(section.id, { endOrd: ord });
  commit();
  render();
}

// The recording a card comes from. All recordings of a board are numbered through; each knows its first word.
const recordingInputs = () => typeof tr !== 'undefined' && tr?.board === cur && tr.state?.inputs || [];
const inputOf = it => it?.source?.recordingId === (typeof tr !== 'undefined' && tr?.state?.id)
  ? recordingInputs().findLast(input => input.wordStart <= it.source.wordStart) : undefined;
// Neighbours from different recordings stay apart: together they would have no single stretch of audio.
const joinable = (a, b) => !!(me && a?.draft && b?.draft && inputOf(a) === inputOf(b) &&
  typeof a.source?.recordingId === 'string' && a.source.recordingId === b.source?.recordingId && a.source.wordEnd + 1 === b.source.wordStart);
const draftToolbar = position => me ? `<div class="draft-toolbar" data-id="toolbar-${position}">
  <button class="mini" data-act="draftSwap" title="Sprecher tauschen" aria-label="Sprecher tauschen">${ic('swap')}</button>
  <button class="mini" data-act="draftAcceptAll" title="Alle Vorschläge bestätigen" aria-label="Alle Vorschläge bestätigen">${ic('doublecheck')}</button>
</div>` : '';
const draftMergeButton = (a, b) => joinable(a, b)
  ? `<div class="draft-join" data-id="${esc(b.id)}"><button class="mini join" data-act="draftMerge" data-id="${esc(b.id)}" data-into="${esc(a.id)}" aria-label="Vorschläge zusammenführen" title="Vorschläge zusammenführen">${ic('merge')}</button></div>` : '';

// With several recordings the proposals say where they come from, and their speakers can be swapped file by file.
function draftInputHeader(previous, it) {
  const input = inputOf(it);
  if (!me || !input || recordingInputs().length < 2 || (previous && inputOf(previous) === input)) return '';
  const unsure = input.source === 'file' && input.speakers === 'assumed';
  return `<div class="draft-input" data-id="input-${esc(input.id || input.wordStart)}">${ic(input.source === 'file' ? 'audiofile' : 'mic')}<span class="x">${esc(input.fileName || 'Mikrofonaufnahme')}</span>${
    unsure ? '<span class="warn">Stimmen nicht sicher erkannt</span>' : ''}<button class="mini" data-act="draftSwapInput" data-id="${esc(it.id)}" title="Sprecher dieser Aufnahme tauschen" aria-label="Sprecher dieser Aufnahme tauschen">${ic('swap')}</button></div>`;
}

function mergeDrafts(intoId, id) {
  const a = items.get(intoId), b = items.get(id);
  if (!joinable(a, b)) return;
  const shift = a.text.length + 1;
  begin();
  moveAttachments(id, intoId, { shift });
  for (const n of notesOn(id)) patch(n.id, { refs: [...new Set(refsOf(n).map(x => (x === id ? intoId : x)))] });
  for (const r of byType('ref')) for (const end of ['src', 'dst']) if (r[end]?.id === id) patch(r.id, { [end]: { id: intoId } });
  patch(intoId, { text: a.text + ' ' + b.text, title: a.title || b.title || '', role: b.role || a.role || '',
    flags: [...new Set([...flagsOf(a), ...flagsOf(b)])], source: { wordEnd: b.source.wordEnd, manual: true } });
  del(id);
  commit();
  if (sel === id) sel = intoId;
  render();
}

// Review confirms the transcription and retains its source audio range.
function acceptDrafts(ids) {
  if (!needMe()) return;
  begin();
  for (const id of ids) {
    const it = items.get(id);
    if (it?.draft) patch(id, { draft: false });
  }
  commit();
  render();
}

async function swapDraftSpeakers(input = null) {
  if (!needMe()) return;
  begin();
  for (const it of draftCards()) if (!input || inputOf(it) === input) bump(it.id, { by: other(ab(it.by)) });
  commit();
  render();
  // The stored voices were learned from the first recording; a mistake in a later one does not concern them.
  if (!tr?.state?.detected || (input && input !== recordingInputs()[0])) return;
  try { await api('POST', trPath(tr), { action: 'swap-voices' }); }
  catch { toast('Die Stimmen konnten nicht getauscht werden.', 4000, true); }
}

function draftAction(action, { id, into }) {
  if (action === 'draftAccept') acceptDrafts([id]);
  else if (action === 'draftAcceptAll') acceptDrafts(draftCards().map(it => it.id));
  else if (action === 'draftSwap') void swapDraftSpeakers();
  else if (action === 'draftSwapInput') void swapDraftSpeakers(inputOf(items.get(id)));
  else if (action === 'draftSplit') startDraftSplit(id);
  else if (action === 'draftSplitApply') applyDraftSplit();
  else if (action === 'draftMerge') mergeDrafts(into, id);
  else if (action === 'draftSplitCancel') { draftSplit = null; render(); }
}

