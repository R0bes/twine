class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new ArrayBuffer(4096);
    this.view = new DataView(this.buffer);
    this.used = 0;
    this.stopped = false;
    this.port.onmessage = ({ data }) => {
      if (data === 'stop') {
        this.stopped = true;
        this.flush();
        this.port.postMessage('stopped');
      }
    };
  }
  flush() {
    if (!this.used) return;
    const chunk = this.buffer.slice(0, this.used);
    this.port.postMessage(chunk, [chunk]);
    this.used = 0;
  }
  process(inputs) {
    if (this.stopped) return false;
    const channels = inputs[0];
    if (!channels?.length) return true;
    for (let i = 0; i < channels[0].length; i++) {
      let sample = 0;
      for (const channel of channels) sample += channel[i];
      sample = Math.max(-1, Math.min(1, sample / channels.length));
      this.view.setInt16(this.used, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      this.used += 2;
      if (this.used === this.buffer.byteLength) this.flush();
    }
    return true;
  }
}
registerProcessor('twine-pcm', PcmCapture);
