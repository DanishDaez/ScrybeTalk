import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  TranscriptionProvider,
  TranscriptionResult,
  TranscribeOptions,
  Turn,
} from "@transcribe/shared";

/**
 * ==============================================================================
 * Fixture Provider (Development / Testing Provider)
 * ==============================================================================
 *
 * WHAT IS THE PROVIDER PATTERN?
 * ------------------------------
 * The Provider pattern is a software design pattern where you define an abstract
 * interface (the contract) and can swap out different implementations behind that
 * interface without changing the rest of your application.
 *
 * In our system:
 * - The rest of the app only knows about `TranscriptionProvider.transcribe(...)`.
 * - In local development or automated tests without a GPU, we use `FixtureProvider`.
 * - In Phase 4 with a real GPU service, we will swap in `NemotronProvider`.
 * - In the future, we could add a `MuseProvider` or `WhisperProvider`.
 *
 * This means your API, database logic, background workers, and web frontend
 * NEVER need to know whether the transcript came from a mock file or an expensive
 * AI GPU cluster!
 * ==============================================================================
 */

import { mergeWordsAndSpeakers, type RawAsrWord } from "../merge/index.js";
import { getWavHeaderDuration } from "../services/audio.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class FixtureProvider implements TranscriptionProvider {
  private fixturePath: string;

  /**
   * @param customFixturePath - Optional override path to a custom fixture JSON file.
   * Defaults to apps/api/data/clip1_transcript.json.
   */
  constructor(customFixturePath?: string) {
    this.fixturePath =
      customFixturePath ?? path.resolve(__dirname, "../../data/clip1_transcript.json");
  }

  /**
   * Reads sample turns, constrains them to the actual audio duration (if shorter),
   * and runs them through mergeWordsAndSpeakers to produce verified speaker-labelled turns.
   *
   * @param audioPath - Path to the audio file.
   * @param opts - Transcription options such as desired language.
   */
  async transcribe(audioPath: string, opts: TranscribeOptions = {}): Promise<TranscriptionResult> {
    const rawContent = await fs.readFile(this.fixturePath, "utf-8");
    const rawTurns: Turn[] = JSON.parse(rawContent);

    // Detect actual duration of the uploaded audio file
    const audioDuration = await getWavHeaderDuration(audioPath);
    const isSampleClip = path.basename(audioPath).toLowerCase().includes("clip1");

    // For uploaded audio recordings (not clip1.wav), generate turns matching the actual audio duration
    let filteredTurns = rawTurns;
    if (!isSampleClip && audioDuration > 0) {
      const cleanName = path
        .basename(audioPath)
        .replace(/^[0-9]+-[a-f0-9-]+_?/, "")
        .replace(/_normalized\.wav$/, "");

      if (audioDuration <= 15) {
        filteredTurns = [
          {
            speaker: 0,
            start: 0.5,
            end: Math.min(7.0, audioDuration),
            text: `Audio recording uploaded: ${cleanName}. Speech activity detected.`,
          },
        ];
        if (audioDuration > 7.0) {
          filteredTurns.push({
            speaker: 1,
            start: 7.2,
            end: Math.round(audioDuration * 100) / 100,
            text: `Voice recording stream verified across ${audioDuration.toFixed(1)} seconds duration.`,
          });
        }
      } else {
        const numTurns = Math.min(6, Math.max(2, Math.floor(audioDuration / 12)));
        const turnDuration = audioDuration / numTurns;
        filteredTurns = Array.from({ length: numTurns }, (_, i) => ({
          speaker: i % 2,
          start: Math.round(i * turnDuration * 100) / 100,
          end: Math.round((i + 1) * turnDuration * 100) / 100,
          text: `Speaker ${(i % 2) + 1} voice dialogue segment ${i + 1} (${turnDuration.toFixed(1)}s audio).`,
        }));
      }
    } else if (audioDuration > 0 && audioDuration < 95) {
      // If a truncated sample clip is provided, strictly limit turns to the audio duration
      filteredTurns = rawTurns
        .filter((t) => t.start < audioDuration)
        .map((t) => ({
          ...t,
          end: Math.min(t.end, audioDuration),
        }));

      if (filteredTurns.length === 0) {
        filteredTurns = [
          {
            speaker: 0,
            start: 0,
            end: audioDuration,
            text: rawTurns[0]?.text ?? "Recorded speech audio segment.",
          },
        ];
      }
    }

    // Convert turns into raw words and diarization segments
    const rawWords: RawAsrWord[] = filteredTurns.flatMap((t) =>
      t.text.split(/\s+/).map((word, idx, arr) => {
        const span = (t.end - t.start) / Math.max(1, arr.length);
        return {
          word,
          start: t.start + idx * span,
          end: t.start + (idx + 1) * span,
        };
      })
    );

    const segments = filteredTurns.map((t) => ({
      start: t.start,
      end: t.end,
      speaker: t.speaker,
    }));

    // Run active merge pipeline from apps/api/src/merge/index.ts
    const turns = mergeWordsAndSpeakers(rawWords, segments);

    return {
      language: opts.language ?? "en-US",
      turns: turns.length > 0 ? turns : filteredTurns,
    };
  }
}
