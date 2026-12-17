import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NemotronProvider } from "../nemotron.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const sampleAudioPath = path.resolve(__dirname, "../../../data/clip1.wav");

describe("NemotronProvider", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("throws clear error when audio file does not exist", async () => {
    const provider = new NemotronProvider("http://localhost:8000");
    await expect(provider.transcribe("non-existent-file.wav")).rejects.toThrow(
      "Audio file not found"
    );
  });

  it("communicates with Python service and parses response into turns", async () => {
    const mockPythonResponse = {
      language: "en-US",
      words: [
        { word: "Hello", start: 0.4, end: 0.8 },
        { word: "world.", start: 0.9, end: 1.2 },
        { word: "How", start: 2.0, end: 2.3 },
        { word: "are", start: 2.4, end: 2.6 },
        { word: "you?", start: 2.7, end: 3.0 },
      ],
      speaker_segments: [
        { start: 0.0, end: 1.5, speaker: 0 },
        { start: 1.8, end: 3.5, speaker: 1 },
      ],
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockPythonResponse,
    } as Response);

    const provider = new NemotronProvider("http://localhost:8000");
    const result = await provider.transcribe(sampleAudioPath, { language: "en-US" });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      "http://localhost:8000/transcribe",
      expect.objectContaining({ method: "POST" })
    );
    expect(result.language).toBe("en-US");
    expect(result.turns).toHaveLength(2);
    expect(result.turns[0].speaker).toBe(0);
    expect(result.turns[0].text).toBe("Hello world.");
    expect(result.turns[1].speaker).toBe(1);
    expect(result.turns[1].text).toBe("How are you?");
  });

  it("handles offline inference service with helpful error message", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("fetch failed"));

    const provider = new NemotronProvider("http://localhost:8000");
    await expect(provider.transcribe(sampleAudioPath)).rejects.toThrow(
      "Failed to connect to Nemotron inference service"
    );
  });
});
