import { describe, it, expect } from "vitest";
import { calculateWer } from "../wer.js";

describe("Learning Task 4: WER (Word Error Rate) Evaluation Script", () => {
  it("returns 0 error rate for identical text", () => {
    const ref = "the quick brown fox jumps over the lazy dog";
    const hyp = "the quick brown fox jumps over the lazy dog";

    const result = calculateWer(ref, hyp);
    expect(result.wer).toBe(0);
    expect(result.substitutions).toBe(0);
    expect(result.deletions).toBe(0);
    expect(result.insertions).toBe(0);
    expect(result.referenceWordCount).toBe(9);
  });

  it("handles case insensitivity and basic punctuation", () => {
    const ref = "Hello, world! How are you?";
    const hyp = "hello world how are you";

    const result = calculateWer(ref, hyp);
    expect(result.wer).toBe(0);
  });

  it("calculates single substitution correctly", () => {
    const ref = "the cat sat";
    const hyp = "the dog sat";

    const result = calculateWer(ref, hyp);
    expect(result.substitutions).toBe(1);
    expect(result.deletions).toBe(0);
    expect(result.insertions).toBe(0);
    expect(result.referenceWordCount).toBe(3);
    expect(result.wer).toBeCloseTo(1 / 3, 2);
  });

  it("calculates single deletion correctly", () => {
    const ref = "the quick brown fox";
    const hyp = "the brown fox";

    const result = calculateWer(ref, hyp);
    expect(result.substitutions).toBe(0);
    expect(result.deletions).toBe(1);
    expect(result.insertions).toBe(0);
    expect(result.wer).toBe(0.25);
  });

  it("calculates single insertion correctly", () => {
    const ref = "the brown fox";
    const hyp = "the quick brown fox";

    const result = calculateWer(ref, hyp);
    expect(result.substitutions).toBe(0);
    expect(result.deletions).toBe(0);
    expect(result.insertions).toBe(1);
    expect(result.referenceWordCount).toBe(3);
    expect(result.wer).toBeCloseTo(1 / 3, 2);
  });
});
