/* Raw transcription inside the Now Card. Twine forwards microphone audio as a
   live stream and submits a file as one Audiopsy request. */
let tr = null;
let trPoll = null;
const trPath = v => 'boards/' + encodeURIComponent(v.board) + '/transcription';

function syncTranscriptionCard() {
  if (!cur || !me) return;
  if (tr?.board !== cur) {
    tr?.capture?.stop();
    tr?.sampling?.cancel();
    if (trPoll) clearInterval(trPoll);
    const v = tr = { board: cur, state: null, capture: null, loaded: false, fetching: false,
      notice: '', last: null, splitStart: null, splitCut: null, queue: [],
      voices: null, voiceSetup: false, sampling: null };
    void refreshTranscription(v);
    trPoll = setInterval(() => {
      if (tr === v && cur === v.board) void refreshTranscription(v);
    }, 2500);
  }
  renderTranscriptionCard();
}

async function refreshTranscription(v) {
  if (!v || v.fetching || tr !== v || cur !== v.board) return;
  v.fetching = true;
  try {
    const { state, voices } = await api('GET', trPath(v));
    if (tr !== v || cur !== v.board) return;
    if (!v.sampling) v.voices = voices;
    if (!v.state || !state || state.id !== v.state.id || state.revision >= v.state.revision) v.state = state;
    v.loaded = true;
    if (state && v.capture)
      v.capture.pending = v.capture.pending.filter(word => word[0] >= v.state.total);
    if (state && v.last && state.total >= v.last.total) v.last = null;
    paintTranscription();
    if (!v.capture && !state?.recording && v.queue.length) void startRawTranscription(v.queue.shift());
  } catch (e) {
    if (tr === v && !v.loaded) toast('Transkription konnte nicht geladen werden.', 3000, true);
  } finally { v.fetching = false; }
}

const transcriptAction = (action, symbol, label) =>
  `<button class="mini" type="button" data-tr-action="${action}" aria-label="${label}" title="${label}">${ic(symbol)}</button>`;

function transcriptCardHeader(title, actions = '', speaker = '', editable = false, symbol = ic('transcript')) {
  const name = pname(speaker);
  const tag = editable ? 'button' : 'span';
  const attribution = speaker ? `<${tag} class="tc-speaker" ${editable
    ? 'type="button" data-tr-action="speaker" title="Andere Person zuordnen"' : 'title="Vorläufige Sprecherzuordnung"'}>
    <i aria-hidden="true" style="--speaker-color:${esc(pc(speaker))}"></i>
    ${esc(name === '?' ? 'Person ' + speaker.toUpperCase() : name)}</${tag}>` : '';
  return conversationCardHeader({
    badge: `<span class="ab tc-badge" aria-hidden="true">${symbol}</span>`,
    title: `<span class="ttl">${title}</span>${attribution}`, controls: actions, className: 'tc-card-header'
  });
}

function transcriptTime(seconds) {
  const tenths = Math.round(seconds * 10);
  return mmss(tenths / 10) + (tenths % 10 ? ',' + tenths % 10 : '');
}

function installTranscriptSplit(editor, statement) {
  const v = tr, marker = editor.querySelector('button');
  const before = marker.previousElementSibling, after = marker.nextElementSibling;
  const offsets = statement.offsets;
  function move(index) {
    const cut = Math.max(1, Math.min(offsets.length - 1, index));
    const offset = offsets[cut];
    v.splitCut = statement.start + cut;
    before.textContent = statement.text.slice(0, offset);
    after.textContent = statement.text.slice(offset);
    marker.setAttribute('aria-label', `Trennstelle nach Wort ${cut}. Mit den Pfeiltasten verschieben.`);
  }
  function position(e) {
    const { clientX: x, clientY: y } = e;
    const caret = document.caretPositionFromPoint?.(x, y);
    const range = caret ? null : document.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? range?.startContainer;
    if (!node || !editor.contains(node)) return;
    const prefix = document.createRange();
    prefix.selectNodeContents(editor);
    prefix.setEnd(node, caret ? caret.offset : range.startOffset);
    const target = prefix.toString().length;
    let closest = 1;
    for (let i = 2; i < offsets.length; i++)
      if (Math.abs(offsets[i] - target) < Math.abs(offsets[closest] - target)) closest = i;
    move(closest);
  }
  editor.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (marker.contains(e.target)) editor.setPointerCapture(e.pointerId);
    else position(e);
    marker.focus({ preventScroll: true });
  });
  editor.addEventListener('pointermove', e => {
    if (editor.hasPointerCapture(e.pointerId)) position(e);
  });
  editor.addEventListener('click', e => e.stopPropagation());
  marker.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const index = v.splitCut - statement.start;
    move(e.key === 'Home' ? 1 : e.key === 'End' ? offsets.length - 1 : index + (e.key === 'ArrowLeft' ? -1 : 1));
  });
  move(v.splitCut === null ? Math.floor(offsets.length / 2) : v.splitCut - statement.start);
}

function renderTranscriptionCard() {
  const host = $('#transcription-card'), now = $('#now-card');
  if (!host || !now || !tr || tr.board !== cur) return false;
  const c = tr.capture, s = tr.last && (!tr.state || tr.last.total >= tr.state.total) ? tr.last : tr.state;
  const changed = host.hidden;
  host.hidden = false;
  now.classList.add('transcribing');
  if (!host.firstElementChild) {
    host.innerHTML = `<header class="ih r-abschnitt tc-header">
    <div class="tz tc-heading"><span class="tc-source-icon"></span><b class="ttl tc-title"></b><span class="tc-filename"></span></div>
    <div class="bd tc-controls"><span class="tc-state"></span><button class="mini tc-voices-open" data-tr-action="voices" aria-label="Stimmproben" title="Stimmproben: wer ist wer?" hidden>${ic('bez')}</button><button class="mini tc-swap" data-tr-action="swap" title="Beide Personen in allen offenen Vorschlägen tauschen" hidden>${ic('swap')} Sprecher tauschen</button><button class="mini tc-accept-all" data-tr-action="accept-all" hidden>${ic('check')} Alle annehmen</button></div>
    </header>
    <div class="tc-notice" role="status" hidden></div>
    <section class="tc-voices" aria-label="Wer ist wer?" hidden></section>
    <section class="tc-proposals" aria-label="Kartenvorschläge" hidden>
      <h3>Kartenvorschläge</h3><div class="tc-statements"></div>
    </section>
    <article class="tc-content tc-raw" tabindex="0" aria-label="Eingabe">
      ${transcriptCardHeader('Eingabe')}
      <div class="tc-progress" role="status" hidden><span class="tc-spinner">${ic('spinner')}</span><span class="tc-progress-text"></span></div>
      <div class="tx tc-text"><span class="tc-final"></span><span class="tc-partial"></span></div>
      <div class="tc-input-controls"><button class="mini tc-recorder-open" data-tr-action="recorder" aria-label="Aufnahmeansicht" title="Aufnahmeansicht" hidden>${ic('i_wichtig')}</button><button class="mini tc-stop" data-tr-action="stop" aria-label="Transkription beenden" title="Transkription beenden">${ic('stopq')}</button></div>
      <div class="tc-queue" role="status" hidden></div>
    </article>`;
    const controls = host.querySelector('.tc-input-controls');
    controls.prepend(...now.querySelectorAll(':scope > .spkb, :scope > #comp, :scope > .micb'));
    const stopButton = controls.querySelector('.tc-stop');
    stopButton.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      // The input section may move as the typed card arrives through board sync.
      event.preventDefault();
      stopButton.setPointerCapture(event.pointerId);
    });
  }
  const voicesChanged = renderVoiceSetup(host.querySelector('.tc-voices'));
  const source = c?.source || s?.source;
  const isLive = source === 'microphone';
  const recording = !!c || !!s?.recording || !!tr.state?.recording;
  const statements = host.querySelector('.tc-statements');
  const proposalState = tr.state;
  const drafts = proposalState?.statements || [];
  if (tr.splitStart !== null && !drafts.some(d => d.start === tr.splitStart && d.end > d.start + 1)) {
    tr.splitStart = null;
    tr.splitCut = null;
  }
  const pending = (c?.pending || tr.last?.pending || []).filter(w => w[0] >= (proposalState?.total ?? 0));
  const savedText = proposalState?.unassignedText ?? proposalState?.transcript ?? '';
  const text = [savedText, ...pending.map(w => w[1].trim())].join(' ').trim().replace(/\s+([,.;:!?…])/g, '$1');
  const partial = c?.partial || '';
  const speaker = spk && spk !== me ? spk : me;
  const speakerButton = host.querySelector('.spkb');
  if (speakerButton && speaker) {
    speakerButton.style.setProperty('--pc', pc(speaker));
    speakerButton.setAttribute('aria-label', 'Sprecher:in wechseln, jetzt ' + pname(speaker));
    speakerButton.dataset.tip = speaker === me ? 'Ich spreche' : 'Für ' + pname(speaker) + ' mitschreiben';
  }
  const mic = host.querySelector('[data-act="mic"]');
  if (mic) {
    const label = recording ? 'Mikrofonaufnahme vormerken' : 'Live-Transkription starten';
    mic.setAttribute('aria-label', label);
    mic.dataset.tip = label;
  }
  const icon = host.querySelector('.tc-source-icon');
  if (icon.dataset.source !== (source || '')) {
    icon.dataset.source = source || '';
    icon.innerHTML = source ? ic(isLive ? 'mic' : 'audiofile') : ic('transcript');
  }
  host.querySelector('.tc-title').textContent = 'Input';
  host.querySelector('.tc-filename').textContent = c?.fileName || s?.fileName || '';
  const status = host.querySelector('.tc-state');
  status.textContent = !recording && s?.source ? s.error ? 'Unterbrochen' : 'Abgeschlossen' : '';
  const progress = host.querySelector('.tc-progress');
  // Another device sees only that a recording runs, not how far the upload is.
  const working = c ? !!c.working : recording && !isLive;
  const progressText = !recording ? '' : c?.status || (isLive ? 'Aufnahme läuft' : 'Wird transkribiert');
  const progressLabel = progress.querySelector('.tc-progress-text');
  const statusChanged = progress.hidden === recording || progressLabel.textContent !== progressText;
  progress.hidden = !recording;
  progress.classList.toggle('working', working);
  progress.classList.toggle('live', recording && isLive && !working);
  progressLabel.textContent = progressText;
  const stop = host.querySelector('.tc-stop');
  stop.hidden = !c;
  host.querySelector('.tc-recorder-open').hidden = !(c?.showBoard && !c.stopping && recorderScreen.matches);
  stop.disabled = !!c?.stopping;
  const acceptAll = host.querySelector('.tc-accept-all');
  acceptAll.hidden = !me || !drafts.length;
  host.querySelector('.tc-voices-open').hidden = !me || recording || !tr.voices || tr.voiceSetup;
  host.querySelector('.tc-swap').hidden = !me || recording || !drafts.length;
  const queue = host.querySelector('.tc-queue');
  queue.hidden = !tr.queue.length;
  queue.textContent = tr.queue.length + (tr.queue.length === 1 ? ' Audioeingabe wartet.' : ' Audioeingaben warten.');
  statements.parentElement.hidden = !drafts.length;
  const key = drafts.length
    ? proposalState.id + ':' + (recording ? drafts.map(d => d.start + '-' + d.end + d.speaker + d.kind + d.flags).join(',') : proposalState.revision) +
      ':' + recording + ':' + me + ':' + tr.splitStart + ':' + ['a', 'b'].map(p => pname(p) + pc(p)).join(',')
    : '';
  let textChanged = statements.dataset.view !== key;
  if (textChanged) {
    statements.dataset.view = key;
    statements.innerHTML = drafts.map(({ start, end, text, startTime, duration, speaker, kind, title, flags }, i) => {
      const splitting = start === tr.splitStart;
      const actions = !me ? '' : splitting
        ? transcriptAction('apply-split', 'check', 'Hier teilen') + transcriptAction('cancel-split', 'x', 'Abbrechen')
        : (!recording && end > start + 1 ? transcriptAction('split', 'split', 'Karte teilen') : '') +
          transcriptAction('accept', 'check', 'Vorschlag annehmen');
      const time = `<span class="tm tc-time">Start ${transcriptTime(startTime)} · Dauer ${transcriptTime(duration)}</span>`;
      const label = esc(ROLES[kind]);
      const kindLabel = !me || splitting ? label
        : `<button type="button" class="tc-kind" data-tr-action="kind" title="${kind ? 'Doch keine Frage' : 'Als Frage kennzeichnen'}" aria-label="Art: ${label}. ${kind ? 'Als Aussage' : 'Als Frage'} kennzeichnen">${label}</button>`;
      const flagLabels = flags.map(k => `<span class="tc-flag" style="color:${FLAGS[k][2]}" title="${esc(FLAGS[k][0])}">${ic(FLAGS[k][1])}</span>`).join('');
      const titleLabel = !title ? '' : `<span class="tc-suggested-title">${esc(title)}${me && !splitting ? transcriptAction('untitle', 'x', 'Titelvorschlag entfernen') : ''}</span>`;
      const merge = me && !recording && !splitting && tr.splitStart === null && drafts[i + 1]?.start === end
        ? `<div class="ins tc-merge" data-tr-start="${start}">
            <button type="button" data-tr-action="merge" aria-label="Vorschläge zusammenführen" title="Vorschläge zusammenführen">${ic('merge')}</button>
          </div>` : '';
      return `<article class="tc-content" tabindex="0" aria-label="Kartenvorschlag" data-tr-start="${start}" style="--pc:${esc(pc(speaker))}">
        ${transcriptCardHeader(kindLabel + flagLabels + titleLabel, time + actions, speaker, !!me && !recording && !splitting, ic(MOVES[kind]?.[1] || 'transcript'))}
        ${splitting ? '<div class="tx tc-split-editor"><span></span><button type="button" class="tc-split-marker" title="Trennstelle ziehen"></button><span></span></div>'
          : `<div class="tx tc-text tc-proposal-text">${esc(text)}</div>`}
        </article>${merge}`;
    }).join('');
    const editor = statements.querySelector('.tc-split-editor');
    if (editor) installTranscriptSplit(editor, drafts.find(item => item.start === tr.splitStart));
  }
  const raw = host.querySelector('.tc-raw');
  const showRaw = (recording && isLive) || !!text || !!partial;
  const rawText = raw.querySelector('.tc-text');
  const rawVisibilityChanged = rawText.hidden === showRaw;
  rawText.hidden = !showRaw;
  const finalEl = raw.querySelector('.tc-final'), partialEl = raw.querySelector('.tc-partial');
  const finalText = text || (!partial && recording ? 'Warte auf transkribierten Text …' : '');
  const partialText = partial ? (text ? ' ' : '') + partial : '';
  if (finalEl.textContent !== finalText || partialEl.textContent !== partialText) {
    const previous = finalEl.textContent;
    if (previous !== finalText) {
      if (previous && !finalEl.classList.contains('tc-placeholder') && finalText.startsWith(previous))
        finalEl.firstChild.appendData(finalText.slice(previous.length));
      else finalEl.textContent = finalText;
    }
    finalEl.classList.toggle('tc-placeholder', !text);
    partialEl.textContent = partialText;
    textChanged = true;
  }
  const notice = host.querySelector('.tc-notice');
  const noticeText = tr.notice || (s?.mode === 'raw' ? s.error || '' : '');
  const noticeChanged = notice.textContent !== noticeText;
  notice.textContent = noticeText;
  notice.hidden = !notice.textContent;
  return changed || voicesChanged || textChanged || statusChanged || noticeChanged || rawVisibilityChanged;
}

// "Who is who": a short sample per person, so cards carry the right name from the first sentence on.
const VOICE_SAMPLE_SECONDS = 6;
const personLabel = p => pname(p) === '?' ? 'Person ' + p.toUpperCase() : pname(p);

function renderVoiceSetup(panel) {
  const { voices, voiceSetup, sampling } = tr;
  const open = !!(voiceSetup && voices && me);
  const known = ['a', 'b'].filter(p => voices?.[p]).length;
  const key = open ? JSON.stringify([voices, voiceSetup, sampling?.person, sampling?.state,
    ...['a', 'b'].map(p => personLabel(p) + pc(p))]) : '';
  if (panel.dataset.view === key) return false;
  panel.dataset.view = key;
  panel.hidden = !open;
  if (!open) { panel.innerHTML = ''; return true; }
  const button = (action, label, extra = '') =>
    `<button class="mini" type="button" data-tr-action="${action}" ${extra}>${label}</button>`;
  const status = p => sampling?.person === p
    ? sampling.state === 'recording' ? 'Bitte sprechen …' : sampling.state === 'checking' ? 'Wird geprüft …' : 'Mikrofon startet …'
    : voices[p] ? 'Stimme bekannt' : 'Stimme fehlt';
  panel.innerHTML = `<h3>Wer ist wer?</h3>
    <p>Jede Person spricht einmal etwa ${VOICE_SAMPLE_SECONDS} Sekunden allein, so wie später im Gespräch. Gespeichert wird nur ein Stimmprofil bei diesem Board, nicht die Aufnahme.</p>
    ${['a', 'b'].map(p => `<div class="tc-voice${sampling?.person === p && sampling.state === 'recording' ? ' recording' : ''}" style="--pc:${esc(pc(p))}">
      <i aria-hidden="true"></i><b>${esc(personLabel(p))}</b><span role="status">${status(p)}</span>
      ${button('voice-sample', ic('mic') + (voices[p] ? ' Neu aufnehmen' : ' Aufnehmen'), `data-person="${p}" aria-label="Stimmprobe von ${esc(personLabel(p))} aufnehmen"${sampling ? ' disabled' : ''}`)}
    </div>`).join('')}
    <div class="tc-voice-actions">
      ${voiceSetup === 'start' ? button('voices-start', known === 2 ? 'Aufnahme starten' : 'Ohne ' + (known ? 'zweite ' : '') + 'Stimmprobe starten', sampling ? 'disabled' : '') : ''}
      ${known ? button('voices-delete', 'Stimmprofile löschen', sampling ? 'disabled' : '') : ''}
      ${button('voices-close', voiceSetup === 'start' ? 'Abbrechen' : 'Schließen')}
    </div>`;
  return true;
}

async function recordVoiceSample(v, person) {
  if (v.sampling || v.capture) return;
  if (!window.AudioContext || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return toast('Mikrofon benötigt HTTPS oder localhost.', 6000, true);
  let context, media, cancelled = false, finish;
  const chunks = [];
  const sampling = v.sampling = { person, state: 'starting', cancel() { cancelled = true; finish?.(); } };
  const show = state => { sampling.state = state; if (tr === v) paintTranscription(); };
  const release = async () => {
    media?.getTracks().forEach(track => track.stop());
    if (context && context.state !== 'closed') await context.close().catch(() => {});
  };
  show('starting');
  try {
    context = new AudioContext({ sampleRate: FILE_SAMPLE_RATE });
    await context.resume();
    media = await navigator.mediaDevices.getUserMedia({ audio: MIC_AUDIO });
    await context.audioWorklet.addModule('/pcm-worklet.js');
    if (cancelled) return;
    const node = new AudioWorkletNode(context, 'twine-pcm');
    node.port.onmessage = ({ data }) => { if (data !== 'stopped') chunks.push(data); };
    context.createMediaStreamSource(media).connect(node);
    node.connect(context.destination);
    show('recording');
    await new Promise(resolve => {
      finish = resolve;
      setTimeout(resolve, VOICE_SAMPLE_SECONDS * 1000);
    });
    const sampleRate = context.sampleRate;
    await release();
    if (cancelled) return;
    show('checking');
    const audio = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(new Blob(chunks));
    });
    const result = await api('POST', 'boards/' + encodeURIComponent(v.board) + '/voices', { person, sampleRate, audio });
    if (cancelled) return;
    v.voices = result.voices;
    if (result.same) toast('Das klingt nach derselben Person. Bitte die andere Stimme neu aufnehmen.', 6000, true);
  } catch (error) {
    if (!cancelled) toast(error === 'no_speech' ? 'Zu wenig Sprache erkannt. Bitte noch einmal.'
      : error === 'voice_unavailable' ? 'Die Stimmerkennung ist gerade nicht erreichbar.'
      : 'Stimmprobe fehlgeschlagen: ' + (error.message || error), 5000, true);
  } finally {
    await release();
    v.sampling = null;
    if (tr === v) paintTranscription();
  }
}

async function voiceAction(button) {
  const v = tr, action = button.dataset.trAction;
  if (!v || !me) return;
  if (action === 'voice-sample') return recordVoiceSample(v, button.dataset.person);
  if (action === 'voices-delete') {
    try { v.voices = (await api('DELETE', 'boards/' + encodeURIComponent(v.board) + '/voices')).voices; }
    catch { toast('Stimmprofile konnten nicht gelöscht werden.', 3000, true); }
  } else {
    if (action === 'voices-close') v.sampling?.cancel();
    v.voiceSetup = action === 'voices' ? 'manage' : false;
    if (action === 'voices-start') void startRawTranscription();
  }
  if (tr === v) paintTranscription();
}

function paintTranscription() {
  if (renderTranscriptionCard() && !rendering) {
    renderRail();
    drawMini();
  }
  renderRecorder();
}

function selectAudioFile() {
  syncTranscriptionCard();
  if (!tr || !me) return;
  const input = Object.assign(document.createElement('input'), {
    type: 'file', accept: 'audio/*,.wav,.mp3,.m4a,.mp4,.ogg,.opus,.flac,.aac,.webm'
  });
  input.onchange = () => { if (input.files?.[0]) queueRawInput(input.files[0]); };
  input.click();
}

for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) document.addEventListener(type, e => {
  const now = e.target.closest('#now-card');
  if (!now || !e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  if (type === 'dragleave' && now.contains(e.relatedTarget)) return;
  if (type === 'drop' || type === 'dragleave') now.classList.remove('audio-drop');
  if (!me || !tr) {
    if (type === 'dragover') e.dataTransfer.dropEffect = 'none';
    return;
  }
  if (type === 'dragenter' || type === 'dragover') {
    e.dataTransfer.dropEffect = 'copy';
    now.classList.add('audio-drop');
  } else if (type === 'drop') {
    if (e.dataTransfer.files.length !== 1) return toast('Bitte eine Audiodatei auswählen.', 3000, true);
    queueRawInput(e.dataTransfer.files[0]);
  }
});
document.addEventListener('click', e => {
  const button = e.target.closest('[data-tr-action]');
  if (!button) return;
  if (button.dataset.trAction === 'stop') tr?.capture?.stop();
  else if (button.dataset.trAction.startsWith('voice')) void voiceAction(button);
  else if (button.dataset.trAction === 'mark') markRecording(button);
  else if (button.dataset.trAction.startsWith('recorder')) {
    if (tr?.capture) tr.capture.showBoard = button.dataset.trAction === 'recorder-board';
    paintTranscription();
  }
  else void editTranscriptionDraft(button);
});

async function editTranscriptionDraft(button) {
  const v = tr, state = v?.state;
  if (!state?.statements || v.editing) return;
  const action = button.dataset.trAction;
  const card = button.closest('[data-tr-start]');
  const start = Number(card?.dataset.trStart);
  const statement = state.statements.find(item => item.start === start);
  if (!statement && !['accept-all', 'swap'].includes(action)) return;
  if (action === 'split' || action === 'cancel-split') {
    v.splitStart = action === 'split' ? start : null;
    v.splitCut = null;
    paintTranscription();
    const target = $('#transcription-card [data-tr-start="' + start + '"]');
    target.querySelector(action === 'split' ? '.tc-split-marker' : '[data-tr-action="split"]')?.focus();
    return;
  }
  const accepting = action === 'accept' || action === 'accept-all';
  const request = accepting
    ? { action: 'accept-raw', ranges: (action === 'accept-all' ? state.statements : [statement])
      .map(({ start, end, speaker, kind, title }) => ({ start, end, speaker, kind, title })) }
    : action === 'untitle' ? { action: 'untitle-raw', start }
    : action === 'kind' ? { action: 'kind-raw', start, kind: statement.kind ? '' : 'frage' }
    : action === 'speaker' || action === 'swap'
    ? { action: action + '-raw', start: statement?.start, revision: state.revision }
    : { action: action === 'merge' ? 'merge-raw' : 'split-raw',
      cut: action === 'apply-split' ? v.splitCut : statement.end, revision: state.revision };
  v.editing = true;
  button.disabled = true;
  try {
    const result = await api('POST', trPath(v), request);
    if (tr !== v) return;
    if (!v.state || result.state.revision >= v.state.revision) v.state = result.state;
    v.splitStart = null;
    v.splitCut = null;
    paintTranscription();
    $('#transcription-card [data-tr-start="' + start + '"]')?.focus();
  } catch {
    if (tr === v) {
      toast('Änderung konnte nicht gespeichert werden. Bitte erneut versuchen.', 3000, true);
      void refreshTranscription(v);
    }
  } finally {
    v.editing = false;
    button.disabled = false;
  }
}

const MIC_AUDIO = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
const FILE_SAMPLE_RATE = 16000, AUDIO_QUOTA = 512 * 1024 * 1024;
function queueRawInput(file = null) {
  syncTranscriptionCard();
  if (!tr || !me) return;
  if (!tr.loaded) return toast('Bitte warten, bis das Board geladen ist.', 2000, true);
  if (file && (!file.size || file.size > AUDIO_QUOTA)) return toast('Audiodatei ist leer oder zu groß.', 4000, true);
  if (tr.capture || tr.state?.recording || tr.queue.length) {
    tr.queue.push(file);
    paintTranscription();
  } else if (!file && tr.voices && !(tr.voices.a && tr.voices.b)) {
    tr.voiceSetup = 'start';
    paintTranscription();
  } else void startRawTranscription(file);
}

const trWait = ms => new Promise(resolve => setTimeout(resolve, ms));
function filePcmChunk(decoded, start, end) {
  const chunk = new ArrayBuffer((end - start) * 2), view = new DataView(chunk);
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
  for (let i = start; i < end; i++) {
    let sample = 0;
    for (const channel of channels) sample += channel[i];
    sample = Math.max(-1, Math.min(1, sample / channels.length));
    view.setInt16((i - start) * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return chunk;
}

async function startRawTranscription(file = null) {
  syncTranscriptionCard();
  if (!tr || tr.capture || tr.sampling || tr.state?.recording || !me) return;
  if (!tr.loaded) return toast('Bitte warten, bis das Board geladen ist.', 2000, true);
  if (!window.AudioContext) return toast('Audio wird von diesem Browser nicht unterstützt.', 4000, true);
  if (!file && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia))
    return toast('Mikrofon benötigt HTTPS oder localhost.', 6000, true);
  if (file && (!file.size || file.size > AUDIO_QUOTA)) return toast('Audiodatei ist leer oder zu groß.', 4000, true);
  if (!file && !confirm('Lokale Audioaufnahme starten? Beide Gesprächsteilnehmer müssen einverstanden sein.')) return;
  const v = tr;
  const capture = { source: file ? 'file' : 'microphone', fileName: file?.name,
    status: file ? 'Audiodatei wird vorbereitet …' : 'Mikrofon wird vorbereitet …',
    partial: '', pending: [], count: v.state?.total ?? 0, stopping: false };
  v.capture = capture;
  v.voiceSetup = false;
  v.notice = '';
  paintTranscription();
  let context, decoded, media, node, source, socket, wake, timer, stopped = false, cleaned = false, ready = false, endSent = false;
  const update = () => { if (tr === v) paintTranscription(); };
  async function releaseAudio() {
    media?.getTracks().forEach(track => track.stop());
    try { source?.disconnect(); } catch (e) {}
    try { node?.disconnect(); } catch (e) {}
    if (context && context.state !== 'closed') await context.close().catch(() => {});
    await wake?.release().catch(() => {});
    wake = null;
  }
  async function cleanup(message = '', failed = false) {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', keepScreenOn);
    window.removeEventListener('beforeunload', onLeaving);
    await releaseAudio();
    socket?.close();
    if (ready) v.last = { mode: 'raw', source: capture.source, fileName: capture.fileName,
      pending: capture.pending, total: capture.count, error: failed ? message : null };
    v.capture = null;
    v.notice = message;
    if (failed && !ready && !v.state) toast(message, 6000, true);
    update();
    if (tr === v) void refreshTranscription(v);
    window.removeEventListener('pagehide', onLeave);
  }
  function onLeave() {
    stopped = true;
    media?.getTracks().forEach(track => track.stop());
    socket?.close();
  }
  window.addEventListener('pagehide', onLeave);
  function fail(message) { void cleanup(message, true); }
  function sendEnd() {
    if (cleaned || endSent) return;
    endSent = true;
    stopped = true;
    capture.stopping = true;
    capture.status = 'Transkription und Sprechererkennung laufen';
    capture.working = true;
    update();
    clearTimeout(timer);
    void releaseAudio();
    if (ready && socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'end' }));
      // Both steps grow with the recording; the server itself gives up earlier.
      const seconds = file ? decoded.duration * 2 : (Date.now() - capture.startedAt) / 1000;
      timer = setTimeout(() => fail('Abschluss nicht bestätigt. Bitte Transkription prüfen.'), 300000 + seconds * 1000);
    } else fail('Verbindung unterbrochen.');
  }
  capture.mark = kind => {
    if (!ready || stopped || cleaned || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify({ type: 'mark', kind }));
    return true;
  };
  // The system drops the lock whenever the page is hidden, e.g. by a call or the power button.
  function keepScreenOn() {
    if (document.visibilityState !== 'visible' || !navigator.wakeLock) return;
    navigator.wakeLock.request('screen').then(lock => {
      if (cleaned || stopped) void lock.release(); else wake = lock;
    }).catch(() => {});
  }
  const onLeaving = e => { if (!stopped && !cleaned) e.preventDefault(); };
  capture.stop = () => {
    if (stopped || cleaned) return;
    stopped = true;
    capture.stopping = true;
    capture.status = 'Transkription wird abgeschlossen …';
    update();
    if (!ready) return void cleanup('Transkription abgebrochen.');
    if (file) return sendEnd();
    if (!node) return sendEnd();
    node.port.postMessage('stop');
    timer = setTimeout(() => fail('Audioabschluss nicht bestätigt.'), 3000);
  };
  async function uploadFile() {
    const step = 64 * 1024;
    for (let offset = 0; offset < decoded.length; offset += step) {
      const deadline = Date.now() + 15000;
      while (socket.bufferedAmount > 128 * 1024 && !stopped && !cleaned) {
        if (Date.now() > deadline) throw new Error('Audioverbindung überlastet.');
        await trWait(25);
      }
      if (stopped || cleaned) return;
      if (socket.readyState !== WebSocket.OPEN) throw new Error('Audioverbindung unterbrochen.');
      socket.send(filePcmChunk(decoded, offset, Math.min(offset + step, decoded.length)));
      capture.status = 'Datei wird übertragen … ' + Math.floor(offset / decoded.length * 100) + ' %';
      update();
    }
    sendEnd();
  }
  try {
    if (file) {
      context = new AudioContext({ sampleRate: v.state?.sampleRate || FILE_SAMPLE_RATE });
      decoded = await context.decodeAudioData(await file.arrayBuffer());
      if (cleaned) return;
      if (!decoded.length || decoded.length * 2 > AUDIO_QUOTA) throw new Error('Dekodierte Audiodatei ist leer oder zu groß.');
      await context.close();
      if (cleaned) return;
    } else {
      context = new AudioContext({ sampleRate: v.state?.sampleRate || FILE_SAMPLE_RATE });
      await context.resume();
      media = await navigator.mediaDevices.getUserMedia({ audio: MIC_AUDIO });
      if (cleaned) { await releaseAudio(); return; }
      await context.audioWorklet.addModule('/pcm-worklet.js');
      if (cleaned) return;
    }
    const url = new URL('/ws/recording', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('b', v.board);
    socket = new WebSocket(url);
    timer = setTimeout(() => fail('Keine Aufnahmeverbindung.'), 45000);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'start', mode: 'raw',
      source: capture.source, fileName: capture.fileName, sampleRate: file ? decoded.sampleRate : context.sampleRate }));
    socket.onerror = () => fail('Aufnahmeverbindung fehlgeschlagen.');
    socket.onclose = ({ code }) => fail(code === 4009 ? 'Es gibt bereits eine Aufnahme oder Transkription.' : 'Aufnahmeverbindung beendet. Bitte Transkription prüfen.');
    socket.onmessage = ({ data }) => {
      if (cleaned) return;
      let event;
      try { event = JSON.parse(data); } catch (e) { return fail('Ungültige Transkriptionsantwort.'); }
      if (event.type === 'ready') {
        if (ready) return fail('Doppelte Aufnahmebestätigung.');
        ready = true;
        capture.startedAt = Date.now();
        capture.count = event.wordOffset ?? capture.count;
        clearTimeout(timer);
        if (file) {
          void uploadFile().catch(error => fail(error.message));
        } else {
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
          context.onstatechange = () => {
            if (!stopped && !cleaned && context.state !== 'running') fail('Mikrofonaufnahme unterbrochen.');
          };
          for (const track of media.getTracks()) track.onended = () => {
            if (!stopped && !cleaned) fail('Mikrofon nicht mehr verfügbar.');
          };
          keepScreenOn();
          document.addEventListener('visibilitychange', keepScreenOn);
          window.addEventListener('beforeunload', onLeaving);
        }
        update();
        if (tr === v) void refreshTranscription(v);
      } else if (event.type === 'partial') {
        capture.partial = event.text; update();
      } else if (event.type === 'final') {
        const words = event.words.filter(w => w[0] >= capture.count);
        capture.pending.push(...words.filter(w => w[0] >= (v.state?.total ?? 0)));
        capture.count += words.length;
        capture.partial = '';
        update();
      } else if (event.type === 'speakers') {
        if (tr === v) void refreshTranscription(v);
      } else if (event.type === 'end') {
        void cleanup(event.error ? 'Transkription beendet: ' + event.error : '', !!event.error);
      } else if (event.type === 'error') fail(event.error || 'Aufnahmefehler.');
    };
  } catch (error) { fail((file ? 'Audiodatei konnte nicht verarbeitet werden: ' : 'Mikrofon konnte nicht gestartet werden: ') + error.message); }
}
