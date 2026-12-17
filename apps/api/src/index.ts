import http from "node:http";
import express from "express";
import cors from "cors";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Turn } from "@transcribe/shared";
import { loadConfig } from "./config.js";
import { jobsRouter } from "./routes/jobs.js";
import { startTranscriptionWorker } from "./queue/worker.js";
import { prisma } from "./db.js";
import { setupLiveWebSocketServer } from "./live/server.js";
import { insightsRouter } from "./routes/insights.js";

/**
 * ==============================================================================
 * API Server Main Entry Point
 * ==============================================================================
 *
 * ARCHITECTURAL OVERVIEW:
 * -----------------------
 * 1. CONFIGURATION: Load strongly-typed environment config at startup (`loadConfig`).
 * 2. MIDDLEWARE:
 *    - `cors()`: Cross-Origin Resource Sharing allows our frontend (localhost:3000)
 *      to make API requests to this backend (localhost:4000).
 *    - `express.json()`: Parses incoming JSON request bodies.
 * 3. ROUTERS:
 *    - `/api/jobs`: Handles audio uploads, status polling, transcript fetching,
 *      audio streaming, and job deletion.
 *    - Existing sample endpoints for Phase 1 viewer backward-compatibility.
 * 4. BACKGROUND WORKER:
 *    - Starts the in-process PostgreSQL-backed transcription worker alongside the server
 *      and runs one-time startup recovery for interrupted jobs.
 * 5. GRACEFUL SHUTDOWN:
 *    - Handles SIGINT (Ctrl+C) and SIGTERM by closing open database connections,
 *      stopping background workers cleanly, and closing HTTP listener.
 * ==============================================================================
 */

const config = loadConfig();

export const app = express();

// Middlewares
app.use(cors());
app.use(express.json());

// ------------------------------------------------------------------------------
// Health & Information Endpoints
// ------------------------------------------------------------------------------
app.get("/", (_req, res) => {
  res.send("Transcribe API is running. Try /api/health or /api/transcripts/sample");
});

import { SUPPORTED_TARGET_LANGUAGES, NEMOTRON_SOURCE_LANGUAGES } from "@transcribe/shared";

app.get("/api/health", async (_req, res) => {
  let dbOnline = false;
  try {
    // Allow 5000ms so Neon serverless scale-to-zero cold starts don't falsely fail health checks
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("DB timeout")), 5000)
    );
    await Promise.race([prisma.$queryRaw`SELECT 1`, timeoutPromise]);
    dbOnline = true;
  } catch {
    dbOnline = false;
  }
  res.json({ ok: true, database: dbOnline });
});

app.get("/api/languages", (_req, res) => {
  res.json({
    targetLanguages: SUPPORTED_TARGET_LANGUAGES,
    sourceLanguages: NEMOTRON_SOURCE_LANGUAGES,
  });
});

// ------------------------------------------------------------------------------
// Phase 1 Backward Compatibility Endpoints (Sample Viewer)
// ------------------------------------------------------------------------------
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.get("/api/transcripts/sample", async (_req, res) => {
  const file = path.resolve(__dirname, "../data/clip1_transcript.json");
  const turns: Turn[] = JSON.parse(await readFile(file, "utf-8"));
  res.json({ id: "sample", title: "AI in healthcare (sample)", turns });
});

app.get("/api/audio/sample", (_req, res) => {
  res.sendFile(path.resolve(__dirname, "../data/clip1.wav"));
});

// ------------------------------------------------------------------------------
// Phase 2 Job Management Endpoints
// ------------------------------------------------------------------------------
app.use("/api/jobs", jobsRouter);
app.use("/api", insightsRouter);
app.use("/api/insights", insightsRouter);

// ------------------------------------------------------------------------------
// Server & Background Worker Lifecycle
// ------------------------------------------------------------------------------
// Only start listening and launch workers if this file is run directly (not imported in tests)
if (process.env.NODE_ENV !== "test") {
  const httpServer = http.createServer(app);
  const wss = setupLiveWebSocketServer(httpServer);

  const server = httpServer.listen(config.port, () => {
    console.log(`API running on http://localhost:${config.port}`);
    console.log(`WebSocket live transcription on ws://localhost:${config.port}/ws/live`);
  });

  // Start in-process PostgreSQL-backed background worker
  const worker = startTranscriptionWorker();
  console.log("[Worker] Background transcription worker started.");

  // Graceful shutdown handler
  const handleShutdown = async () => {
    console.log("\nShutting down gracefully...");
    await worker.close().catch(() => {});
    await prisma.$disconnect().catch(() => {});
    wss.close();
    server.close(() => {
      console.log("HTTP and WebSocket server closed.");
      process.exit(0);
    });
  };

  process.on("SIGINT", handleShutdown);
  process.on("SIGTERM", handleShutdown);
}
