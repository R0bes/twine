/* Reduced view for the phone that records: it lies between two people, so it shows little, has large markers and
   cannot be stopped by a stray touch. */
const recorderScreen = matchMedia('(max-width: 640px)');
const STOP_HOLD_MS = 1000;
let recorderClock = null;

function renderRecorder() {
  const c = tr?.capture;
  const recording = !!c && c.source === 'microphone' && !!c.startedAt && !c.stopping;
  const open = recording && recorderScreen.matches && !c.showBoard;
  let el = $('#recorder');
  if (!open) {
    el?.remove();
    clearInterval(recorderClock);
    recorderClock = null;
    return;
  }
  if (!el) {
    el = Object.assign(document.createElement('section'), { id: 'recorder' });
    el.setAttribute('aria-label', 'Aufnahme');
    el.innerHTML = `<header><i aria-hidden="true"></i><b>Aufnahme läuft</b><time></time></header>
      <p class="rec-cards"></p><div class="rec-text"><p></p></div>
      <div class="rec-marks">
        <button type="button" data-tr-action="mark" data-kind="wichtig">${ic('i_wichtig')}Wichtig</button>
        <button type="button" data-tr-action="mark" data-kind="frage">${ic('qm')}Frage</button>
      </div>
      <footer><button type="button" data-tr-action="recorder-board">Board zeigen</button>
        <button type="button" class="rec-stop">${ic('stopq')}<span>Halten zum Beenden</span></button></footer>`;
    installHoldToStop(el.querySelector('.rec-stop'));
    document.body.append(el);
    recorderClock = setInterval(() => {
      el.querySelector('time').textContent = mmss(Math.floor((Date.now() - tr.capture.startedAt) / 1000));
    }, 500);
  }
  const cards = tr.state?.statements?.length || 0;
  el.querySelector('.rec-cards').textContent = cards === 1 ? '1 Kartenvorschlag' : cards + ' Kartenvorschläge';
  // The same running text as in the input card, its end always in view.
  el.querySelector('.rec-text p').textContent = ['.tc-final', '.tc-partial']
    .map(part => $('#transcription-card ' + part)?.textContent || '').join('');
}

function installHoldToStop(button) {
  let timer;
  const release = () => { clearTimeout(timer); button.classList.remove('holding'); };
  button.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    button.setPointerCapture(e.pointerId);
    button.classList.add('holding');
    timer = setTimeout(() => { release(); tr?.capture?.stop(); }, STOP_HOLD_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, release);
  button.addEventListener('contextmenu', e => e.preventDefault()); // a long press on a phone
  button.addEventListener('click', e => { if (e.detail === 0) tr?.capture?.stop(); }); // keyboard and screen reader
}

function markRecording(button) {
  if (!tr?.capture?.mark?.(button.dataset.kind)) return;
  navigator.vibrate?.(30);
  button.classList.add('marked');
  setTimeout(() => button.classList.remove('marked'), 900);
}

recorderScreen.addEventListener('change', renderRecorder);
