import { Router, type Request, type Response } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "../db.js";
import type { Prisma } from "@prisma/client";
import { handleUpload } from "../middleware/upload.js";
import { enqueueTranscriptionJob } from "../queue/jobs.js";
import { loadConfig } from "../config.js";
import { getLLMProvider } from "../providers/llm/index.js";
import type { Turn } from "@transcribe/shared";
import {
  isSupportedTargetLanguage,
  SUPPORTED_TARGET_LANGUAGES,
  NEMOTRON_SOURCE_LANGUAGES,
} from "@transcribe/shared";
import { getAudioStorageProvider, streamAudioToResponse } from "../services/storage.js";

/**
 * Helper to extract authenticated user ID from request headers.
 * Defaults to "user_default" when running unauthenticated in local development.
 */
export function getAuthenticatedUserId(req: Request): string {
  const headerUser = req.headers["x-user-id"];
  if (typeof headerUser === "string" && headerUser.trim()) {
    return headerUser.trim();
  }
  return "user_default";
}

/**
 * Checks if the requesting user owns the job.
 */
function isAuthorizedUser(jobUserId: string, requestingUserId: string): boolean {
  return jobUserId === requestingUserId;
}

/**
 * ==============================================================================
 * Jobs API Router
 * ==============================================================================
 *
 * REST API ENDPOINTS:
 * -------------------
 * - POST   /api/jobs            -> Upload file, create job record, enqueue to worker
 * - GET    /api/jobs/:id        -> Query job status and metadata
 * - GET    /api/jobs/:id/transcript -> Fetch generated speaker-labelled transcript
 * - GET    /api/jobs/:id/audio  -> Stream audio with HTTP 206 Range requests (seeking)
 * - DELETE /api/jobs/:id        -> Delete job, transcript, and audio files on disk
 *
 * HOW HTTP RANGE REQUESTS WORK (AUDIO SEEKING):
 * ---------------------------------------------
 * When an HTML5 `<audio>` element plays audio, it needs to be able to jump to any
 * position in the timeline (seeking) without downloading the entire 50 MB file first.
 * The browser sends an HTTP header: `Range: bytes=1048576-2097151`
 * The server responds with `HTTP 206 Partial Content` and only sends the requested bytes.
 * Express's `res.sendFile()` natively handles this RFC 7233 range negotiation!
 * ==============================================================================
 */

export const jobsRouter = Router();

/**
 * POST /api/jobs
 * Upload an audio or video file to start transcription.
 */
jobsRouter.post("/", handleUpload, async (req: Request, res: Response) => {
  if (!req.file) {
    return res.status(400).json({
      error:
        "No file uploaded. Please upload a file using the 'file' field in multipart/form-data.",
    });
  }

  const { originalname, mimetype, path: filePath } = req.file;
  const language = typeof req.body.language === "string" ? req.body.language : "en-US";
  const rawDuration =
    typeof req.body.duration === "string" ? parseFloat(req.body.duration) : undefined;
  const clientDuration =
    rawDuration && !Number.isNaN(rawDuration) && rawDuration > 0 ? rawDuration : undefined;
  const userId = getAuthenticatedUserId(req);

  try {
    // 1. Create Job record in PostgreSQL with status 'queued' and userId
    const job = await prisma.job.create({
      data: {
        userId,
        originalFilename: originalname,
        mimeType: mimetype,
        filePath,
        language,
        duration: clientDuration ? Math.round(clientDuration * 100) / 100 : null,
        status: "queued",
      },
    });

    // 2. Push job into the in-process PostgreSQL-backed queue for background processing
    await enqueueTranscriptionJob({
      jobId: job.id,
      userId: job.userId,
      filePath: job.filePath,
      originalFilename: job.originalFilename,
      language: job.language ?? undefined,
      clientDuration,
    });

    // 3. Respond with 201 Created and the job metadata
    return res.status(201).json({
      id: job.id,
      userId: job.userId,
      status: job.status,
      originalFilename: job.originalFilename,
      mimeType: job.mimeType,
      language: job.language,
      createdAt: job.createdAt.toISOString(),
    });
  } catch (err: unknown) {
    // If database or queue insertion fails, clean up the uploaded file via storage provider
    const storage = getAudioStorageProvider();
    await storage.delete(filePath).catch(() => {});
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error("[JobsRouter] Error creating job:", errorMsg);
    return res.status(500).json({ error: `Failed to create job: ${errorMsg}` });
  }
});

import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const sampleTranscriptPath = path.resolve(__dirname, "../../data/clip1_transcript.json");
const sampleAudioPath = path.resolve(__dirname, "../../data/clip1.wav");

// The "sample" demo is a read-only fixture, not a real database row. Persisted
// translations still need a parent Job row for their foreign key, so the first
// sample translation lazily creates a hidden, system-owned job. It never appears
// in GET /api/jobs because that query filters on the caller's userId.
const SAMPLE_JOB_ID = "sample";
const SAMPLE_JOB_OWNER = "system";

async function ensureSampleJob(): Promise<void> {
  await prisma.job.upsert({
    where: { id: SAMPLE_JOB_ID },
    update: {},
    create: {
      id: SAMPLE_JOB_ID,
      userId: SAMPLE_JOB_OWNER,
      status: "done",
      originalFilename: "clip1.wav (AI in Healthcare Sample)",
      mimeType: "audio/wav",
      filePath: sampleAudioPath,
      language: "en-US",
    },
  });
}

/**
 * GET /api/jobs
 * List all jobs for the authenticated user ordered by creation date descending.
 */
jobsRouter.get("/", async (req: Request, res: Response) => {
  const userId = getAuthenticatedUserId(req);
  try {
    const jobs = await prisma.job.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        userId: true,
        status: true,
        originalFilename: true,
        mimeType: true,
        duration: true,
        language: true,
        error: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return res.json({
      jobs: jobs.map((job) => ({
        ...job,
        createdAt: job.createdAt.toISOString(),
        updatedAt: job.updatedAt.toISOString(),
      })),
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn("[JobsRouter] Database query failed (PostgreSQL may be offline):", errorMsg);
    // Graceful fallback when Neon PostgreSQL is unreachable or unconfigured
    return res.json({ jobs: [] });
  }
});

/**
 * GET /api/jobs/:id
 * Retrieve metadata and current status of a job.
 */
jobsRouter.get("/:id", async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const userId = getAuthenticatedUserId(req);

  if (id === SAMPLE_JOB_ID) {
    return res.json({
      id: "sample",
      userId: "user_default",
      status: "done",
      originalFilename: "clip1.wav (AI in Healthcare Sample)",
      mimeType: "audio/wav",
      duration: 101,
      language: "en-US",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  try {
    const job = await prisma.job.findUnique({
      where: { id },
    });

    if (!job || !isAuthorizedUser(job.userId, userId)) {
      return res.status(404).json({ error: `Job with ID "${id}" was not found.` });
    }

    return res.json({
      id: job.id,
      userId: job.userId,
      status: job.status,
      originalFilename: job.originalFilename,
      mimeType: job.mimeType,
      duration: job.duration,
      language: job.language,
      error: job.error,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to fetch job: ${errorMsg}` });
  }
});

/**
 * GET /api/jobs/:id/transcript
 * Retrieve the speaker-labelled transcript for a completed job.
 */
jobsRouter.get("/:id/transcript", async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const userId = getAuthenticatedUserId(req);

  if (id === SAMPLE_JOB_ID) {
    try {
      const content = await fs.readFile(sampleTranscriptPath, "utf-8");
      const turns = JSON.parse(content);
      return res.json({
        jobId: "sample",
        status: "done",
        provider: "fixture",
        turns,
        createdAt: new Date().toISOString(),
      });
    } catch {
      return res.status(404).json({ error: "Sample transcript fixture file not found." });
    }
  }

  try {
    const job = await prisma.job.findUnique({
      where: { id },
      include: { transcript: true },
    });

    if (!job || !isAuthorizedUser(job.userId, userId)) {
      return res.status(404).json({ error: `Job with ID "${id}" was not found.` });
    }

    if (job.status !== "done") {
      return res.status(400).json({
        error: `Transcript is not ready. Current job status is "${job.status}".`,
        status: job.status,
      });
    }

    if (!job.transcript) {
      return res.status(404).json({ error: "Transcript record not found for completed job." });
    }

    return res.json({
      jobId: job.id,
      status: job.status,
      provider: job.transcript.provider,
      turns: job.transcript.turnsJson,
      words: job.transcript.wordsJson,
      createdAt: job.transcript.createdAt.toISOString(),
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to fetch transcript: ${errorMsg}` });
  }
});

/**
 * GET /api/jobs/:id/audio
 * Stream audio for playback and seeking in the browser.
 * Uses HTTP 206 Partial Content (range requests).
 */
jobsRouter.get("/:id/audio", async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const userId = getAuthenticatedUserId(req);

  if (id === SAMPLE_JOB_ID) {
    return res.sendFile(sampleAudioPath);
  }

  try {
    const job = await prisma.job.findUnique({
      where: { id },
    });

    if (!job || !isAuthorizedUser(job.userId, userId)) {
      return res.status(404).json({ error: `Job with ID "${id}" was not found.` });
    }

    // Prefer the normalized 16 kHz WAV if available, otherwise original file
    const audioFilePath = job.normalizedPath ?? job.filePath;
    const storage = getAudioStorageProvider();
    const contentType = job.normalizedPath ? "audio/wav" : job.mimeType;

    return await streamAudioToResponse(storage, audioFilePath, req.headers.range, res, contentType);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to stream audio: ${errorMsg}` });
  }
});

/**
 * DELETE /api/jobs/:id
 * Delete a job, its transcript, and all corresponding audio files from disk.
 */
jobsRouter.delete("/:id", async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const userId = getAuthenticatedUserId(req);

  try {
    const job = await prisma.job.findUnique({
      where: { id },
    });

    if (!job || !isAuthorizedUser(job.userId, userId)) {
      return res.status(404).json({ error: `Job with ID "${id}" was not found.` });
    }

    // 1. Delete files via the AudioStorageProvider
    const storage = getAudioStorageProvider();
    await storage.delete(job.filePath).catch(() => {});
    if (job.normalizedPath && job.normalizedPath !== job.filePath) {
      await storage.delete(job.normalizedPath).catch(() => {});
    }

    // 2. Delete Job from PostgreSQL
    // Notice: Due to `onDelete: Cascade` in schema.prisma, associated Transcripts are deleted automatically!
    await prisma.job.delete({
      where: { id },
    });

    // 204 No Content signifies successful deletion with no body to return
    return res.status(204).send();
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to delete job: ${errorMsg}` });
  }
});

/**
 * GET /api/jobs/languages (also mounted at /api/languages)
 * Return list of supported target languages and Nemotron source languages.
 */
jobsRouter.get("/meta/languages", (_req: Request, res: Response) => {
  return res.json({
    targetLanguages: SUPPORTED_TARGET_LANGUAGES,
    sourceLanguages: NEMOTRON_SOURCE_LANGUAGES,
  });
});

/**
 * POST /api/jobs/:id/translate
 * Translate a transcript into a supported target language.
 */
jobsRouter.post("/:id/translate", async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const userId = getAuthenticatedUserId(req);
  const { targetLanguage } = req.body;

  if (!targetLanguage || typeof targetLanguage !== "string") {
    return res.status(400).json({ error: "Missing or invalid 'targetLanguage' parameter." });
  }

  if (!isSupportedTargetLanguage(targetLanguage)) {
    return res.status(400).json({
      error: `Unsupported target language: "${targetLanguage}". Supported: ${SUPPORTED_TARGET_LANGUAGES.map((l) => l.code).join(", ")}`,
    });
  }

  // Store one canonical spelling so "ES" and "es" cannot create two rows.
  const language = targetLanguage.toLowerCase();

  // ---------------------------------------------------------------------------
  // 1. Authorize before reading anything.
  //
  // The old in-memory cache was checked before the ownership check. Keeping that
  // order against a database would turn a cache hit into a cross-tenant leak:
  // any caller could read another user's translation by guessing a job id.
  // ---------------------------------------------------------------------------
  let sourceTurns: Turn[];

  if (id === SAMPLE_JOB_ID) {
    try {
      const content = await fs.readFile(sampleTranscriptPath, "utf-8");
      sourceTurns = JSON.parse(content);
    } catch {
      return res.status(404).json({ error: "Sample transcript fixture file not found." });
    }
  } else {
    try {
      const job = await prisma.job.findUnique({
        where: { id },
        include: { transcript: true },
      });

      if (!job || !isAuthorizedUser(job.userId, userId)) {
        return res.status(404).json({ error: `Job with ID "${id}" was not found.` });
      }

      if (job.status !== "done" || !job.transcript) {
        return res
          .status(400)
          .json({ error: "Job is not done or has no transcript to translate." });
      }

      sourceTurns = job.transcript.turnsJson as unknown as Turn[];
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: `Failed to retrieve source transcript: ${errorMsg}` });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Return the stored translation for this job/language pair, if one exists.
  // ---------------------------------------------------------------------------
  try {
    const existing = await prisma.translation.findUnique({
      where: { jobId_targetLanguage: { jobId: id, targetLanguage: language } },
    });

    if (existing) {
      return res.json({
        jobId: id,
        targetLanguage: language,
        turns: existing.turnsJson,
        cached: true,
      });
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to read stored translation: ${errorMsg}` });
  }

  // ---------------------------------------------------------------------------
  // 3. Generate the translation and persist it.
  //
  // `upsert` keeps two simultaneous requests for the same job/language from
  // failing on the unique constraint; whichever writes last wins.
  // ---------------------------------------------------------------------------
  try {
    const config = loadConfig();
    const llm = getLLMProvider(config);
    const translatedTurns = await llm.translateTurns(sourceTurns, { targetLanguage: language });

    if (id === SAMPLE_JOB_ID) {
      await ensureSampleJob();
    }

    const saved = await prisma.translation.upsert({
      where: { jobId_targetLanguage: { jobId: id, targetLanguage: language } },
      update: {
        turnsJson: translatedTurns as unknown as Prisma.InputJsonValue,
      },
      create: {
        userId: id === SAMPLE_JOB_ID ? SAMPLE_JOB_OWNER : userId,
        jobId: id,
        targetLanguage: language,
        turnsJson: translatedTurns as unknown as Prisma.InputJsonValue,
      },
    });

    return res.json({
      jobId: id,
      targetLanguage: language,
      turns: saved.turnsJson,
      cached: false,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error("[Translation] Error translating turns:", errorMsg);
    return res.status(500).json({ error: `Translation failed: ${errorMsg}` });
  }
});

/**
 * GET /api/jobs/:id/translations
 * List the target languages that already have a stored translation for a job.
 */
jobsRouter.get("/:id/translations", async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const userId = getAuthenticatedUserId(req);

  // The sample demo is public; every real job must belong to the caller.
  if (id !== SAMPLE_JOB_ID) {
    try {
      const job = await prisma.job.findUnique({ where: { id } });

      if (!job || !isAuthorizedUser(job.userId, userId)) {
        return res.status(404).json({ error: `Job with ID "${id}" was not found.` });
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: `Failed to fetch job: ${errorMsg}` });
    }
  }

  try {
    const stored = await prisma.translation.findMany({
      where: { jobId: id },
      select: { targetLanguage: true },
      orderBy: { createdAt: "asc" },
    });

    return res.json({
      jobId: id,
      availableLanguages: stored.map((row) => row.targetLanguage),
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: `Failed to list translations: ${errorMsg}` });
  }
});
