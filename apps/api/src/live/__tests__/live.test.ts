import { describe, it, expect, vi, beforeEach } from "vitest";
import type { WebSocket } from "ws";
import { createWavBuffer, LiveSession } from "../session.js";
import { VoiceActivityDetector } from "../vad.js";

// ─── WAV Buffer Tests ─────────────────────────────────────────────────────

describe("Phase 7: Live Transcription — Production", () => {
  describe("createWavBuffer", () => {
    it("generates a valid 44-byte RIFF WAV header for 16kHz mono 16-bit PCM", () => {
      // 16,000 samples = 32,000 bytes = 1 second of audio
      const pcmData = Buffer.alloc(32000);
      const wav = createWavBuffer(pcmData, 16000, 1, 16);

      expect(wav.length).toBe(32000 + 44);

      // Check RIFF header markers
      expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
      expect(wav.readUInt32LE(4)).toBe(32000 + 36);
      expect(wav.toString("ascii", 8, 12)).toBe("WAVE");

      // Check fmt subchunk
      expect(wav.toString("ascii", 12, 16)).toBe("fmt ");
      expect(wav.readUInt32LE(16)).toBe(16); // PCM subchunk size
      expect(wav.readUInt16LE(20)).toBe(1); // 1 = AudioFormat PCM
      expect(wav.readUInt16LE(22)).toBe(1); // 1 channel (mono)
      expect(wav.readUInt32LE(24)).toBe(16000); // 16 kHz
      expect(wav.readUInt32LE(28)).toBe(32000); // byte rate (16000 * 1 * 2)
      expect(wav.readUInt16LE(32)).toBe(2); // block align (1 * 2)
      expect(wav.readUInt16LE(34)).toBe(16); // bits per sample

      // Check data subchunk
      expect(wav.toString("ascii", 36, 40)).toBe("data");
      expect(wav.readUInt32LE(40)).toBe(32000);
    });
  });

  // ─── Voice Activity Detection Tests ───────────────────────────────────

  describe("VoiceActivityDetector", () => {
    it("detects speech onset in loud audio and silence in quiet audio", () => {
      const vad = new VoiceActivityDetector({
        speechOnsetFrames: 2,
        speechOffsetFrames: 5,
        speechThresholdMultiplier: 2.0,
      });

      // Generate 100ms of silence (1600 samples = 3200 bytes)
      const silence = Buffer.alloc(3200, 0);
      const silenceEvents = vad.processChunk(silence);
      // Should not trigger speech in pure silence
      const speechStarts = silenceEvents.filter((e) => e.type === "speech_start");
      expect(speechStarts.length).toBe(0);

      // Generate loud audio (sine wave-like signal with high amplitude)
      const loud = Buffer.alloc(9600); // 300ms at 16kHz
      for (let i = 0; i < 4800; i++) {
        // High amplitude signal ~20000 (out of 32767)
        const sample = Math.round(20000 * Math.sin((2 * Math.PI * 440 * i) / 16000));
        loud.writeInt16LE(sample, i * 2);
      }
      const loudEvents = vad.processChunk(loud);
      const loudStarts = loudEvents.filter((e) => e.type === "speech_start");
      expect(loudStarts.length).toBeGreaterThan(0);
    });

    it("detects speech_end after sustained silence following speech", () => {
      const vad = new VoiceActivityDetector({
        speechOnsetFrames: 2,
        speechOffsetFrames: 5,
        speechThresholdMultiplier: 2.0,
      });

      // Prime noise floor with silence
      vad.processChunk(Buffer.alloc(3200, 0));

      // Generate speech
      const loud = Buffer.alloc(9600);
      for (let i = 0; i < 4800; i++) {
        const sample = Math.round(20000 * Math.sin((2 * Math.PI * 440 * i) / 16000));
        loud.writeInt16LE(sample, i * 2);
      }
      vad.processChunk(loud);
      expect(vad.isActive).toBe(true);

      // Generate silence to end speech (~300ms of silence, enough for 5 frames)
      const longSilence = Buffer.alloc(9600, 0);
      const endEvents = vad.processChunk(longSilence);
      const speechEnds = endEvents.filter((e) => e.type === "speech_end");
      expect(speechEnds.length).toBeGreaterThan(0);
      expect(vad.isActive).toBe(false);
    });

    it("flush() ends active speech segment", () => {
      const vad = new VoiceActivityDetector({
        speechOnsetFrames: 2,
        speechOffsetFrames: 10,
        speechThresholdMultiplier: 2.0,
        minSpeechDurationSec: 0.1,
      });

      // Prime noise floor
      vad.processChunk(Buffer.alloc(3200, 0));

      // Start speech
      const loud = Buffer.alloc(9600);
      for (let i = 0; i < 4800; i++) {
        const sample = Math.round(20000 * Math.sin((2 * Math.PI * 440 * i) / 16000));
        loud.writeInt16LE(sample, i * 2);
      }
      vad.processChunk(loud);
      expect(vad.isActive).toBe(true);

      // Flush should emit speech_end
      const flushEvents = vad.flush();
      expect(flushEvents.length).toBe(1);
      expect(flushEvents[0].type).toBe("speech_end");
      expect(vad.isActive).toBe(false);
    });

    it("reset() clears all state", () => {
      const vad = new VoiceActivityDetector();
      vad.processChunk(Buffer.alloc(32000));
      expect(vad.currentTimeSec).toBeGreaterThan(0);

      vad.reset();
      expect(vad.currentTimeSec).toBe(0);
      expect(vad.isActive).toBe(false);
    });
  });

  // ─── LiveSession Tests ────────────────────────────────────────────────

  describe("LiveSession Lifecycle", () => {
    let mockWs: WebSocket;
    let sentMessages: string[] = [];

    beforeEach(() => {
      sentMessages = [];
      mockWs = {
        readyState: 1, // OPEN
        OPEN: 1,
        send: vi.fn((data: string) => {
          sentMessages.push(data);
        }),
      } as unknown as WebSocket;
    });

    it("calculates stream duration based on accumulated 16kHz 16-bit PCM bytes", () => {
      const session = new LiveSession("test_session_1", "en-US", mockWs);
      expect(session.durationSeconds).toBe(0);

      // Append 16,000 bytes = 0.5 seconds
      session.appendAudioChunk(Buffer.alloc(16000));
      expect(session.durationSeconds).toBe(0.5);

      // Append another 16,000 bytes = total 1.0 second
      session.appendAudioChunk(Buffer.alloc(16000));
      expect(session.durationSeconds).toBe(1.0);
    });

    it("handles browser speech text and emits final turns", () => {
      const session = new LiveSession("test_speech", "en-US", mockWs);

      // Simulate browser speech recognition result
      session.handleClientSpeech("Hello world this is a test", true, 0.5, 3.0);

      // Should have received a final turn message
      const finalMsgs = sentMessages.map((m) => JSON.parse(m)).filter((m) => m.type === "final");

      expect(finalMsgs.length).toBe(1);
      expect(finalMsgs[0].turn.text).toBe("Hello world this is a test");
      expect(finalMsgs[0].turn.speaker).toBeDefined();
      expect(typeof finalMsgs[0].turn.start).toBe("number");
      expect(typeof finalMsgs[0].turn.end).toBe("number");
    });

    it("sends partial messages for interim speech", () => {
      const session = new LiveSession("test_partial", "en-US", mockWs);

      session.handleClientSpeech("Hello wo", false, 0.5, 1.0);

      const partialMsgs = sentMessages
        .map((m) => JSON.parse(m))
        .filter((m) => m.type === "partial");

      expect(partialMsgs.length).toBe(1);
      expect(partialMsgs[0].text).toBe("Hello wo");
    });

    it("finalizes session, creates WAV, and notifies client with saved transcript", async () => {
      const session = new LiveSession("test_session_save", "en-US", mockWs);

      // Append 1 second of audio
      session.appendAudioChunk(Buffer.alloc(32000));

      const { jobId, transcript } = await session.finalizeSession();

      expect(jobId).toBe("job_test_session_save");
      expect(transcript.turns.length).toBeGreaterThan(0);
      expect(transcript.turns[0].speaker).toBeDefined();

      // Check that a 'saved' message was sent to the client
      const savedMsg = sentMessages.map((m) => JSON.parse(m)).find((m) => m.type === "saved");

      expect(savedMsg).toBeDefined();
      expect(savedMsg.jobId).toBe("job_test_session_save");
      expect(savedMsg.transcript.turns.length).toBeGreaterThan(0);
    });

    it("merges consecutive turns from the same speaker within 1.5s gap", () => {
      const session = new LiveSession("test_merge", "en-US", mockWs);

      // Two speech results close together from same speaker
      session.handleClientSpeech("First part", true, 1.0, 2.0);
      session.handleClientSpeech("second part", true, 2.5, 3.5);

      const finalMsgs = sentMessages.map((m) => JSON.parse(m)).filter((m) => m.type === "final");

      // Should merge since gap is < 1.5s and same speaker
      expect(finalMsgs.length).toBe(2); // Both emitted (second replaces merged turn)
      // The second final message should contain merged text
      const lastFinal = finalMsgs[finalMsgs.length - 1];
      expect(lastFinal.turn.text).toContain("First part");
      expect(lastFinal.turn.text).toContain("second part");
    });

    it("tracks lastActivity time on audio and speech events", () => {
      const session = new LiveSession("test_activity", "en-US", mockWs);
      const before = Date.now();

      session.appendAudioChunk(Buffer.alloc(1000));
      expect(session.lastActivity).toBeGreaterThanOrEqual(before);

      const before2 = Date.now();
      session.handleClientSpeech("test", false);
      expect(session.lastActivity).toBeGreaterThanOrEqual(before2);
    });
  });
});
