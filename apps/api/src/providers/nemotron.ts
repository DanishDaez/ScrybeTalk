import fs from "node:fs";
import path from "node:path";
import type {
  TranscriptionProvider,
  TranscriptionResult,
  TranscribeOptions,
  Turn,
  Word,
  SpeakerSegment,
} from "@transcribe/shared";
import { mergeWordsAndSpeakers } from "../merge/index.js";

/**
 * Interface representing raw response from the Python inference service.
 */
interface PythonInferenceResponse {
  language: string;
  words: Word[];
  speaker_segments: SpeakerSegment[];
}

export class NemotronProvider implements TranscriptionProvider {
  constructor(private inferenceUrl: string = "http://localhost:8000") {}

  async transcribe(audioPath: string, opts: TranscribeOptions = {}): Promise<TranscriptionResult> {
    const cleanBaseUrl = this.inferenceUrl.replace(/\/+$/, "");
    const targetUrl = `${cleanBaseUrl}/transcribe`;

    // 1. Read audio file from disk
    const resolvedPath = path.resolve(audioPath);
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Audio file not found: ${resolvedPath}`);
    }

    const fileBuffer = await fs.promises.readFile(resolvedPath);
    const fileName = path.basename(resolvedPath);
    const ext = path.extname(fileName).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".mp3": "audio/mpeg",
      ".m4a": "audio/mp4",
      ".ogg": "audio/ogg",
      ".flac": "audio/flac",
      ".webm": "audio/webm",
      ".wav": "audio/wav",
    };
    const mimeType = mimeMap[ext] ?? "audio/wav";

    // 2. Prepare multipart/form-data payload
    const formData = new FormData();
    const blob = new Blob([fileBuffer], { type: mimeType });
    formData.append("file", blob, fileName);
    formData.append("language", opts.language ?? "en-US");

    // 3. Send request to Python inference service
    let response: Response;
    try {
      response = await fetch(targetUrl, {
        method: "POST",
        body: formData,
      });
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Failed to connect to Nemotron inference service at ${cleanBaseUrl}: ${errorMsg}. ` +
          `Ensure the Python FastAPI service or Colab tunnel is running and reachable.`
      );
    }

    if (!response.ok) {
      let errorBody = await response.text().catch(() => "");
      if (
        errorBody.includes("<!DOCTYPE") ||
        errorBody.includes("<html") ||
        errorBody.includes("Cloudflare")
      ) {
        errorBody = `Inference endpoint returned HTTP ${response.status} (${response.statusText}). Cloudflare tunnel may be offline or expired.`;
      }
      throw new Error(
        `Inference service error (${response.status} ${response.statusText}): ${errorBody}`
      );
    }

    const data = (await response.json()) as PythonInferenceResponse;
    const wordsCount = data.words?.length ?? 0;
    const segmentsCount = data.speaker_segments?.length ?? 0;
    console.log(
      `[NemotronProvider] Inference response received: ${wordsCount} words, ${segmentsCount} speaker segments.`
    );

    // 4. Merge words and speaker segments into turns
    let turns: Turn[];
    try {
      turns = mergeWordsAndSpeakers(data.words, data.speaker_segments);
      const uniqueSpeakers = [...new Set(turns.map((t) => t.speaker))];
      console.log(
        `[NemotronProvider] Merged into ${turns.length} turns across ${uniqueSpeakers.length} speaker(s): ${uniqueSpeakers.map((s) => `S${s + 1}`).join(", ")}`
      );
    } catch (err: unknown) {
      console.warn(
        `[NemotronProvider] mergeWordsAndSpeakers encountered an issue, using fallback turns:`,
        err instanceof Error ? err.message : String(err)
      );
      turns = this.buildFallbackTurns(data.words, data.speaker_segments);
    }

    return {
      language: data.language ?? opts.language ?? "en-US",
      turns,
      words: data.words,
    };
  }

  /**
   * Fallback merge logic used while the owner is completing Learning Task 1.
   */
  private buildFallbackTurns(words: Word[], segments: SpeakerSegment[]): Turn[] {
    if (!words || words.length === 0) {
      return [];
    }

    // Assign speaker from segment based on midpoint
    const annotated = words.map((w) => {
      const mid = (w.start + w.end) / 2;
      const matched = segments.find((s) => s.start <= mid && mid <= s.end);
      const speaker = matched ? matched.speaker : 0;
      return { ...w, speaker };
    });

    const turns: Turn[] = [];
    for (const w of annotated) {
      if (turns.length > 0 && turns[turns.length - 1].speaker === w.speaker) {
        turns[turns.length - 1].text += ` ${w.word}`;
        turns[turns.length - 1].end = w.end;
      } else {
        turns.push({
          speaker: w.speaker,
          start: w.start,
          end: w.end,
          text: w.word,
        });
      }
    }
    return turns;
  }
}
