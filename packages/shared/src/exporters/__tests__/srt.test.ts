import { describe, it, expect } from "vitest";
import { exportToSrt } from "../srt";
import type { Turn } from "../../types";

describe("Learning Task 2: SRT Exporter", () => {
  it("returns empty string when turns array is empty", () => {
    expect(exportToSrt([])).toBe("");
  });

  it("formats single turn into valid SRT block", () => {
    const turns: Turn[] = [
      {
        speaker: 0,
        start: 0.4,
        end: 9.04,
        text: "Here's a dialogue on AI in healthcare.",
      },
    ];

    const expected = [
      "1",
      "00:00:00,400 --> 00:00:09,040",
      "[Speaker 1] Here's a dialogue on AI in healthcare.",
      "",
    ].join("\n");

    expect(exportToSrt(turns).trim()).toBe(expected.trim());
  });

  it("formats multiple turns with sequential indices and hours/minutes", () => {
    const turns: Turn[] = [
      {
        speaker: 1,
        start: 65.5, // 00:01:05,500
        end: 72.125, // 00:01:12,125
        text: "First turn.",
      },
      {
        speaker: 2,
        start: 3661.0, // 01:01:01,000
        end: 3665.5, // 01:01:05,500
        text: "Second turn after an hour.",
      },
    ];

    const expected = [
      "1",
      "00:01:05,500 --> 00:01:12,125",
      "[Speaker 2] First turn.",
      "",
      "2",
      "01:01:01,000 --> 01:01:05,500",
      "[Speaker 3] Second turn after an hour.",
      "",
    ].join("\n");

    expect(exportToSrt(turns).trim()).toBe(expected.trim());
  });
});
