'use strict';
const { EventEmitter } = require('node:events');
const { pcmWavHeader } = require('./audio-playback');
const { audiopsyWords } = require('./audiopsy-stream');

function openAudiopsyFile({ sampleRate, url = process.env.AUDIOPSY_URL || 'http://127.0.0.1:9500',
  token = process.env.AUDIOPSY_API_TOKEN?.trim(), model = process.env.AUDIOPSY_MODEL || 'whisper-1' }) {
  if (!token) throw new Error('Set AUDIOPSY_API_TOKEN in the Twine server environment');
  const endpoint = new URL('/v1/audio/transcriptions', url);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(endpoint.protocol))
    throw new Error('Invalid Audiopsy URL');
  endpoint.protocol = ['https:', 'wss:'].includes(endpoint.protocol) ? 'https:' : 'http:';

  const events = new EventEmitter();
  let chunks = [], bytes = 0, offsetBytes = 0, index = 0;
  let controller, processing = false, ending = false, ended = false;
  setImmediate(() => { if (!ended) events.emit('ready'); });

  async function request(form) {
    for (let attempt = 0; attempt < 2; attempt++) {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 120000);
      try {
        const response = await fetch(endpoint, { method: 'POST', body: form, redirect: 'error',
          headers: { Authorization: 'Bearer ' + token }, signal: controller.signal });
        if (response.ok) {
          try { return await response.json(); }
          catch (error) {
            if (error instanceof SyntaxError) throw new Error('Audiopsy returned an invalid file response');
            throw error;
          }
        }
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403)
          throw new Error('Audiopsy rejected the configured client token');
        if (response.status < 500 || attempt === 1)
          throw new Error('Audiopsy file transcription failed (HTTP ' + response.status + ')');
      } catch (error) {
        if (ended) throw error;
        if (!controller.signal.aborted && !(error instanceof TypeError)) throw error;
        if (attempt === 1) throw new Error('Audiopsy file transcription connection failed or timed out');
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  function complete() {
    ended = true;
    events.emit('end');
  }

  async function flush() {
    processing = true;
    const length = bytes;
    try {
      const form = new FormData();
      form.set('file', new Blob([pcmWavHeader(sampleRate, length), ...chunks], { type: 'audio/wav' }), 'segment.wav');
      form.set('model', model);
      form.set('language', 'de');
      form.set('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      chunks = [];
      bytes = 0;
      const result = await request(form);
      if (ended) return;
      if (!Array.isArray(result.words)) throw new Error('Audiopsy returned no word timestamps');
      const words = audiopsyWords(result.words, index, offsetBytes / (2 * sampleRate));
      index += words.length;
      offsetBytes += length;
      events.emit('final', { type: 'final', words });
      processing = false;
      if (ending) complete();
      else events.emit('segment');
    } catch (error) {
      if (!ended) {
        ended = true;
        events.emit('failure', error.message);
      }
    }
  }

  return { events,
    sendAudio(pcm) {
      if (ended || ending || processing) throw new Error('File segment is not accepting audio');
      if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > 262144 ||
          bytes + pcm.length > sampleRate * 2 * 300) throw new Error('Invalid file audio chunk');
      chunks.push(pcm);
      bytes += pcm.length;
    },
    segment() {
      if (processing || ending || ended || !bytes) throw new Error('No file audio segment ready');
      void flush();
    },
    end() {
      if (ended || ending) throw new Error('File transcription cannot end');
      ending = true;
      if (processing) return;
      if (bytes) void flush();
      else complete();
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
