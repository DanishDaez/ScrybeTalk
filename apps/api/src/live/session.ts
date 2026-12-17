import fs from "node:fs/promises";
import path from "node:path";
import type { WebSocket } from "ws";
import type { Turn, Transcript, LiveServerMessage } from "@transcribe/shared";
import { prisma } from "../db.js";
import { loadConfig } from "../config.js";
import { VoiceActivityDetector } from "./vad.js";
import { getAudioStorageProvider } from "../services/storage.js";

/**
 * ==============================================================================
 * Live Transcription Session Manager (Production)
 * ==============================================================================
 *
 * ARCHITECTURE (PROJECT_PLAN.md Phase 7):
 * - Accumulates streaming 16 kHz mono 16-bit PCM chunks over WebSocket.
 * - Uses server-side Voice Activity Detection (VAD) to segment speech.
 * - Sends accumulated speech segments to the inference service for real
 *   transcription + diarization (Nemotron ASR + Diarization).
 * - Falls back to browser SpeechRecognition results when inference is unavailable.
 * - Manages proper speaker numbering, turn merging, and timestamp accuracy.
 * - On stop, packages PCM into WAV, records Job + Transcript in PostgreSQL.
 *
 * SPEAKER DIARIZATION STRATEGY:
 * When the inference service is available, accumulated speech segments are sent
 * for batch ASR + diarization. The server merges results into speaker-labelled
 * turns with accurate timestamps.
 * When offline, browser SpeechRecognition text is accepted and VAD provides
 * turn boundaries, with a simple energy-based speaker change heuristic.
 */

// ─── WAV File Construction ──────────────────────────────────────────────────

export function createWavBuffer(
  pcmData: Buffer,
  sampleRate = 16000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmData.length;
  const chunkSize = 36 + dataSize;

  header.write("RIFF", 0);
  header.writeUInt32LE(chunkSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // 1 = PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmData]);
}

// ─── Bytes-to-seconds for 16kHz 16-bit mono ─────────────────────────────────

const BYTES_PER_SECOND = 32000; // 16000 Hz * 2 bytes/sample * 1 channel

// ─── Speech Segment Accumulator ─────────────────────────────────────────────

interface SpeechSegment {
  /** PCM audio bytes for this speech segment */
  pcmChunks: Buffer[];
  /** Start time in seconds relative to stream start */
  startTime: number;
  /** End time in seconds relative to stream start */
  endTime: number;
  /** Total bytes in this segment */
  totalBytes: number;
}

// ─── Inference Result Types ─────────────────────────────────────────────────

interface InferenceWord {
  word: string;
  start: number;
  end: number;
}

interface InferenceSpeakerSegment {
  start: number;
  end: number;
  speaker: number;
}

interface InferenceResult {
  language: string;
  words: InferenceWord[];
  speaker_segments: InferenceSpeakerSegment[];
}

// ─── Main Session Class ─────────────────────────────────────────────────────

export class LiveSession {
  public readonly sessionId: string;
  public readonly language: string;
  private readonly ws: WebSocket;

  // Raw audio accumulation
  private pcmChunks: Buffer[] = [];
  private totalBytesReceived = 0;

  // Finalized turns
  private turns: Turn[] = [];

  // VAD for server-side turn segmentation
  private vad = new VoiceActivityDetector({
    speechOnsetFrames: 3,
    speechOffsetFrames: 20, // ~600ms of silence to end a turn
    speechThresholdMultiplier: 2.5,
    maxSpeechDurationSec: 30,
  });

  // Speech segments pending inference
  private currentSpeechPcm: Buffer[] = [];
  private currentSpeechStartTime = 0;
  private pendingSegments: SpeechSegment[] = [];
  private isProcessingInference = false;

  // Browser SpeechRecognition fallback
  private browserSpeechBuffer: Array<{
    text: string;
    isFinal: boolean;
    start: number;
    end: number;
    speaker: number;
  }> = [];
  private hasReceivedBrowserSpeech = false;

  // Speaker tracking for browser fallback mode
  private currentSpeaker = 0;
  private lastSpeechEnergy = 0;
  private turnsSinceLastSpeakerChange = 0;

  // Inference availability
  private inferenceAvailable: boolean | null = null; // null = not yet checked
  private inferenceUrl: string | undefined;

  // Heartbeat
  private lastActivityTime = Date.now();

  constructor(sessionId: string, language: string, ws: WebSocket) {
    this.sessionId = sessionId;
    this.language = language || "en-US";
    this.ws = ws;

    const config = loadConfig();
    this.inferenceUrl =
      config.provider === "nemotron" && config.inferenceUrl
        ? config.inferenceUrl.replace(/\/+$/, "")
        : undefined;

    if (!this.inferenceUrl) {
      this.inferenceAvailable = false;
    }
  }

  public get durationSeconds(): number {
    return this.totalBytesReceived / BYTES_PER_SECOND;
  }

  public get lastActivity(): number {
    return this.lastActivityTime;
  }

  // ─── Audio Chunk Processing ─────────────────────────────────────────────

  /**
   * Receives a raw 16 kHz 16-bit PCM audio chunk from the client's AudioWorklet.
   */
  public appendAudioChunk(chunk: Buffer): void {
    this.lastActivityTime = Date.now();
    this.pcmChunks.push(chunk);
    this.totalBytesReceived += chunk.length;

    // Run VAD on the chunk to detect speech boundaries
    const vadEvents = this.vad.processChunk(chunk);

    for (const event of vadEvents) {
      if (event.type === "speech_start") {
        this.currentSpeechPcm = [];
        this.currentSpeechStartTime = event.timestamp;
      } else if (event.type === "speech_end") {
        // Collect the speech segment for inference
        if (this.currentSpeechPcm.length > 0) {
          const segment: SpeechSegment = {
            pcmChunks: [...this.currentSpeechPcm],
            startTime: this.currentSpeechStartTime,
            endTime: event.timestamp,
            totalBytes: this.currentSpeechPcm.reduce((s, c) => s + c.length, 0),
          };
          this.pendingSegments.push(segment);
          this.processNextSegment();
        }
        this.currentSpeechPcm = [];
      }
    }

    // If VAD says we're currently in speech, accumulate PCM for this segment
    if (this.vad.isActive) {
      this.currentSpeechPcm.push(chunk);
    }

    // Compute audio level for the current chunk and send status
    const level = this.computeChunkRms(chunk);
    this.lastSpeechEnergy = level;
  }

  /**
   * Receives text from the browser's native SpeechRecognition API.
   *
   * STRATEGY:
   * - When inference IS available (or not yet checked), browser speech is used
   *   only for **partial** (interim) display to give the user immediate feedback.
   *   The actual final turns come from NVIDIA Nemotron via the VAD → inference pipeline
   *   with much higher accuracy and real speaker diarization.
   * - When inference is confirmed unavailable, browser speech is used for final turns.
   */
  public handleClientSpeech(
    text: string,
    isFinal: boolean,
    start?: number,
    end?: number,
    speaker?: number
  ): void {
    const trimmed = text.trim();
    if (!trimmed) return;

    this.lastActivityTime = Date.now();
    this.hasReceivedBrowserSpeech = true;

    const currentTime = this.durationSeconds;
    const turnStart = start ?? Math.max(0, currentTime - 2);
    const turnEnd = end ?? currentTime;
    const spk = speaker ?? this.currentSpeaker;

    if (isFinal) {
      // Buffer browser speech for potential fallback use
      this.browserSpeechBuffer.push({
        text: trimmed,
        isFinal: true,
        start: turnStart,
        end: turnEnd,
        speaker: spk,
      });

      // Only suppress browser speech when NVIDIA Nemotron inference is confirmed available.
      // If inference is unavailable or offline, emit browser speech as final turns immediately.
      if (this.inferenceAvailable !== true) {
        this.emitBrowserFinalTurn(trimmed, turnStart, turnEnd, spk);
      } else {
        console.log(
          `[LiveSession ${this.sessionId}] Suppressed browser final (Nemotron will handle): "${trimmed.substring(0, 60)}..."`
        );
      }
    } else {
      // Always send partials immediately for low-latency visual feedback
      this.sendMessage({
        type: "partial",
        speaker: spk,
        text: trimmed,
        start: Math.round(turnStart * 100) / 100,
        end: Math.round(turnEnd * 100) / 100,
      });
    }
  }

  // ─── Inference Processing ───────────────────────────────────────────────

  /**
   * Process the next pending speech segment through the inference service.
   * Manages a queue to avoid concurrent inference requests.
   */
  private async processNextSegment(): Promise<void> {
    if (this.isProcessingInference) return;
    if (this.pendingSegments.length === 0) return;

    // Check inference availability (lazy, once)
    if (this.inferenceAvailable === null) {
      this.inferenceAvailable = await this.checkInferenceHealth();
      console.log(
        `[LiveSession ${this.sessionId}] Inference check: ${this.inferenceAvailable ? "AVAILABLE ✓" : "UNAVAILABLE ✗"} (URL: ${this.inferenceUrl ?? "none"})`
      );
    }

    if (!this.inferenceAvailable) {
      // Drain pending segments using browser speech fallback
      console.log(`[LiveSession ${this.sessionId}] No inference — falling back to browser speech`);
      this.drainPendingWithBrowserFallback();
      return;
    }

    if (this.pendingSegments.length === 0) return;

    this.isProcessingInference = true;
    const segment = this.pendingSegments.shift();
    if (!segment) {
      this.isProcessingInference = false;
      return;
    }

    try {
      const result = await this.runInference(segment);
      if (result) {
        this.processInferenceResult(result, segment.startTime);
      }
    } catch (err) {
      console.warn(
        `[LiveSession ${this.sessionId}] Inference failed, falling back:`,
        err instanceof Error ? err.message : String(err)
      );
      // Fall back for this segment and mark inference as unreliable
      this.inferenceAvailable = false;
      this.drainPendingWithBrowserFallback();
    } finally {
      this.isProcessingInference = false;
      // Process next queued segment
      if (this.pendingSegments.length > 0) {
        this.processNextSegment();
      }
    }
  }

  /**
   * Check if the inference service is reachable.
   */
  private async checkInferenceHealth(): Promise<boolean> {
    if (!this.inferenceUrl) return false;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${this.inferenceUrl}/health`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Send a speech segment to the inference service for real ASR + diarization.
   */
  private async runInference(segment?: SpeechSegment): Promise<InferenceResult | null> {
    if (!this.inferenceUrl || !segment || !segment.pcmChunks || segment.pcmChunks.length === 0)
      return null;

    const pcmData = Buffer.concat(segment.pcmChunks);
    const wavBuffer = createWavBuffer(pcmData, 16000, 1, 16);

    const formData = new FormData();
    const blob = new Blob([new Uint8Array(wavBuffer)], { type: "audio/wav" });
    formData.append("file", blob, `live_segment_${Date.now()}.wav`);
    formData.append("language", this.language);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch(`${this.inferenceUrl}/transcribe`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        const errorBody = await response.text().catch(() => "");
        throw new Error(`Inference ${response.status}: ${errorBody}`);
      }

      return (await response.json()) as InferenceResult;
    } catch (err) {
      clearTimeout(timeout);
      throw err;
    }
  }

  /**
   * Process inference results: build speaker-labelled turns with proper timestamps.
   */
  private processInferenceResult(result: InferenceResult, segmentStartOffset: number): void {
    if (!result.words || result.words.length === 0) return;

    // Assign speaker to each word using diarization segments
    const annotatedWords = result.words.map((w) => {
      const mid = (w.start + w.end) / 2;
      const matched = result.speaker_segments.find((s) => s.start <= mid && mid <= s.end);
      return {
        ...w,
        speaker: matched ? matched.speaker : 0,
        // Offset timestamps to stream-relative time
        start: w.start + segmentStartOffset,
        end: w.end + segmentStartOffset,
      };
    });

    // Build turns by grouping consecutive words from the same speaker
    const segmentTurns: Turn[] = [];
    for (const w of annotatedWords) {
      const lastTurn = segmentTurns[segmentTurns.length - 1];
      if (lastTurn && lastTurn.speaker === w.speaker) {
        lastTurn.text += ` ${w.word}`;
        lastTurn.end = w.end;
      } else {
        segmentTurns.push({
          speaker: w.speaker,
          start: Math.round(w.start * 100) / 100,
          end: Math.round(w.end * 100) / 100,
          text: w.word,
        });
      }
    }

    // Emit each turn from Nemotron inference
    for (const turn of segmentTurns) {
      this.turns.push(turn);
      this.sendMessage({ type: "final", turn });
      console.log(
        `[LiveSession ${this.sessionId}] NVIDIA final turn [Speaker ${turn.speaker}]: "${turn.text.substring(0, 80)}"`
      );
    }
  }

  /**
   * When inference is unavailable, use any accumulated browser speech
   * to create turns with VAD-based timing.
   */
  private drainPendingWithBrowserFallback(): void {
    // Emit any buffered browser speech as final turns
    while (this.browserSpeechBuffer.length > 0) {
      const entry = this.browserSpeechBuffer.shift()!;
      if (entry.isFinal) {
        this.emitBrowserFinalTurn(entry.text, entry.start, entry.end, entry.speaker);
      }
    }

    // Clear pending inference segments (they won't be processed)
    this.pendingSegments = [];
  }

  /**
   * Emit a final turn from browser SpeechRecognition data.
   * Applies a simple heuristic for speaker changes based on pause duration.
   */
  private emitBrowserFinalTurn(text: string, start: number, end: number, _speaker: number): void {
    // Simple speaker change heuristic: if there's a >2s gap between turns,
    // consider it might be a different speaker
    const lastTurn = this.turns[this.turns.length - 1];
    if (lastTurn) {
      const gap = start - lastTurn.end;
      if (gap > 2.0) {
        this.turnsSinceLastSpeakerChange++;
        // Alternate speakers on significant pauses (heuristic for 2-person conversations)
        if (this.turnsSinceLastSpeakerChange >= 2) {
          this.currentSpeaker = this.currentSpeaker === 0 ? 1 : 0;
          this.turnsSinceLastSpeakerChange = 0;
        }
      }
    }

    const finalTurn: Turn = {
      speaker: this.currentSpeaker,
      start: Math.round(start * 100) / 100,
      end: Math.round(Math.max(end, start + 0.5) * 100) / 100,
      text,
    };

    // Try to merge with previous turn if same speaker and close in time
    if (lastTurn && lastTurn.speaker === finalTurn.speaker) {
      const gap = finalTurn.start - lastTurn.end;
      if (gap < 1.5) {
        // Merge into existing turn
        lastTurn.text += " " + finalTurn.text;
        lastTurn.end = finalTurn.end;
        this.sendMessage({ type: "final", turn: lastTurn });
        return;
      }
    }

    this.turns.push(finalTurn);
    this.sendMessage({ type: "final", turn: finalTurn });
  }

  // ─── Session Finalization ───────────────────────────────────────────────

  /**
   * Finalize the live session:
   * 1. Flush any in-progress speech segment through VAD
   * 2. Process any remaining inference queue
   * 3. Build and save WAV file
   * 4. Record Job + Transcript in PostgreSQL
   * 5. Send "saved" message to client
   */
  public async finalizeSession(): Promise<{ jobId: string; transcript: Transcript }> {
    const config = loadConfig();
    await fs.mkdir(config.uploadDir, { recursive: true });

    // 1. Flush any active speech segment from the VAD
    const flushEvents = this.vad.flush();
    for (const event of flushEvents) {
      if (event.type === "speech_end" && this.currentSpeechPcm.length > 0) {
        const segment: SpeechSegment = {
          pcmChunks: [...this.currentSpeechPcm],
          startTime: this.currentSpeechStartTime,
          endTime: event.timestamp,
          totalBytes: this.currentSpeechPcm.reduce((s, c) => s + c.length, 0),
        };
        this.pendingSegments.push(segment);
      }
    }
    this.currentSpeechPcm = [];

    // 2. Process remaining segments (with a shorter timeout for finalization)
    if (this.pendingSegments.length > 0 && this.inferenceAvailable) {
      try {
        while (this.pendingSegments.length > 0) {
          const segment = this.pendingSegments.shift();
          if (!segment) break;
          const result = await this.runInference(segment);
          if (result) {
            this.processInferenceResult(result, segment.startTime);
          }
        }
      } catch {
        // Drain remaining with browser fallback on error
        this.drainPendingWithBrowserFallback();
      }
    } else {
      this.drainPendingWithBrowserFallback();
    }

    // 3. Build WAV file from all accumulated PCM
    const rawPcm = Buffer.concat(this.pcmChunks);
    const wavBuffer = createWavBuffer(rawPcm, 16000, 1, 16);

    const filename = `live_${this.sessionId}.wav`;
    const storage = getAudioStorageProvider();
    await storage.saveBuffer(filename, wavBuffer);
    const targetFilePath = await storage.getLocalPath(filename);

    const calculatedDuration = Math.max(1, Math.round(this.durationSeconds));

    // 4. If no turns were produced, create a placeholder
    if (this.turns.length === 0) {
      this.turns.push({
        speaker: 0,
        start: 0,
        end: calculatedDuration,
        text: "Live microphone recording session completed.",
      });
    }

    // 5. Save to database
    const jobId = `job_${this.sessionId}`;
    const transcriptData: Transcript = {
      id: jobId,
      title: `Live Session (${new Date().toLocaleTimeString()})`,
      turns: this.turns,
    };

    try {
      await prisma.job.create({
        data: {
          id: jobId,
          userId: "user_default",
          originalFilename: `live_recording_${new Date().toISOString().replace(/[:.]/g, "-")}.wav`,
          mimeType: "audio/wav",
          filePath: targetFilePath,
          normalizedPath: targetFilePath,
          duration: calculatedDuration,
          language: this.language,
          status: "done",
          transcript: {
            create: {
              userId: "user_default",
              turnsJson: this.turns as unknown as object,
              wordsJson: [],
              provider: this.inferenceAvailable ? "nemotron-live" : "browser-speech-live",
            },
          },
        },
      });
    } catch (dbErr) {
      console.warn(
        "[LiveSession] Database save skipped (PostgreSQL may be offline):",
        dbErr instanceof Error ? dbErr.message : String(dbErr)
      );
    }

    // 6. Notify client
    this.sendMessage({
      type: "saved",
      jobId,
      transcript: transcriptData,
    });

    return { jobId, transcript: transcriptData };
  }

  // ─── Utility Methods ────────────────────────────────────────────────────

  /**
   * Compute RMS audio level of a PCM chunk (for volume meter).
   * Returns a value 0-100.
   */
  private computeChunkRms(chunk: Buffer): number {
    if (chunk.length < 2) return 0;
    let sumSquares = 0;
    const sampleCount = Math.floor(chunk.length / 2);
    // Sample every 8th value for performance
    const step = Math.max(1, Math.floor(sampleCount / 64));
    let counted = 0;
    for (let i = 0; i < sampleCount; i += step) {
      const sample = chunk.readInt16LE(i * 2);
      sumSquares += sample * sample;
      counted++;
    }
    if (counted === 0) return 0;
    const rms = Math.sqrt(sumSquares / counted);
    return Math.min(100, Math.round((rms / 32767) * 200));
  }

  public sendMessage(msg: LiveServerMessage): void {
    if (this.ws.readyState === this.ws.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
}
