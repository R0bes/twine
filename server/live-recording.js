'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { openAudiopsy } = require('./audiopsy-stream');
const { openAudiopsyFile } = require('./audiopsy-file');
const { createBuffer } = require('./transcription-buffer');
const { active, client } = require('./transcription-api');
const { reviewContributions, transcriptionView, REVIEW_ACTIONS } = require('./transcription-review');
const { loadExperiment } = require('./experiment');
const { addMark, ensureTranscriptionSection, inputSectionId, rawStatements, acceptRawStatements, changeRawStatements, assignSpeakers,
  closeInput, recoverInput } = require('./transcription-section');
const { readVoices, speakerOrder, recognizeSpeakers, learnVoices } = require('./voices');
const sessions = new Map();

function attachRecording(ws, { file, boardId, authorized, participants, connect = openAudiopsy,
  connectFile = openAudiopsyFile, reconstruct = (input, options) => client.reconstruct(input, options),
  experiment }) {
  const send = data => { if (ws.readyState === 1) ws.send(JSON.stringify(data)); };
  const audio = file.replace(/\.json$/, '.pcm');
  let previous;
  try { if (fs.existsSync(file)) previous = recoverInput(JSON.parse(fs.readFileSync(file, 'utf8'))); }
  catch { ws.close(4009, 'recording exists'); return; }
  if (sessions.size || active.has(file) || (fs.existsSync(audio) && !previous) || (previous && previous.mode !== 'raw')) {
    ws.close(4009, 'recording exists'); return;
  }
  let settings, buffer, rawOnly = false;
  let stream, fd, state, finished = false, processing = null, ending = false;
  let timeOffset = 0, wordOffset = 0, knownVoices = {}, order;
  const save = () => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  };
  function speakersDetected(event) {
    if (finished) return;
    order ||= state.source === 'file' ? recognizeSpeakers(event.voices, knownVoices) : speakerOrder(knownVoices);
    if (assignSpeakers(state, event, order)) {
      state.revision++;
      save();
      send({ type: 'speakers' });
    }
    if (!event.voices) return;
    const seconds = { a: 0, b: 0 };
    for (let i = wordOffset; i < (state.speakersTo ?? wordOffset); i++)
      seconds[state.speakers[i]] += state.words[i][3] - state.words[i][2];
    learnVoices(file, event.voices, order, seconds);
  }
  let processTimer;
  sessions.set(boardId, {
    access(store, method, body, actor) {
      if (method === 'GET') {
        ensureTranscriptionSection(state, store, boardId);
        return transcriptionView(state, { busy: !!processing, recording: true });
      }
      if (state && rawOnly && ['accept-raw', 'kind-raw', 'untitle-raw'].includes(body.action)) {
        const result = body.action === 'accept-raw'
          ? acceptRawStatements(state, store, boardId, actor, body.ranges) : changeRawStatements(state, body);
        if (result.status !== 200) return result;
        save();
        return transcriptionView(state, { recording: true });
      }
      if (!state || rawOnly || !REVIEW_ACTIONS.has(body.action)) return { status: 409, error: 'recording_active' };
      const result = reviewContributions(state, store, boardId, body);
      if (result.status !== 200) return result;
      buffer.replaceCards(state.cards);
      save();
      return transcriptionView(state, { busy: !!processing, recording: true });
    }
  });
  function persistBuffer() {
    const snap = buffer.snapshot();
    state.words = snap.words;
    state.cards = snap.cards;
    if (!rawOnly) {
      state.error = snap.error;
      state.metrics = snap.metrics;
    }
    state.revision++;
    save();
  }
  function kick(force = false) {
    if (processing) return processing;
    processing = (async () => {
      while (await buffer.process({ force })) {
        persistBuffer();
        send({ type: 'buffer', cards: state.cards });
      }
      persistBuffer();
    })().finally(() => { processing = null; });
    return processing;
  }
  async function finish(error = null) {
    if (finished) return;
    finished = true;
    clearTimeout(startTimer);
    clearTimeout(processTimer);
    clearInterval(keepAlive);
    try {
      if (fd !== undefined) { fs.closeSync(fd); fd = undefined; }
      if (state) {
        await processing?.catch(() => { state.error = 'Reconstruction failed'; });
        if (!rawOnly) {
          if (!error) await kick(true).catch(() => { state.error = 'Reconstruction failed'; });
          if (!state.error && state.words.length && state.cards.at(-1)?.wordEnd !== state.words.at(-1)[0])
            state.error = 'Unprocessed transcript words remain';
        } else if (state.inputStart !== undefined) {
          closeInput(state);
        }
        state.recording = false;
        state.error = error || state.error;
        save();
      }
      send({ type: 'end', error: state?.error || error });
    } catch { send({ type: 'error', error: 'Recording persistence failed' }); }
    finally { sessions.delete(boardId); ws.close(); }
  }
  const startTimer = setTimeout(() => { void finish('Start timeout'); }, 10000);
  // Transcribing a file can take minutes without any message; proxies close silent connections.
  const keepAlive = setInterval(() => ws.ping?.(), 25000).unref();
  ws.on('error', () => { if (stream) stream.abort(); else void finish('Browser error'); });
  ws.on('close', () => {
    if (stream && !ending && !finished) {
      ending = true;
      try { stream.end(); } catch { stream.abort(); }
    } else if (!stream) void finish('Browser disconnected');
  });
  ws.on('message', (raw, binary) => {
    if (finished) return;
    try {
      if (!authorized()) throw new Error('Access revoked');
      if (binary) {
        if (!stream || ending || fd === undefined) throw new Error('Recording not ready');
        if (state.audioBytes + raw.length > 512 * 1024 * 1024) throw new Error('Audio quota reached');
        stream.sendAudio(raw);
        fs.writeFileSync(fd, raw);
        state.audioBytes += raw.length;
        return;
      }
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'start' && !stream) {
        clearTimeout(startTimer);
        rawOnly = msg.mode === 'raw';
        if (msg.mode !== undefined && !rawOnly) throw new Error('Invalid recording mode');
        if (rawOnly && !['microphone', 'file'].includes(msg.source)) throw new Error('Invalid audio source');
        if (!Number.isInteger(msg.sampleRate) || msg.sampleRate < 8000 || msg.sampleRate > 96000)
          throw new Error('Invalid sample rate');
        if (previous && (!rawOnly || previous.sampleRate !== msg.sampleRate || !fs.existsSync(audio)))
          throw new Error('The previous recording cannot be continued with this audio format');
        // Raw transcription must work without Ollama or an experiment configuration.
        if (!rawOnly) settings = experiment || loadExperiment();
        if (!rawOnly)
          buffer = createBuffer({ ...settings, participants, reconstruct: input => reconstruct(input, settings) });
        const connectSource = rawOnly && msg.source === 'file' ? connectFile : connect;
        knownVoices = rawOnly ? readVoices(file) : {};
        stream = connectSource({ sampleRate: msg.sampleRate,
          voices: speakerOrder(knownVoices).flatMap(person => knownVoices[person] ? [knownVoices[person]] : []) });
        fd = fs.openSync(audio, previous ? 'a' : 'wx', 0o600);
        const base = previous || { id: rawOnly ? inputSectionId(boardId) : crypto.randomUUID(),
          words: [], cards: [], revision: 0 };
        const audioBytes = fs.fstatSync(fd).size;
        wordOffset = base.words.length;
        timeOffset = audioBytes / (2 * msg.sampleRate);
        state = { ...base, revision: base.revision + (previous ? 1 : 0),
          error: null, recording: true, sampleRate: msg.sampleRate, audioBytes,
          ...(rawOnly ? { mode: 'raw', source: msg.source, inputStart: wordOffset,
            cuts: rawStatements({ ...base, recording: false }).map(s => s.end),
            speakersTo: undefined,
            awaitingSpeakers: process.env.AUDIOPSY_DIARIZATION !== '0' || undefined,
            // The boundary reviewer starts here and never joins separate recordings.
            reviewedTo: base.reviewedTo ?? wordOffset,
            fixedCuts: [...(base.fixedCuts || []), ...(wordOffset ? [wordOffset] : [])],
            fileName: msg.source === 'file' && typeof msg.fileName === 'string' ? msg.fileName.slice(0, 255) : undefined
          } : { experiment: settings }) };
        save();
        stream.events.on('ready', () => send({ type: 'ready', wordOffset }));
        stream.events.on('partial', text => send({ type: 'partial', text }));
        stream.events.on('speakers', event => { if (rawOnly) speakersDetected(event); });
        stream.events.on('final', event => {
          if (finished) return;
          if (rawOnly) {
            const words = event.words.map(([i, text, start, end, p]) =>
              [i + wordOffset, text, start + timeOffset, end + timeOffset, p]);
            state.words.push(...words);
            state.revision++;
            save();
            send({ type: 'final', words });
            return;
          }
          buffer.append(event.words);
          persistBuffer();
          send(event);
          if (!rawOnly && !processTimer) processTimer = setTimeout(() => {
            processTimer = undefined;
            if (!finished) void kick().catch(() => stream.abort());
          }, settings.intervalSeconds * 1000);
        });
        stream.events.on('end', () => { void finish(); });
        stream.events.on('failure', error => { void finish(error); });
      } else if (msg.type === 'mark' && stream && rawOnly) {
        if (addMark(state, msg.kind, state.audioBytes / (2 * state.sampleRate))) {
          state.revision++;
          save();
        }
      } else if (msg.type === 'end' && stream && !ending) {
        ending = true; stream.end();
      } else throw new Error('Invalid recording command');
    } catch (error) {
      void finish(error.message);
      if (stream) stream.abort();
    }
  });
}
module.exports = { attachRecording, sessions };
