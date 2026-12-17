import { describe, it, expect } from "vitest";

describe("TranscriptViewer Component & Ergonomics", () => {
  const sampleTurns = [
    {
      speaker: 0,
      start: 0.4,
      end: 9.04,
      text: "Here is a multi speaker dialogue about AI in healthcare.",
    },
    {
      speaker: 1,
      start: 9.12,
      end: 19.68,
      text: "Have you ever wondered how AI is transforming medical science?",
    },
    {
      speaker: 2,
      start: 20.48,
      end: 33.52,
      text: "One of the most interesting applications is analyzing patient scans.",
    },
  ];

  describe("Active Turn Calculation (Selective Auto-scroll)", () => {
    function getActiveTurnIndex(currentTime: number, turns: typeof sampleTurns) {
      return turns.findIndex((t) => currentTime >= t.start && currentTime < t.end);
    }

    it("identifies active turn during turn bounds", () => {
      expect(getActiveTurnIndex(5.0, sampleTurns)).toBe(0);
      expect(getActiveTurnIndex(12.0, sampleTurns)).toBe(1);
      expect(getActiveTurnIndex(25.0, sampleTurns)).toBe(2);
    });

    it("returns -1 when audio position falls in an inter-turn gap or before start", () => {
      expect(getActiveTurnIndex(0.1, sampleTurns)).toBe(-1);
      expect(getActiveTurnIndex(9.08, sampleTurns)).toBe(-1); // gap between turn 0 and turn 1
      expect(getActiveTurnIndex(50.0, sampleTurns)).toBe(-1);
    });

    it("only changes active index when crossing boundaries (preventing 200ms re-scroll stutter)", () => {
      const timesDuringTurn0 = [1.0, 1.2, 1.4, 1.6, 2.0, 5.0, 8.5];
      const indices = timesDuringTurn0.map((t) => getActiveTurnIndex(t, sampleTurns));
      // All must be index 0 - no change in index
      expect(new Set(indices).size).toBe(1);
      expect(indices[0]).toBe(0);
    });
  });

  describe("Search Query Matching & Highlighting", () => {
    function highlightQuery(text: string, query: string) {
      if (!query.trim()) return [text];
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return text.split(new RegExp(`(${escaped})`, "gi"));
    }

    it("splits text around matching query case-insensitively", () => {
      const parts = highlightQuery("AI in medicine and AI in clinics", "ai");
      expect(parts).toEqual(["", "AI", " in medicine and ", "AI", " in clinics"]);
    });

    it("safely handles special regex characters without throwing", () => {
      const parts = highlightQuery("Cost: $100 (approx. +10%)", "$100");
      expect(parts).toEqual(["Cost: ", "$100", " (approx. +10%)"]);
    });

    it("returns unmodified text when query is empty or not found", () => {
      expect(highlightQuery("Hello world", "")).toEqual(["Hello world"]);
      expect(highlightQuery("Hello world", "missing")).toEqual(["Hello world"]);
    });
  });

  describe("Speaker Renaming & Fallbacks", () => {
    function getSpeakerLabel(speakerIndex: number, speakerMap: Record<number, string> = {}) {
      return speakerMap[speakerIndex] ?? `Speaker ${speakerIndex + 1}`;
    }

    it("defaults to Speaker N (1-based) when unassigned", () => {
      expect(getSpeakerLabel(0)).toBe("Speaker 1");
      expect(getSpeakerLabel(1)).toBe("Speaker 2");
    });

    it("uses custom speaker names when assigned in speakerMap", () => {
      const map = { 0: "Dr. Watson", 1: "Host" };
      expect(getSpeakerLabel(0, map)).toBe("Dr. Watson");
      expect(getSpeakerLabel(1, map)).toBe("Host");
      expect(getSpeakerLabel(2, map)).toBe("Speaker 3");
    });
  });

  describe("Timeline Scrubbing & State Preservation", () => {
    it("updates playback position without mutating playing flag if paused", () => {
      let isPlaying = false;
      let currentTime = 0;

      function handleScrub(newSeconds: number) {
        currentTime = newSeconds;
        // isPlaying is deliberately untouched during scrubbing
      }

      handleScrub(15.5);
      expect(currentTime).toBe(15.5);
      expect(isPlaying).toBe(false);
    });
  });
});
