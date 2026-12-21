/* Raw transcription inside the Now Card. Twine forwards microphone audio as a
   live stream and submits a file as one Audiopsy request. */
let tr = null;
let trPoll = null;
const trPath = v => 'boards/' + encodeURIComponent(v.board) + '/transcription';

function syncTranscriptionCard() {
  if (!cur || !me) return;
  if (tr?.board !== cur) {
    // A file that is complete on the server is finished there; the rest is dropped with the queue.
    if (tr?.capture?.cancel) tr.capture.cancel({ keepComplete: true });
    else tr?.capture?.stop();
    tr?.sampling?.cancel();
    if (trPoll) clearInterval(trPoll);
    const v = tr = { board: cur, state: null, capture: null, loaded: false, fetching: false,
      notice: '', last: null,
      list: [], // the recordings of this import, finished ones included, until all of them are done
      queue: [], held: '', // recordings waiting for their turn; held: why the first one waits for a person
      voices: null, voiceSetup: false, sampling: null, durations: {}, timings: {} };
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
    const { state, voices, durations = {}, timings = {} } = await api('GET', trPath(v));
    if (tr !== v || cur !== v.board) return;
    if (!v.sampling) v.voices = voices;
    if (!v.state || !state || state.id !== v.state.id || state.revision >= v.state.revision) v.state = state;
    v.loaded = true;
    if (JSON.stringify(durations) !== JSON.stringify(v.durations) || JSON.stringify(timings) !== JSON.stringify(v.timings)) {
      v.durations = durations;
      v.timings = timings;
      safeRender();
    }
    if (state && v.capture)
      v.capture.pending = v.capture.pending.filter(word => word[0] >= v.state.total);
    if (state && v.last && state.total >= v.last.total) v.last = null;
    paintTranscription();
    const waiting = v.queue.length;
    startNextInput(v);
    if (v.queue.length !== waiting) paintTranscription();
  } catch (e) {
    if (tr === v && !v.loaded) toast('Transkription konnte nicht geladen werden.', 3000, true);
  } finally { v.fetching = false; }
}

function renderTranscriptionCard() {
  const host = $('#transcription-card'), now = $('#now-card');
  if (!host || !now || !tr || tr.board !== cur) return false;
  const c = tr.capture, s = tr.last && (!tr.state || tr.last.total >= tr.state.total) ? tr.last : tr.state;
  const changed = host.hidden;
  host.hidden = false;
  now.classList.add('transcribing');
  if (!host.firstElementChild) {
    host.innerHTML = `<article class="tc-content tc-raw" tabindex="0" aria-label="Eingabe"><header class="ih tc-header">
    <div class="tz tc-heading"><span class="tc-source-icon"></span><b class="ttl tc-title"></b><span class="tc-filename"></span></div>
    <div class="bd tc-controls"><span class="tc-state"></span><button class="mini tc-voices-open" data-tr-action="voices" aria-label="Stimmproben" title="Stimmproben: wer ist wer?" hidden>${ic('bez')}</button></div>
    </header>
    <div class="tc-notice" role="status" hidden></div>
    <section class="tc-voices" aria-label="Wer ist wer?" hidden></section>

      <div class="tc-progress" role="status" hidden><span class="tc-spinner">${ic('spinner')}</span><span class="tc-progress-text"></span></div>
      <div class="tx tc-text"><span class="tc-final"></span><span class="tc-partial"></span></div>
      <div class="tc-input-controls"><button class="mini tc-recorder-open" data-tr-action="recorder" aria-label="Aufnahmeansicht" title="Aufnahmeansicht" hidden>${ic('i_wichtig')}</button><button class="mini tc-cancel" data-tr-action="cancel" aria-label="Transkription abbrechen" title="Transkription abbrechen" hidden>${ic('x')}</button><button class="mini tc-stop" data-tr-action="stop" aria-label="Transkription beenden" title="Transkription beenden">${ic('stopq')}</button></div>
      <div class="tc-queue" role="status" hidden></div>
    </article>`;
    const controls = host.querySelector('.tc-input-controls');
    controls.prepend(...now.querySelectorAll(':scope > #comp, :scope > .micb'));
    const avatar = now.querySelector(':scope > .composer-speaker');
    if (avatar) host.querySelector('.tc-controls').append(avatar);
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
  const pending = (c?.pending || tr.last?.pending || []).filter(w => w[0] >= (tr.state?.total ?? 0));
  const savedText = tr.state?.unassignedText ?? tr.state?.transcript ?? '';
  const text = [savedText, ...pending.map(w => w[1].trim())].join(' ').trim().replace(/\s+([,.;:!?…])/g, '$1');
  const partial = c?.partial || '';
  const speaker = author();
  host.querySelectorAll('.spkb').forEach(button => {
    const p = speaker;
    button.textContent = speakerInitial(p);
    button.style.setProperty('--speaker', pc(p));
    button.style.setProperty('--next-speaker', pc(other(p)));
    button.dataset.nextInitial = speakerInitial(other(p));
    button.setAttribute('aria-label', 'Sprecher wechseln, aktuell ' + pname(p));
    button.dataset.tip = 'Sprecher wechseln';
  });
  const mic = host.querySelector('[data-act="mic"]');
  if (mic) {
    const label = recording && isLive ? 'Live-Aufnahme beenden' : 'Live-Transkription starten';
    mic.classList.toggle('live-mic', recording && isLive);
    mic.disabled = recording && isLive && (!c || !!c.stopping);
    mic.setAttribute('aria-label', label);
    mic.dataset.tip = label;
  }
  // Between two files of an import the controls stay away as well.
  const between = !recording && !tr.held && !tr.voiceSetup && !!tr.queue[0]?.file;
  const fileBusy = (recording && !isLive) || between;
  host.querySelectorAll('.spkb, #comp, .comp-send, [data-act="mic"]').forEach(el => { el.hidden = fileBusy; });
  const fileButton = host.querySelector('[data-act="audiofile"]');
  if (fileButton) fileButton.hidden = recording || between;
  const icon = host.querySelector('.tc-source-icon');
  if (icon.dataset.source !== (source || '')) {
    icon.dataset.source = source || '';
    icon.innerHTML = source ? ic(isLive ? 'mic' : 'audiofile') : ic('transcript');
  }
  host.querySelector('.tc-title').textContent = 'Eingabe';
  host.querySelector('.tc-filename').textContent = tr.list.length > 1 ? '' : c?.fileName || s?.fileName || '';
  const status = host.querySelector('.tc-state');
  status.textContent = recording && isLive ? 'Live' : '';
  const progress = host.querySelector('.tc-progress');
  // Another device sees only that a recording runs, not how far the upload is.
  const working = c ? !!c.working : recording && !isLive;
  const progressText = !recording ? '' : c?.status || (isLive ? 'Aufnahme läuft' : 'Wird transkribiert');
  const progressLabel = progress.querySelector('.tc-progress-text');
  const statusChanged = progress.hidden === fileBusy || progressLabel.textContent !== progressText;
  progress.hidden = !fileBusy;
  host.querySelector('.tc-input-controls').append(progress);
  progress.classList.toggle('working', fileBusy);
  progress.classList.toggle('listed', tr.list.length > 1); // the list shows which file is running
  progress.classList.toggle('live', recording && isLive && !working);
  progressLabel.textContent = progressText;
  const stop = host.querySelector('.tc-stop');
  stop.hidden = true;
  host.querySelector('.tc-recorder-open').hidden = !(c?.showBoard && !c.stopping && recorderScreen.matches);
  stop.disabled = !!c?.stopping;
  host.querySelector('.tc-voices-open').hidden = !me || recording || !tr.voices || tr.voiceSetup;
  const cancel = host.querySelector('.tc-cancel');
  cancel.hidden = !(fileBusy && c) || tr.list.length > 1;
  cancel.disabled = !!c?.cancelled;
  const queueChanged = renderInputQueue(host.querySelector('.tc-queue'));
  let textChanged = false;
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
  return changed || voicesChanged || queueChanged || textChanged || statusChanged || noticeChanged || rawVisibilityChanged;
}

/* All recordings of an import, from the first to the last, each with its state. A failed file holds the queue, so the
   order of the conversation stays. A single recording needs no list: the card itself shows its state. */
function inputState(item) {
  if (tr.capture?.input === item) return 'running';
  if (!tr.queue.includes(item)) return 'done';
  return tr.held && tr.queue[0] === item ? 'failed' : 'waiting';
}
const INPUT_STATES = { running: ['spinner', 'Wird transkribiert'], done: ['check', 'Fertig'], failed: ['broken', 'Angehalten'], waiting: ['', 'Wartet'] };
function renderInputQueue(el) {
  const single = tr.list.length < 2 && !(tr.queue.length && (tr.held || tr.voiceSetup !== 'start'));
  const rows = single ? [] : tr.list;
  const html = (tr.held ? `<div class="tc-held">${ic('broken')}<span>${esc(tr.held)}</span><button class="mini" data-tr-action="queue-retry">Erneut versuchen</button><button class="mini" data-tr-action="queue-skip">Überspringen</button></div>` : '') +
    (rows.length ? `<ol>${rows.map(item => {
      const start = inputStart(item), state = inputState(item), [icon, label] = INPUT_STATES[state];
      const remove = state === 'waiting' ? ['queue-remove', 'Aus der Warteschlange nehmen']
        : state === 'running' && item.file ? ['cancel', 'Transkription abbrechen'] : null;
      return `<li class="${state}"${state === 'running' ? ' aria-current="true"' : ''}><i class="tc-mark" role="img" title="${label}" aria-label="${label}">${icon ? ic(icon) : ''}</i><span class="tc-name">${esc(item.file ? item.file.name : 'Mikrofonaufnahme')}</span>${start != null ? `<span class="dim">${esc(dayLbl(new Date(start)))} ${clockText(start)}</span>` : ''}${remove ? `<button class="mini" data-tr-action="${remove[0]}" data-id="${esc(item.id)}" title="${remove[1]}" aria-label="${remove[1]}">${ic('x')}</button>` : ''}</li>`;
    }).join('')}</ol>` : '');
  if (el.dataset.view === html) return false;
  el.dataset.view = html;
  el.innerHTML = html;
  el.hidden = !html;
  return true;
}
/* A file of an import knows its neighbours: its start is worked out when needed, because decoding may show that a
   file before it is a little longer or shorter than its header said. */
const inputStart = item => item.batch ? planAudioImport(item.batch)[item.batch.indexOf(item)].start : null;
function startNextInput(v) {
  // The connection broke after the whole file had arrived: the server finished it on its own.
  while (!v.capture && !v.state?.recording && v.state?.inputs?.some(input => input.id === v.queue[0]?.id)) {
    v.queue.shift();
    v.held = '';
    finishList(v);
  }
  if (tr !== v || !v.loaded || v.capture || v.sampling || v.voiceSetup || v.held || v.state?.recording || !v.queue.length) return;
  const item = v.queue.shift();
  void startRawTranscription(item);
  if (v.capture?.input !== item) dropInput(v, item); // it could not even begin
  else clearTimeout(v.listTimer);
}
const dropInput = (v, item) => { v.list = v.list.filter(other => other !== item); };
// The last check mark stays for a moment, then the card is free again.
function finishList(v) {
  if (v.queue.length || v.capture) return;
  clearTimeout(v.listTimer);
  v.listTimer = setTimeout(() => {
    if (v.queue.length || v.capture) return;
    v.list = [];
    if (tr === v) paintTranscription();
  }, 4000);
}
function queueAction(action, id) {
  const gone = action === 'queue-remove' ? tr.queue.find(item => item.id === id) : action === 'queue-skip' ? tr.queue[0] : null;
  if (gone) {
    tr.queue = tr.queue.filter(item => item !== gone);
    dropInput(tr, gone);
  }
  if (action !== 'queue-remove' || !tr.queue.length) tr.held = '';
  tr.notice = '';
  startNextInput(tr);
  finishList(tr);
  paintTranscription();
}

// "Who is who": a short sample per person, so cards carry the right name from the first sentence on.
let VOICE_SAMPLE_SECONDS = 6;
const personLabel = p => pname(p) === '?' ? 'Person ' + p.toUpperCase() : pname(p);

function renderVoiceSetup(panel) {
  const { voices, voiceSetup, sampling } = tr;
  const open = !!(voiceSetup && voices && me);
  const known = ['a', 'b'].filter(p => voices?.[p]).length;
  const profile = getProfile();
  const prefill = voiceSetup === 'start' && !tr.state && !known && profile &&
    ['a', 'b'].every(p => personLabel(p) === DEFAULT_PEOPLE[p].n);
  const setupName = p => prefill && p === 'a' ? profile.n : personLabel(p);
  const key = open ? JSON.stringify([voices, voiceSetup, sampling?.person, sampling?.state,
    ...['a', 'b'].map(p => setupName(p) + pc(p))]) : '';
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
      <i aria-hidden="true"></i><input class="tc-person-name" data-person="${p}" aria-label="Name ${p.toUpperCase()}" maxlength="40" value="${esc(setupName(p))}" ${sampling ? 'disabled' : ''}><span role="status">${status(p)}</span>
      ${button('voice-sample', ic('mic') + (voices[p] ? ' Neu aufnehmen' : ' Aufnehmen'), `data-person="${p}" aria-label="Stimmprobe von ${esc(setupName(p))} aufnehmen"${sampling ? ' disabled' : ''}`)}
    </div>`).join('')}
    <div class="tc-voice-actions">
      ${voiceSetup === 'start' ? button('voices-start', tr.queue[0]?.file ? 'Transkription starten' : 'Aufnahme starten', sampling ? 'disabled' : '') : ''}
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
  if (action === 'voice-sample' || action === 'voices-start') {
    const next = { ...people };
    document.querySelectorAll('.tc-person-name').forEach(input => {
      const p = input.dataset.person;
      next[p] = { ...people[p], n: input.value.trim().slice(0, 40) || DEFAULT_PEOPLE[p].n, t: Date.now() };
    });
    if (['a', 'b'].some(p => next[p].n !== people[p].n)) {
      try { await db.doc('meta/people').set(next); }
      catch { toast('Teilnehmende konnten nicht gespeichert werden.', 4000, true); return; }
      if (tr !== v) return;
      Object.assign(people, next);
    }
  }
  if (action === 'voice-sample') return recordVoiceSample(v, button.dataset.person);
  if (action === 'voices-delete') {
    try { v.voices = (await api('DELETE', 'boards/' + encodeURIComponent(v.board) + '/voices')).voices; }
    catch { toast('Stimmprofile konnten nicht gelöscht werden.', 3000, true); }
  } else {
    const starting = v.voiceSetup === 'start';
    if (action === 'voices-close') v.sampling?.cancel();
    v.voiceSetup = action === 'voices' ? 'manage' : false;
    if (action === 'voices-close' && starting) { v.queue = []; v.list = []; }
    startNextInput(v);
  }
  if (tr === v) paintTranscription();
}

function paintTranscription() {
  const settle = rendering ? null : holdInput();
  const changed = renderTranscriptionCard();
  settle?.();
  if (changed && !rendering) {
    renderRail();
    drawMini();
  }
  renderRecorder();
}

function selectAudioFile() {
  syncTranscriptionCard();
  if (tr && me) chooseAudioFiles(openAudioImport);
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
    if (e.dataTransfer.files.length) openAudioImport(e.dataTransfer.files);
  }
});
document.addEventListener('click', e => {
  const button = e.target.closest('[data-tr-action]');
  if (!button) return;
  if (button.dataset.trAction === 'stop') tr?.capture?.stop();
  else if (button.dataset.trAction === 'cancel') tr?.capture?.cancel?.();
  else if (button.dataset.trAction.startsWith('queue')) queueAction(button.dataset.trAction, button.dataset.id);
  else if (button.dataset.trAction.startsWith('voice')) void voiceAction(button);
  else if (button.dataset.trAction === 'mark') markRecording(button);
  else if (button.dataset.trAction.startsWith('recorder')) {
    if (tr?.capture) tr.capture.showBoard = button.dataset.trAction === 'recorder-board';
    paintTranscription();
  }
});

const MIC_AUDIO = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
const FILE_SAMPLE_RATE = 16000, AUDIO_QUOTA = 512 * 1024 * 1024;
const queueRawInput = () => enqueueInputs([{ id: uid(), file: null }]);
const queueAudioFiles = entries => enqueueInputs(entries.map(entry => Object.assign(entry, { batch: entries })));
function enqueueInputs(inputs) {
  syncTranscriptionCard();
  if (!tr || !me) return;
  if (!tr.loaded) return toast('Bitte warten, bis das Board geladen ist.', 2000, true);
  const idle = !tr.capture && !tr.state?.recording && !tr.queue.length;
  if (idle) tr.list = [];
  tr.queue.push(...inputs);
  tr.list = [...tr.list, ...inputs];
  // The first recording of a board asks who is who. Nothing starts before that is settled.
  if (idle && !tr.state && tr.voices && (!(tr.voices.a && tr.voices.b) || ['a', 'b'].some(p => personLabel(p) === DEFAULT_PEOPLE[p].n)))
    tr.voiceSetup = 'start';
  startNextInput(tr);
  paintTranscription();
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

async function startRawTranscription(input = { id: uid(), file: null }) {
  const { file } = input;
  syncTranscriptionCard();
  if (!tr || tr.capture || tr.sampling || tr.state?.recording || !me) return;
  if (!tr.loaded) return toast('Bitte warten, bis das Board geladen ist.', 2000, true);
  if (!window.AudioContext) return toast('Audio wird von diesem Browser nicht unterstützt.', 4000, true);
  if (!file && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia))
    return toast('Mikrofon benötigt HTTPS oder localhost.', 6000, true);
  if (file && (!file.size || file.size > AUDIO_QUOTA)) return toast('Audiodatei ist leer oder zu groß.', 4000, true);
  if (!file && !confirm('Lokale Audioaufnahme starten? Beide Gesprächsteilnehmer müssen einverstanden sein.')) return;
  const v = tr;
  const capture = { input, source: file ? 'file' : 'microphone', fileName: file?.name,
    status: file ? 'Audiodatei wird vorbereitet …' : 'Mikrofon wird vorbereitet …',
    partial: '', pending: [], count: v.state?.total ?? 0, stopping: false, working: !!file };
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
    if (ready && !(file && (failed || capture.cancelled))) v.last = { mode: 'raw', source: capture.source, fileName: capture.fileName,
      pending: capture.pending, total: capture.count, error: failed ? message : null };
    v.capture = null;
    v.notice = message;
    if (file && (failed || capture.cancelled)) {
      // It keeps its place: later files would otherwise end up before it.
      v.queue.unshift(input);
      v.held = capture.cancelled ? `„${file.name}“ wurde abgebrochen.` : `„${file.name}“: ${message}`;
      v.notice = '';
      v.last = null;
    } else {
      if (failed || !ready) dropInput(v, input);
      if (failed && !ready && !v.state) toast(message, 6000, true);
    }
    finishList(v);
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
  const onLeaving = e => { if ((!stopped && !cleaned) || v.queue.length) e.preventDefault(); };
  if (file) window.addEventListener('beforeunload', onLeaving);
  capture.stop = () => {
    if (stopped || cleaned) return;
    stopped = true;
    capture.stopping = true;
    capture.status = 'Transkription wird abgeschlossen …';
    update();
    if (!ready) return void cleanup('Transkription abgebrochen.');
    if (!node) return sendEnd();
    node.port.postMessage('stop');
    timer = setTimeout(() => fail('Audioabschluss nicht bestätigt.'), 3000);
  };
  // Nothing of a cancelled file stays, unlike a stopped microphone recording. keepComplete leaves a file alone that
  // the server already has as a whole.
  if (file) capture.cancel = ({ keepComplete = false } = {}) => {
    if (cleaned || capture.cancelled || (keepComplete && endSent)) return;
    stopped = capture.cancelled = capture.stopping = true;
    capture.status = 'Wird abgebrochen …';
    if (!ready || socket?.readyState !== WebSocket.OPEN) return void cleanup();
    socket.send(JSON.stringify({ type: 'cancel' }));
    clearTimeout(timer);
    timer = setTimeout(() => void cleanup(), 5000);
    update();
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
      input.duration = decoded.duration * 1000;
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
      source: capture.source, fileName: capture.fileName, inputId: input.id, recordedAt: file ? inputStart(input) ?? undefined : undefined, sampleRate: file ? decoded.sampleRate : context.sampleRate }));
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
        if (event.cancelled) capture.cancelled = true;
        void cleanup(event.error ? 'Transkription beendet: ' + event.error : '', !!event.error);
      } else if (event.type === 'error') fail(event.error || 'Aufnahmefehler.');
    };
  } catch (error) { fail((file ? 'Audiodatei konnte nicht verarbeitet werden: ' : 'Mikrofon konnte nicht gestartet werden: ') + error.message); }
}

