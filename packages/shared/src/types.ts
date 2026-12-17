/**
 * A single word with timing information from the ASR model.
 */
export type Word = {
  word: string;
  start: number;
  end: number;
};

/**
 * A speaker diarization segment indicating who is speaking and when.
 * `speaker` is 0-based.
 */
export type SpeakerSegment = {
  start: number;
  end: number;
  speaker: number;
};

/**
 * A speaker turn: a contiguous block of text from one speaker.
 * `speaker` is 0-based.
 */
export type Turn = {
  speaker: number;
  start: number;
  end: number;
  text: string;
};

/**
 * A full transcript containing metadata and speaker turns.
 */
export type Transcript = {
  id: string;
  title: string;
  turns: Turn[];
};

/**
 * The result returned by a TranscriptionProvider.
 */
export type TranscriptionResult = {
  language: string;
  turns: Turn[];
  words?: Word[];
};

/**
 * Options passed to a TranscriptionProvider.
 */
export type TranscribeOptions = {
  language?: string;
};

/**
 * Interface for transcription providers.
 * Implementations: FixtureProvider, NemotronProvider, MuseProvider (future).
 */
export interface TranscriptionProvider {
  transcribe(audioPath: string, opts: TranscribeOptions): Promise<TranscriptionResult>;
}

/**
 * Lifecycle states of an asoynchronous transcription jb:
 *
 * 1. `queued`: File is uploaded and stored on disk. Job metadata is saved to Postgres,
 *    and a message is waiting in the Redis BullMQ queue for an available worker.
 * 2. `processing`: The BullMQ worker has picked up the job and is currently running
 *    FFmpeg normalization or executing the transcription model.
 * 3. `done`: Audio was successfully processed, transcription completed, and the
 *    resulting transcript is safely stored in Postgres.
 * 4. `failed`: Something went wrong (e.g. invalid audio format, worker crash, or model failure).
 *    The error message is recorded in the job record.
 */
export type JobStatus = "queued" | "processing" | "done" | "failed";

/**
 * Public representation of a transcription job.
 * This is what the API sends to the client/frontend when querying job status.
 */
export type Job = {
  id: string;
  status: JobStatus;
  originalFilename: string;
  mimeType: string;
  duration?: number | null;
  language?: string | null;
  error?: string | null;
  createdAt: string;
  updatedAt?: string;
};
