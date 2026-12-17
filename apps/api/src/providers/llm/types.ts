import type { Turn, TranscriptAnalysis } from "@transcribe/shared";

/**
 * ==============================================================================
 * LLM Provider Interface and Translation/Analysis Types
 * ==============================================================================
 *
 * ARCHITECTURAL DESIGN (PROJECT_PLAN.md Phases 6 & 8):
 * -----------------------------------------------------
 * The LLMProvider interface abstracts the underlying model provider (Google Gemini,
 * Anthropic Claude, OpenAI, or local Fixture).
 *
 * Translation Rules:
 * 1. Timestamps (`start`, `end`) and speaker IDs (`speaker`) MUST NEVER be modified
 *    by the LLM. Only the `text` attribute is translated.
 * 2. To ensure conversational continuity, turns are submitted with surrounding
 *    dialogue context.
 * 3. The LLM must output structured JSON with `{ index, text }` which is validated
 *    against our strict schema before merging back into turns.
 *
 * Insights & Analysis Rules (Phase 8):
 * 1. Structured output containing: overview, topics, per-speaker key points,
 *    decisions, action items, and open questions.
 * 2. EVERY claim must cite a timestamp (or segment ID) that links directly to audio.
 * 3. Map-reduce over ~10-minute windows for long transcripts.
 */

export interface TranslateOptions {
  sourceLanguage?: string;
  targetLanguage: string;
}

export interface AnalyzeOptions {
  jobTitle?: string;
}

export interface LLMProvider {
  /**
   * Translates a list of speaker-labelled turns into the requested target language.
   *
   * @param turns - Original speaker turns
   * @param opts - Translation options including source and target language codes
   * @returns Translated turns with identical speaker numbers and timestamps
   */
  translateTurns(turns: Turn[], opts: TranslateOptions): Promise<Turn[]>;

  /**
   * Generates structured insights from speaker turns, requiring timestamps on every claim.
   *
   * @param turns - Speaker turns to analyze
   * @param opts - Analysis options including optional job title
   * @returns Validated TranscriptAnalysis
   */
  analyzeTranscript(turns: Turn[], opts?: AnalyzeOptions): Promise<TranscriptAnalysis>;
}

/**
 * Custom error thrown when the LLM returns invalid JSON or violates the output schema.
 */
export class TranslationValidationError extends Error {
  constructor(
    message: string,
    public readonly rawOutput?: string
  ) {
    super(message);
    this.name = "TranslationValidationError";
  }
}

export interface TranslatedItem {
  index: number;
  text: string;
}

/**
 * Validates and parses the structured JSON returned by an LLM translator.
 *
 * Requirements:
 * 1. Must be valid JSON.
 * 2. Must be an array of objects.
 * 3. Array length must match `expectedCount`.
 * 4. Each item must contain a numeric `index` (0-indexed) and string `text`.
 *
 * @throws TranslationValidationError if validation fails
 */
export function validateTranslatedTurnsJson(
  rawJson: string,
  expectedCount: number
): TranslatedItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new TranslationValidationError(
      `Failed to parse LLM translation response as JSON: ${err instanceof Error ? err.message : String(err)}`,
      rawJson
    );
  }

  // If the model wrapped the result in an object like { "translations": [...] } or { "turns": [...] }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.translations)) {
      parsed = record.translations;
    } else if (Array.isArray(record.turns)) {
      parsed = record.turns;
    }
  }

  if (!Array.isArray(parsed)) {
    throw new TranslationValidationError(
      "LLM response must be a JSON array of translated items.",
      rawJson
    );
  }

  if (parsed.length !== expectedCount) {
    throw new TranslationValidationError(
      `LLM response turn count mismatch: expected ${expectedCount} items, but received ${parsed.length}.`,
      rawJson
    );
  }

  const items: TranslatedItem[] = [];
  const seenIndices = new Set<number>();

  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!item || typeof item !== "object") {
      throw new TranslationValidationError(`Item at index ${i} is not a valid object.`, rawJson);
    }

    const { index, text } = item as Record<string, unknown>;

    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= expectedCount
    ) {
      throw new TranslationValidationError(
        `Item at index ${i} has invalid 'index': expected integer between 0 and ${expectedCount - 1}, received ${index}.`,
        rawJson
      );
    }

    if (seenIndices.has(index)) {
      throw new TranslationValidationError(
        `Duplicate turn index ${index} in LLM response.`,
        rawJson
      );
    }
    seenIndices.add(index);

    if (typeof text !== "string") {
      throw new TranslationValidationError(
        `Item at index ${i} has non-string 'text': received ${typeof text}.`,
        rawJson
      );
    }

    items.push({ index, text: text.trim() });
  }

  // Sort items by index to guarantee correct ordering
  items.sort((a, b) => a.index - b.index);

  return items;
}

/**
 * Custom error thrown when LLM analysis output fails schema validation.
 */
export class AnalysisValidationError extends Error {
  constructor(
    message: string,
    public readonly rawOutput?: string
  ) {
    super(message);
    this.name = "AnalysisValidationError";
  }
}

/**
 * Validates and parses structured JSON for TranscriptAnalysis.
 * Enforces that every insight claim contains a valid numerical timestamp.
 */
export function validateTranscriptAnalysisJson(rawJson: string): TranscriptAnalysis {
  let parsed: unknown;
  try {
    // Strip markdown code fences if LLM wrapped output in ```json ... ```
    const cleaned = rawJson
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    parsed = JSON.parse(cleaned);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new AnalysisValidationError(`LLM response is not valid JSON: ${msg}`, rawJson);
  }

  if (!parsed || typeof parsed !== "object") {
    throw new AnalysisValidationError("Analysis output must be a JSON object.", rawJson);
  }

  const p = parsed as Record<string, unknown>;

  if (typeof p.overview !== "string" || !p.overview.trim()) {
    throw new AnalysisValidationError(
      "Analysis output must include a non-empty 'overview'.",
      rawJson
    );
  }

  if (!Array.isArray(p.topics)) {
    throw new AnalysisValidationError("Analysis output must include a 'topics' array.", rawJson);
  }
  for (let i = 0; i < p.topics.length; i++) {
    const t = p.topics[i] as Record<string, unknown>;
    if (
      !t ||
      typeof t.title !== "string" ||
      typeof t.summary !== "string" ||
      typeof t.timestamp !== "number"
    ) {
      throw new AnalysisValidationError(
        `Topic at index ${i} must have title, summary, and numeric timestamp.`,
        rawJson
      );
    }
  }

  if (!Array.isArray(p.speakerKeyPoints)) {
    throw new AnalysisValidationError(
      "Analysis output must include 'speakerKeyPoints' array.",
      rawJson
    );
  }
  for (let i = 0; i < p.speakerKeyPoints.length; i++) {
    const sp = p.speakerKeyPoints[i] as Record<string, unknown>;
    if (!sp || typeof sp.speaker !== "number" || !Array.isArray(sp.points)) {
      throw new AnalysisValidationError(
        `Speaker insight at index ${i} must have numeric speaker and points array.`,
        rawJson
      );
    }
    for (let j = 0; j < sp.points.length; j++) {
      const pt = sp.points[j] as Record<string, unknown>;
      if (!pt || typeof pt.point !== "string" || typeof pt.timestamp !== "number") {
        throw new AnalysisValidationError(
          `Speaker ${sp.speaker} point at index ${j} must have point string and numeric timestamp.`,
          rawJson
        );
      }
    }
  }

  if (!Array.isArray(p.decisions)) {
    throw new AnalysisValidationError("Analysis output must include 'decisions' array.", rawJson);
  }
  for (let i = 0; i < p.decisions.length; i++) {
    const d = p.decisions[i] as Record<string, unknown>;
    if (!d || typeof d.decision !== "string" || typeof d.timestamp !== "number") {
      throw new AnalysisValidationError(
        `Decision at index ${i} must have decision string and numeric timestamp.`,
        rawJson
      );
    }
  }

  if (!Array.isArray(p.actionItems)) {
    throw new AnalysisValidationError("Analysis output must include 'actionItems' array.", rawJson);
  }
  for (let i = 0; i < p.actionItems.length; i++) {
    const a = p.actionItems[i] as Record<string, unknown>;
    if (!a || typeof a.item !== "string" || typeof a.timestamp !== "number") {
      throw new AnalysisValidationError(
        `Action item at index ${i} must have item string and numeric timestamp.`,
        rawJson
      );
    }
  }

  if (!Array.isArray(p.openQuestions)) {
    throw new AnalysisValidationError(
      "Analysis output must include 'openQuestions' array.",
      rawJson
    );
  }
  for (let i = 0; i < p.openQuestions.length; i++) {
    const q = p.openQuestions[i] as Record<string, unknown>;
    if (!q || typeof q.question !== "string" || typeof q.timestamp !== "number") {
      throw new AnalysisValidationError(
        `Open question at index ${i} must have question string and numeric timestamp.`,
        rawJson
      );
    }
  }

  return {
    overview: p.overview.trim(),
    topics: p.topics.map((t) => {
      const item = t as Record<string, unknown>;
      return {
        title: String(item.title).trim(),
        summary: String(item.summary).trim(),
        timestamp: Number(item.timestamp),
      };
    }),
    speakerKeyPoints: p.speakerKeyPoints.map((sp) => {
      const item = sp as Record<string, unknown>;
      const pts = (item.points as Array<Record<string, unknown>>) || [];
      return {
        speaker: Number(item.speaker),
        speakerName: item.speakerName ? String(item.speakerName).trim() : undefined,
        points: pts.map((pt) => ({
          point: String(pt.point).trim(),
          timestamp: Number(pt.timestamp),
        })),
      };
    }),
    decisions: p.decisions.map((d) => {
      const item = d as Record<string, unknown>;
      return {
        decision: String(item.decision).trim(),
        timestamp: Number(item.timestamp),
      };
    }),
    actionItems: p.actionItems.map((a) => {
      const item = a as Record<string, unknown>;
      return {
        item: String(item.item).trim(),
        assignee: item.assignee ? String(item.assignee).trim() : undefined,
        timestamp: Number(item.timestamp),
      };
    }),
    openQuestions: p.openQuestions.map((q) => {
      const item = q as Record<string, unknown>;
      return {
        question: String(item.question).trim(),
        askedBy: item.askedBy ? String(item.askedBy).trim() : undefined,
        timestamp: Number(item.timestamp),
      };
    }),
    generatedAt: typeof p.generatedAt === "string" ? p.generatedAt : new Date().toISOString(),
  };
}
