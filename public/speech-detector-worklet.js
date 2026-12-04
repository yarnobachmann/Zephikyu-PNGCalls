class PNGCallsSpeechDetector extends AudioWorkletProcessor {
  constructor() {
    super();
    this.speaking = false;
    this.silentBlocks = 0;
    this.reportBlocks = 0;
  }

  // A block is under 3 ms. Starting needs a clearer sound than carrying on, and
  // about 0.3 s of quiet ends it, so gaps between words do not flicker.

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel?.length) return true;
    let energy = 0;
    for (const sample of channel) energy += sample * sample;
    const level = Math.sqrt(energy / channel.length);
    const detected = level > (this.speaking ? 0.022 : 0.035);
    this.silentBlocks = detected ? 0 : this.silentBlocks + 1;
    const nextSpeaking = detected || (this.speaking && this.silentBlocks < 110);
    this.reportBlocks += 1;
    if (nextSpeaking !== this.speaking || this.reportBlocks >= 30) {
      this.speaking = nextSpeaking;
      this.reportBlocks = 0;
      this.port.postMessage({ speaking: this.speaking, level });
    }
    return true;
  }
}

registerProcessor("pngcalls-speech-detector", PNGCallsSpeechDetector);
