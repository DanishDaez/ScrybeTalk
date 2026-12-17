# Project Plan: Transcribe Studio

> **Speaker-Labelled Transcription & Intelligence Platform**  
> Status Key: `[x]` Done | `[~]` In progress / Partially verified | `[ ]` Not started

---

## Phase 1: Workspace & Tooling Foundation
**Goal**: Set up monorepo workspaces, shared types, linting, testing, and dev infrastructure on Windows.

- [x] Set up npm workspaces (`apps/api`, `apps/web`, `packages/shared`).
- [x] Configure TypeScript for all workspaces with type checking.
- [x] Configure Vitest test runner in `apps/api` and root `npm test` script.
- [x] Set up ESLint 9 and Prettier 3 for repo-wide code style.
- [x] Create `packages/shared` with shared domain types (`Turn`, `Word`, `SpeakerSegment`, `Job`, `Transcript`).
- [x] Create `.env.example` templates and typed configuration loader (`apps/api/src/config.ts`).
- [x] Write root `README.md` with Windows + PowerShell setup guide (no local GPU required).

---

## Phase 2: Jobs, Upload, and Audio Normalisation
**Goal**: Handle media uploads, audio conversion with FFmpeg, background queuing, and database tracking.

- [x] Create `docker-compose.yml` for local PostgreSQL (5432) and Redis (6379).
- [x] Define Prisma schema with `Job` and `Transcript` models, cascading deletes, and migration scripts.
- [x] Implement multipart upload handler (`POST /api/jobs`) with file type, size (50 MB), and duration validation.
- [x] Implement BullMQ background job queue and worker (`apps/api/src/queue/worker.ts`).
- [x] Implement FFmpeg normalization pipeline (`apps/api/src/services/audio.ts`) producing 16 kHz mono 16-bit PCM WAV.
- [x] Implement job management endpoints (`GET /api/jobs`, `GET /api/jobs/:id`, `DELETE /api/jobs/:id`).
- [x] Implement RFC 7233 range-request audio streamer (`GET /api/jobs/:id/audio`) for timeline seeking (`HTTP 206`).
- [x] Add offline `FixtureProvider` for zero-GPU local development.
- [x] Write unit tests for upload validation, job state machine, and audio normalization.

---

## Phase 3: Provider Interface & Word-Speaker Merge Logic
**Goal**: Decouple model execution from business logic and accurately combine ASR words with diarization speaker segments.

- [x] Define `TranscriptionProvider` interface in `packages/shared/src/types.ts`.
- [x] Implement `FixtureProvider` returning deterministic clip1 dialogue.
- [x] Implement word midpoint speaker assignment (`assignSpeaker`).
- [x] Implement sentence boundary snapping (`snapBoundaries`) with stray turn lookahead.
- [x] Implement consecutive turn aggregator (`turnsFromWords`).
- [x] Implement complete merge pipeline (`mergeWordsAndSpeakers` in `apps/api/src/merge/index.ts`).
- [x] Write comprehensive unit tests for merge logic and edge cases in `apps/api/src/merge/__tests__/merge.test.ts`.

---

## Phase 4: Python Inference Service & Model Pipeline
**Goal**: Run NVIDIA Nemotron-3 Diarization and Nemotron-3.5 ASR streaming models on GPU.

- [x] Create FastAPI microservice (`services/inference/main.py`) with `/health` and `/transcribe` endpoints.
- [x] Implement dual-mode switch (`MODE=fixture` vs `MODE=real`) with CUDA/CPU detection.
- [x] Implement Nemotron-3 Diarization pipeline with source-built Hugging Face Transformers (RoPE support).
- [x] Implement Nemotron-3.5 ASR streaming FastConformer with word-level timestamps (`return_hypotheses=True`).
- [x] Create single-cell Google Colab notebook (`services/inference/colab_setup.ipynb`) with Cloudflare tunnel.
- [x] Create serverless GPU deployment script with Modal (`services/inference/modal_app.py`).
- [x] Create `NemotronProvider` in Node.js API (`apps/api/src/providers/nemotron.ts`) calling the Python service.
- [x] Document inference findings and long audio chunking strategy in `docs/inference-notes.md`.
- [ ] End-to-end verification of real Nemotron ASR & diarization on a live GPU instance.
  - *Done when*: Running `colab_setup.ipynb` on a Colab GPU or `modal deploy` transcribes a real audio file via the API and returns speaker turns matching the speaker voices.

---

## Phase 5: Transcript Studio Frontend & Exporters
**Goal**: Deliver a responsive, accessible web interface for playback, editing, and exporting transcripts.

- [x] Configure TanStack Query for background polling and optimistic UI updates.
- [x] Configure TanStack Virtual in `TranscriptViewer.tsx` for smooth rendering of long transcripts.
- [x] Build drag-and-drop file upload component (`UploadDropzone.tsx`) with client-side duration sniffing.
- [x] Build job list and status tracker (`JobList.tsx`).
- [x] Build synchronized audio player with click-to-seek and active turn highlighting.
- [x] Implement jitter-free auto-scrolling with manual scroll detection and pause/resume banner.
- [x] Implement playback speed control (`PlaybackSpeedControl.tsx`: 0.5x, 0.75x, 1x, 1.25x, 1.5x, 2x).
- [x] Implement inline speaker renaming with instant UI update and `localStorage` persistence.
- [x] Implement real-time keyword search with `<mark>` badge highlighting.
- [x] Implement multi-format subtitle exporters in `packages/shared/src/exporters/` (SRT, WebVTT, TXT, JSON).
- [x] Build export dropdown menu (`ExportMenu.tsx`) with one-click clipboard copy.

---

## Phase 6: Multi-Language Translation
**Goal**: Translate speaker turns into supported foreign languages while preserving timestamps and speaker labels.

- [x] Define `LLMProvider` interface in `apps/api/src/providers/llm/types.ts`.
- [x] Implement `FixtureLLMProvider` with deterministic translations for offline dev.
- [x] Implement `GeminiLLMProvider` with structured JSON output and Zod schema validation.
- [x] Implement batch translation endpoint (`POST /api/jobs/:id/translate`) with context preservation.
- [x] Support target languages (Spanish, French, German, Japanese, Hindi, Chinese, Italian, Portuguese).
- [x] Build language switcher bar and original/translated toggle in `TranscriptViewer.tsx`.
- [x] Write unit tests verifying JSON schema validation, error handling, and speaker preservation.

---

## Phase 7: Real-Time Live Microphone Streaming
**Goal**: Stream microphone audio from the browser, perform low-latency diarization/ASR, and save completed sessions.

- [x] Build custom in-browser `AudioWorklet` processor downsampling mic input to 16 kHz mono 16-bit PCM.
- [x] Implement WebSocket streaming server (`/ws/live` in `apps/api/src/live/server.ts`).
- [x] Implement server-side Voice Activity Detection (`apps/api/src/live/vad.ts`).
- [x] Implement live session state manager (`apps/api/src/live/session.ts`) pushing partial and final turns.
- [x] Implement auto-finalization: compile PCM chunks to WAV, create `Job` and `Transcript` records in Postgres.
- [x] Build live recording UI (`LiveTranscription.tsx`) with live volume meter and reconnection handling.
- [x] Write unit tests for WebSocket lifecycle, heartbeat ping/pong, and session finalization.

---

## Phase 8: AI Meeting Insights & Cross-Transcript Agent
**Goal**: Generate structured meeting summaries and enable natural language Q&A across historical transcripts.

- [x] Implement structured meeting insights generator (executive summary, discussion topics, decisions, action items).
- [x] Enforce mandatory audio timestamp citations for every generated decision and action item.
- [x] Implement 10-minute map-reduce chunking for transcripts longer than LLM context limits.
- [x] Implement cross-transcript search engine (`apps/api/src/insights/search.ts`).
- [x] Build conversational chat agent (`apps/api/src/insights/agent.ts`) with read-only tools and citation links.
- [x] Build meeting insights UI (`TranscriptInsightsView.tsx`) with clickable audio jump links.
- [x] Build cross-meeting chat UI (`AgentChatView.tsx`) with verified citation pills (`[clip1.wav @ 01:22]`).
- [x] Implement multi-tenant data isolation and prompt injection defenses in agent tools.
- [x] Write unit tests for insights generation, citation validation, and cross-transcript search.

---

## Phase 9: Evaluation, Diagnostics & Documentation
**Goal**: Validate accuracy metrics, provide diagnostic tools, and document operational findings.

- [x] Build NIST RT-standard Diarization Error Rate (DER) tool (`eval/der.ts`).
- [x] Build Word Error Rate (WER) tool (`eval/wer.ts`) using Levenshtein distance.
- [x] Create benchmark dataset of hand-checked dialogues (`eval/data/`).
- [x] Implement automated pipeline diagnostic CLI (`eval/pipeline_diagnostic.ts`).
- [x] Document model architecture, chunking, and memory findings in `docs/inference-notes.md`.
- [x] Document privacy, retention, and OpenMDW 1.1 licensing terms in `docs/privacy-and-retention.md`.
- [x] Create end-to-end manual testing guide (`docs/manual_test_guide.html`).

---

## Phase 10: Production Hardening & Cloud Storage
**Goal**: Prepare the codebase for cloud deployment by replacing local storage and ephemeral memory stores.

- [x] Abstract audio storage behind `AudioStorageProvider` (`LocalStorageProvider` implemented and verified; S3/R2 ready for cloud).
- [x] Connect `AudioStorageProvider` into `apps/api/src/routes/jobs.ts` and `apps/api/src/queue/worker.ts`.
- [x] Add `userId` to Prisma schema (`Job` and `Transcript`) with client generation and multi-tenant isolation.
- [x] Persist translations in PostgreSQL (`Translation` model) instead of in-memory `translationsCache` Map.
  - *Done when*: Restarting the backend server preserves all previously generated translations.
- [x] Remove local Docker Desktop, BullMQ, and Redis; migrate to Neon PostgreSQL + bounded-concurrency in-process PostgreSQL-backed queue (with atomic claiming, crash-loop guard `attempts`, missing-file non-retry handling, and zero idle polling).
  - *Done when*: `docker-compose.yml`, `bullmq`, and `ioredis` are removed, Prisma supports `DATABASE_URL` + `DIRECT_URL`, all unit tests and builds pass, and fresh Neon migrations are ready.
- [x] Prepare the ScrybeTalk source for GitHub with setup instructions, a consistent workspace lockfile, and checks for private files and credentials.
- [ ] Persist meeting insights in PostgreSQL instead of in-memory `insightsStore` Map.
  - *Done when*: Restarting the backend server preserves all generated insights and action items.
- [ ] Upgrade cross-transcript search from in-memory TF-IDF to PostgreSQL `pgvector` cosine similarity.
  - *Done when*: An AI Agent search query retrieves relevant turns from transcripts generated before the server restarted.
- [ ] Clean Prettier formatting warnings across all workspace files.
  - *Done when*: `npm run format:check` and `npm run lint` report 0 errors and 0 warnings.

---

## Phase 11: Production Cloud Packaging & Deployment Prep
**Goal**: Prepare non-Docker PaaS deployment configs and production environment templates for Render/Railway/Vercel + Neon PostgreSQL.

> **Important Free-Tier PaaS Caveat (Ephemeral Disks & Idle Spin-Down)**:
> Free-tier PaaS hosts (such as Render Free or Railway Trial) use **ephemeral local filesystems** and **spin down idle web services**. That means any uploaded audio stored on local disk (`UPLOAD_DIR`) or any in-flight in-process transcription job can be lost if the host restarts or spins down mid-job (startup recovery handles missing files cleanly by marking them `failed` with `"Source file missing"`).
> **Planned Fix**: Implement a cloud object storage provider (e.g., **Cloudflare R2** or AWS S3) behind the existing `AudioStorageProvider` abstraction before public launch so uploaded audio survives restarts and redeployments.

- [ ] Add `S3StorageProvider` / Cloudflare R2 implementation behind `AudioStorageProvider` (`apps/api/src/services/storage.ts`).
  - *Done when*: Uploaded audio and normalized WAVs persist across API restarts/redeploys and stream via RFC 7233 range requests.
- [ ] Create PaaS deployment configs (e.g., `render.yaml` or Railway service config for `apps/api` with FFmpeg buildpack/apt support, plus Vercel config for `apps/web`).
  - *Done when*: Build and start commands deploy cleanly on Render/Railway and Vercel without Docker Desktop.
- [ ] Create `.env.production.example` documents for all workspace apps (`apps/api` with Neon `DATABASE_URL`/`DIRECT_URL`, `apps/web` with `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_WS_URL`).
  - *Done when*: Sample environment files clearly document all required production secrets and URLs.

---

## Phase 12: Go-Live (Free-Tier Hosting & Real Users)
**Goal**: Launch Transcribe Studio to the public web using reliable free-tier services (Neon-only database, zero Redis/Docker required).

> **Operational Note**: Because free PaaS services have ephemeral disks and spin down on idle, ensure the `AudioStorageProvider` cloud storage backend (e.g., Cloudflare R2) from Phase 11 is enabled before onboarding real users so audio files and recovered jobs do not vanish on restart.

- [ ] Deploy Next.js Web Frontend to Vercel or Cloudflare Pages.
  - *Done when*: Visiting the public frontend URL loads Transcribe Studio with SSL (`https://`).
- [ ] Deploy Node.js API server to Render, Railway, or Fly.io (free/hobby tier).
  - *Done when*: Public API endpoint `/api/health` responds with 200 OK over HTTPS.
- [ ] Provision managed Cloud PostgreSQL on **Neon** (free tier — no Redis/Upstash needed thanks to the PostgreSQL-backed in-process queue).
  - *Done when*: `npx prisma migrate deploy` runs against Neon using `DIRECT_URL` and the API connects via pooled `DATABASE_URL` (`pgbouncer=true&connect_timeout=15`) without local Docker.
- [ ] Deploy serverless GPU inference to Modal (`services/inference/modal_app.py`) using free tier credits ($30/mo).
  - *Done when*: `INFERENCE_URL` points to the hosted Modal endpoint and transcribing a sample file succeeds in production.
- [ ] Configure secure WebSocket reverse proxy for live microphone streaming (`wss://`).
  - *Done when*: Speaking into the microphone on the live HTTPS site streams text with partial/final turns without mixed content errors.
- [ ] Perform end-to-end production smoke test with a real user session.
  - *Done when*: A new user can visit the live website, upload a 1-minute audio file, see speaker turns, translate to Spanish, and export an SRT file.

---

## Needs My Confirmation

1. **Real GPU Inference Execution**:
   - The FastAPI inference service (`services/inference/main.py`), Colab notebook (`colab_setup.ipynb`), and Modal deployment script (`modal_app.py`) are fully written.
   - However, real inference running against actual NVIDIA GPU hardware with live models (`nvidia/Nemotron-3-Diarization` and `nvidia/nemotron-3.5-asr-streaming-0.6b`) has not yet been executed and verified in this environment.
   - Needs user confirmation: Has this been run in Colab or Modal with real audio, and did the output match expectations?

2. **Cloud Hosting Platform Selection**:
   - Database is decided: **Neon PostgreSQL** (free tier; no Redis required).
   - For Phase 12 Go-Live, confirm the remaining free-tier providers:
     - Frontend: Vercel vs Cloudflare Pages
     - Backend API: Render vs Railway vs Fly.io
     - Object Storage: Cloudflare R2 vs AWS S3 (required for persistent audio on ephemeral PaaS disks)
     - GPU: Modal ($30/mo free credits) vs RunPod vs Colab tunnel (for demo only)

