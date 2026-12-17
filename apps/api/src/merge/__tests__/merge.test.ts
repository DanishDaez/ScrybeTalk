import { describe, it, expect } from "vitest";
import {
  cleanWords,
  assignSpeaker,
  snapBoundaries,
  turnsFromWords,
  mergeWordsAndSpeakers,
  type AnnotatedWord,
} from "../index.js";
import type { SpeakerSegment } from "@transcribe/shared";

describe("Learning Task 1: Word & Speaker Merge Logic", () => {
  describe("cleanWords", () => {
    it("strips language tags and converts frame offsets to seconds", () => {
      const raw = [
        { word: "Here's<en-US>", start: 0.4, end: 0.9 },
        { word: "   ", start: 0.9, end: 1.0 },
        { word: "dialogue<en-US>", start_offset: 20, end_offset: 30 }, // 20*0.08 = 1.6, 30*0.08 = 2.4
      ];

      const cleaned = cleanWords(raw);
      expect(cleaned).toEqual([
        { word: "Here's", start: 0.4, end: 0.9 },
        { word: "dialogue", start: 1.6, end: 2.4 },
      ]);
    });
  });

  describe("assignSpeaker", () => {
    // Segments from clip1: (0.18, 4.23, 0), (8.78, 12.36, 1)
    const segments: SpeakerSegment[] = [
      { start: 0.18, end: 4.23, speaker: 0 },
      { start: 8.78, end: 12.36, speaker: 1 },
    ];

    it("assigns speaker when word midpoint falls inside segment", () => {
      const word = { word: "Hello", start: 1.0, end: 1.5 }; // midpoint = 1.25 -> inside segment 0
      expect(assignSpeaker(word, segments)).toBe(0);
    });

    it("assigns nearest speaker when word falls into a gap", () => {
      const word = { word: "Gap", start: 4.5, end: 4.9 }; // midpoint = 4.7 -> nearest to 4.23 (speaker 0)
      expect(assignSpeaker(word, segments)).toBe(0);
    });
  });

  describe("snapBoundaries", () => {
    it("reassigns stray words mid-sentence to the dominant speaker", () => {
      const words: AnnotatedWord[] = [
        { word: "AI", start: 1.0, end: 1.2, speaker: 1 },
        { word: "is", start: 1.3, end: 1.5, speaker: 1 },
        { word: "changing", start: 1.6, end: 2.0, speaker: 2 }, // stray speaker 2 without punctuation
        { word: "healthcare.", start: 2.1, end: 2.8, speaker: 1 },
      ];

      const snapped = snapBoundaries(words, 3);
      expect(snapped.map((w) => w.speaker)).toEqual([1, 1, 1, 1]);
    });

    it("preserves speaker changes across punctuation boundaries", () => {
      const words: AnnotatedWord[] = [
        { word: "Hello.", start: 1.0, end: 1.4, speaker: 0 },
        { word: "Have", start: 1.5, end: 1.8, speaker: 1 },
        { word: "you", start: 1.9, end: 2.1, speaker: 1 },
      ];

      const snapped = snapBoundaries(words, 3);
      expect(snapped.map((w) => w.speaker)).toEqual([0, 1, 1]);
    });
  });

  describe("turnsFromWords", () => {
    it("groups contiguous words by speaker into Turn objects", () => {
      const words: AnnotatedWord[] = [
        { word: "Hello", start: 0.4, end: 0.8, speaker: 0 },
        { word: "world.", start: 0.9, end: 1.4, speaker: 0 },
        { word: "How", start: 1.8, end: 2.1, speaker: 1 },
        { word: "are", start: 2.2, end: 2.4, speaker: 1 },
        { word: "you?", start: 2.5, end: 2.9, speaker: 1 },
      ];

      const turns = turnsFromWords(words);
      expect(turns).toEqual([
        {
          speaker: 0,
          start: 0.4,
          end: 1.4,
          text: "Hello world.",
        },
        {
          speaker: 1,
          start: 1.8,
          end: 2.9,
          text: "How are you?",
        },
      ]);
    });
  });

  describe("mergeWordsAndSpeakers", () => {
    it("runs complete pipeline producing turns", () => {
      const rawWords = [
        { word: "Here's<en-US>", start: 0.4, end: 0.8 },
        { word: "AI.<en-US>", start: 0.9, end: 1.2 },
        { word: "Have<en-US>", start: 9.1, end: 9.5 },
        { word: "you?", start: 9.6, end: 9.9 },
      ];
      const segments: SpeakerSegment[] = [
        { start: 0.18, end: 4.23, speaker: 0 },
        { start: 8.78, end: 12.36, speaker: 1 },
      ];

      const turns = mergeWordsAndSpeakers(rawWords, segments);
      expect(turns).toHaveLength(2);
      expect(turns[0].speaker).toBe(0);
      expect(turns[0].text).toBe("Here's AI.");
      expect(turns[1].speaker).toBe(1);
      expect(turns[1].text).toBe("Have you?");
    });
  });
});
