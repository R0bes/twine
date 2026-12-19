/* Transcription input buffer, not a normal agreement/card document. */
let tr = null;
let trPoll = null;
const trPath = v => 'boards/' + encodeURIComponent(v.board) + '/transcription';
const trExpected = c => ({ wordStart: c.wordStart, wordEnd: c.wordEnd, speaker: c.speaker, text: c.text });
const trMatches = (a, b) => a && b && ['wordStart', 'wordEnd', 'speaker', 'text'].every(k => a[k] === b[k]);
const trVisible = v => (v.state?.cards || []).filter(c => !c.promoted).slice(0, 6);
const trName = speaker => speaker ? people[speaker]?.n || 'Person ' + speaker.toUpperCase() : 'Unklar';
const trIcon = (action, icon, label, extra = '') =>
  `<button class="tc-icon mini" data-tr-action="${action}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${ic(icon)}</button>`;
const trButton = (action, label, icon, extra = '') =>
  `<button class="tc-button" data-tr-action="${action}" ${extra}>${icon ? ic(icon) : ''}<span>${esc(label)}</span></button>`;

function syncTranscriptionCard() {
  if (!cur || !me) return;
  if (tr?.board !== cur) {
    if (trPoll) clearInterval(trPoll);
    tr = { board: cur, open: false, dismissed: false, state: null, paused: false,
      processing: false, mutating: false, fetching: false, notice: '', capture: null, drafts: new Map(), split: null };
    const v = tr;
    void refreshTranscription(v);
    const poll = setInterval(() => {
      if (tr !== v || cur !== v.board) return clearInterval(poll);
      void refreshTranscription(v);
    }, 2500);
    trPoll = poll;
  }
  renderTranscriptionCard();
}

async function refreshTranscription(v) {
  if (!v || v.fetching || tr !== v || cur !== v.board) return;
  v.fetching = true;
  try {
    const { state } = await api('GET', trPath(v));
    if (tr !== v || cur !== v.board) return;
    applyTranscriptionState(v, state);
  } catch (e) {
    if (tr === v && v.open) { v.notice = 'Transkription konnte nicht geladen werden.'; paintTranscription(); }
  } finally { v.fetching = false; }
}

function applyTranscriptionState(v, state) {
  if (tr !== v || cur !== v.board) return;
  if (!state && v.state) return;
  if (state && v.state && state.id === v.state.id && state.revision < v.state.revision) return;
  if (state && !v.state && !v.dismissed) v.open = true;
  v.state = state;
  if (state?.error && !v.processing && !state.busy) v.paused = true;
  for (const [id] of v.drafts) if (!state?.cards.some(c => c.id === id && !c.promoted)) v.drafts.delete(id);
  if (v.split && !state?.cards.some(c => c.id === v.split.id && !c.promoted)) v.split = null;
  paintTranscription();
  scheduleTranscription(v);
}

function scheduleTranscription(v) {
  if (tr !== v || cur !== v.board || !v.open || v.paused || v.processing || v.mutating ||
      v.capture || !v.state || v.state.recording || v.state.busy || v.state.error ||
      v.state.covered >= v.state.total || v.timer) return;
  v.timer = setTimeout(async () => {
    v.timer = null;
    if (tr !== v || cur !== v.board || !v.open || v.paused || v.processing || v.mutating ||
        v.capture || v.state?.recording || v.state?.busy || v.state?.error ||
        !v.state || v.state.covered >= v.state.total) return;
    await processTranscription(v);
  }, 250);
}

async function processTranscription(v) {
  if (v.processing || v.mutating || v.capture || v.state?.recording || v.state?.busy || !v.state) return;
  v.processing = true;
  v.notice = '';
  paintTranscription();
  try {
    const { state } = await api('POST', trPath(v), { action: 'process', revision: v.state.revision });
    if (state?.error) v.paused = true;
    applyTranscriptionState(v, state);
  } catch (e) {
    if (e !== 'stale_review' && e !== 'busy') {
      v.paused = true;
      v.notice = 'Rekonstruktion konnte nicht gestartet werden: ' + e;
    }
    await refreshTranscription(v);
  } finally {
    v.processing = false;
    if (tr === v) { paintTranscription(); scheduleTranscription(v); }
  }
}

function openTranscriptionCard() {
  if (!cur || !me) return;
  syncTranscriptionCard();
  if (!tr) return;
  tr.open = true;
  tr.dismissed = false;
  paintTranscription();
  requestAnimationFrame(() => {
    const host = $('#transcription-card');
    if (!host || host.hidden) return;
    const rect = host.getBoundingClientRect();
    const top = $('#top').getBoundingClientRect().bottom + 24;
    if (rect.top < top || rect.top > innerHeight - 120) {
      view.y += top - rect.top;
      apply();
    }
  });
  void refreshTranscription(tr);
  scheduleTranscription(tr);
}

function trDraft(v, c) {
  return v.drafts.get(c.id) || { expected: trExpected(c), speaker: c.speaker, text: c.text, editing: false };
}
function trEdit(v, c) {
  if (!v.drafts.has(c.id)) v.drafts.set(c.id, trDraft(v, c));
  return v.drafts.get(c.id);
}
function trData(c, v) {
  const d = trDraft(v, c);
  return { id: c.id, expected: d.expected, speaker: d.speaker, text: d.text };
}
function trSplitHTML(v, c) {
  const s = v.split;
  if (s?.id !== c.id) return '';
  const options = c.sourceWords.slice(1).map((w, i) =>
    `<option value="${c.wordStart + i + 1}" ${s.cut === c.wordStart + i + 1 ? 'selected' : ''}>${esc(c.sourceWords[i])} | ${esc(w)}</option>`).join('');
  return `<div class="tc-split">
    <label>Quellwortgrenze · Teiltexte aus dem Original prüfen <select data-tr-split="cut">${options}</select></label>
    <div class="tc-split-parts">
      <label>Erster Beitrag<textarea data-tr-split="leftText" rows="3">${esc(s.leftText)}</textarea></label>
      <label>Zweiter Beitrag<textarea data-tr-split="rightText" rows="3">${esc(s.rightText)}</textarea></label>
    </div>
    <div class="tc-actions">${trButton('split-save', 'Teilen', 'check')}${trButton('split-cancel', 'Abbrechen', 'x')}</div>
  </div>`;
}
function trTurnHTML(v, c, next) {
  const d = trDraft(v, c), conflict = !trMatches(d.expected, c);
  const speakers = ['a', 'b'].map(p =>
    `<button data-tr-action="speaker" data-speaker="${p}" class="tc-speaker" aria-pressed="${d.speaker === p}" style="--pc:${pc(p)}" ${conflict ? 'disabled' : ''}><i class="pdot"></i>${esc(trName(p))}</button>`).join('');
  const editable = d.editing;
  const tools = conflict
    ? trButton('reset', 'Aktuellen Vorschlag laden', 'revert')
    : trIcon('edit', 'pen', editable ? 'Bearbeitung schließen' : 'Text bearbeiten', `aria-pressed="${editable}"`) +
      (c.sourceWords?.length > 1 ? trIcon('split', 'delta', 'Beitrag teilen', `aria-pressed="${v.split?.id === c.id}"`) : '') +
      (next && !next.promoted && next.wordStart === c.wordEnd + 1 ? trIcon('merge', 'toflow', 'Mit nächstem Beitrag zusammenführen') : '') +
      trIcon('review', 'check', 'Als Karte übernehmen', !d.speaker || !d.text.trim() ? 'disabled' : '');
  return `<article class="tc-turn" data-tr-id="${esc(c.id)}" style="--pc:${d.speaker ? pc(d.speaker) : 'var(--mute)'}">
    <div class="tc-turn-header"><div class="tc-speakers">${speakers}</div>${!d.speaker ? '<span class="tc-muted">Sprecher unklar</span>' : ''}
      <div class="tc-turn-actions">${tools}</div></div>
    ${editable ? `<textarea class="tc-text tc-edit" data-tr-text="${esc(c.id)}" rows="3" aria-label="Beitrag bearbeiten">${esc(d.text)}</textarea>`
      : `<div class="tc-text tx" data-tr-action="edit">${esc(d.text)}</div>`}
    ${conflict ? '<p class="tc-error">Der Quellbeitrag hat sich geändert. Bitte den aktuellen Vorschlag prüfen.</p>' : ''}
    ${editable && !conflict ? `<div class="tc-actions">${trButton('save-edit', 'Korrektur speichern', 'check')}</div>` : ''}
    <details class="tc-source"><summary>Originaltext · ${c.wordEnd - c.wordStart + 1} Wörter</summary><p>${esc(c.sourceWords?.join(' ') || '')}</p></details>
    ${!conflict ? trSplitHTML(v, c) : ''}
  </article>`;
}

function renderTranscriptionCard() {
  const host = $('#transcription-card');
  if (!host || !tr || tr.board !== cur) return false;
  const v = tr, s = v.state, visible = trVisible(v);
  const show = v.open || !!v.capture;
  if (!show) { const changed = !host.hidden; host.hidden = true; return changed; }
  const wasHidden = host.hidden;
  host.hidden = false;
  const recording = !!v.capture || !!s?.recording;
  const working = v.processing || s?.busy;
  const complete = s && s.covered >= s.total;
  const errors = s?.error || v.notice;
  const status = recording ? v.capture?.status || 'Aufnahme läuft' :
    working ? 'Rekonstruiert …' : s?.error ? 'Verarbeitung angehalten' : !s ? '' :
      complete ? 'Rekonstruktion abgeschlossen' : v.paused ? 'Pausiert' : 'Wird verarbeitet …';
  const stats = s?.metrics;
  const controls = !s && !recording
    ? trButton('record', 'Aufnahme starten', 'mic') + trButton('import', 'Transkript öffnen', 'inn')
    : v.capture
      ? trButton('stop', v.capture.stopping ? 'Wird beendet …' : 'Aufnahme stoppen', 'stopq', v.capture.stopping ? 'disabled' : '')
      : !recording && !complete
        ? (s?.error || v.paused
          ? trButton('resume', 'Weiter', 'play', working ? 'disabled' : '')
          : trButton('pause', 'Pausieren', 'stopq'))
        : '';
  const unreviewed = s?.cards.filter(c => !c.promoted).length || 0;
  const reviewed = (s?.cards.length || 0) - unreviewed;
  const candidates = visible.filter(c => {
    const d = trDraft(v, c);
    return trMatches(d.expected, c) && d.speaker && d.text.trim() && v.split?.id !== c.id;
  });
  const html = `<header class="tc-header">
      <div class="tc-heading">${ic('card')}<b>Transkription</b>${status ? `<span class="tc-state${recording ? ' recording' : ''}">${esc(status)}</span>` : ''}</div>
      <div class="tc-actions">${controls}${trIcon('close', 'x', 'Transkription ausblenden', recording ? 'disabled' : '')}</div>
    </header>
    ${s ? `<div class="tc-progress">
      <div class="tc-bar" role="progressbar" aria-label="Rekonstruierte Wörter" aria-valuenow="${s.covered}" aria-valuemax="${s.total}"><i style="width:${s.total ? s.covered / s.total * 100 : 0}%"></i></div>
      <div class="tc-progress-label"><span>${s.covered} / ${s.total} Wörter</span><span>${unreviewed} offen · ${reviewed} übernommen</span></div>
    </div>` : ''}
    ${errors ? `<div class="tc-notice${s?.error ? ' tc-error' : ''}">${esc(errors)}${s?.error && !recording && !working && !complete ? trButton('raw', 'Rohtext als Entwurf', 'card') : ''}</div>` : ''}
    ${s?.raw || v.capture?.partial ? `<div class="tc-raw"><div class="tc-muted">Rohtranskript · noch nicht rekonstruiert</div><div>${esc(s?.raw || '')}${v.capture?.partial ? ' <span class="tc-muted">' + esc(v.capture.partial) + '</span>' : ''}</div></div>` : ''}
    ${visible.length ? `<div class="tc-review-head"><b>Beiträge zur Prüfung</b><div class="tc-actions">${candidates.length > 1 ? trButton('review-many', candidates.length + ' sichtbare übernehmen', 'check') : ''}</div></div>
      <div class="tc-turns">${visible.map(c => trTurnHTML(v, c, s.cards[s.cards.findIndex(x => x.id === c.id) + 1])).join('')}</div>
      ${unreviewed > visible.length ? `<p class="tc-muted tc-more">${unreviewed - visible.length} weitere Beiträge warten auf Prüfung.</p>` : ''}` :
      s && unreviewed === 0 && complete && !recording ? '<p class="tc-muted tc-empty">Alle rekonstruierten Beiträge übernommen.</p>' :
      !s && !recording ? '<p class="tc-muted tc-empty">Neues Gespräch aufnehmen oder bestehendes Audiopsy-Transkript einlesen.</p>' : ''}
    ${stats ? `<details class="tc-stats"><summary>Rekonstruktionsdetails</summary><p>${esc(s.experiment?.model || 'Ollama')} · ${stats.attempts} Anfragen · ${(stats.wallMs / 1000).toFixed(1)} s · ${stats.failures} Fehler · ${stats.inputTokens}/${stats.outputTokens} Tokens (Ein/Aus, ${stats.tokenReports} gemessen)</p></details>` : ''}
  `;
  if (host._trHTML === html) return wasHidden;
  // Preserve focus, selection, and expanded source/metrics while new words arrive.
  const active = document.activeElement;
  const focusKey = active?.dataset.trText ? ['trText', active.dataset.trText] :
    active?.dataset.trSplit ? ['trSplit', active.dataset.trSplit] : null;
  const selection = focusKey ? [active.selectionStart, active.selectionEnd] : [];
  const expanded = [...host.querySelectorAll('details[open]')].map(e => e.closest('[data-tr-id]')?.dataset.trId || 'stats');
  host.innerHTML = html;
  host._trHTML = html;
  for (const e of host.querySelectorAll('details')) if (expanded.includes(e.closest('[data-tr-id]')?.dataset.trId || 'stats')) e.open = true;
  if (focusKey) {
    const replacement = [...host.querySelectorAll('textarea,select')].find(e => e.dataset[focusKey[0]] === focusKey[1]);
    if (replacement) {
      replacement.focus({ preventScroll: true });
      if (typeof replacement.setSelectionRange === 'function') replacement.setSelectionRange(...selection);
    }
  }
  return true;
}

function paintTranscription() {
  if (renderTranscriptionCard() && !rendering) {
    renderRail();
    drawMini();
  }
}

async function trMutate(v, payload, clear = []) {
  if (v.mutating || tr !== v || cur !== v.board) return false;
  v.mutating = true;
  const host = $('#transcription-card');
  if (host) host.inert = true;
  v.notice = '';
  try {
    const { state } = await api('POST', trPath(v), { revision: v.state?.revision, ...payload });
    for (const id of clear) v.drafts.delete(id);
    v.split = null;
    applyTranscriptionState(v, state);
    return true;
  } catch (e) {
    v.notice = e === 'stale_review' ? 'Der Beitrag wurde zwischenzeitlich geändert. Bitte erneut prüfen.' : 'Aktion fehlgeschlagen: ' + e;
    await refreshTranscription(v);
    return false;
  } finally {
    v.mutating = false;
    if (host) host.inert = false;
    if (tr === v) { paintTranscription(); scheduleTranscription(v); }
  }
}

function resetSplit(v, c, cut) {
  const offset = cut - c.wordStart;
  v.split = { id: c.id, expected: trExpected(c), cut,
    leftText: c.sourceWords.slice(0, offset).join(' '), rightText: c.sourceWords.slice(offset).join(' ') };
}

document.addEventListener('input', e => {
  if (!tr || !e.target.closest('#transcription-card')) return;
  const id = e.target.dataset.trText;
  if (id && tr.drafts.has(id)) tr.drafts.get(id).text = e.target.value;
  const key = e.target.dataset.trSplit;
  if (tr.split && ['leftText', 'rightText'].includes(key)) tr.split[key] = e.target.value;
});
document.addEventListener('change', e => {
  if (!tr || e.target.dataset.trSplit !== 'cut' || !tr.split) return;
  const c = tr.state.cards.find(c => c.id === tr.split.id);
  if (c) { resetSplit(tr, c, Number(e.target.value)); paintTranscription(); }
});
document.addEventListener('click', async e => {
  const target = e.target.closest('[data-tr-action]');
  const v = tr;
  if (!target || !v || cur !== v.board || v.mutating || target.disabled) return;
  const action = target.dataset.trAction, id = target.closest('[data-tr-id]')?.dataset.trId;
  const c = v.state?.cards.find(c => c.id === id && !c.promoted);
  if (action === 'close') {
    v.open = false; v.dismissed = true; paintTranscription();
    return;
  }
  if (action === 'import') return pickFiles(false, async ([f]) => {
    if (!f || tr !== v || cur !== v.board) return;
    v.paused = false;
    await trMutate(v, { action: 'import', data: f.data });
  });
  if (action === 'record') return startLiveRecording(v.board);
  if (action === 'stop') return v.capture?.stop?.();
  if (action === 'pause') { v.paused = true; paintTranscription(); return; }
  if (action === 'resume') { v.paused = false; await processTranscription(v); return; }
  if (action === 'raw') { v.paused = true; await trMutate(v, { action: 'raw' }); return; }
  if (action === 'review-many') {
    const cards = trVisible(v).filter(c => {
      const d = trDraft(v, c);
      return trMatches(d.expected, c) && d.speaker && d.text.trim() && v.split?.id !== c.id;
    }).map(c => trData(c, v));
    if (cards.length) await trMutate(v, { action, cards }, cards.map(c => c.id));
    return;
  }
  if (!c) return;
  if (action === 'reset') { v.drafts.delete(id); v.split = null; paintTranscription(); return; }
  const d = trEdit(v, c);
  if (!trMatches(d.expected, c)) return;
  if (action === 'speaker') {
    d.speaker = target.dataset.speaker;
    d.editing = true;
    paintTranscription();
  } else if (action === 'edit') {
    d.editing = target.matches('.tc-text') || !d.editing;
    paintTranscription();
    if (d.editing) $('#transcription-card').querySelector(`[data-tr-text="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  } else if (action === 'save-edit' || action === 'review') {
    if (!d.text.trim() || (action === 'review' && !d.speaker)) return toast('Text und Sprecher prüfen.', 3000, true);
    await trMutate(v, { action: action === 'review' ? 'review' : 'edit', ...trData(c, v) }, [id]);
  } else if (action === 'split') {
    if (!trMatches(d.expected, { ...c, text: d.text, speaker: d.speaker })) return toast('Bitte zuerst die Korrektur speichern.');
    resetSplit(v, c, c.wordStart + Math.floor(c.sourceWords.length / 2));
    paintTranscription();
  } else if (action === 'split-cancel') { v.split = null; paintTranscription(); }
  else if (action === 'split-save' && v.split?.id === id) {
    await trMutate(v, { action: 'split', ...v.split }, [id]);
  } else if (action === 'merge') {
    const next = v.state.cards[v.state.cards.findIndex(x => x.id === id) + 1];
    if (!next || next.promoted || v.drafts.has(next.id) ||
        d.text !== c.text || d.speaker !== c.speaker) return toast('Bitte zuerst offene Korrekturen speichern.');
    await trMutate(v, { action: 'merge', id, expected: trExpected(c), nextExpected: trExpected(next) }, [id, next.id]);
  }
});
/* Recorder transport uses the board card for status and controls. */
async function startLiveRecording(board) {
  if (tr.capture || tr.state) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioContext)
    return toast('Mikrofon benötigt HTTPS oder localhost.', 6000, true);
  if (!confirm('Lokale Audioaufnahme starten? Beide Gesprächsteilnehmer müssen einverstanden sein.')) return;
  const viewState = tr;
  const capture = { status: 'Mikrofon wird vorbereitet …', partial: '', stopping: false };
  viewState.capture = capture;
  viewState.open = true;
  viewState.notice = '';
  paintTranscription();
  let context, media, node, source, socket, wake, timer, stopped = false, cleaned = false;
  const update = () => { if (tr === viewState) paintTranscription(); };
  async function releaseAudio() {
    media?.getTracks().forEach(track => track.stop());
    source?.disconnect();
    node?.disconnect();
    if (context && context.state !== 'closed') await context.close().catch(() => {});
    await wake?.release().catch(() => {});
  }
  async function cleanup(message) {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(timer);
    await releaseAudio();
    socket?.close();
    viewState.capture = null;
    viewState.notice = message;
    viewState.paused = true;
    update();
    if (tr === viewState) void refreshTranscription(viewState);
    window.removeEventListener('pagehide', onLeave);
  }
  function onLeave() { media?.getTracks().forEach(track => track.stop()); socket?.close(); }
  window.addEventListener('pagehide', onLeave);
  function fail(message) { void cleanup(message); }
  function sendEnd() {
    clearTimeout(timer);
    void releaseAudio();
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'end' }));
      timer = setTimeout(() => fail('Abschluss nicht bestätigt. Bitte Transkription prüfen.'), 240000);
    } else fail('Verbindung unterbrochen.');
  }
  capture.stop = () => {
    if (stopped || cleaned) return;
    stopped = true;
    capture.stopping = true;
    capture.status = 'Aufnahme wird abgeschlossen …';
    update();
    if (!node) { fail('Aufnahme abgebrochen.'); return; }
    node.port.postMessage('stop');
    timer = setTimeout(() => fail('Audioabschluss nicht bestätigt.'), 3000);
  };
  try {
    context = new AudioContext();
    await context.resume();
    media = await navigator.mediaDevices.getUserMedia({ audio: {
      channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false
    } });
    if (cleaned) { await releaseAudio(); return; }
    await context.audioWorklet.addModule('/pcm-worklet.js');
    if (cleaned) return;
    const url = new URL('/ws/recording', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('b', board);
    socket = new WebSocket(url);
    timer = setTimeout(() => fail('Keine Aufnahmeverbindung.'), 45000);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'start', sampleRate: context.sampleRate }));
    socket.onerror = () => fail('Aufnahmeverbindung fehlgeschlagen.');
    socket.onclose = () => fail('Aufnahmeverbindung beendet. Bitte Transkription prüfen.');
    socket.onmessage = ({ data }) => {
      if (cleaned) return;
      const event = JSON.parse(data);
      if (event.type === 'ready') {
        clearTimeout(timer);
        source = context.createMediaStreamSource(media);
        node = new AudioWorkletNode(context, 'twine-pcm');
        node.port.onmessage = ({ data }) => {
          if (cleaned) return;
          if (data === 'stopped') { sendEnd(); return; }
          if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 1048576)
            return fail('Audioverbindung überlastet.');
          socket.send(data);
        };
        node.onprocessorerror = () => fail('Audioverarbeitung fehlgeschlagen.');
        source.connect(node);
        node.connect(context.destination);
        capture.status = 'Aufnahme läuft';
        update();
        if (tr === viewState) void refreshTranscription(viewState);
        context.onstatechange = () => {
          if (!stopped && !cleaned && context.state !== 'running')
            fail('Mikrofonaufnahme unterbrochen.');
        };
        for (const track of media.getTracks()) track.onended = () => {
          if (!stopped && !cleaned) fail('Mikrofon nicht mehr verfügbar.');
        };
        navigator.wakeLock?.request('screen').then(lock => {
          if (cleaned || stopped) void lock.release(); else wake = lock;
        }).catch(() => {});
      } else if (event.type === 'partial') {
        capture.partial = event.text; update();
      } else if (event.type === 'final' || event.type === 'buffer') {
        capture.partial = ''; update();
        if (tr === viewState) void refreshTranscription(viewState);
      } else if (event.type === 'end') {
        void cleanup(event.error ? 'Aufnahme beendet: ' + event.error : 'Aufnahme gespeichert.');
      } else if (event.type === 'error') fail(event.error || 'Aufnahmefehler.');
    };
  } catch (error) { fail('Mikrofon konnte nicht gestartet werden: ' + error.message); }
}
