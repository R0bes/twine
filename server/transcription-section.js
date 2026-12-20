'use strict';
const crypto = require('node:crypto');

const inputSectionId = boardId => 'input-' + boardId;

// Older recordings already own a section. New boards get one before audio arrives.
function ensureTranscriptionSection(state, store, boardId) {
  const id = state?.mode === 'raw' ? state.id : inputSectionId(boardId);
  if (!store || !/^[a-z0-9-]+$/.test(id)) return;
  const path = 'items/' + id;
  if (store.get(path)) return;
  const ord = store.query('items').reduce((last, { data }) =>
    data.type === 'card' && data.mode !== 'free'
      ? Math.max(last, Number(data.endOrd ?? data.ord) || 0, Number(data.ord) || 0)
      : last, 0) + 1;
  store.batch([[path, { type: 'card', bid: boardId, role: 'abschnitt', mode: 'flow',
    title: 'Input', transcription: true, ord, endOrd: ord,
    ts: Date.now(), v: 1, acc: {} }]]);
}

const MIN_FORCED_WORDS = 12;
// Without known voices a pause may hide a change of speaker, so even short ones count.
const UNKNOWN_VOICES = { sentencePause: 0.5, anyPause: Infinity, maxWords: 80 };
// Inside a turn only a clear pause starts a new thought. In recorded conversations 1 to 3 seconds give nearly the
// same cards; long silence separates thoughts even if the sentence was never finished.
const ONE_VOICE = { sentencePause: 2, anyPause: 10, maxWords: 120 };
const PARAGRAPH_PAUSE = 1;
const PARAGRAPH_WORDS = 50;
const MARKS = ['wichtig', 'frage'];
const REACTION_SECONDS = 1; // people press a marker after they heard something
const END_OF_SENTENCE = /[.!?][»”’"')\]]*$/;
const QUESTION = /\?[»”’"')\]]*$/;
const TRAILING_OFF = /(\.{2,}|…)[»”’"')\]]*$/;

function endsSentence(word) {
  const text = word[1].trim();
  return END_OF_SENTENCE.test(text) && !TRAILING_OFF.test(text);
}

// Punctuation from speech recognition and thinking pauses are each unreliable alone, so a cut needs both.
// Cuts depend only on words already seen, which keeps published cuts stable while recording.
function suggestedCuts(words, from = 0, to = words.length, { sentencePause, anyPause, maxWords } = UNKNOWN_VOICES) {
  const cuts = [];
  let start = from;
  const pauseBefore = i => words[i][2] - words[i - 1][3];
  for (let i = from + 1; i < to; i++) {
    const pause = pauseBefore(i);
    let cut = pause >= anyPause || (endsSentence(words[i - 1]) && pause >= sentencePause) ? i : null;
    if (cut === null && i - start >= maxWords) {
      // Overlong statement: prefer its best sentence end, then its longest pause.
      let best = -Infinity;
      for (let k = start + MIN_FORCED_WORDS; k <= i; k++) {
        const score = (endsSentence(words[k - 1]) ? 1000 : 0) + pauseBefore(k);
        if (score >= best) { best = score; cut = k; }
      }
    }
    if (cut !== null) {
      cuts.push(cut);
      start = cut;
    }
  }
  return cuts;
}

// Cuts in words[from, to) with detected speakers: where the speaker changes and at clear pauses within a turn.
function turnCuts({ words, speakers }, from, to) {
  const cuts = [];
  for (let start = from, i = from + 1; i <= to; i++) {
    if (i < to && speakers[i] === speakers[i - 1]) continue;
    cuts.push(...suggestedCuts(words, start, i, ONE_VOICE));
    if (i < to) cuts.push(i);
    start = i;
  }
  return cuts;
}

function statementCuts(state) {
  if (state.inputStart === undefined) return state.cuts ?? suggestedCuts(state.words);
  // With speaker detection a turn becomes a proposal once the other person takes over or a new thought begins.
  if (state.awaitingSpeakers)
    return [...state.cuts, ...turnCuts(state, state.inputStart, state.speakersTo ?? state.inputStart)];
  return [...state.cuts, ...suggestedCuts(state.words, state.inputStart)];
}

// Takes the voice numbers of the next words of the current input; order[number] is the person.
// Words keep their speaker, so published proposals stay as they are while recording.
function assignSpeakers(state, { start, words: voices }, order) {
  const from = state.speakersTo ?? state.inputStart;
  if (!Array.isArray(voices) || !voices.length || state.inputStart + start !== from ||
      from + voices.length > state.words.length) return false;
  const known = voices.find(voice => voice !== null);
  if (known === undefined) return false;
  const speakers = Array.from({ length: from }, (_, i) => state.speakers?.[i] ?? null);
  let current = order[known] ?? null;
  for (const voice of voices) {
    if (voice !== null) current = order[voice] ?? null;
    speakers.push(current);
  }
  state.speakers = speakers;
  state.speakersTo = speakers.length;
  state.detected = true;
  return true;
}

// Fixes the proposals of an input: by speaker turns, and by the rule where the voices are unknown.
function closeInput(state) {
  if (state.inputStart === undefined) return;
  const { words, inputStart } = state;
  let known = state.speakersTo ?? inputStart;
  // A few words without a voice belong to the turn before them.
  if (known > inputStart && words.length - known < MIN_FORCED_WORDS)
    while (known < words.length) state.speakers[known] = state.speakers[known++ - 1];
  const added = known > inputStart ? turnCuts(state, inputStart, known) : [];
  if (known > inputStart) added.push(known);
  added.push(...suggestedCuts(words, known));
  state.cuts = [...state.cuts, ...added].filter(cut => cut < words.length);
  delete state.inputStart;
  delete state.awaitingSpeakers;
  delete state.speakersTo;
}

// After a crash the file still says it is recording. Only call this without a running session.
function recoverInput(state) {
  if (state?.mode !== 'raw' || !state.recording) return state;
  closeInput(state);
  state.recording = false;
  state.error ||= 'Recording interrupted';
  return state;
}

// A marker set during a recording, at a time of the audio.
function addMark(state, kind, time) {
  if (!MARKS.includes(kind)) return false;
  state.marks = [...(state.marks || []), { kind, time: Math.max(0, time - REACTION_SECONDS) }];
  return true;
}

// Markers count for what was being said or had just been said.
const marksOf = (state, start, end) => (state.marks || []).filter(({ time }) =>
  time >= state.words[start][2] && time < (state.words[end]?.[2] ?? Infinity)).map(mark => mark.kind);

function rawStatements(state) {
  if (!state.words.length) return [];
  const bounds = [0, ...statementCuts(state)];
  if (!state.recording && bounds.at(-1) !== state.words.length) bounds.push(state.words.length);
  let nextSpeaker = 'a';
  return bounds.slice(0, -1).map((start, i) => {
    const end = bounds[i + 1];
    const speaker = state.speakers?.[start] ?? nextSpeaker;
    nextSpeaker = speaker === 'a' ? 'b' : 'a';
    const startTime = state.words[start][2];
    let text = '', endTime = startTime, paragraph = start;
    for (let j = start; j < end; j++) {
      const word = state.words[j][1].trim().replace(/\s+([,.;:!?…])/g, '$1');
      if (text && !/^[,.;:!?…]/.test(word)) {
        const before = state.words[j - 1];
        const breaks = endsSentence(before) &&
          (state.words[j][2] - before[3] >= PARAGRAPH_PAUSE || j - paragraph >= PARAGRAPH_WORDS);
        text += breaks ? '\n\n' : ' ';
        if (breaks) paragraph = j;
      }
      text += word;
      endTime = Math.max(endTime, state.words[j][3]);
    }
    // Only a question at the end is meant for the other person; one that is talked over is often rhetorical.
    const marks = marksOf(state, start, end);
    const kind = QUESTION.test(text) || marks.includes('frage') ? 'frage' : '';
    return { start, end, text, startTime, duration: endTime - startTime, speaker, kind,
      flags: marks.includes('wichtig') ? ['wichtig'] : [] };
  });
}

const publishedCards = state => state.published ?? state.accepted ?? {}; // "accepted" in older files

// Finished statements become ordinary cards of the board, marked as drafts until somebody accepts them. From then on
// the card is what counts: it is edited, divided, joined or deleted like any other and never created again.
function publishProposals(state, store, boardId) {
  if (state?.mode !== 'raw') return false;
  const published = publishedCards(state);
  const open = rawStatements(state).filter(s => !published[s.start] && s.text);
  if (!open.length) return false;
  ensureTranscriptionSection(state, store, boardId);
  const sectionPath = 'items/' + state.id, section = store.get(sectionPath);
  if (!section) return false;
  const ordered = store.query('items').map(({ data }) => data)
    .filter(card => card.type === 'card' && card.mode !== 'free' && Number.isFinite(card.ord))
    .sort((x, y) => x.ord - y.ord);
  const added = {}, changes = [];
  let endOrd = section.endOrd ?? section.ord;
  for (const statement of open) {
    const id = crypto.createHash('sha256')
      .update(JSON.stringify([boardId, state.id, statement.start])).digest('hex').slice(0, 32);
    added[statement.start] = id;
    if (store.get('items/' + id)) continue;
    // The audio clock of a live recording gives every card its time, like an entry typed during the conversation.
    const live = Number.isFinite(state.clock) && statement.start >= state.clockFrom;
    const ts = live ? Math.round(state.clock + statement.startTime * 1000) : Date.now();
    const next = ordered.findIndex(card => card.ord > section.ord && (card.ord > endOrd ||
      (card.source?.recordingId === state.id ? card.source.wordStart > statement.start
        : live && card.live && card.ts > ts)));
    const left = next < 0 ? endOrd : ordered[next - 1]?.ord ?? section.ord;
    const ord = next < 0 ? left + 1 : (left + ordered[next].ord) / 2;
    const card = { type: 'card', bid: boardId, by: statement.speaker, mode: 'flow', ord, draft: true,
      role: statement.kind, title: '', text: statement.text, ts, v: 1, acc: {},
      when: { d: '', tm: '', ca: false }, ...(live ? { live: true } : {}),
      ...(statement.flags.length ? { flags: statement.flags } : {}),
      source: { recordingId: state.id, wordStart: statement.start, wordEnd: statement.end - 1 } };
    changes.push(['items/' + id, card]);
    ordered.splice(next < 0 ? ordered.length : next, 0, card);
    endOrd = Math.max(endOrd, ord);
  }
  if (changes.length) store.batch([...changes, [sectionPath, { ...section, endOrd }]]);
  state.published = { ...published, ...added };
  state.revision++;
  return true;
}

// Open proposals of a recording in the order they were spoken.
const draftsOf = (state, store) => store.query('items')
  .filter(({ data }) => data.draft && data.source?.recordingId === state.id)
  .map(({ id, data }) => ({ id, ...data }))
  .sort((x, y) => x.source.wordStart - y.source.wordStart);

module.exports = { addMark, ensureTranscriptionSection, inputSectionId, statementCuts, rawStatements,
  publishProposals, draftsOf, assignSpeakers, closeInput, recoverInput };
