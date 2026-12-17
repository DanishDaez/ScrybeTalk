# Project Status: Transcribe Studio

Last Updated: 2026-12-17

---

## 1. Current Phase & Next Task

- **Current Phase**: **Phase 10: Production Hardening & Cloud Storage** (Docker/Redis/BullMQ removed and migrated to Neon-only PostgreSQL + in-process queue; preparing for multi-tenant cloud deployment).
- **Single Next Task**: Apply the checked-in migrations to a fresh Neon PostgreSQL database and verify an upload and API restart using fixture inference.

---

## 2. What Works (Verified by Automated Tests & Builds)

All items below have been verified by running `npm test` (127/127 tests passing across 16 test suites), `npm run build` (`build:api` and `build:web` passing cleanly), and `npm run lint` (0 errors):

- **Local Development on Windows (No GPU, No Docker, No Redis)**: Operates 100% locally on Windows via `FixtureProvider`, deterministic mock LLM responses, and a single free-tier Neon PostgreSQL database.
- **Multi-Tenant Database Isolation (`userId` on `Job`, `Transcript` & `Translation`)**: Strict user isolation enforced at the database layer and across REST routes (`POST /api/jobs`, `GET /api/jobs`, `GET /api/jobs/:id`, `GET /api/jobs/:id/transcript`, `GET /api/jobs/:id/audio`, `POST /api/jobs/:id/translate`, `GET /api/jobs/:id/translations`, `DELETE /api/jobs/:id`), verified by automated cross-user isolation tests in `jobs.test.ts` (including translation leakage).
- **Audio Storage Provider Abstraction (`AudioStorageProvider` & `LocalStorageProvider`)**: Fully integrated across `jobsRouter` (upload cleanup, RFC 7233 range-request streaming, and deletion), background worker normalization, and `LiveSession` WAV compilation, verified by 14 unit tests in `storage.test.ts`.
- **Audio Upload & FFmpeg Normalization**: Files up to 50 MB in multiple formats (WAV, MP3, M4A, FLAC, OGG, MP4, MOV) automatically normalize to 16 kHz mono 16-bit PCM WAV.
- **PostgreSQL-Backed In-Process Job Queue (`InProcessTranscriptionQueue` & Worker)**: Replaces BullMQ/Redis with a bounded-concurrency (`concurrency: 2`) in-process queue backed by the `Job` table, featuring atomic PostgreSQL job claiming (`updateMany`), crash-loop guard (`attempts >= 3`), non-retryable missing-file handling (`NonRetryableJobError`), one-time startup recovery, and zero idle polling (allowing Neon to scale to zero). Verified by 6 unit tests in `queue.test.ts`.
- **Database Persistence (Neon PostgreSQL + Prisma)**: Prisma configured with pooled `DATABASE_URL` (`pgbouncer=true&connect_timeout=15`) and unpooled `DIRECT_URL` for migrations, managing `Job` (with `attempts`), `Transcript`, and `Translation` records with cascading deletes.
- **Audio Range Requests (RFC 7233)**: `GET /api/jobs/:id/audio` supports `HTTP 206 Partial Content` for instantaneous timeline scrubbing.
- **Word-Speaker Merge Engine**: Pure TypeScript logic in `apps/api/src/merge/` performs word midpoint speaker assignment, sentence boundary snapping (`max_stray=3`), and turn aggregation.
- **Subtitle Exporters**: Pure functions in `packages/shared/src/exporters/` export to `.srt`, `.vtt`, `.txt`, and `.json`.
- **Transcript Studio UI**: Interactive audio player with synchronized turn highlighting, jitter-free auto-scrolling, speed control (0.5x–2.0x), inline speaker renaming, and keyword search.
- **Multi-Language Translation**: Server-side LLM provider (`GeminiLLMProvider` / `FixtureLLMProvider`) translates turns while preserving timestamps, durations, and speaker IDs.
- **Persistent Translations**: Every generated translation is stored in the PostgreSQL `translations` table (one row per job and target language, unique on `(jobId, targetLanguage)`) and survives API restarts; the web viewer rehydrates stored translations on load.
- **Live Microphone Streaming**: In-browser AudioWorklet downsampler captures 16 kHz mono PCM and streams via WebSocket (`/ws/live`); server performs VAD and streams partial/final turns.
- **Live Session Finalization**: Ending a live recording automatically compiles PCM chunks into a WAV file, creating a permanent `Job` and `Transcript` in PostgreSQL.
- **AI Meeting Insights**: Generates structured executive summaries, discussion topics, decisions, and action items with mandatory timestamp citations.
- **Cross-Transcript Chat Agent**: Conversational agent answers questions across multiple transcripts with clickable audio jump pills.
- **Evaluation Benchmark Suite**: NIST-standard Diarization Error Rate (DER) and Word Error Rate (WER) evaluation tools in `eval/`.

---

## 3. What is Broken, Half-Finished, or Ephemeral

- **Real Nemotron GPU Inference Pipeline**:
  - The FastAPI microservice (`services/inference/main.py`), Colab setup notebook (`colab_setup.ipynb`), and Modal deployment script (`modal_app.py`) are fully coded.
  - However, running with live NVIDIA GPU weights (`nvidia/Nemotron-3-Diarization` and `nvidia/nemotron-3.5-asr-streaming-0.6b`) has only been tested in synthetic unit tests, not validated end-to-end with real audio.
- **Ephemeral Local Storage**:
  - Uploaded audio files and normalized WAVs are stored on local disk at `apps/api/data/uploads`.
  - In cloud container environments (Render, Cloud Run, Docker), local container disks are wiped on restart. Audio files must be stored in Cloudflare R2 or AWS S3.
- **Volatile In-Memory Cache for Insights**:
  - Meeting insights (`insightsStore` in `store.ts`) are stored in a JavaScript `Map`. Restarting the server erases all generated insights.
- **Cross-Transcript Search In-Memory Only**:
  - Cross-transcript search currently indexes terms in RAM using a TF-IDF dictionary. It does not scale to large databases and requires migration to PostgreSQL `pgvector`.
- **Code Style Warnings**:
  - Prettier formatting has minor warnings across untracked files and 6 ESLint unused variable warnings in `eval/pipeline_diagnostic.ts`.

---

## 4. Key Decisions Already Made

1. **Merge Logic in Node.js, Not Python**:
   - *Reason*: Keeping the word-speaker merge in pure TypeScript separates product business logic from GPU model execution, allowing the same merge to work with any ASR/diarization provider.
2. **Dual-Mode Inference Architecture (`fixture` vs `real`)**:
   - *Reason*: Allows the entire team to develop and test locally on Windows without requiring an NVIDIA graphics card or paid cloud instances.
3. **Audio Normalization to 16 kHz Mono 16-bit PCM WAV**:
   - *Reason*: This exact audio specification is strictly required by both Nemotron-3 Diarization and FastConformer ASR to prevent inference failure.
4. **RFC 7233 HTTP 206 Range Requests for Audio**:
   - *Reason*: Enables instant audio scrubbing in the browser audio player without waiting to download the complete audio file.
5. **In-Browser AudioWorklet for Live Microphone**:
   - *Reason*: Downsampling to 16 kHz mono 16-bit PCM directly on the user's browser reduces WebSocket network bandwidth by over 75% compared to streaming uncompressed 48 kHz audio.
6. **Live Stream Auto-Finalization to Standard Jobs**:
   - *Reason*: Reuses the existing `Job` and `Transcript` database schema so live recordings immediately gain all features of uploaded files (translation, export, insights, seeking).
7. **Strict Timestamp Citations for AI Agent**:
   - *Reason*: Enforcing timestamp citations (`[clip1.wav @ 01:22]`) eliminates LLM hallucination and lets users jump directly to the verified spoken dialogue.
8. **Serverless GPU Hosting with Modal**:
   - *Reason*: Modal scales to zero ($0 when idle) and fits within a $30/month free credit tier, avoiding costly 24/7 dedicated GPU hosting for an early-stage project.
9. **Translation Rows Linked to `Job`, Not `Transcript`**:
   - *Reason*: The old cache key was already job-scoped, `Job` owns `userId`, and `Job` is the cascade root, so deleting a job removes its translations in the same transaction without an extra join. This supersedes the earlier wording in `DEPLOYMENT_PLAN.md` Phase 14.
10. **Baseline the Existing Developer Database Before Adding Migrations**:
   - *Reason*: `apps/api/prisma/migrations/` did not exist even though the database already held 40 jobs and 26 transcripts, so `prisma migrate dev` would have prompted a destructive reset. A baseline migration was generated from the existing schema and marked applied with `prisma migrate resolve`, preserving all data and giving future (cloud) deployments real migration history.
11. **Remove Docker Desktop, BullMQ, and Redis in Favor of Neon-Only PostgreSQL + In-Process Queue**:
   - *Reason*: Running Docker Desktop on Windows consumed heavy RAM and disk space for two local containers. Replacing BullMQ/Redis with a bounded-concurrency (`concurrency: 2`) in-process queue backed by the existing PostgreSQL `Job` table (using atomic `updateMany` claims, `attempts` crash-loop guard, non-retryable missing-file handling, and zero idle polling) removes local infrastructure overhead and lets Neon's free tier scale to zero when idle.

---

## 5. Not Yet Tested End-to-End

- **Fresh Neon Cloud Database Migration & Runtime Verification**:
  - Prisma schema (`directUrl` + `Job.attempts`), re-ordered fresh-DB migration history (`20261101000000_init`, `20261102192054_add_translations`, `20261118000000_add_job_attempts`), and unit tests are verified locally, but `npx prisma migrate deploy` and end-to-end upload/restart verification against a live Neon project still need to be run with real Neon credentials in `apps/api/.env`.
- **Live GPU Inference Pipeline**:
  - End-to-end transcription of a real audio file through a live NVIDIA T4 GPU running `nvidia/Nemotron-3-Diarization` (RoPE) and `nvidia/nemotron-3.5-asr-streaming-0.6b` via Colab tunnel or Modal serverless function.
- **Secure WebSocket over Reverse Proxy (`wss://`)**:
  - Live microphone streaming has been tested over local unencrypted `ws://localhost:4000`, but not through a production reverse proxy (Cloudflare / Nginx) using `wss://`.
- **Concurrent Heavy Audio Uploads**:
  - Concurrency load testing of the in-process worker with multiple simultaneous FFmpeg normalization processes.

---

## 6. Session Log

### 2026-12-17 (Session 7 - GitHub preparation)

- Updated the ScrybeTalk quickstart and verified that the workspace lockfile matches the package manifests.
- Reviewed the publishable source and fixture files. Local environment files, recordings, database dumps, and generated reports are excluded by Git ignore rules.
- Generated Prisma Client, passed all 127 unit tests, and built both the API and the web app.
- Fresh Neon and live GPU verification are pending. To resume, configure a fresh Neon database in `apps/api/.env`, run `npx prisma migrate deploy --schema=prisma/schema.prisma` from `apps/api`, and test an upload before and after an API restart.

### 2026-11-18 (Session 6 - Phase 10: Remove Docker & Migrate to Neon-Only Architecture)
- **What was done**:
  - Updated `apps/api/prisma/schema.prisma`:
    - Added `directUrl = env("DIRECT_URL")` for Neon migrations alongside pooled `DATABASE_URL`.
    - Added `attempts Int @default(0)` to `Job` for the startup crash-loop guard.
  - Updated fresh-DB migration sequence:
    - Renamed `20261103000000_init` → `20261101000000_init` (for initializing a fresh Neon database cleanly before `20261102192054_add_translations`).
    - Added `apps/api/prisma/migrations/20261118000000_add_job_attempts/migration.sql`.
  - Removed Docker, BullMQ, and Redis:
    - Deleted `docker-compose.yml` and `apps/api/src/queue/connection.ts`.
    - Removed `bullmq` and `ioredis` from `apps/api/package.json` and refreshed `package-lock.json` via `npm install` (14 packages removed).
  - Implemented bounded-concurrency PostgreSQL-backed queue and worker:
    - Rewrote `apps/api/src/queue/jobs.ts` with `InProcessTranscriptionQueue` (`concurrency: 2`, `maxAttempts: 2`, exponential backoff, deduplication, `NonRetryableJobError`, zero idle polling, graceful `close()`).
    - Rewrote `apps/api/src/queue/worker.ts` with atomic `prisma.job.updateMany` claiming, `fs.access` missing-file non-retryable failure (`"Source file missing"`), retry-safe status reset, and one-time startup `recoverPendingJobs()` with `MAX_RECOVERY_ATTEMPTS = 3` crash-loop guard (`"Interrupted too many times"`).
    - Added 6 unit tests in `apps/api/src/queue/__tests__/queue.test.ts` covering bounded concurrency, retries/exhaustion, atomic claiming, startup crash-loop guard, missing-file handling, and graceful shutdown.
  - Updated API config, lifecycle, and Neon cold-start handling:
    - Removed `redisUrl` and added `directUrl` in `apps/api/src/config.ts` and `apps/api/src/__tests__/config.test.ts`.
    - Updated `apps/api/src/index.ts` to use `startTranscriptionWorker()` and increased `/api/health` DB probe timeout from `1000ms` to `5000ms`.
    - Updated `apps/api/.env.example` with Neon pooled (`pgbouncer=true&connect_timeout=15`) and direct connection string templates.
    - Updated `apps/api/src/__tests__/jobs.test.ts` mocked jobs with `attempts: 0`.
  - Updated frontend (`page.tsx`, `JobList.tsx`, `UploadDropzone.tsx`) to disable idle polling (letting Neon scale to zero) and replace Docker/Redis offline copy with Neon `DATABASE_URL` guidance.
  - Updated `PLAN.md` (Phase 10/11/12 + free PaaS ephemeral disk/spin-down caveat), `AGENTS.md`, `README.md`, and `STATUS.md`.
- **Verified**:
  - `npm install`: cleanly removed 14 BullMQ/Redis packages.
  - `npm run prisma:generate`: Prisma Client v6.4.1 generated cleanly.
  - `npm test`: 127/127 passing across 16 test suites.
  - `npm run build`: `build:api` (`tsc`) and `build:web` (`next build`) both clean.
  - `npm run lint`: 0 errors (11 pre-existing warnings in unrelated files).
- **What's unfinished**:
  - Manual verification against a real fresh Neon project (`npx prisma migrate deploy`, upload/restart smoke test).
  - Persistent meeting insights (`insightsStore`) and `pgvector` search.
- **Exact next step**:
  - Configure real Neon `DATABASE_URL` + `DIRECT_URL` in `apps/api/.env` and run `npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma` to verify the fresh Neon database end-to-end, then proceed to Phase 10: persist meeting insights in PostgreSQL.

### 2026-11-03 (Session 5 - Phase 10: Persistent Translations)
- **What was done**:
  - Added the `Translation` model to `apps/api/prisma/schema.prisma` (one row per job + target language, `@@unique([jobId, targetLanguage])`, `onDelete: Cascade`) plus the `Job.translations` relation.
  - Created Prisma migration history for the existing developer database:
    - Generated baseline `20261103000000_init` from the current schema and marked it applied with `npx prisma migrate resolve --applied`.
    - Applied `20261102192054_add_translations` via `npx prisma migrate dev`; all 40 jobs and 26 transcripts were preserved. A local backup was taken before migration.
  - Replaced the in-memory `translationsCache` Map in `apps/api/src/routes/jobs.ts` with PostgreSQL reads and writes:
    - Ownership is now checked before any translation lookup (the old cache hit ran before authorization).
    - Target languages are canonicalized to lowercase so `"ES"` and `"es"` share a single row.
    - Writes use `upsert`, so two simultaneous requests for the same job/language do not fail on the unique constraint.
    - `"sample"` demo translations persist under a hidden system-owned `Job` row (`userId = "system"`) so the demo path also survives restarts without appearing in job lists.
    - `GET /api/jobs/:id/translations` is now authenticated and reports `availableLanguages` from the database.
  - Extended the Prisma mock in `jobs.test.ts` with a `translation` delegate and `job.upsert`, and added 5 tests: persistence/cached response, case folding, cross-tenant isolation, unsupported language, and sample persistence.
  - Wired `TranscriptViewer.tsx` to rehydrate stored translations on load through the existing `fetchTranslations` client.
  - Updated `docs/privacy-and-retention.md`, `PLAN.md` (Phase 10 checklist), and `DEPLOYMENT_PLAN.md`.
- **Verified**:
  - `npm test`: 121/121 passing across 15 test suites.
  - `npm run build`: API `tsc` and Web `next build` both clean.
  - Manual restart proof: translated a completed job and the sample, stopped the API process, restarted it, and repeated both requests — responses returned `cached: true` with byte-identical turns, and the `translations` table held 2 rows.
- **What's unfinished**:
  - Persistent meeting insights (`insightsStore`) and `pgvector` search.
- **Exact next step**:
  - Phase 10, Task 5: Propose Prisma schema update adding an `Insight` model to persist meeting insights in PostgreSQL instead of the in-memory `insightsStore` Map.

### 2026-10-29 (Session 4 - Phase 10: Multi-Tenant Database Isolation)
- **What was done**:
  - Updated Prisma database schema (`apps/api/prisma/schema.prisma`):
    - Added `userId String @default("user_default")` with index to `Job`.
    - Added `userId String @default("user_default")` with index to `Transcript`.
  - Regenerated Prisma Client types (`npx prisma generate`).
  - Updated REST API routes in `apps/api/src/routes/jobs.ts`:
    - Enforced tenant boundaries on `GET /api/jobs`, `GET /api/jobs/:id`, `GET /api/jobs/:id/transcript`, `GET /api/jobs/:id/audio`, `DELETE /api/jobs/:id`, and `POST /api/jobs/:id/translate`.
    - Returns `404 Not Found` for resources owned by other users (preventing enumeration attacks).
  - Updated BullMQ worker (`apps/api/src/queue/worker.ts`) and live session (`apps/api/src/live/session.ts`) to attach `userId` on records.
  - Added multi-tenant isolation unit tests in `apps/api/src/__tests__/jobs.test.ts` proving cross-tenant isolation between User A and User B.
  - Verified total unit test suite: 116/116 passing across 15 test suites.
  - Verified production build: `npm run build` succeeds cleanly for both API and Web.
- **What's unfinished**:
  - Persistent database storage for translations and meeting insights.
  - Upgrade search to PostgreSQL `pgvector`.
- **Exact next step**:
  - Phase 10, Task 4: Propose Prisma schema update adding `Translation` model to persist multi-language translations in PostgreSQL.

### 2026-10-28 (Session 3 - Phase 10: AudioStorageProvider Integration)
- **What was done**:
  - Connected `AudioStorageProvider` to `apps/api/src/routes/jobs.ts`:
    - Range-request streaming (`GET /api/jobs/:id/audio`) now uses `streamAudioToResponse`.
    - Job deletion (`DELETE /api/jobs/:id`) now deletes original and normalized audio via `storage.delete()`.
    - Upload error cleanup now deletes orphaned uploads via `storage.delete()`.
  - Connected `AudioStorageProvider` to BullMQ worker (`apps/api/src/queue/worker.ts`):
    - Uses `storage.getLocalPath()` to decouple FFmpeg normalization from storage location.
  - Connected `AudioStorageProvider` to live microphone session (`apps/api/src/live/session.ts`):
    - Saves compiled session WAV via `storage.saveBuffer()`.
  - Added unit test in `storage.test.ts` for existing and absolute file path resolution (14 tests in suite).
  - Verified total unit test suite: 115/115 passing across 15 test suites.
  - Verified production build: `npm run build` succeeds cleanly for both API and Web.
- **What's unfinished**:
  - True database multi-tenancy (`userId` column on `Job` and `Transcript`).
  - Persistent database storage for translations and meeting insights.
- **Exact next step**:
  - Phase 10, Task 3: Propose Prisma schema update adding `userId` to `Job` and `Transcript` for review and approval.

### 2026-10-28 (Session 2 - Phase 10: AudioStorageProvider)
- **What was done**:
  - Implemented `AudioStorageProvider` interface in `apps/api/src/services/storage.ts`.
  - Implemented `LocalStorageProvider` for zero-GPU Windows offline development.
  - Implemented `streamAudioToResponse` helper for RFC 7233 range-request streaming (`HTTP 206 Partial Content`).
  - Added 13 comprehensive unit tests in `apps/api/src/services/__tests__/storage.test.ts` (all passing).
  - Verified total unit test suite: 114/114 passing across 15 test suites.
  - Verified production build: `npm run build` succeeds cleanly for both API and Web.
- **What's unfinished**:
  - Integrate `AudioStorageProvider` into `apps/api/src/routes/jobs.ts` and `apps/api/src/queue/worker.ts`.
  - Database schema migration adding `userId` to `Job` and `Transcript`.
- **Exact next step**:
  - Phase 10, Task 2: Connect `AudioStorageProvider` to `jobs.ts` upload and streaming routes, replacing direct `fs` calls.

### 2026-10-28 (Session 1 - Documentation Setup)
- **What was done**:
  - Initialized repo state tracking documentation: `PLAN.md`, `STATUS.md`, and updated `AGENTS.md`.
  - Audited full repository codebase and verified that Phases 1 through 9 baseline features are implemented.
  - Ran automated test suite: 101/101 unit tests passing across all 14 test suites in `apps/api`, `apps/web`, `packages/shared`, and `eval/`.
  - Ran production builds: `npm run build:api` (`tsc`) and `npm run build:web` (`next build`) both compile cleanly with zero errors.
  - Documented key architectural decisions, half-finished areas (ephemeral storage, in-memory caches), and remaining tasks for Phase 10 through Phase 12 Go-Live.
- **What's unfinished**:
  - Persistent Cloud Object Storage (`AudioStorageProvider`) to replace `./uploads` directory.
  - Database schema migration adding `userId` to `Job` and `Transcript`.
  - Real GPU verification of the Nemotron pipeline on live hardware.
- **Exact next step**:
  - Phase 10, Task 1: Create `AudioStorageProvider` abstraction in `apps/api/src/services/storage.ts` supporting both local file storage and S3/R2 cloud storage.

