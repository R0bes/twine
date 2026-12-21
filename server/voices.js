'use strict';
const fs = require('node:fs');
const { pcmWavHeader } = require('./audio-playback');

// Voice profiles of the two people of a board. They describe how a person sounds and are kept only in this file,
// which is deleted together with the board. Clients learn which profiles exist, never their content.
const PEOPLE = ['a', 'b'];
const PROFILE_SIZE = 192;
const SAME_PERSON = 0.6; // cosine similarity; different people stay below 0.4
const LEARN_SECONDS = 10; // of speech before a voice heard in a recording is remembered
const MAX_SAMPLE_SECONDS = 15;

const voicesFile = file => file.replace(/(\.buddy|\.transcription)?\.json$/, '.voices.json');
const validVoice = voice => Array.isArray(voice) && voice.length === PROFILE_SIZE && voice.every(Number.isFinite);

function similarity(a, b) {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return dot / (Math.sqrt(aa * bb) || 1);
}

// Without usable profiles a recording still works, so a broken file counts as none.
function readVoices(file) {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(voicesFile(file), 'utf8')) || {}; } catch { /* none yet */ }
  return Object.fromEntries(PEOPLE.filter(p => validVoice(saved[p])).map(p => [p, saved[p]]));
}

function writeVoices(file, voices) {
  const target = voicesFile(file);
  if (!voices.a && !voices.b) return fs.rmSync(target, { force: true });
  fs.writeFileSync(target + '.tmp', JSON.stringify(voices), { mode: 0o600 });
  fs.renameSync(target + '.tmp', target);
}

function swapVoices(file) {
  const { a, b } = readVoices(file);
  if (a || b) writeVoices(file, { ...(b ? { a: b } : {}), ...(a ? { b: a } : {}) });
}

// Who gets which speaker number: known voices are announced in this order, new ones follow.
const speakerOrder = voices => [...PEOPLE.filter(p => voices[p]), ...PEOPLE.filter(p => !voices[p])];

// A file is transcribed without known voices; its speakers are recognized afterwards.
// `sure` says whether at least one voice was really recognized, or the order is only assumed.
function recognizeSpeakers(heard, voices) {
  const match = (person, i) => voices[person] && validVoice(heard?.[i]) ? similarity(heard[i], voices[person]) : 0;
  const score = order => order.reduce((sum, person, i) => sum + match(person, i), 0);
  const order = score(['b', 'a']) > score(['a', 'b']) ? ['b', 'a'] : ['a', 'b'];
  return { order, sure: order.some((person, i) => match(person, i) >= SAME_PERSON) };
}

// Remembers people without a sample, so the next recording of the board keeps the assignment.
function learnVoices(file, heard, order, seconds) {
  const voices = readVoices(file), known = Object.keys(voices).length;
  order.forEach((person, i) => {
    if (!voices[person] && validVoice(heard?.[i]) && seconds[person] >= LEARN_SECONDS) voices[person] = heard[i];
  });
  if (Object.keys(voices).length > known) writeVoices(file, voices);
}

async function requestVoice(pcm, sampleRate) {
  const token = process.env.AUDIOPSY_API_TOKEN?.trim();
  if (!token) throw new Error('Set AUDIOPSY_API_TOKEN in the Twine server environment');
  const endpoint = new URL('/v1/audio/voices', process.env.AUDIOPSY_URL || 'http://127.0.0.1:9500');
  endpoint.protocol = endpoint.protocol.replace('ws', 'http');
  const form = new FormData();
  form.set('file', new Blob([pcmWavHeader(sampleRate, pcm.length), pcm], { type: 'audio/wav' }), 'voice.wav');
  const response = await fetch(endpoint, { method: 'POST', body: form,
    headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(60000) });
  if (response.status === 400) return null; // too little speech
  if (!response.ok) throw new Error('Audiopsy voice sample failed (HTTP ' + response.status + ')');
  const { voice } = await response.json();
  if (!validVoice(voice)) throw new Error('Audiopsy returned an invalid voice');
  return voice;
}

// null: speakers are not detected at all, so samples are pointless.
const voicesView = file => {
  if (process.env.AUDIOPSY_DIARIZATION === '0') return null;
  const voices = readVoices(file);
  return { a: !!voices.a, b: !!voices.b };
};

async function voiceSample(file, method, body, { request = requestVoice, exists = () => true } = {}) {
  if (method === 'DELETE') {
    writeVoices(file, {});
    return { status: 200, voices: voicesView(file) };
  }
  const { person, sampleRate, audio } = body;
  const pcm = typeof audio === 'string' ? Buffer.from(audio, 'base64') : null;
  if (!PEOPLE.includes(person) || !Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000 ||
      !pcm?.length || pcm.length % 2 || pcm.length > 2 * sampleRate * MAX_SAMPLE_SECONDS)
    return { status: 400, error: 'invalid_sample' };
  let voice;
  try { voice = await request(pcm, sampleRate); }
  catch (error) {
    console.error(error.message);
    return { status: 502, error: 'voice_unavailable' };
  }
  if (!voice) return { status: 422, error: 'no_speech' };
  if (!exists()) return { status: 404, error: 'not_found' }; // deleted in the meantime
  const voices = readVoices(file), other = person === 'a' ? 'b' : 'a';
  // A voice belongs to one person. The newer sample wins, the other person is asked again.
  const same = !!voices[other] && similarity(voice, voices[other]) >= SAME_PERSON;
  if (same) delete voices[other];
  voices[person] = voice;
  writeVoices(file, voices);
  return { status: 200, voices: voicesView(file), same };
}

module.exports = { readVoices, swapVoices, speakerOrder, recognizeSpeakers, learnVoices, voicesView, voiceSample };
