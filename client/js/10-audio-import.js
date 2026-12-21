/* Importing audio files: which files, in which order, and when each of them was recorded. Several files form one
   conversation but stay separate recordings. The planning is plain arithmetic; the dialog only shows its result. */

/* entries: [{ duration (ms or null while unknown), start (ms, only if somebody set it) }]
   Without a start of its own a file begins where the one before it ends. Files before the first known start are
   counted back from it. Without any start the times stay relative to the beginning of the first file. */
function planAudioImport(entries) {
  const length = e => e.duration || 0;
  const anchor = entries.findIndex(e => e.start != null);
  let offset = 0;
  let at = anchor < 0 ? null
    : entries[anchor].start - entries.slice(0, anchor).reduce((sum, e) => sum + length(e), 0);
  let lastEnd = null;
  return entries.map((e, i) => {
    if (e.start != null) at = e.start;
    const start = at, end = at == null ? null : at + length(e);
    const gap = lastEnd == null || start == null ? 0 : start - lastEnd;
    const planned = { start, end, offset, auto: e.start == null, gap: i ? gap : 0 };
    offset += length(e);
    at = lastEnd = end;
    return planned;
  });
}

// A picked time without a date belongs to the day of the file before it, or to the next day if midnight lies between.
function startFromTime(minutesText, reference) {
  const [h, m, s = 0] = minutesText.split(':').map(Number);
  const d = new Date(reference);
  d.setHours(h, m, s, 0);
  if (reference - d.getTime() > 12 * 36e5) d.setDate(d.getDate() + 1);
  return d.getTime();
}
function startFromDate(day, time) {
  const d = new Date(time);
  const [y, mo, da] = day.split('-').map(Number);
  d.setFullYear(y, mo - 1, da);
  return d.getTime();
}

const clockText = ts => { const d = new Date(ts); return hm(d) + ':' + pad2(d.getSeconds()); };
function lengthText(ms) {
  const s = Math.round(Math.abs(ms) / 1000), h = Math.floor(s / 3600);
  return (h ? h + ':' + pad2(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + pad2(s % 60);
}

// The browser's own metadata is quick; recordings without a length in the header have to be decoded.
async function audioDuration(file) {
  const url = URL.createObjectURL(file);
  try {
    const seconds = await new Promise(resolve => {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => resolve(audio.duration);
      audio.onerror = () => resolve(NaN);
      setTimeout(() => resolve(NaN), 15000);
      audio.src = url;
    });
    if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  } finally { URL.revokeObjectURL(url); }
  const context = new AudioContext({ sampleRate: FILE_SAMPLE_RATE });
  try { return (await context.decodeAudioData(await file.arrayBuffer())).duration * 1000; }
  finally { await context.close().catch(() => {}); }
}

// Sixteen-bit mono: a board keeps at most this much audio.
const MAX_IMPORT_MS = AUDIO_QUOTA / (FILE_SAMPLE_RATE * 2) * 1000;
const byFileName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' });

function openAudioImport(files) {
  if (!me || !tr) return;
  const board = cur, entries = [];
  const dialog = document.createElement('dialog');
  dialog.className = 'recording-start';
  document.body.append(dialog);
  let dragged = null;

  async function measure(entry) {
    try { entry.duration = await audioDuration(entry.file); }
    catch { entry.broken = true; }
    if (dialog.open) draw();
  }
  function add(list) {
    const usable = [...list].filter(file => {
      if (file.size && file.size <= AUDIO_QUOTA) return true;
      toast(`„${file.name}“ ist leer oder zu groß.`, 4000, true);
      return false;
    }).sort(byFileName);
    for (const file of usable) {
      const entry = { id: uid(), file, duration: null, start: null };
      entries.push(entry);
      void measure(entry);
    }
    return usable.length;
  }

  function rowHTML(e, plan, i) {
    const many = entries.length > 1, known = plan.start != null;
    const time = known ? clockText(plan.start) : many && i ? '+' + lengthText(plan.offset) : 'Uhrzeit';
    const nextDay = known && dayStart(plan.start) !== dayStart(plan.end);
    const chip = (what, icon, text, label) =>
      `<button type="button" class="ai-chip${plan.auto ? ' auto' : ''}" data-ai="${what}" aria-label="${label}">${ic(icon)}<span>${text}</span></button>`;
    const action = (what, icon, label, off = false) =>
      `<button type="button" class="ai-act" data-ai="${what}" title="${label}" aria-label="${label}"${off ? ' disabled' : ''}>${ic(icon)}</button>`;
    let gap = '';
    if (i && plan.gap > 999) gap = `<li class="ai-gap">Pause ${lengthText(plan.gap)}</li>`;
    if (i && plan.gap < -999) gap = `<li class="ai-gap bad" data-i="${i}">${ic('broken')}Überschneidung ${lengthText(plan.gap)}<button type="button" data-ai="reset">Direkt anschließen</button></li>`;
    return gap + `<li class="ai-row${e.broken ? ' broken' : ''}" data-i="${i}"${many ? ' draggable="true"' : ''}>
      <div class="ai-name"><span class="recording-filename">${esc(e.file.name)}</span><span class="ai-length">${e.broken ? 'nicht lesbar' : e.duration == null ? '…' : lengthText(e.duration)}</span></div>
      <div class="ai-time">${chip('date', 'cal', known ? esc(dayLbl(new Date(plan.start))) : 'Datum', 'Aufnahmedatum wählen')}${chip('time', 'hist', time, 'Aufnahmebeginn wählen')}
        ${known && e.duration != null ? `<span class="ai-end">– ${nextDay ? esc(dayLbl(new Date(plan.end))) + ' ' : ''}${clockText(plan.end)}</span>` : ''}
        ${plan.auto ? '' : action('reset', 'revert', 'Beginn zurücksetzen')}</div>
      ${many ? `<div class="ai-order">${action('up', 'cl', 'Nach oben', !i)}${action('down', 'cr', 'Nach unten', i === entries.length - 1)}${action('remove', 'x', 'Datei entfernen')}</div>` : ''}</li>`;
  }

  function draw() {
    const plan = planAudioImport(entries), many = entries.length > 1;
    const total = entries.reduce((sum, e) => sum + (e.duration || 0), 0);
    const pauses = plan.filter(p => p.gap > 999), overlap = plan.some(p => p.gap < -999);
    const tooLong = total > MAX_IMPORT_MS;
    const ready = entries.length && !tooLong && entries.every(e => e.duration != null && !e.broken);
    const summary = many ? `${entries.length} Dateien · ${lengthText(total)}` +
      (pauses.length ? ` · ${pauses.length} ${pauses.length === 1 ? 'Pause' : 'Pausen'} (${lengthText(pauses.reduce((sum, p) => sum + p.gap, 0))})` : '') : '';
    const hint = tooLong ? 'Zusammen zu lang für ein Board. Bitte weniger Dateien wählen.'
      : entries.some(e => e.broken) ? 'Eine Datei lässt sich nicht lesen. Bitte entfernen.'
      : overlap ? 'Aufnahmen überschneiden sich. Die Karten bleiben in der Reihenfolge der Dateien.'
      : plan[0]?.start == null ? 'Ohne Aufnahmebeginn läuft die Zeitachse relativ zur Audiodauer.' : '';
    dialog.innerHTML = `<form><div class="recording-start-head">${ic('audiofile')}<strong>${many ? 'Audiodateien' : 'Audiodatei'}</strong><button type="button" class="recording-cancel" title="Abbrechen" aria-label="Abbrechen">${ic('x')}</button></div>
      <ol class="ai-list">${entries.map((e, i) => rowHTML(e, plan[i], i)).join('')}</ol>
      ${summary ? `<div class="ai-summary">${summary}</div>` : ''}${hint ? `<small class="${overlap || tooLong ? 'bad' : ''}">${hint}</small>` : ''}
      <div class="ai-foot"><button type="button" class="ai-act" data-ai="add" title="Weitere Dateien" aria-label="Weitere Dateien">${ic('plus')}</button>
      <button class="recording-continue" type="submit" title="${overlap ? 'Trotzdem transkribieren' : 'Weiter'}" aria-label="${overlap ? 'Trotzdem transkribieren' : 'Weiter'}"${ready ? '' : ' disabled'}>${ic('check')}</button></div></form>`;
  }

  function pickTime(i) {
    const entry = entries[i], plan = planAudioImport(entries)[i];
    const before = i ? planAudioImport(entries)[i - 1].end : null;
    const boardDay = parseD(boards.find(b => b.id === cur)?.date);
    openClock(plan.start == null ? '' : clockText(plan.start), false, value => {
      // Keep the date that is already shown; only a file without one takes it from the file before.
      entry.start = plan.auto ? startFromTime(value, before ?? plan.start ?? boardDay ?? dayStart(Date.now()))
        : startFromDate(iso(new Date(plan.start)), startFromTime(value, plan.start));
      draw();
    }, false, { seconds: true, approx: false });
  }
  function pickDate(i) {
    const entry = entries[i], plan = planAudioImport(entries)[i];
    openCal(plan.start == null ? boards.find(b => b.id === cur)?.date || '' : iso(new Date(plan.start)), false, day => {
      if (!day) return;
      const known = plan.start != null;
      entry.start = startFromDate(day, known ? plan.start : dayStart(Date.now()));
      draw();
      if (!known) pickTime(i);
    }, { approx: false });
  }
  function move(from, to) {
    if (from === to || to < 0 || to >= entries.length) return;
    entries.splice(to, 0, ...entries.splice(from, 1));
    draw();
  }

  dialog.addEventListener('click', event => {
    if (event.target.closest('#clock')) return;
    if (event.target.closest('.recording-cancel')) return dialog.close();
    const button = event.target.closest('[data-ai]');
    if (!button) return;
    const i = Number(button.closest('[data-i]')?.dataset.i);
    switch (button.dataset.ai) {
      case 'date': return pickDate(i);
      case 'time': return pickTime(i);
      case 'reset': entries[i].start = null; return draw();
      case 'up': return move(i, i - 1);
      case 'down': return move(i, i + 1);
      case 'remove': entries.splice(i, 1); return entries.length ? draw() : dialog.close();
      case 'add': return chooseAudioFiles(list => { add(list); draw(); });
    }
  });
  dialog.addEventListener('dragstart', event => {
    const row = event.target.closest?.('.ai-row');
    if (!row) return;
    dragged = Number(row.dataset.i);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', '');
  });
  dialog.addEventListener('dragover', event => {
    if (dragged == null && !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    dialog.querySelectorAll('.ai-row.over').forEach(row => row.classList.remove('over'));
    if (dragged != null) event.target.closest?.('.ai-row')?.classList.add('over');
  });
  dialog.addEventListener('drop', event => {
    event.preventDefault();
    if (dragged != null) {
      const row = event.target.closest?.('.ai-row');
      const from = dragged;
      dragged = null;
      if (row) move(from, Number(row.dataset.i));
    } else if (event.dataTransfer?.files.length) { add(event.dataTransfer.files); draw(); }
  });
  dialog.addEventListener('dragend', () => { dragged = null; draw(); });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.addEventListener('submit', event => {
    event.preventDefault();
    if (dialog.querySelector('.recording-continue').disabled) return;
    dialog.close();
    if (cur === board) queueAudioFiles(entries);
  });
  if (!add(files)) return dialog.remove();
  draw();
  dialog.showModal();
}

function chooseAudioFiles(done) {
  const input = Object.assign(document.createElement('input'), {
    type: 'file', multiple: true, accept: 'audio/*,.wav,.mp3,.m4a,.mp4,.ogg,.opus,.flac,.aac,.webm'
  });
  input.onchange = () => { if (input.files?.length) done(input.files); };
  input.click();
}
