'use strict';
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { pcmWavHeader } = require('./audio-playback');
const { audiopsyWords, DIARIZATION } = require('./audiopsy-stream');

const MAX_AUDIO_BYTES = 512 * 1024 * 1024;

// Collects the whole recording and sends it as one request: speakers can only be told apart consistently
// within a single request.
function openAudiopsyFile({ sampleRate, url = process.env.AUDIOPSY_URL || 'http://127.0.0.1:9500',
  token = process.env.AUDIOPSY_API_TOKEN?.trim(), model = process.env.AUDIOPSY_MODEL || 'whisper-1',
  diarize = process.env.AUDIOPSY_DIARIZATION !== '0' }) {
  if (!token) throw new Error('Set AUDIOPSY_API_TOKEN in the Twine server environment');
  const endpoint = new URL('/v1/audio/transcriptions', url);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(endpoint.protocol))
    throw new Error('Invalid Audiopsy URL');
  endpoint.protocol = ['https:', 'wss:'].includes(endpoint.protocol) ? 'https:' : 'http:';

  const events = new EventEmitter();
  const chunks = [];
  let bytes = 0, ending = false, ended = false, controller;
  setImmediate(() => { if (!ended) events.emit('ready'); });

  // Not fetch: it gives up after five minutes without response headers, which long recordings exceed.
  function post(signal) {
    const boundary = 'twine-' + crypto.randomUUID();
    const field = (name, value) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const fields = { model, language: 'de', response_format: 'verbose_json', 'timestamp_granularities[]': 'word',
      ...(diarize ? DIARIZATION : {}) };
    const body = [
      Buffer.from(Object.entries(fields).map(([name, value]) => field(name, value)).join('') +
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\n` +
        'Content-Type: audio/wav\r\n\r\n'),
      pcmWavHeader(sampleRate, bytes), ...chunks, Buffer.from(`\r\n--${boundary}--\r\n`)
    ];
    return new Promise((resolve, reject) => {
      const request = (endpoint.protocol === 'https:' ? https : http).request(endpoint, {
        method: 'POST', signal, headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'multipart/form-data; boundary=' + boundary,
          'Content-Length': body.reduce((sum, part) => sum + part.length, 0)
        }
      }, response => {
        const parts = [];
        response.on('data', part => parts.push(part));
        response.on('error', reject);
        response.on('end', () => resolve({ status: response.statusCode, text: Buffer.concat(parts).toString('utf8') }));
      });
      request.on('error', reject);
      for (const part of body) request.write(part);
      request.end();
    });
  }

  async function transcribe() {
    for (let attempt = 0; ; attempt++) {
      controller = new AbortController();
      let timedOut = false, response;
      const timeout = setTimeout(() => { timedOut = true; controller.abort(); },
        120000 + bytes / (2 * sampleRate) * 1000);
      try { response = await post(controller.signal); }
      catch (error) {
        if (ended) throw error;
        if (timedOut) throw new Error('Audiopsy file transcription timed out');
        if (attempt) throw new Error('Audiopsy file transcription connection failed');
        continue;
      } finally { clearTimeout(timeout); }
      if (response.status === 401 || response.status === 403)
        throw new Error('Audiopsy rejected the configured client token');
      if (response.status >= 500 && !attempt) continue;
      let result;
      try { result = JSON.parse(response.text); } catch { /* reported below */ }
      if (response.status !== 200) {
        const detail = typeof result?.detail === 'string' ? ': ' + result.detail.slice(0, 200) : '';
        throw new Error('Audiopsy file transcription failed (HTTP ' + response.status + ')' + detail);
      }
      if (!result) throw new Error('Audiopsy returned an invalid file response');
      if (!Array.isArray(result.words)) throw new Error('Audiopsy returned no word timestamps');
      return result;
    }
  }

  async function finish() {
    try {
      if (bytes) {
        const { words: source, voices } = await transcribe();
        if (ended) return;
        const words = audiopsyWords(source, 0);
        if (words.length) {
          events.emit('final', { type: 'final', words });
          if (diarize) events.emit('speakers',
            { start: 0, words: source.map(word => word.speaker ?? null), voices });
        }
      }
      ended = true;
      events.emit('end');
    } catch (error) {
      if (ended) return;
      ended = true;
      events.emit('failure', error.message);
    } finally { chunks.length = 0; }
  }

  return { events,
    sendAudio(pcm) {
      if (ended || ending) throw new Error('File transcription is not accepting audio');
      if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > 262144 ||
          bytes + pcm.length > MAX_AUDIO_BYTES) throw new Error('Invalid file audio chunk');
      chunks.push(pcm);
      bytes += pcm.length;
    },
    end() {
      if (ended || ending) throw new Error('File transcription cannot end');
      ending = true;
      void finish();
    },
    abort() {
      if (ended) return;
      ended = true;
      controller?.abort();
      events.emit('failure', 'Recording aborted');
    }
  };
}

module.exports = { openAudiopsyFile };
