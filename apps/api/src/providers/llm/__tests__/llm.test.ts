import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Turn } from "@transcribe/shared";
import {
  FixtureLLMProvider,
  GeminiLLMProvider,
  validateTranslatedTurnsJson,
  TranslationValidationError,
  validateTranscriptAnalysisJson,
  AnalysisValidationError,
} from "../index";

const sampleTurns: Turn[] = [
  {
    speaker: 0,
    start: 0.4,
    end: 9.04,
    text: "Here's a one to two minute multi speaker dialogue on AI and health care designed to sound natural for text of speech with clear speaker changes.",
  },
  {
    speaker: 1,
    start: 9.12,
    end: 19.68,
    text: "Have you ever wondered how artificial intelligence is changing healthcare from detecting diseases to helping doctors make faster decisions? AI is becoming an important part of modern medicine.",
  },
  {
    speaker: 2,
    start: 20.48,
    end: 33.52,
    text: "Absolutely one of the most interesting applications is medical diagnosis. AI can analyze medical images such as X rays and MRI scans and identify patterns that might be difficult for humans to notice.",
  },
];

describe("Phase 6: Translation & LLM Provider", () => {
  describe("JSON Schema Validation & Error Handling", () => {
    it("successfully validates and parses compliant LLM JSON response", () => {
      const validJson = JSON.stringify([
        { index: 0, text: "Hola mundo" },
        { index: 1, text: "La inteligencia artificial en la medicina" },
      ]);

      const result = validateTranslatedTurnsJson(validJson, 2);
      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ index: 0, text: "Hola mundo" });
      expect(result[1]).toEqual({ index: 1, text: "La inteligencia artificial en la medicina" });
    });

    it("unwraps results nested inside an object property", () => {
      const nestedJson = JSON.stringify({
        translations: [
          { index: 1, text: "Deuxième ligne" },
          { index: 0, text: "Première ligne" },
        ],
      });

      const result = validateTranslatedTurnsJson(nestedJson, 2);
      expect(result).toHaveLength(2);
      // Items must be sorted by index ascending
      expect(result[0].index).toBe(0);
      expect(result[1].index).toBe(1);
    });

    it("throws TranslationValidationError on invalid JSON syntax", () => {
      const malformed = "{ this is not valid json }";

      expect(() => validateTranslatedTurnsJson(malformed, 2)).toThrow(TranslationValidationError);
      expect(() => validateTranslatedTurnsJson(malformed, 2)).toThrow(
        /Failed to parse LLM translation response as JSON/
      );
    });

    it("throws TranslationValidationError on turn count mismatch", () => {
      const shortJson = JSON.stringify([{ index: 0, text: "Seul élément" }]);

      expect(() => validateTranslatedTurnsJson(shortJson, 3)).toThrow(TranslationValidationError);
      expect(() => validateTranslatedTurnsJson(shortJson, 3)).toThrow(
        /turn count mismatch: expected 3 items, but received 1/
      );
    });

    it("throws TranslationValidationError on missing or out-of-range index", () => {
      const outOfRange = JSON.stringify([
        { index: 0, text: "Premier" },
        { index: 99, text: "Invalide" },
      ]);

      expect(() => validateTranslatedTurnsJson(outOfRange, 2)).toThrow(TranslationValidationError);
      expect(() => validateTranslatedTurnsJson(outOfRange, 2)).toThrow(/invalid 'index'/);
    });

    it("throws TranslationValidationError on duplicate indices", () => {
      const duplicates = JSON.stringify([
        { index: 0, text: "Premier" },
        { index: 0, text: "Dupliqué" },
      ]);

      expect(() => validateTranslatedTurnsJson(duplicates, 2)).toThrow(TranslationValidationError);
      expect(() => validateTranslatedTurnsJson(duplicates, 2)).toThrow(/Duplicate turn index 0/);
    });

    it("throws TranslationValidationError when text is not a string", () => {
      const nonStringText = JSON.stringify([{ index: 0, text: 12345 }]);

      expect(() => validateTranslatedTurnsJson(nonStringText, 1)).toThrow(
        TranslationValidationError
      );
      expect(() => validateTranslatedTurnsJson(nonStringText, 1)).toThrow(/non-string 'text'/);
    });
  });

  describe("FixtureLLMProvider", () => {
    const provider = new FixtureLLMProvider();

    it("translates sample turns into Spanish (es) with timestamps and speakers unchanged", async () => {
      const translated = await provider.translateTurns(sampleTurns, {
        targetLanguage: "es",
      });

      expect(translated).toHaveLength(sampleTurns.length);

      for (let i = 0; i < sampleTurns.length; i++) {
        // Timestamps and speakers must match original perfectly
        expect(translated[i].speaker).toBe(sampleTurns[i].speaker);
        expect(translated[i].start).toBe(sampleTurns[i].start);
        expect(translated[i].end).toBe(sampleTurns[i].end);

        // Text must be non-empty and translated
        expect(translated[i].text).toBeTruthy();
        expect(translated[i].text).not.toBe(sampleTurns[i].text);
      }

      expect(translated[0].text).toContain("Aquí hay un diálogo");
    });

    it("translates sample turns into French (fr) with timestamps and speakers unchanged", async () => {
      const translated = await provider.translateTurns(sampleTurns, {
        targetLanguage: "fr",
      });

      expect(translated).toHaveLength(sampleTurns.length);

      for (let i = 0; i < sampleTurns.length; i++) {
        // Timestamps and speakers must match original perfectly
        expect(translated[i].speaker).toBe(sampleTurns[i].speaker);
        expect(translated[i].start).toBe(sampleTurns[i].start);
        expect(translated[i].end).toBe(sampleTurns[i].end);

        // Text must be non-empty and translated
        expect(translated[i].text).toBeTruthy();
        expect(translated[i].text).not.toBe(sampleTurns[i].text);
      }

      expect(translated[0].text).toContain("Voici un dialogue");
    });

    it("translates sample dialogue into all 8 supported target languages with timestamps and speakers unchanged", async () => {
      const languages = ["es", "fr", "de", "ja", "hi", "zh", "it", "pt"];

      for (const lang of languages) {
        const translated = await provider.translateTurns(sampleTurns, {
          targetLanguage: lang,
        });

        expect(translated).toHaveLength(sampleTurns.length);

        for (let i = 0; i < sampleTurns.length; i++) {
          expect(translated[i].speaker).toBe(sampleTurns[i].speaker);
          expect(translated[i].start).toBe(sampleTurns[i].start);
          expect(translated[i].end).toBe(sampleTurns[i].end);
          expect(translated[i].text).toBeTruthy();
          expect(translated[i].text).not.toContain(`[${lang.toUpperCase()}]`);
        }
      }
    });

    it("handles fallback simulation for unmapped languages while preserving timestamps", async () => {
      const translated = await provider.translateTurns(sampleTurns, {
        targetLanguage: "ko",
      });

      expect(translated).toHaveLength(sampleTurns.length);
      expect(translated[0].speaker).toBe(sampleTurns[0].speaker);
      expect(translated[0].start).toBe(sampleTurns[0].start);
      expect(translated[0].end).toBe(sampleTurns[0].end);
      expect(translated[0].text).toContain("[KO]");
    });
  });

  describe("GeminiLLMProvider", () => {
    const originalFetch = globalThis.fetch;

    beforeEach(() => {
      vi.restoreAllMocks();
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    it("throws if instantiated without an API key", () => {
      expect(() => new GeminiLLMProvider({ apiKey: "" })).toThrow(/requires a non-empty apiKey/);
    });

    it("returns empty array immediately if turns array is empty", async () => {
      const provider = new GeminiLLMProvider({ apiKey: "test-api-key" });
      const result = await provider.translateTurns([], { targetLanguage: "es" });
      expect(result).toEqual([]);
    });

    it("translates turns through Gemini API preserving timestamps and speakers", async () => {
      const provider = new GeminiLLMProvider({ apiKey: "test-api-key" });

      const mockGeminiResponse = {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify([
                    { index: 0, text: "Traduction tour 1" },
                    { index: 1, text: "Traduction tour 2" },
                    { index: 2, text: "Traduction tour 3" },
                  ]),
                },
              ],
            },
          },
        ],
      };

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockGeminiResponse,
      } as unknown as Response);

      const result = await provider.translateTurns(sampleTurns, {
        targetLanguage: "fr",
      });

      expect(result).toHaveLength(3);
      expect(result[0]).toEqual({
        speaker: 0,
        start: 0.4,
        end: 9.04,
        text: "Traduction tour 1",
      });
      expect(result[1]).toEqual({
        speaker: 1,
        start: 9.12,
        end: 19.68,
        text: "Traduction tour 2",
      });
      expect(result[2]).toEqual({
        speaker: 2,
        start: 20.48,
        end: 33.52,
        text: "Traduction tour 3",
      });
    });

    it("handles validation failure when Gemini returns malformed JSON", async () => {
      const provider = new GeminiLLMProvider({ apiKey: "test-api-key" });

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: "Invalid non-JSON response from model" }],
              },
            },
          ],
        }),
      } as unknown as Response);

      await expect(provider.translateTurns(sampleTurns, { targetLanguage: "es" })).rejects.toThrow(
        TranslationValidationError
      );
    });
  });

  describe("Phase 8: Transcript Analysis & Structured Insights", () => {
    const validAnalysisObj = {
      overview: "Overview summary of the meeting",
      topics: [
        {
          title: "AI in Diagnostics",
          summary: "Discussion of MRI and X-ray analysis",
          timestamp: 20.48,
        },
      ],
      speakerKeyPoints: [
        {
          speaker: 1,
          speakerName: "Dr. Clinician",
          points: [{ point: "Clinicians bring empathy and judgment", timestamp: 33.52 }],
        },
      ],
      decisions: [{ decision: "AI acts as assistive co-pilot", timestamp: 33.52 }],
      actionItems: [
        { item: "Audit AI diagnostic models for bias", assignee: "Ethics Board", timestamp: 57.84 },
      ],
      openQuestions: [
        {
          question: "How to handle divergent diagnostic conclusions?",
          askedBy: "Speaker 1",
          timestamp: 57.84,
        },
      ],
    };

    it("successfully validates compliant analysis JSON", () => {
      const parsed = validateTranscriptAnalysisJson(JSON.stringify(validAnalysisObj));
      expect(parsed.overview).toBe("Overview summary of the meeting");
      expect(parsed.topics).toHaveLength(1);
      expect(parsed.topics[0].timestamp).toBe(20.48);
      expect(parsed.decisions[0].timestamp).toBe(33.52);
      expect(parsed.actionItems[0].timestamp).toBe(57.84);
    });

    it("rejects non-JSON input with AnalysisValidationError", () => {
      expect(() => validateTranscriptAnalysisJson("invalid non-json")).toThrow(
        AnalysisValidationError
      );
    });

    it("rejects analysis missing numerical timestamps", () => {
      const invalid = {
        ...validAnalysisObj,
        topics: [{ title: "Topic without timestamp", summary: "summary" }], // missing timestamp
      };
      expect(() => validateTranscriptAnalysisJson(JSON.stringify(invalid))).toThrow(
        AnalysisValidationError
      );
    });

    it("FixtureLLMProvider generates structured insights citing real timestamps", async () => {
      const fixture = new FixtureLLMProvider();
      const analysis = await fixture.analyzeTranscript(sampleTurns);

      expect(analysis.overview).toContain("healthcare");
      expect(analysis.topics.length).toBeGreaterThan(0);
      expect(analysis.speakerKeyPoints.length).toBeGreaterThan(0);
      expect(analysis.decisions.length).toBeGreaterThan(0);
      expect(analysis.actionItems.length).toBeGreaterThan(0);
      expect(analysis.openQuestions.length).toBeGreaterThan(0);

      // Verify every claim has a numerical timestamp matching dialogue
      analysis.topics.forEach((t) => expect(typeof t.timestamp).toBe("number"));
      analysis.decisions.forEach((d) => expect(typeof d.timestamp).toBe("number"));
      analysis.actionItems.forEach((a) => expect(typeof a.timestamp).toBe("number"));
      analysis.openQuestions.forEach((q) => expect(typeof q.timestamp).toBe("number"));
    });

    it("GeminiLLMProvider executes single-pass analysis with structured output", async () => {
      const provider = new GeminiLLMProvider({ apiKey: "test-gemini-key" });

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify(validAnalysisObj) }],
              },
            },
          ],
        }),
      } as unknown as Response);

      const result = await provider.analyzeTranscript(sampleTurns);
      expect(result.overview).toBe("Overview summary of the meeting");
      expect(result.topics[0].title).toBe("AI in Diagnostics");
      expect(result.actionItems[0].item).toBe("Audit AI diagnostic models for bias");
    });

    it("GeminiLLMProvider uses map-reduce when transcript duration exceeds 10 minutes", async () => {
      const provider = new GeminiLLMProvider({ apiKey: "test-gemini-key" });

      // Create long dialogue (> 600s)
      const longTurns: Turn[] = [
        { speaker: 0, start: 0, end: 300, text: "First half hour part one" },
        { speaker: 1, start: 301, end: 650, text: "Crosses ten minute mark" },
        { speaker: 0, start: 651, end: 950, text: "Second ten minute window" },
      ];

      let callCount = 0;
      globalThis.fetch = vi.fn().mockImplementation(async () => {
        callCount++;
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        overview: `Part ${callCount} overview`,
                        topics: [
                          {
                            title: `Topic ${callCount}`,
                            summary: "Summary",
                            timestamp: 10 * callCount,
                          },
                        ],
                        speakerKeyPoints: [
                          {
                            speaker: 0,
                            points: [{ point: `Point ${callCount}`, timestamp: 10 * callCount }],
                          },
                        ],
                        decisions: [
                          { decision: `Decision ${callCount}`, timestamp: 10 * callCount },
                        ],
                        actionItems: [{ item: `Action ${callCount}`, timestamp: 10 * callCount }],
                        openQuestions: [
                          { question: `Question ${callCount}`, timestamp: 10 * callCount },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as unknown as Response;
      });

      const result = await provider.analyzeTranscript(longTurns);
      // Map-reduce splits into windows and processes them
      expect(callCount).toBeGreaterThanOrEqual(2);
      expect(result.topics.length).toBeGreaterThanOrEqual(2);
      expect(result.decisions.length).toBeGreaterThanOrEqual(2);
      expect(result.overview).toContain("Part 1");
    });
  });
});
