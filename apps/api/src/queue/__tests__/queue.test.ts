import { describe, it, expect, vi, beforeEach } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import {
  InProcessTranscriptionQueue,
  type TranscriptionJobData,
} from "../jobs.js";

// ------------------------------------------------------------------------------
// Mock database, audio normalization, and storage for worker tests
// ------------------------------------------------------------------------------
interface MockJobRow {
  id: string;
  userId: string;
  status: "queued" | "processing" | "done" | "failed";
  originalFilename: string;
  mimeType: string;
  filePath: string;
  normalizedPath: string | null;
  duration: number | null;
  language: string | null;
  error: string | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
}

const mockJobs = new Map<string, MockJobRow>();
const mockTranscripts = new Map<string, Record<string, unknown>>();

vi.mock("../../db.js", () => {
  const prismaMock = {
    job: {
      findMany: vi.fn(async ({ where }: { where?: { status?: { in?: string[] } } }) => {
        const rows = Array.from(mockJobs.values());
        if (where?.status?.in) {
          return rows.filter((r) => where.status!.in!.includes(r.status));
        }
        return rows;
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id?: string; status?: string };
          data: {
            status?: MockJobRow["status"];
            error?: string | null;
            attempts?: { increment: number } | number;
          };
        }) => {
          let count = 0;
          for (const row of mockJobs.values()) {
            const idMatches = where.id === undefined || row.id === where.id;
            const statusMatches = where.status === undefined || row.status === where.status;
            if (idMatches && statusMatches) {
              if (data.status !== undefined) row.status = data.status;
              if (data.error !== undefined) row.error = data.error;
              if (typeof data.attempts === "object" && data.attempts !== null) {
                row.attempts += data.attempts.increment;
              } else if (typeof data.attempts === "number") {
                row.attempts = data.attempts;
              }
              row.updatedAt = new Date();
              count += 1;
            }
          }
          return { count };
        }
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Partial<MockJobRow> }) => {
          const row = mockJobs.get(where.id);
          if (!row) throw new Error(`Job ${where.id} not found`);
          Object.assign(row, data, { updatedAt: new Date() });
          return row;
        }
      ),
    },
    transcript: {
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { jobId: string };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const existing = mockTranscripts.get(where.jobId);
          const record = existing ? { ...existing, ...update } : { ...create };
          mockTranscripts.set(where.jobId, record);
          return record;
        }
      ),
    },
    $transaction: vi.fn(async (promises: Promise<unknown>[]) => Promise.all(promises)),
  };

  return { prisma: prismaMock };
});

const normalizeAudioMock = vi.fn(async (inputPath: string) => ({
  normalizedPath: inputPath,
  duration: 12.5,
}));

vi.mock("../../services/audio.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/audio.js")>();
  return {
    ...actual,
    normalizeAudio: (...args: unknown[]) => normalizeAudioMock(...(args as [string])),
  };
});

import {
  MAX_RECOVERY_ATTEMPTS,
  processTranscriptionJob,
  recoverPendingJobs,
} from "../worker.js";
import { prisma } from "../../db.js";

function seedJob(overrides: Partial<MockJobRow> & { id: string }): MockJobRow {
  const row: MockJobRow = {
    userId: "user_default",
    status: "queued",
    originalFilename: "sample.wav",
    mimeType: "audio/wav",
    filePath: "/nonexistent/sample.wav",
    normalizedPath: null,
    duration: null,
    language: "en-US",
    error: null,
    attempts: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  mockJobs.set(row.id, row);
  return row;
}

function makeJobData(jobId: string, filePath = "/tmp/audio.wav"): TranscriptionJobData {
  return {
    jobId,
    userId: "user_default",
    filePath,
    originalFilename: "audio.wav",
    language: "en-US",
  };
}

describe("InProcessTranscriptionQueue & PostgreSQL-Backed Worker", () => {
  beforeEach(() => {
    mockJobs.clear();
    mockTranscripts.clear();
    vi.clearAllMocks();
  });

  it("1. enforces bounded concurrency (concurrency: 2 with 4 enqueued jobs)", async () => {
    const queue = new InProcessTranscriptionQueue({
      concurrency: 2,
      maxAttempts: 1,
      initialBackoffMs: 10,
    });

    let running = 0;
    let maxObservedConcurrency = 0;
    const completed: string[] = [];

    queue.setProcessor(async (data) => {
      running += 1;
      maxObservedConcurrency = Math.max(maxObservedConcurrency, running);
      await new Promise((resolve) => setTimeout(resolve, 35));
      completed.push(data.jobId);
      running -= 1;
    });

    queue.enqueue(makeJobData("job-1"));
    queue.enqueue(makeJobData("job-2"));
    queue.enqueue(makeJobData("job-3"));
    queue.enqueue(makeJobData("job-4"));

    // Wait for all 4 jobs to complete
    await vi.waitFor(
      () => {
        expect(completed).toHaveLength(4);
      },
      { timeout: 1000 }
    );

    expect(maxObservedConcurrency).toBe(2);
    expect(completed.sort()).toEqual(["job-1", "job-2", "job-3", "job-4"]);
    await queue.close();
  });

  it("2. retries transient failures with backoff up to maxAttempts and stops after exhaustion", async () => {
    const queue = new InProcessTranscriptionQueue({
      concurrency: 2,
      maxAttempts: 2,
      initialBackoffMs: 15,
    });

    const attemptsByJob = new Map<string, number>();

    queue.setProcessor(async (data, context) => {
      attemptsByJob.set(data.jobId, context.attempt);
      if (data.jobId === "flaky-job" && context.attempt === 1) {
        throw new Error("Transient network blip");
      }
      if (data.jobId === "always-fails") {
        throw new Error("Persistent failure");
      }
    });

    queue.enqueue(makeJobData("flaky-job"));
    queue.enqueue(makeJobData("always-fails"));

    await vi.waitFor(
      () => {
        expect(attemptsByJob.get("flaky-job")).toBe(2);
        expect(attemptsByJob.get("always-fails")).toBe(2);
      },
      { timeout: 1000 }
    );

    // Wait briefly to confirm no 3rd attempt is scheduled
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(attemptsByJob.get("flaky-job")).toBe(2);
    expect(attemptsByJob.get("always-fails")).toBe(2);
    await queue.close();
  });

  it("3. atomically claims jobs so concurrent worker invocations execute only once", async () => {
    const tmpFile = path.join(os.tmpdir(), `transcribe-atomic-${Date.now()}.wav`);
    await fs.writeFile(tmpFile, Buffer.from("RIFF....WAVEfmt ....data...."));

    try {
      seedJob({ id: "atomic-job", status: "queued", filePath: tmpFile, attempts: 0 });
      const data = makeJobData("atomic-job", tmpFile);

      // Simulate two workers racing to process the same job simultaneously
      await Promise.all([
        processTranscriptionJob(data, { attempt: 1, maxAttempts: 2 }),
        processTranscriptionJob(data, { attempt: 1, maxAttempts: 2 }),
      ]);

      // Only one call should have succeeded in claiming and running FFmpeg/normalization
      expect(normalizeAudioMock).toHaveBeenCalledTimes(1);
      expect(mockJobs.get("atomic-job")?.status).toBe("done");
      expect(mockJobs.get("atomic-job")?.attempts).toBe(1);
      expect(mockTranscripts.has("atomic-job")).toBe(true);
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  });

  it("4. startup recovery enforces crash-loop guard (attempts >= 3) and resets interrupted processing jobs", async () => {
    seedJob({
      id: "crash-loop-job",
      status: "processing",
      attempts: MAX_RECOVERY_ATTEMPTS,
      filePath: "/tmp/crash.wav",
    });
    seedJob({
      id: "interrupted-job",
      status: "processing",
      attempts: 1,
      filePath: "/tmp/interrupted.wav",
    });
    seedJob({
      id: "still-queued-job",
      status: "queued",
      attempts: 0,
      filePath: "/tmp/queued.wav",
    });

    const queue = new InProcessTranscriptionQueue({ concurrency: 2, maxAttempts: 2 });
    const enqueueSpy = vi.spyOn(queue, "enqueue");

    await recoverPendingJobs(queue);

    // Crash-loop job marked failed and NOT re-enqueued
    expect(mockJobs.get("crash-loop-job")?.status).toBe("failed");
    expect(mockJobs.get("crash-loop-job")?.error).toBe("Interrupted too many times");

    // Interrupted processing job reset to 'queued' and re-enqueued
    expect(mockJobs.get("interrupted-job")?.status).toBe("queued");

    // Only the 2 recoverable jobs were enqueued
    const enqueuedIds = enqueueSpy.mock.calls.map(([job]) => job.jobId);
    expect(enqueuedIds).toEqual(["interrupted-job", "still-queued-job"]);
    expect(prisma.job.updateMany).toHaveBeenCalledWith({
      where: { id: "interrupted-job", status: "processing" },
      data: { status: "queued" },
    });

    await queue.close();
  });

  it("5. marks missing source files as failed immediately without retrying", async () => {
    const missingPath = path.join(os.tmpdir(), `does-not-exist-${Date.now()}.wav`);
    seedJob({ id: "missing-file-job", status: "queued", filePath: missingPath, attempts: 0 });

    const queue = new InProcessTranscriptionQueue({
      concurrency: 1,
      maxAttempts: 3,
      initialBackoffMs: 10,
    });

    const processorSpy = vi.fn((data: TranscriptionJobData, ctx) =>
      processTranscriptionJob(data, ctx)
    );
    queue.setProcessor(processorSpy);

    queue.enqueue(makeJobData("missing-file-job", missingPath));

    await vi.waitFor(
      () => {
        expect(mockJobs.get("missing-file-job")?.status).toBe("failed");
      },
      { timeout: 1000 }
    );

    // Wait longer than retry backoff to confirm zero retries occur
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(processorSpy).toHaveBeenCalledTimes(1);
    expect(mockJobs.get("missing-file-job")?.error).toBe("Source file missing");
    expect(normalizeAudioMock).not.toHaveBeenCalled();

    await queue.close();
  });

  it("6. close() cancels pending retry timers and prevents further job executions", async () => {
    const queue = new InProcessTranscriptionQueue({
      concurrency: 1,
      maxAttempts: 3,
      initialBackoffMs: 50,
    });

    const executed: string[] = [];

    queue.setProcessor(async (data) => {
      executed.push(data.jobId);
      throw new Error("Force retry");
    });

    queue.enqueue(makeJobData("retry-cancelled-job"));

    await vi.waitFor(
      () => {
        expect(executed).toEqual(["retry-cancelled-job"]);
      },
      { timeout: 500 }
    );

    // Close before the 50ms retry timer fires
    await queue.close();

    // Enqueueing after close must be ignored
    expect(queue.enqueue(makeJobData("after-close-job"))).toBe(false);

    // Wait past the retry delay to prove the retry timer was cancelled
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(executed).toEqual(["retry-cancelled-job"]);
  });
});
