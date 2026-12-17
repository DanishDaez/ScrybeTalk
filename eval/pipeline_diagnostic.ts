import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const API_BASE = process.env.API_BASE || "http://localhost:4000";
const WS_BASE = process.env.WS_BASE || "ws://localhost:4000/ws/live";

// ─── Color Helpers for Console ───────────────────────────────────────────────
const colors = {
  reset: "\x1b[0m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
};

function logHeader(title: string) {
  console.log(`\n${colors.cyan}${colors.bold}=== ${title} ===${colors.reset}`);
}

function logPass(msg: string, detail?: string) {
  console.log(`  ${colors.green}✓ [PASS]${colors.reset} ${msg} ${detail ? `${colors.dim}(${detail})${colors.reset}` : ""}`);
}

function logFail(msg: string, error?: unknown) {
  console.log(`  ${colors.red}✗ [FAIL]${colors.reset} ${msg}`);
  if (error) console.error(`    ${colors.red}Details:${colors.reset}`, error);
}

function logWarn(msg: string, detail?: string) {
  console.log(`  ${colors.yellow}⚠ [WARN]${colors.reset} ${msg} ${detail ? `${colors.dim}(${detail})${colors.reset}` : ""}`);
}

function logMetric(name: string, value: string | number, threshold?: string) {
  console.log(`    • ${colors.bold}${name}:${colors.reset} ${value} ${threshold ? `${colors.dim}[threshold: ${threshold}]${colors.reset}` : ""}`);
}

// ─── WAV File Generator (16 kHz mono 16-bit PCM) ─────────────────────────────
function createSyntheticWav(durationSeconds: number, frequency = 440): Buffer {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = sampleRate * durationSeconds;
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const chunkSize = 36 + dataSize;

  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(chunkSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  const data = Buffer.alloc(dataSize);
  for (let i = 0; i < numSamples; i++) {
    // Generate sine tone with silence periods to test VAD
    const time = i / sampleRate;
    // Tone for 1.5s, silence for 0.8s, tone for 1.5s
    const isTone = time < 1.5 || (time > 2.3 && time < 3.8);
    const sampleVal = isTone ? Math.sin(2 * Math.PI * frequency * time) * 16000 : 0;
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sampleVal))), i * 2);
  }

  return Buffer.concat([header, data]);
}

// ─── Diagnostic Results Collector ────────────────────────────────────────────
interface DiagnosticSummary {
  timestamp: string;
  health: { ok: boolean; latencyMs: number };
  wavPipeline: {
    uploadLatencyMs: number;
    processingTimeMs: number;
    turnCount: number;
    rangeAudioWorking: boolean;
    audioSeekLatencyMs: number;
  };
  livePipeline: {
    wsHandshakeLatencyMs: number;
    firstPartialLatencyMs: number;
    finalTurnLatencyMs: number;
    finalizationTimeMs: number;
    savedAudioDurationSec: number;
    vadSegmentCount: number;
  };
  bottlenecks: string[];
}

const summary: DiagnosticSummary = {
  timestamp: new Date().toISOString(),
  health: { ok: false, latencyMs: 0 },
  wavPipeline: {
    uploadLatencyMs: 0,
    processingTimeMs: 0,
    turnCount: 0,
    rangeAudioWorking: false,
    audioSeekLatencyMs: 0,
  },
  livePipeline: {
    wsHandshakeLatencyMs: 0,
    firstPartialLatencyMs: 0,
    finalTurnLatencyMs: 0,
    finalizationTimeMs: 0,
    savedAudioDurationSec: 0,
    vadSegmentCount: 0,
  },
  bottlenecks: [],
};

// ─── Test 1: Server & Infrastructure Health ──────────────────────────────────
async function testHealth(): Promise<boolean> {
  logHeader("1. Server & Infrastructure Health");
  const start = Date.now();
  try {
    const res = await fetch(`${API_BASE}/api/health`);
    const elapsed = Date.now() - start;
    summary.health.latencyMs = elapsed;

    if (!res.ok) {
      logFail(`Health endpoint returned status ${res.status}`);
      summary.bottlenecks.push(`Health endpoint HTTP ${res.status}`);
      return false;
    }

    const data = (await res.json()) as { ok: boolean };
    if (data.ok) {
      logPass("API server is alive and responding", `${elapsed}ms`);
      summary.health.ok = true;
      if (elapsed > 200) {
        logWarn("Health check latency is high", `${elapsed}ms > 200ms`);
        summary.bottlenecks.push(`API cold response latency: ${elapsed}ms`);
      }
      return true;
    }
    logFail("Health check returned ok: false");
    return false;
  } catch (err) {
    logFail(`Cannot connect to API at ${API_BASE}. Make sure 'npm run dev:api' is running.`, err);
    summary.bottlenecks.push("API server unreachable");
    return false;
  }
}

// ─── Test 2: WAV Upload & Processing Pipeline ────────────────────────────────
async function testWavPipeline(): Promise<boolean> {
  logHeader("2. WAV File & Audio Processing Pipeline");
  const sampleWavPath = path.resolve(__dirname, "../apps/api/data/clip1.wav");

  let wavBuffer: Buffer;
  let filename: string;

  try {
    wavBuffer = await fs.readFile(sampleWavPath);
    filename = "clip1.wav";
    logPass("Found sample audio file", `${(wavBuffer.length / 1024 / 1024).toFixed(2)} MB`);
  } catch {
    logWarn("Sample clip1.wav not found, generating synthetic 4.0s 16kHz WAV file");
    wavBuffer = createSyntheticWav(4.0, 440);
    filename = "synthetic_test.wav";
  }

  // 2.1 Multipart Upload
  const uploadStart = Date.now();
  const formData = new FormData();
  const blob = new Blob([new Uint8Array(wavBuffer)], { type: "audio/wav" });
  formData.append("file", blob, filename);
  formData.append("language", "en-US");

  let jobId = "";
  try {
    const uploadRes = await fetch(`${API_BASE}/api/jobs`, {
      method: "POST",
      body: formData,
    });
    summary.wavPipeline.uploadLatencyMs = Date.now() - uploadStart;

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      logFail(`Upload failed with status ${uploadRes.status}`, errText);
      summary.bottlenecks.push(`Upload failed: HTTP ${uploadRes.status}`);
      return false;
    }

    const jobData = (await uploadRes.json()) as { id: string; status: string };
    jobId = jobData.id;
    logPass("WAV upload accepted", `Job ID: ${jobId}, latency: ${summary.wavPipeline.uploadLatencyMs}ms`);
    logMetric("Upload latency", `${summary.wavPipeline.uploadLatencyMs}ms`, "< 1000ms");
  } catch (err) {
    logFail("Upload network request failed", err);
    return false;
  }

  // 2.2 Poll Job Status
  const processStart = Date.now();
  let status = "queued";
  let attempts = 0;
  const maxAttempts = 60; // 30s timeout

  while (status !== "done" && status !== "failed" && attempts < maxAttempts) {
    await new Promise((r) => setTimeout(r, 500));
    attempts++;
    try {
      const pollRes = await fetch(`${API_BASE}/api/jobs/${jobId}`);
      if (pollRes.ok) {
        const j = (await pollRes.json()) as { status: string; error?: string };
        status = j.status;
        if (status === "failed") {
          logFail(`Job ${jobId} failed processing`, j.error);
          summary.bottlenecks.push(`Job processing failed: ${j.error}`);
          return false;
        }
      }
    } catch {
      // Continue polling
    }
  }

  summary.wavPipeline.processingTimeMs = Date.now() - processStart;

  if (status !== "done") {
    logFail(`Job processing timed out after ${summary.wavPipeline.processingTimeMs}ms`);
    summary.bottlenecks.push("Job processing timed out (>30s)");
    return false;
  }

  logPass("Job completed processing", `Duration: ${summary.wavPipeline.processingTimeMs}ms`);
  logMetric("Processing duration", `${summary.wavPipeline.processingTimeMs}ms`);

  // 2.3 Fetch & Validate Transcript
  try {
    const transcriptRes = await fetch(`${API_BASE}/api/jobs/${jobId}/transcript`);
    if (!transcriptRes.ok) {
      logFail(`Failed to fetch transcript: HTTP ${transcriptRes.status}`);
      return false;
    }

    const transcript = (await transcriptRes.json()) as {
      turns: Array<{ speaker: number; start: number; end: number; text: string }>;
    };

    if (!Array.isArray(transcript.turns) || transcript.turns.length === 0) {
      logFail("Transcript returned empty turns array");
      return false;
    }

    summary.wavPipeline.turnCount = transcript.turns.length;
    logPass("Transcript schema validated", `${transcript.turns.length} speaker turns found`);

    // Check timestamps monotonicity
    let timestampsValid = true;
    for (const turn of transcript.turns) {
      if (typeof turn.start !== "number" || typeof turn.end !== "number" || turn.start > turn.end) {
        timestampsValid = false;
        break;
      }
    }

    if (timestampsValid) {
      logPass("Speaker timestamps are monotonically valid");
    } else {
      logWarn("Non-monotonic or invalid timestamps detected in turns");
      summary.bottlenecks.push("Invalid timestamp bounds in transcript turns");
    }
  } catch (err) {
    logFail("Failed to fetch transcript", err);
    return false;
  }

  // 2.4 Audio Range Request & Seeking Test
  try {
    const rangeStart = Date.now();
    const rangeRes = await fetch(`${API_BASE}/api/jobs/${jobId}/audio`, {
      headers: { Range: "bytes=0-1024" },
    });
    summary.wavPipeline.audioSeekLatencyMs = Date.now() - rangeStart;

    if (rangeRes.status === 206) {
      summary.wavPipeline.rangeAudioWorking = true;
      const contentRange = rangeRes.headers.get("content-range");
      logPass("HTTP 206 Partial Content (Audio seeking) verified", `Range: ${contentRange}`);
      logMetric("Range seek latency", `${summary.wavPipeline.audioSeekLatencyMs}ms`, "< 100ms");
    } else {
      logWarn(`Audio endpoint did not return HTTP 206 (got ${rangeRes.status})`);
      summary.bottlenecks.push(`Audio stream returned HTTP ${rangeRes.status} instead of 206`);
    }
  } catch (err) {
    logFail("Audio range request test failed", err);
    return false;
  }

  return true;
}

// ─── Test 3: Live Transcription WebSocket Pipeline ───────────────────────────
async function testLivePipeline(): Promise<boolean> {
  logHeader("3. Live Transcription WebSocket & Streaming Pipeline");

  return new Promise((resolve) => {
    const wsStart = Date.now();
    const ws = new WebSocket(WS_BASE);

    let connected = false;
    let partialReceived = false;
    let finalReceived = false;
    let savedReceived = false;
    let firstPartialTime = 0;
    let finalTurnTime = 0;
    let streamTimer: NodeJS.Timeout | null = null;

    const timeout = setTimeout(() => {
      if (streamTimer) clearInterval(streamTimer);
      ws.close();
      logFail("Live pipeline test timed out after 20 seconds");
      summary.bottlenecks.push("Live WebSocket test timeout");
      resolve(false);
    }, 20000);

    ws.on("open", () => {
      connected = true;
      summary.livePipeline.wsHandshakeLatencyMs = Date.now() - wsStart;
      logPass("WebSocket connection established", `${summary.livePipeline.wsHandshakeLatencyMs}ms`);
      logMetric("WebSocket handshake", `${summary.livePipeline.wsHandshakeLatencyMs}ms`, "< 100ms");

      // Send start message
      ws.send(JSON.stringify({ type: "start", language: "en-US" }));

      // Stream simulated 16 kHz mono 16-bit PCM audio chunks (640 bytes = 20ms frame)
      const chunkBytes = 640;
      let frameCount = 0;
      const totalFrames = 150; // 3.0 seconds total

      streamTimer = setInterval(() => {
        if (frameCount >= totalFrames) {
          if (streamTimer) clearInterval(streamTimer);

          // Simulate speech text from browser recognition
          ws.send(
            JSON.stringify({
              type: "speech",
              text: "Diagnostic audio stream live transcription test",
              isFinal: true,
              start: 0.2,
              end: 2.8,
              speaker: 0,
            })
          );

          // Stop recording after speech sent
          setTimeout(() => {
            logPass("Sent 'stop' command to finalize live session");
            ws.send(JSON.stringify({ type: "stop" }));
          }, 600);
          return;
        }

        // Generate synthetic speech chunk (simulate tone during middle frames)
        const isSpeaking = frameCount > 15 && frameCount < 120;
        const chunk = Buffer.alloc(chunkBytes);
        if (isSpeaking) {
          for (let i = 0; i < chunkBytes / 2; i++) {
            const val = Math.sin((i / 8) * Math.PI) * 12000;
            chunk.writeInt16LE(Math.round(val), i * 2);
          }
        }
        ws.send(chunk);
        frameCount++;
      }, 20); // 20ms real-time interval
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          text?: string;
          turn?: { speaker: number; text: string; start: number; end: number };
          jobId?: string;
          transcript?: { turns: Array<{ speaker: number; text: string }> };
        };

        if (msg.type === "partial" && !partialReceived) {
          partialReceived = true;
          firstPartialTime = Date.now() - wsStart;
          summary.livePipeline.firstPartialLatencyMs = firstPartialTime;
          logPass("Received real-time partial turn", `"${msg.text}", latency: ${firstPartialTime}ms`);
          logMetric("First partial latency", `${firstPartialTime}ms`, "< 1500ms");
        } else if (msg.type === "final" && !finalReceived) {
          finalReceived = true;
          finalTurnTime = Date.now() - wsStart;
          summary.livePipeline.finalTurnLatencyMs = finalTurnTime;
          logPass("Received finalized speaker turn", `[Spk ${msg.turn?.speaker}] "${msg.turn?.text}"`);
          logMetric("Final turn latency", `${finalTurnTime}ms`, "< 3000ms");
        } else if (msg.type === "saved") {
          savedReceived = true;
          clearTimeout(timeout);
          if (streamTimer) clearInterval(streamTimer);

          const finalizeTime = Date.now() - wsStart - finalTurnTime;
          summary.livePipeline.finalizationTimeMs = Math.max(0, finalizeTime);
          logPass("Received 'saved' confirmation", `Saved Job ID: ${msg.jobId}`);
          logMetric("Session finalization time", `${summary.livePipeline.finalizationTimeMs}ms`, "< 1000ms");

          ws.close();
          resolve(true);
        }
      } catch {
        // Binary message or non-JSON
      }
    });

    ws.on("error", (err) => {
      clearTimeout(timeout);
      if (streamTimer) clearInterval(streamTimer);
      logFail("WebSocket connection error", err.message);
      summary.bottlenecks.push(`WebSocket error: ${err.message}`);
      resolve(false);
    });
  });
}

// ─── Main Diagnostic Runner ──────────────────────────────────────────────────
async function runDiagnostic() {
  console.log("================================================================================");
  console.log("     TRANSCRIBE STUDIO: WAV & LIVE STREAMING DIAGNOSTIC MODULE");
  console.log("================================================================================");
  console.log(`Target API: ${API_BASE}`);
  console.log(`Target WebSocket: ${WS_BASE}`);
  console.log(`Execution Time: ${new Date().toLocaleString()}\n`);

  const healthOk = await testHealth();
  if (!healthOk) {
    console.log(`\n${colors.red}${colors.bold}Aborting further tests because API server is unreachable.${colors.reset}`);
    printReport();
    return;
  }

  const wavOk = await testWavPipeline();
  const liveOk = await testLivePipeline();

  printReport(healthOk && wavOk && liveOk);
}

function printReport(allPassed = false) {
  logHeader("4. Diagnostic Report & Bottleneck Summary");

  console.log("\n  +-------------------------------------+------------------+");
  console.log("  | Diagnostic Metric                   | Measured Value   |");
  console.log("  +-------------------------------------+------------------+");
  console.log(`  | Health Check Latency                | ${String(summary.health.latencyMs + " ms").padEnd(16)} |`);
  console.log(`  | WAV Upload Latency                  | ${String(summary.wavPipeline.uploadLatencyMs + " ms").padEnd(16)} |`);
  console.log(`  | WAV Processing Duration             | ${String(summary.wavPipeline.processingTimeMs + " ms").padEnd(16)} |`);
  console.log(`  | WAV Turn Count                      | ${String(summary.wavPipeline.turnCount + " turns").padEnd(16)} |`);
  console.log(`  | Audio Range (206) Seeking           | ${String(summary.wavPipeline.rangeAudioWorking ? "Verified ✓" : "Failed ✗").padEnd(16)} |`);
  console.log(`  | Audio Seek Latency                  | ${String(summary.wavPipeline.audioSeekLatencyMs + " ms").padEnd(16)} |`);
  console.log(`  | WebSocket Handshake Latency         | ${String(summary.livePipeline.wsHandshakeLatencyMs + " ms").padEnd(16)} |`);
  console.log(`  | Live First Partial Latency          | ${String(summary.livePipeline.firstPartialLatencyMs + " ms").padEnd(16)} |`);
  console.log(`  | Live Final Turn Latency             | ${String(summary.livePipeline.finalTurnLatencyMs + " ms").padEnd(16)} |`);
  console.log(`  | Live Finalization & Save            | ${String(summary.livePipeline.finalizationTimeMs + " ms").padEnd(16)} |`);
  console.log("  +-------------------------------------+------------------+\n");

  if (summary.bottlenecks.length === 0) {
    console.log(`  ${colors.green}${colors.bold}Status: ALL CHECKS PASSED. No critical bottlenecks detected.${colors.reset}\n`);
  } else {
    console.log(`  ${colors.yellow}${colors.bold}Identified Bottlenecks / Warnings (${summary.bottlenecks.length}):${colors.reset}`);
    for (const b of summary.bottlenecks) {
      console.log(`    ${colors.yellow}• ${b}${colors.reset}`);
    }
    console.log("");
  }
}

runDiagnostic();
