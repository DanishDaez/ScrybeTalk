import { describe, it, expect } from "vitest";
import { FixtureProvider } from "../fixture.js";

describe("Learning Task 3: FixtureProvider Implementation", () => {
  it("implements TranscriptionProvider interface and returns clip1 transcript", async () => {
    const provider = new FixtureProvider();
    const result = await provider.transcribe("sample.wav", { language: "en-US" });

    expect(result).toBeDefined();
    expect(result.language).toBe("en-US");
    expect(Array.isArray(result.turns)).toBe(true);
    expect(result.turns.length).toBeGreaterThan(0);

    const firstTurn = result.turns[0];
    expect(firstTurn).toHaveProperty("speaker");
    expect(firstTurn).toHaveProperty("start");
    expect(firstTurn).toHaveProperty("end");
    expect(firstTurn).toHaveProperty("text");
    expect(firstTurn.text).toContain("Here's a one to two minute multi speaker dialogue");
  });

  it("respects custom language option", async () => {
    const provider = new FixtureProvider();
    const result = await provider.transcribe("sample.wav", { language: "es-ES" });
    expect(result.language).toBe("es-ES");
  });
});
