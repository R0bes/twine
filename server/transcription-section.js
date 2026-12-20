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
const MAX_STATEMENT_WORDS = 80;
const SENTENCE_PAUSE = 0.5;
const END_OF_SENTENCE = /[.!?][»”’"')\]]*$/;
const TRAILING_OFF = /(\.{2,}|…)[»”’"')\]]*$/;

function endsSentence(word) {
  const text = word[1].trim();
  return END_OF_SENTENCE.test(text) && !TRAILING_OFF.test(text);
}

// Punctuation from speech recognition and thinking pauses are each unreliable alone, so a cut needs both.
// Cuts depend only on words already seen, which keeps published cuts stable while recording.
function suggestedCuts(words, from = 0) {
  const cuts = [];
  let start = from;
  const pauseBefore = i => words[i][2] - words[i - 1][3];
  for (let i = from + 1; i < words.length; i++) {
    let cut = endsSentence(words[i - 1]) && pauseBefore(i) >= SENTENCE_PAUSE ? i : null;
    if (cut === null && i - start >= MAX_STATEMENT_WORDS) {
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

// Cuts between different detected speakers in words[from, to).
function turnCuts({ speakers }, from, to) {
  const cuts = [];
  for (let i = from + 1; i < to; i++) if (speakers[i] !== speakers[i - 1]) cuts.push(i);
  return cuts;
}

function statementCuts(state) {
  if (state.inputStart === undefined) return state.cuts ?? suggestedCuts(state.words);
  // With speaker detection a turn becomes a proposal once the other person has taken over.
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

// Fixes the proposals of an input: one per speaker turn, and by the rule where the voices are unknown.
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

function rawStatements(state) {
  if (!state.words.length) return [];
  const bounds = [0, ...statementCuts(state)];
  if (!state.recording && bounds.at(-1) !== state.words.length) bounds.push(state.words.length);
  let nextSpeaker = 'a';
  return bounds.slice(0, -1).map((start, i) => {
    const end = bounds[i + 1], offsets = [];
    const speaker = state.acceptedSpeakers?.[start] ?? state.speakers?.[start] ?? nextSpeaker;
    nextSpeaker = speaker === 'a' ? 'b' : 'a';
    const startTime = state.words[start][2];
    let text = '', endTime = startTime;
    for (let j = start; j < end; j++) {
      const word = state.words[j][1].trim().replace(/\s+([,.;:!?…])/g, '$1');
      if (text && !/^[,.;:!?…]/.test(word)) text += ' ';
      offsets.push(text.length);
      text += word;
      endTime = Math.max(endTime, state.words[j][3]);
    }
    return { start, end, text, offsets, startTime, duration: endTime - startTime, speaker };
  });
}

// Corrects the speaker of one open proposal, or swaps both people in all open proposals.
function changeSpeakers(state, body) {
  const statements = rawStatements(state);
  const open = statements.filter(s => !state.accepted?.[s.start]);
  const changed = body.action === 'swap-raw' ? open : open.filter(s => s.start === body.start);
  if (!changed.length) return { status: 409, error: 'stale_review' };
  const speakers = state.words.map((_, i) => state.speakers?.[i] ?? null);
  // Write down speakers that were only guessed by alternation, so one correction does not shift the others.
  for (const s of statements)
    for (let i = s.start; i < s.end; i++) speakers[i] ??= s.speaker;
  const other = speaker => speaker === 'a' ? 'b' : 'a';
  for (const s of changed)
    for (let i = s.start; i < s.end; i++)
      speakers[i] = other(body.action === 'swap-raw' ? speakers[i] : s.speaker);
  state.speakers = speakers;
  state.revision++;
  return { status: 200 };
}

function changeRawStatements(state, body) {
  if (state?.mode !== 'raw' || state.recording || body.revision !== state.revision)
    return { status: 409, error: 'stale_review' };
  if (body.action === 'speaker-raw' || body.action === 'swap-raw') return changeSpeakers(state, body);
  const cut = body.cut;
  if (!Number.isSafeInteger(cut) || cut <= 0 || cut >= state.words.length)
    return { status: 400, error: 'invalid_review' };
  const involved = rawStatements(state).filter(s =>
    body.action === 'split-raw' ? s.start < cut && cut < s.end : s.end === cut || s.start === cut);
  if (involved.length !== (body.action === 'split-raw' ? 1 : 2) ||
      involved.some(s => state.accepted?.[s.start])) return { status: 409, error: 'stale_review' };
  const cuts = new Set(statementCuts(state));
  if (body.action === 'split-raw') {
    cuts.add(cut);
    state.fixedCuts = [...new Set([...(state.fixedCuts || []), cut])];
  }
  else cuts.delete(cut);
  state.cuts = [...cuts].sort((a, b) => a - b);
  state.revision++;
  return { status: 200 };
}

function acceptRawStatements(state, store, boardId, actor, ranges) {
  if (state?.mode !== 'raw' || !['a', 'b'].includes(actor) || !Array.isArray(ranges) || !ranges.length)
    return { status: 400, error: 'invalid_review' };
  const byStart = new Map(rawStatements(state).map(s => [s.start, s]));
  const requested = new Map(ranges.map(s => [s?.start, s]));
  const cards = [...requested].sort(([a], [b]) => a - b).map(([start, range]) => {
    const statement = byStart.get(start);
    return statement && statement.end === range?.end &&
      (range.speaker === undefined || statement.speaker === range.speaker) ? statement : null;
  });
  if (cards.some(s => !s || !s.text)) return { status: 409, error: 'stale_review' };
  ensureTranscriptionSection(state, store, boardId);
  const sectionPath = 'items/' + state.id, section = store.get(sectionPath);
  const ordered = store.query('items').map(({ data }) => data)
    .filter(card => card.type === 'card' && card.mode !== 'free' && Number.isFinite(card.ord))
    .sort((a, b) => a.ord - b.ord);
  const accepted = { ...state.accepted };
  const acceptedSpeakers = { ...state.acceptedSpeakers };
  const changes = [];
  let endOrd = section.endOrd ?? section.ord;
  for (const statement of cards) {
    if (accepted[statement.start]) continue;
    const id = crypto.createHash('sha256')
      .update(JSON.stringify([boardId, state.id, statement.start])).digest('hex').slice(0, 32);
    const path = 'items/' + id;
    const existing = store.get(path);
    if (existing && (existing.source?.recordingId !== state.id ||
        existing.source.wordEnd !== statement.end - 1)) return { status: 409, error: 'stale_review' };
    if (!existing) {
      const next = ordered.findIndex(card => card.ord > section.ord &&
        (card.ord > endOrd || (card.source?.recordingId === state.id && card.source.wordStart > statement.start)));
      const left = next < 0 ? endOrd : ordered[next - 1]?.ord ?? section.ord;
      const ord = next < 0 ? left + 1 : (left + ordered[next].ord) / 2;
      const card = { type: 'card', bid: boardId, by: statement.speaker, mode: 'flow', ord,
        ...(statement.speaker === actor ? {} : { wb: actor }),
        title: '', text: statement.text, ts: Date.now(), v: 1, acc: {},
        source: { recordingId: state.id, wordStart: statement.start, wordEnd: statement.end - 1 } };
      changes.push([path, card]);
      ordered.splice(next < 0 ? ordered.length : next, 0, card);
      endOrd = Math.max(endOrd, ord);
    }
    accepted[statement.start] = id;
    acceptedSpeakers[statement.start] = existing?.by ?? statement.speaker;
  }
  if (changes.length) store.batch([...changes, [sectionPath, { ...section, endOrd }]]);
  state.accepted = accepted;
  state.acceptedSpeakers = acceptedSpeakers;
  state.revision++;
  return { status: 200 };
}

module.exports = { ensureTranscriptionSection, inputSectionId, statementCuts, rawStatements,
  changeRawStatements, acceptRawStatements, assignSpeakers, closeInput, recoverInput };
