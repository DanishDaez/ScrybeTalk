/**
 * ==============================================================================
 * In-Process Transcription Queue (PostgreSQL-Backed)
 * ==============================================================================
 *
 * WHY AN IN-PROCESS QUEUE BACKED BY POSTGRESQL?
 * ---------------------------------------------
 * When a user uploads an audio file, converting it with FFmpeg and running an AI
 * model can take several seconds (or minutes). Processing inside the HTTP request
 * would time out the browser and allow concurrent uploads to overwhelm the CPU.
 *
 * Instead of running Redis + BullMQ via Docker, we keep the durable job state in
 * our existing Neon PostgreSQL `jobs` table and coordinate execution inside the
 * API process with a lightweight bounded-concurrency queue:
 * 1. The HTTP endpoint saves a `Job` row (`status = "queued"`) in PostgreSQL,
 *    triggers `enqueueTranscriptionJob()`, and returns HTTP 201 immediately.
 * 2. The queue runs at most `concurrency` (default: 2) jobs at a time with
 *    exponential backoff retries for transient failures.
 * 3. There is ZERO idle polling: when no jobs are queued, no timers or database
 *    queries run, allowing Neon's free tier to scale to zero cleanly.
 * 4. On server boot, a one-time startup recovery query re-enqueues any jobs that
 *    were left in `queued` or `processing` before an unexpected restart.
 * ==============================================================================
 */

export const TRANSCRIPTION_QUEUE_NAME = "transcription-jobs";

export interface TranscriptionJobData {
  jobId: string;
  userId?: string;
  filePath: string;
  originalFilename: string;
  language?: string;
  clientDuration?: number;
}

export interface TranscriptionJobContext {
  /** 1-based attempt number within this in-process queue lifecycle. */
  attempt: number;
  /** Maximum attempts configured on this queue. */
  maxAttempts: number;
}

export type TranscriptionJobProcessor = (
  data: TranscriptionJobData,
  context: TranscriptionJobContext
) => Promise<void>;

/**
 * Thrown by a job processor when a failure is permanent (for example, the
 * uploaded source audio file is missing on disk) and retrying will not help.
 */
export class NonRetryableJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableJobError";
  }
}

export interface InProcessTranscriptionQueueOptions {
  /** Maximum number of jobs executing simultaneously. Default: 2. */
  concurrency?: number;
  /** Total attempts per enqueued job (initial run + retries). Default: 2. */
  maxAttempts?: number;
  /** Base backoff delay in milliseconds before retrying. Default: 2000. */
  initialBackoffMs?: number;
}

interface QueuedItem {
  data: TranscriptionJobData;
  attempt: number;
}

export class InProcessTranscriptionQueue {
  private readonly concurrency: number;
  private readonly maxAttempts: number;
  private readonly initialBackoffMs: number;

  private processor: TranscriptionJobProcessor | null = null;
  private pending: QueuedItem[] = [];
  private trackedJobIds = new Set<string>();
  private inFlight = new Set<Promise<void>>();
  private retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private activeCount = 0;
  private closed = false;

  constructor(options: InProcessTranscriptionQueueOptions = {}) {
    this.concurrency = Math.max(1, options.concurrency ?? 2);
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 2);
    this.initialBackoffMs = Math.max(0, options.initialBackoffMs ?? 2000);
  }

  /**
   * Register the worker processor function and start draining any queued jobs.
   */
  setProcessor(processor: TranscriptionJobProcessor | null): void {
    this.processor = processor;
    if (processor && !this.closed) {
      this.drain();
    }
  }

  /**
   * Add a job to the queue if it is not already queued, running, or waiting for retry.
   * Returns `true` if accepted, `false` if deduplicated or if the queue is closed.
   */
  enqueue(data: TranscriptionJobData): boolean {
    if (this.closed) {
      return false;
    }

    if (this.trackedJobIds.has(data.jobId)) {
      return false;
    }

    this.trackedJobIds.add(data.jobId);
    this.pending.push({ data, attempt: 1 });
    this.drain();
    return true;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  get activeJobCount(): number {
    return this.activeCount;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  private drain(): void {
    if (this.closed || !this.processor) {
      return;
    }

    while (this.activeCount < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift();
      if (!next) break;

      this.activeCount += 1;
      const runPromise = this.executeItem(next);
      this.inFlight.add(runPromise);
      void runPromise.finally(() => {
        this.inFlight.delete(runPromise);
        this.activeCount -= 1;
        this.drain();
      });
    }
  }

  private async executeItem(item: QueuedItem): Promise<void> {
    const processor = this.processor;
    if (!processor) {
      this.trackedJobIds.delete(item.data.jobId);
      return;
    }

    try {
      await processor(item.data, {
        attempt: item.attempt,
        maxAttempts: this.maxAttempts,
      });
      this.trackedJobIds.delete(item.data.jobId);
    } catch (err: unknown) {
      const isNonRetryable = err instanceof NonRetryableJobError;
      const hasRetriesLeft = item.attempt < this.maxAttempts;

      if (isNonRetryable || !hasRetriesLeft || this.closed) {
        this.trackedJobIds.delete(item.data.jobId);
        return;
      }

      const delayMs = this.initialBackoffMs * Math.pow(2, item.attempt - 1);
      const timer = setTimeout(() => {
        this.retryTimers.delete(item.data.jobId);
        if (this.closed) {
          this.trackedJobIds.delete(item.data.jobId);
          return;
        }
        this.pending.push({
          data: item.data,
          attempt: item.attempt + 1,
        });
        this.drain();
      }, delayMs);

      this.retryTimers.set(item.data.jobId, timer);
    }
  }

  /**
   * Stop accepting new jobs, cancel pending retry timers, drop unstarted items,
   * and wait for currently running jobs to finish.
   */
  async close(): Promise<void> {
    this.closed = true;

    for (const item of this.pending) {
      this.trackedJobIds.delete(item.data.jobId);
    }
    this.pending = [];

    for (const [jobId, timer] of this.retryTimers.entries()) {
      clearTimeout(timer);
      this.trackedJobIds.delete(jobId);
    }
    this.retryTimers.clear();

    await Promise.allSettled(Array.from(this.inFlight));
  }
}

let queueInstance: InProcessTranscriptionQueue | null = null;

export function getTranscriptionQueue(): InProcessTranscriptionQueue {
  if (!queueInstance) {
    queueInstance = new InProcessTranscriptionQueue({
      concurrency: 2,
      maxAttempts: 2,
      initialBackoffMs: 2000,
    });
  }
  return queueInstance;
}

/**
 * Enqueue a new audio transcription task into the in-process background queue.
 */
export async function enqueueTranscriptionJob(data: TranscriptionJobData): Promise<void> {
  const queue = getTranscriptionQueue();
  queue.enqueue(data);
}
