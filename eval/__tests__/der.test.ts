import { describe, it, expect } from "vitest";
import { calculateDer, type SpeakerSegment } from "../der.js";

describe("Phase 9: Diarization Error Rate (DER) Evaluation", () => {
  it("returns 0% DER for identical reference and hypothesis segments", () => {
    const reference: SpeakerSegment[] = [
      { speaker: 0, start: 0.0, end: 5.0 },
      { speaker: 1, start: 5.5, end: 10.0 },
    ];

    const result = calculateDer(reference, reference);
    expect(result.derPercentage).toBe(0);
    expect(result.missedSpeechSeconds).toBe(0);
    expect(result.falseAlarmSeconds).toBe(0);
    expect(result.speakerErrorSeconds).toBe(0);
  });

  it("handles arbitrary speaker label permutations via optimal bipartite matching", () => {
    const reference: SpeakerSegment[] = [
      { speaker: 0, start: 0.0, end: 5.0 },
      { speaker: 1, start: 5.5, end: 10.0 },
    ];

    // Hypothesis has identical timestamps but inverted speaker labels ("A" and "B")
    const hypothesis: SpeakerSegment[] = [
      { speaker: "A", start: 0.0, end: 5.0 },
      { speaker: "B", start: 5.5, end: 10.0 },
    ];

    const result = calculateDer(reference, hypothesis);
    expect(result.derPercentage).toBe(0);
    expect(result.speakerMapping["A"]).toBe("0");
    expect(result.speakerMapping["B"]).toBe("1");
  });

  it("calculates missed speech when hypothesis misses an utterance", () => {
    const reference: SpeakerSegment[] = [
      { speaker: 0, start: 0.0, end: 5.0 },
      { speaker: 1, start: 5.0, end: 10.0 }, // 10s total speech
    ];

    // Hypothesis misses speaker 1 entirely (5.0s to 10.0s)
    const hypothesis: SpeakerSegment[] = [{ speaker: 0, start: 0.0, end: 5.0 }];

    const result = calculateDer(reference, hypothesis);
    expect(result.missedSpeechSeconds).toBeCloseTo(5.0, 1);
    expect(result.falseAlarmSeconds).toBe(0);
    expect(result.derPercentage).toBeCloseTo(50.0, 1);
  });

  it("calculates false alarm when hypothesis detects speech in silence", () => {
    const reference: SpeakerSegment[] = [{ speaker: 0, start: 0.0, end: 5.0 }];

    // Hypothesis includes an extra 2.5s of speech during silence
    const hypothesis: SpeakerSegment[] = [
      { speaker: 0, start: 0.0, end: 5.0 },
      { speaker: 0, start: 7.5, end: 10.0 },
    ];

    const result = calculateDer(reference, hypothesis);
    expect(result.falseAlarmSeconds).toBeCloseTo(2.5, 1);
    expect(result.missedSpeechSeconds).toBe(0);
    expect(result.derPercentage).toBeCloseTo(50.0, 1);
  });

  it("calculates speaker confusion error when one speaker is misattributed to another", () => {
    const reference: SpeakerSegment[] = [
      { speaker: 0, start: 0.0, end: 10.0 }, // 10s of Speaker 0
      { speaker: 1, start: 10.0, end: 20.0 }, // 10s of Speaker 1
    ];

    // Hypothesis attributes all 20 seconds to Speaker 0
    const hypothesis: SpeakerSegment[] = [{ speaker: 0, start: 0.0, end: 20.0 }];

    const result = calculateDer(reference, hypothesis);
    // Speaker 1 segment is confused as Speaker 0 (10s error out of 20s total)
    expect(result.speakerErrorSeconds).toBeCloseTo(10.0, 1);
    expect(result.derPercentage).toBeCloseTo(50.0, 1);
  });
});
