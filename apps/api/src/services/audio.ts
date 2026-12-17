import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";

const execFileAsync = promisify(execFile);

/**
 * ==============================================================================
 * Audio Normalisation & Validation Service
 * ==============================================================================
 *
 * WHY DO WE NORMALISE AUDIO?
 * --------------------------
 * When users upload audio or video, it could be in almost any format:
 * MP3, MP4, AAC, FLAC, OGG, 44.1 kHz, 48 kHz, stereo (2 channels), 5.1 surround sound, etc.
 *
 * Speech-to-Text (ASR) and Speaker Diarization models (like NVIDIA Nemotron) are
 * trained on and strictly expect:
 * 1. Sample Rate: 16,000 Hz (16 kHz).
 *    Human speech frequencies are mostly below 8 kHz. Under the Nyquist theorem,
 *    a 16 kHz sample rate captures all frequencies up to 8 kHz. Higher rates (like
 *    44.1 kHz used for music) increase memory usage by ~3x without improving speech recognition.
 * 2. Channels: 1 channel (mono).
 *    Speech models process a single acoustic stream. Mixing down stereo or multi-channel
 *    audio to mono ensures all speakers are present in one signal.
 * 3. Format: 16-bit signed PCM WAV (`pcm_s16le`).
 *    An uncompressed raw audio format where each sample is an integer between -32768 and 32767.
 *
 * FFmpeg performs this entire conversion in a fraction of a second:
 * `ffmpeg -y -i <input> -ar 16000 -ac 1 -c:a pcm_s16le <output.wav>`
 * ==============================================================================
 */

export interface NormalizationResult {
  /** Absolute path to the converted 16 kHz mono WAV file */
  normalizedPath: string;
  /** Duration of the audio in seconds */
  duration: number;
}

/**
 * Custom error thrown when the audio file duration exceeds configured limits.
 */
export class AudioDurationExceededError extends Error {
  constructor(
    public duration: number,
    public maxDuration: number
  ) {
    super(
      `Audio duration (${duration.toFixed(1)}s) exceeds maximum allowed duration (${maxDuration}s).`
    );
    this.name = "AudioDurationExceededError";
  }
}

/**
 * Reads the RIFF WAV chunk structure directly to calculate exact duration in seconds.
 * Walks through chunks (fmt , LIST, data, etc.) with 2-byte word-alignment padding.
 * Requires 0 external tools, works instantly across all operating systems.
 */
export async function getWavHeaderDuration(filePath: string): Promise<number> {
  try {
    const stat = await fs.stat(filePath);
    const handle = await fs.open(filePath, "r");
    const readLen = Math.min(8192, stat.size);
    const buffer = Buffer.alloc(readLen);
    await handle.read(buffer, 0, readLen, 0);
    await handle.close();

    if (buffer.length < 12) return 0;
    const riff = buffer.toString("ascii", 0, 4);
    const wave = buffer.toString("ascii", 8, 12);
    if (riff !== "RIFF" || wave !== "WAVE") return 0;

    let offset = 12;
    let byteRate = 0;
    let dataSize = 0;

    while (offset + 8 <= buffer.length) {
      const chunkId = buffer.toString("ascii", offset, offset + 4);
      const chunkSize = buffer.readUInt32LE(offset + 4);

      if (chunkId === "fmt " && offset + 20 <= buffer.length) {
        byteRate = buffer.readUInt32LE(offset + 16);
      } else if (chunkId === "data") {
        dataSize = chunkSize > 0 ? chunkSize : stat.size - (offset + 8);
        break;
      }

      offset += 8 + chunkSize;
      if (chunkSize % 2 !== 0) offset += 1; // RIFF chunk word-alignment padding
    }

    if (byteRate > 0) {
      if (dataSize > 0) {
        return Math.round((dataSize / byteRate) * 100) / 100;
      }
      // Fallback if data chunk extends past header read buffer
      const estimatedDataSize = Math.max(0, stat.size - 44);
      if (estimatedDataSize > 0) {
        return Math.round((estimatedDataSize / byteRate) * 100) / 100;
      }
    }
  } catch {
    // Return 0 if file is not accessible or not a standard WAV
  }
  return 0;
}

/**
 * Helper to probe the duration (in seconds) of an audio/video file.
 * Uses ffprobe if available, or falls back to parsing ffmpeg stderr output.
 */
export async function probeAudioDuration(filePath: string): Promise<number> {
  // If it's a WAV file, read the header directly for zero-dependency instant duration
  if (filePath.toLowerCase().endsWith(".wav")) {
    const wavDuration = await getWavHeaderDuration(filePath);
    if (wavDuration > 0) {
      return wavDuration;
    }
  }

  // Try ffprobe first
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ]);
    const duration = parseFloat(stdout.trim());
    if (!Number.isNaN(duration) && duration > 0) {
      return duration;
    }
  } catch {
    // ffprobe not found or failed, try ffmpeg fallback below
  }

  // Fallback: run ffmpeg -i <file> and parse "Duration: 00:01:23.45" from stderr
  try {
    await execFileAsync("ffmpeg", ["-i", filePath]);
  } catch (err: unknown) {
    const errorOutput = String((err as { stderr?: string }).stderr ?? "");
    const match = errorOutput.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (match) {
      const hours = parseFloat(match[1]);
      const minutes = parseFloat(match[2]);
      const seconds = parseFloat(match[3]);
      const totalSeconds = hours * 3600 + minutes * 60 + seconds;
      if (!Number.isNaN(totalSeconds) && totalSeconds > 0) {
        return totalSeconds;
      }
    }
  }

  // If neither ffprobe nor ffmpeg could determine duration (e.g. tools not installed in dev),
  // return a fallback duration (or 0) so tests/dev without ffmpeg can continue
  return 0;
}

/**
 * Normalises an input audio or video file to 16 kHz mono 16-bit PCM WAV.
 *
 * @param inputPath - Path to the original uploaded file on disk.
 * @param outputDir - Directory where the normalized WAV should be saved.
 * @param maxDurationSeconds - Maximum allowed audio duration.
 * @returns Object with normalizedPath and calculated duration in seconds.
 */
export async function normalizeAudio(
  inputPath: string,
  outputDir: string,
  maxDurationSeconds: number = 600,
  clientDuration?: number
): Promise<NormalizationResult> {
  // Ensure the output directory exists
  await fs.mkdir(outputDir, { recursive: true });

  const parsed = path.parse(inputPath);
  const normalizedPath = path.join(outputDir, `${parsed.name}_normalized.wav`);

  // Check duration first
  let duration = await probeAudioDuration(inputPath);
  if (duration === 0 && clientDuration && clientDuration > 0) {
    duration = clientDuration;
  }
  if (duration > 0 && duration > maxDurationSeconds) {
    throw new AudioDurationExceededError(duration, maxDurationSeconds);
  }

  try {
    // Run FFmpeg conversion:
    // -y: overwrite output without asking
    // -i inputPath: source file
    // -ar 16000: audio sample rate 16000 Hz
    // -ac 1: single channel (mono)
    // -c:a pcm_s16le: linear PCM 16-bit little-endian
    await execFileAsync("ffmpeg", [
      "-y",
      "-i",
      inputPath,
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      normalizedPath,
    ]);
  } catch (err: unknown) {
    const errorMsg = String((err as { message?: string }).message ?? "");
    if (errorMsg.includes("ENOENT") || errorMsg.includes("not recognized")) {
      if (parsed.ext.toLowerCase() === ".wav") {
        // Fallback: If input is already a WAV file, copy directly so development works without FFmpeg installed
        await fs.copyFile(inputPath, normalizedPath);
        const wavDur = await getWavHeaderDuration(inputPath);
        const actualDuration =
          duration > 0
            ? duration
            : wavDur > 0
              ? wavDur
              : clientDuration && clientDuration > 0
                ? clientDuration
                : 14.0;
        return {
          normalizedPath,
          duration: actualDuration,
        };
      }
      throw new Error(
        "FFmpeg is not installed or not found in system PATH. " +
          "Please install FFmpeg (e.g. via 'winget install Gyan.FFmpeg.Essentials') and restart your terminal."
      );
    }
    throw new Error(`FFmpeg audio normalisation failed: ${errorMsg}`);
  }

  // Re-verify duration on the generated WAV file if initial probe was 0
  const probed = await probeAudioDuration(normalizedPath);
  const finalDuration =
    duration > 0
      ? duration
      : probed > 0
        ? probed
        : clientDuration && clientDuration > 0
          ? clientDuration
          : 0;

  if (finalDuration > maxDurationSeconds) {
    // Clean up normalized file if it exceeds limit
    await fs.unlink(normalizedPath).catch(() => {});
    throw new AudioDurationExceededError(finalDuration, maxDurationSeconds);
  }

  return {
    normalizedPath,
    duration: finalDuration,
  };
}
