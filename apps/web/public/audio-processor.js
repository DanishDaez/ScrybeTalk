/**
 * ==============================================================================
 * AudioWorklet Processor for 16 kHz Mono 16-bit PCM Audio Capture
 * ==============================================================================
 *
 * Runs on the Web Audio rendering thread.
 * 1. Takes raw float32 microphone samples from the browser audio context.
 * 2. Downsamples to 16,000 Hz using linear interpolation (not nearest-neighbor)
 *    for better audio quality and accurate frequency representation.
 * 3. Encodes float samples into 16-bit signed integer Linear PCM (int16).
 * 4. Buffers and posts 250ms chunks to the main thread for WebSocket transmission.
 *
 * DESIGN NOTE: Using linear interpolation for resampling instead of
 * nearest-neighbor avoids aliasing artifacts and produces cleaner audio
 * for ASR models. The step-based approach ensures exact sample count output
 * regardless of browser AudioContext sample rate (44100, 48000, etc.).
 */

class Pcm16AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetSampleRate = 16000;
    // 4000 samples at 16 kHz = 250ms chunks — a good balance between
    // latency (low enough for real-time) and overhead (not too many messages)
    this.bufferSize = 4000;
    this.buffer = new Int16Array(this.bufferSize);
    this.bufferIndex = 0;
    // Fractional sample position for accurate resampling
    this.resamplePosition = 0;
  }

  process(inputs) {
    const inputChannel = inputs[0]?.[0];
    if (!inputChannel || inputChannel.length === 0) {
      return true;
    }

    // Input sample rate from the AudioContext (e.g., 44100 or 48000 Hz)
    const inputSampleRate = sampleRate;
    const ratio = inputSampleRate / this.targetSampleRate;

    // Linear interpolation resampling — avoids aliasing from naive decimation
    while (this.resamplePosition < inputChannel.length) {
      const intIndex = Math.floor(this.resamplePosition);
      const frac = this.resamplePosition - intIndex;

      // Linear interpolation between adjacent samples
      let sample;
      if (intIndex + 1 < inputChannel.length) {
        sample = inputChannel[intIndex] * (1 - frac) + inputChannel[intIndex + 1] * frac;
      } else {
        sample = inputChannel[intIndex];
      }

      // Clamp float32 to [-1.0, 1.0], then scale to 16-bit signed integer
      const clamped = Math.max(-1, Math.min(1, sample));
      const pcm16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      this.buffer[this.bufferIndex++] = Math.round(pcm16);

      // Once buffer is full (250ms), dispatch to main thread
      if (this.bufferIndex >= this.bufferSize) {
        const chunkToSend = new Int16Array(this.buffer);
        this.port.postMessage(chunkToSend.buffer, [chunkToSend.buffer]);
        // Allocate a fresh buffer (the old one was transferred)
        this.buffer = new Int16Array(this.bufferSize);
        this.bufferIndex = 0;
      }

      this.resamplePosition += ratio;
    }

    // Adjust position for next process() call
    this.resamplePosition -= inputChannel.length;

    return true;
  }
}

registerProcessor("pcm16-audio-processor", Pcm16AudioProcessor);
