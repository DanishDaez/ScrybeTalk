import { describe, it, expect } from "vitest";
import { exportToSrt } from "../srt";
import { exportToVtt } from "../vtt";
import { exportToTxt } from "../txt";
import { exportToJson } from "../json";
import type { Turn } from "../../types";

const sampleTurns: Turn[] = [
  {
    speaker: 0,
    start: 0.4,
    end: 9.04,
    text: "Here's a dialogue on AI in healthcare.",
  },
  {
    speaker: 1,
    start: 9.12,
    end: 19.68,
    text: "Have you ever wondered how artificial intelligence is changing healthcare?",
  },
];

describe("Exporters", () => {
  describe("exportToSrt", () => {
    it("exports valid SRT format with custom speaker map", () => {
      const srt = exportToSrt(sampleTurns, { 0: "Host", 1: "Doctor" });
      expect(srt).toContain("1\n00:00:00,400 --> 00:00:09,040\n[Host]");
      expect(srt).toContain("2\n00:00:09,120 --> 00:00:19,680\n[Doctor]");
    });
  });

  describe("exportToVtt", () => {
    it("exports valid WebVTT format", () => {
      const vtt = exportToVtt(sampleTurns, { 0: "Host", 1: "Doctor" });
      expect(vtt.startsWith("WEBVTT\n")).toBe(true);
      expect(vtt).toContain("00:00:00.400 --> 00:00:09.040");
      expect(vtt).toContain("<v Host>Here's a dialogue on AI in healthcare.");
    });
  });

  describe("exportToTxt", () => {
    it("exports readable plain text transcript", () => {
      const txt = exportToTxt(sampleTurns, { 0: "Dr. Sarah", 1: "Alex" });
      expect(txt).toContain("[00:00] Dr. Sarah:\nHere's a dialogue on AI in healthcare.");
      expect(txt).toContain(
        "[00:09] Alex:\nHave you ever wondered how artificial intelligence is changing healthcare?"
      );
    });
  });

  describe("exportToJson", () => {
    it("exports formatted JSON string", () => {
      const jsonStr = exportToJson({ turns: sampleTurns });
      const parsed = JSON.parse(jsonStr);
      expect(parsed.turns).toHaveLength(2);
      expect(parsed.turns[0].speaker).toBe(0);
    });
  });
});
