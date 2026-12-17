import fs from "node:fs/promises";
import { Prisma } from "@prisma/client";
import {
  getTranscriptionQueue,
  InProcessTranscriptionQueue,
  NonRetryableJobError,
  type TranscriptionJobContext,
  type TranscriptionJobData,
} from "./jobs.js";
import { prisma } from "../db.js";
import { normalizeAudio } from "../services/audio.js";
import { FixtureProvider } from "../providers/fixture.js";
import { NemotronProvider } from "../providers/nemotron.js";
import { loadConfig } from "../config.js";
import { getAudioStorageProvider } from "../services/storage.js";

/**
 * ==============================================================================
 * In-Process Background Transcription Worker (PostgreSQL-Backed)
 * ==============================================================================
 *
 * THE WORKFLOW OF A TRANSCRIPTION JOB:
 * 1. ATOMIC CLAIM: Claim the job in PostgreSQL using `updateMany` where
 *    `status = "queued"` -> `"processing"` and increment `attempts`. If `count === 0`,
 *    another execution already claimed it (or it is no longer queued) so skip silently.
 * 2. SOURCE FILE CHECK: Confirm the uploaded audio file still exists on disk. If it
 *    was lost (e.g. ephemeral container disk wipe), mark the job `failed` with
 *    `"Source file missing"` and throw `NonRetryableJobError` so it is not retried.
 * 3. NORMALIZATION: FFmpeg converts the file to 16 kHz mono 16-bit PCM WAV.
 * 4. INFERENCE: Call the configured provider (`FixtureProvider` or `NemotronProvider`).
 * 5. PERSIST: Save the resulting speaker turns into `transcripts` and mark the job
 *    `"done"` inside a database transaction.
 * 6. ERROR HANDLING:
 *    - `NonRetryableJobError`: leave marked `"failed"` and stop immediately.
 *    - Transient error with retries remaining: reset `status = "queued"` with the error
 *      message so the next retry can atomically re-claim the job after backoff.
 *    - Final attempt failed: mark `status = "failed"` with the error message.
 * ==============================================================================
 */

/**
 * Maximum number of claims allowed before startup recovery refuses to re-enqueue
 * a job (crash-loop guard for jobs that repeatedly kill the worker process).
 */
export const MAX_RECOVERY_ATTEMPTS = 3;

export async function processTranscriptionJob(
  data: TranscriptionJobData,
  context: TranscriptionJobContext = { attempt: 1, maxAttempts: 2 }
): Promise<void> {
  const { jobId, filePath, language } = data;
  const config = loadConfig();

  const providerName =
    config.provider === "nemotron" && config.inferenceUrl ? "nemotron" : "fixture";
  const provider =
    providerName === "nemotron"
      ? new NemotronProvider(config.inferenceUrl!)
      : new FixtureProvider();

  // Step 1: Atomically claim the job in PostgreSQL (only if still 'queued')
  const claim = await prisma.job.updateMany({
    where: { id: jobId, status: "queued" },
    data: {
      status: "processing",
      error: null,
      attempts: { increment: 1 },
    },
  });

  if (claim.count === 0) {
    // Already claimed by another worker or no longer queued — skip silently
    return;
  }

  console.log(
    `[Worker] Started processing job ${jobId} (attempt ${context.attempt}/${context.maxAttempts}, file: ${filePath})`
  );

  try {
    // Step 2: Resolve local file path and verify the source file exists before FFmpeg
    const storage = getAudioStorageProvider();
    let localInputPath = filePath;
    try {
      localInputPath = await storage.getLocalPath(filePath);
    } catch {
      localInputPath = filePath;
    }

    try {
      await fs.access(localInputPath);
    } catch {
      const missingMsg = "Source file missing";
      await prisma.job
        .update({
          where: { id: jobId },
          data: { status: "failed", error: missingMsg },
        })
        .catch((dbErr) => {
          console.error(`[Worker] Failed to mark missing-file job ${jobId} as failed:`, dbErr);
        });
      throw new NonRetryableJobError(missingMsg);
    }

    // Step 3: Normalise audio to 16 kHz mono WAV using FFmpeg
    let normalizedPath = localInputPath;
    let duration = 0;
    try {
      const res = await normalizeAudio(
        localInputPath,
        config.uploadDir,
        config.maxDurationSeconds,
        data.clientDuration
      );
      normalizedPath = res.normalizedPath;
      duration = res.duration;
    } catch (normErr: unknown) {
      // If FFmpeg is missing locally but we are delegating to a remote GPU service,
      // the GPU service has FFmpeg built-in and will normalise the audio automatically.
      if (providerName === "nemotron") {
        console.log(
          `[Worker] Local FFmpeg not found; delegating audio conversion to remote GPU service.`
        );
        normalizedPath = filePath;
        duration = data.clientDuration ?? 0;
      } else {
        throw normErr;
      }
    }

    // Update job with normalized path and probed duration
    await prisma.job.update({
      where: { id: jobId },
      data: { normalizedPath, duration: duration > 0 ? duration : null },
    });

    // Step 4: Call transcription provider
    const transcriptionResult = await provider.transcribe(normalizedPath, {
      language,
    });

    const turnsInput = transcriptionResult.turns as unknown as Prisma.InputJsonValue;
    const wordsInput = (transcriptionResult.words ?? null) as unknown as Prisma.InputJsonValue;

    // Step 5: Save transcript and mark job as 'done' inside a database transaction
    const jobUserId = data.userId ?? "user_default";

    await prisma.$transaction([
      prisma.transcript.upsert({
        where: { jobId },
        create: {
          jobId,
          userId: jobUserId,
          turnsJson: turnsInput,
          wordsJson: wordsInput,
          provider: providerName,
        },
        update: {
          userId: jobUserId,
          turnsJson: turnsInput,
          wordsJson: wordsInput,
          provider: providerName,
        },
      }),
      prisma.job.update({
        where: { id: jobId },
        data: { status: "done" },
      }),
    ]);

    console.log(`[Worker] Successfully completed job ${jobId}`);
  } catch (err: unknown) {
    if (err instanceof NonRetryableJobError) {
      // Already marked 'failed' in PostgreSQL; propagate so the queue skips retries.
      throw err;
    }

    const errorMessage = err instanceof Error ? err.message : String(err);
    const willRetry = context.attempt < context.maxAttempts;

    if (willRetry) {
      console.warn(
        `[Worker] Job ${jobId} failed on attempt ${context.attempt}/${context.maxAttempts}; resetting to 'queued' for retry:`,
        errorMessage
      );
      await prisma.job
        .update({
          where: { id: jobId },
          data: {
            status: "queued",
            error: errorMessage,
          },
        })
        .catch((dbErr) => {
          console.error(`[Worker] Failed to re-queue job ${jobId}:`, dbErr);
        });
    } else {
      console.error(`[Worker] Job ${jobId} failed permanently:`, errorMessage);
      await prisma.job
        .update({
          where: { id: jobId },
          data: {
            status: "failed",
            error: errorMessage,
          },
        })
        .catch((dbErr) => {
          console.error(`[Worker] Failed to update error status for job ${jobId}:`, dbErr);
        });
    }

    throw err;
  }
}

/**
 * One-time startup recovery: finds any jobs left in `queued` or `processing`
 * from before a server restart, enforces the crash-loop guard (`attempts >= 3`),
 * resets interrupted `processing` jobs back to `queued`, and enqueues them.
 */
export async function recoverPendingJobs(
  queue: InProcessTranscriptionQueue = getTranscriptionQueue()
): Promise<void> {
  const pendingJobs = await prisma.job.findMany({
    where: { status: { in: ["queued", "processing"] } },
    orderBy: { createdAt: "asc" },
  });

  if (pendingJobs.length === 0) {
    return;
  }

  console.log(`[Worker] Startup recovery found ${pendingJobs.length} unfinished job(s).`);

  for (const job of pendingJobs) {
    if (job.attempts >= MAX_RECOVERY_ATTEMPTS) {
      console.warn(
        `[Worker] Job ${job.id} reached ${job.attempts} attempts (>= ${MAX_RECOVERY_ATTEMPTS}); marking failed (crash-loop guard).`
      );
      await prisma.job.update({
        where: { id: job.id },
        data: {
          status: "failed",
          error: "Interrupted too many times",
        },
      });
      continue;
    }

    if (job.status === "processing") {
      await prisma.job.updateMany({
        where: { id: job.id, status: "processing" },
        data: { status: "queued" },
      });
    }

    queue.enqueue({
      jobId: job.id,
      userId: job.userId,
      filePath: job.filePath,
      originalFilename: job.originalFilename,
      language: job.language ?? undefined,
      clientDuration: job.duration ?? undefined,
    });
  }
}

export interface TranscriptionWorkerHandle {
  close(): Promise<void>;
}

/**
 * Register the job processor on the in-process queue and kick off one-time
 * startup recovery for interrupted jobs.
 */
export function startTranscriptionWorker(): TranscriptionWorkerHandle {
  const queue = getTranscriptionQueue();
  queue.setProcessor(processTranscriptionJob);

  void recoverPendingJobs(queue).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[Worker] Startup job recovery skipped (database may be offline):", msg);
  });

  return {
    close: () => queue.close(),
  };
}
