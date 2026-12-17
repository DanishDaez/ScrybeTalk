/**
 * ==============================================================================
 * Voice Activity Detection (VAD) for Live Transcription
 * ==============================================================================
 *
 * Energy-based VAD operating on 16 kHz, 16-bit mono PCM audio.
 * Detects speech onset and offset using RMS energy thresholds with
 * adaptive noise floor estimation and hysteresis to prevent false triggers.
 *
 * DESIGN DECISIONS:
 * - Uses a simple energy-based approach (no neural VAD) for zero-latency,
 *   zero-dependency detection that runs on CPU without a GPU.
 * - Adaptive noise floor tracks ambient room noise and adjusts thresholds.
 * - Hysteresis: requires SPEECH_ONSET_FRAMES consecutive frames above threshold
 *   to enter speech, and SPEECH_OFFSET_FRAMES below threshold to leave speech.
 * - Frame size: 30ms (480 samples at 16kHz) — standard for speech processing.
 */

export interface VadEvent {
  type: "speech_start" | "speech_end";
  /** Timestamp in seconds from the start of the stream */
  timestamp: number;
}

export interface VadConfig {
  /** RMS energy threshold multiplier above noise floor to detect speech. Default: 3.0 */
  speechThresholdMultiplier: number;
  /** Number of consecutive frames above threshold to confirm speech onset. Default: 3 */
  speechOnsetFrames: number;
  /** Number of consecutive frames below threshold to confirm speech offset. Default: 15 (~450ms) */
  speechOffsetFrames: number;
  /** Minimum speech segment duration in seconds. Default: 0.3 */
  minSpeechDurationSec: number;
  /** Maximum speech segment duration in seconds before forced split. Default: 30 */
  maxSpeechDurationSec: number;
  /** Noise floor adaptation rate (0.0 to 1.0, lower = slower adaptation). Default: 0.02 */
  noiseAdaptRate: number;
}

const DEFAULT_VAD_CONFIG: VadConfig = {
  speechThresholdMultiplier: 3.0,
  speechOnsetFrames: 3,
  speechOffsetFrames: 15,
  minSpeechDurationSec: 0.3,
  maxSpeechDurationSec: 30,
  noiseAdaptRate: 0.02,
};

const SAMPLE_RATE = 16000;
const FRAME_SIZE = 480; // 30ms at 16kHz
const BYTES_PER_SAMPLE = 2;
const FRAME_BYTES = FRAME_SIZE * BYTES_PER_SAMPLE;
const FRAME_DURATION_SEC = FRAME_SIZE / SAMPLE_RATE;

export class VoiceActivityDetector {
  private config: VadConfig;
  private noiseFloor = 200; // Initial conservative noise estimate (RMS of int16)
  private isSpeaking = false;
  private consecutiveAbove = 0;
  private consecutiveBelow = 0;
  private speechStartTime = 0;
  private totalSamplesProcessed = 0;
  private residualBuffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);

  constructor(config: Partial<VadConfig> = {}) {
    this.config = { ...DEFAULT_VAD_CONFIG, ...config };
  }

  /**
   * Current time position in the stream in seconds.
   */
  public get currentTimeSec(): number {
    return this.totalSamplesProcessed / SAMPLE_RATE;
  }

  /**
   * Whether the VAD currently considers speech to be active.
   */
  public get isActive(): boolean {
    return this.isSpeaking;
  }

  /**
   * Process a chunk of 16-bit signed PCM audio.
   * Returns VAD events (speech_start / speech_end) detected in this chunk.
   */
  public processChunk(pcmChunk: Buffer): VadEvent[] {
    const events: VadEvent[] = [];

    // Prepend any residual bytes from previous chunk
    const data =
      this.residualBuffer.length > 0 ? Buffer.concat([this.residualBuffer, pcmChunk]) : pcmChunk;

    let offset = 0;

    while (offset + FRAME_BYTES <= data.length) {
      const frameRms = this.computeFrameRms(data, offset);
      const frameTime = (this.totalSamplesProcessed + offset / BYTES_PER_SAMPLE) / SAMPLE_RATE;

      const threshold = this.noiseFloor * this.config.speechThresholdMultiplier;
      const isAboveThreshold = frameRms > threshold;

      if (!this.isSpeaking) {
        // Adapt noise floor only during silence (speech would corrupt the estimate)
        this.noiseFloor =
          this.noiseFloor * (1 - this.config.noiseAdaptRate) +
          frameRms * this.config.noiseAdaptRate;
        // Clamp noise floor to prevent it from going too low
        this.noiseFloor = Math.max(this.noiseFloor, 50);

        if (isAboveThreshold) {
          this.consecutiveAbove++;
          if (this.consecutiveAbove >= this.config.speechOnsetFrames) {
            this.isSpeaking = true;
            this.speechStartTime = frameTime - this.config.speechOnsetFrames * FRAME_DURATION_SEC;
            this.consecutiveAbove = 0;
            this.consecutiveBelow = 0;
            events.push({
              type: "speech_start",
              timestamp: Math.max(0, this.speechStartTime),
            });
          }
        } else {
          this.consecutiveAbove = 0;
        }
      } else {
        // Currently speaking
        const speechDuration = frameTime - this.speechStartTime;

        if (!isAboveThreshold) {
          this.consecutiveBelow++;
          if (this.consecutiveBelow >= this.config.speechOffsetFrames) {
            // End of speech
            const endTime = frameTime - (this.config.speechOffsetFrames - 1) * FRAME_DURATION_SEC;
            const duration = endTime - this.speechStartTime;
            if (duration >= this.config.minSpeechDurationSec) {
              events.push({
                type: "speech_end",
                timestamp: endTime,
              });
            }
            this.isSpeaking = false;
            this.consecutiveAbove = 0;
            this.consecutiveBelow = 0;
          }
        } else {
          this.consecutiveBelow = 0;
        }

        // Force-split very long segments
        if (speechDuration >= this.config.maxSpeechDurationSec) {
          events.push({
            type: "speech_end",
            timestamp: frameTime,
          });
          this.isSpeaking = false;
          this.consecutiveAbove = 0;
          this.consecutiveBelow = 0;
        }
      }

      offset += FRAME_BYTES;
    }

    // Track total samples for timestamp calculation
    const fullFrameBytes = offset;
    this.totalSamplesProcessed += fullFrameBytes / BYTES_PER_SAMPLE;

    // Save residual bytes for next chunk
    this.residualBuffer = data.subarray(offset);

    return events;
  }

  /**
   * Force-end any active speech segment (e.g., when user stops recording).
   */
  public flush(): VadEvent[] {
    if (this.isSpeaking) {
      this.isSpeaking = false;
      const endTime = this.currentTimeSec;
      if (endTime - this.speechStartTime >= this.config.minSpeechDurationSec) {
        return [{ type: "speech_end", timestamp: endTime }];
      }
    }
    return [];
  }

  /**
   * Reset the VAD state for a new session.
   */
  public reset(): void {
    this.noiseFloor = 200;
    this.isSpeaking = false;
    this.consecutiveAbove = 0;
    this.consecutiveBelow = 0;
    this.speechStartTime = 0;
    this.totalSamplesProcessed = 0;
    this.residualBuffer = Buffer.alloc(0);
  }

  /**
   * Compute RMS energy for a single 30ms frame of 16-bit PCM.
   */
  private computeFrameRms(buffer: Buffer, offset: number): number {
    let sumSquares = 0;
    for (let i = 0; i < FRAME_SIZE; i++) {
      const byteOffset = offset + i * BYTES_PER_SAMPLE;
      const sample = buffer.readInt16LE(byteOffset);
      sumSquares += sample * sample;
    }
    return Math.sqrt(sumSquares / FRAME_SIZE);
  }
}
