# Production Deployment & Hardening Plan (Transcribe Studio)

This document provides a comprehensive roadmap for transforming the current **Transcribe Studio** prototype into an enterprise-ready, production-deployed web application.

---

## 1. Executive Summary & Readiness Assessment

### Overall Status: **NOT YET DEPLOYMENT READY (Prototype / Beta Phase)**

While Phases 1 through 9 of the initial prototype are functionally built and the Next.js frontend builds cleanly (`next build` passes), the application has **critical blockers, architectural bottlenecks, and missing infrastructure** that must be resolved prior to public or production deployment.

### Readiness Matrix

| Component | Status | Production Readiness | Blocker / Issue |
| :--- | :---: | :---: | :--- |
| **Frontend Web App (`apps/web`)** | ⚠️ Partial | 75% | Production build passes; hardcoded `ws://localhost:4000` in Live Mic; missing auth UI. |
| **Backend API (`apps/api`)** | ❌ Blocked | 50% | `npx tsc --noEmit` fails with 20 type errors; no production `build` / `dist` pipeline; runs only via `tsx watch`. |
| **GPU Inference Service** | ❌ Blocked | 30% | Running on Google Colab via ephemeral Cloudflare tunnel; disconnects on idle/sleep; cannot serve production. |
| **Storage Architecture** | ❌ Blocked | 20% | Local filesystem (`./uploads`) used for audio/WAVs; will fail/wipe on ephemeral containers (Docker, Render, Cloud Run). |
| **Authentication & Multi-Tenancy**| ❌ Missing | 10% | No user authentication system; database `Job` and `Transcript` lack `userId`; in-memory user isolation only. |
| **Database & Caching** | ⚠️ Partial | 60% | PostgreSQL + Redis working locally; translations and insights stored in volatile in-memory Maps; no pgvector. |
| **Containerization (Docker)** | ❌ Missing | 25% | Only dev Postgres/Redis exist in `docker-compose.yml`; no Dockerfiles for API, Web, or Inference. |
| **Test Suite** | ⚠️ Partial | 80% | 85/92 unit tests passing; 2 Live tests failing due to uninitialized inference state; 5 WER stubs pending owner. |

---

## 2. Identified Bottlenecks & Missing Features

### 2.1 Critical Blockers (Must Fix to Deploy)
1. **API TypeScript Compilation & Build Pipeline**:
   - `apps/api` has no `build` script in `package.json`.
   - Running `tsc --noEmit` fails with 20 errors:
     - Buffer to BlobPart type mismatch in Node 22 (`new Blob([wavBuffer])`).
     - Prisma query typing (`job.transcript` missing without typed includes).
     - Express header typing (`req.headers["x-user-id"]` is `string | string[] | undefined`).
2. **GPU Hosting / Ephemeral Tunnel**:
   - Inference depends on Google Colab + `trycloudflare.com` tunnel.
   - Colab drops connection after 12–24h or idle time, and tunnel URLs change on every restart.
   - Production requires a permanent HTTPS endpoint via a dedicated GPU host or serverless GPU (Modal / RunPod).
3. **Hardcoded URLs & Insecure WebSockets**:
   - `LiveTranscription.tsx` hardcodes `ws://${host}:4000/ws/live`.
   - In production, browsers reject unencrypted `ws://` on `https://` sites (Mixed Content security error). It must dynamically use `wss://` and support `NEXT_PUBLIC_WS_URL`.
4. **Ephemeral Local Storage**:
   - Audio files are stored in `./uploads`. In cloud platforms (Render, Railway, Fly.io, Cloud Run), container filesystems are wiped on restart or not shared between the web server and background workers.

### 2.2 Architectural Bottlenecks
1. **Coupled BullMQ Worker & API Server**:
   - The worker runs inside the same process as the Express web server. CPU-intensive FFmpeg audio conversions block or degrade Express response times.
2. **Volatile In-Memory Caches**:
   - `translationsCache` (in `jobs.ts`) and `insightsStore` (in `store.ts`) are stored in JS `Map` objects. Every server reboot wipes all generated translations and insights.
3. **Search Scalability**:
   - Cross-transcript search currently uses an in-memory normalized term frequency map. As transcripts grow, this will consume excess RAM and does not persist across restarts.
4. **Live Audio Latency**:
   - Streaming raw PCM over WebSocket requires low-latency chunk inference. Cold starts on serverless GPUs could stall live transcription.

---

## 3. Project Plan V2: Production Hardening & Deployment Roadmap

```mermaid
graph TD
    A[Phase 10: Code Hardening & Build Fixes] --> B[Phase 11: Production Containerization]
    B --> C[Phase 12: Cloud Storage & Multi-Tenancy]
    C --> D[Phase 13: Production GPU Inference Deployment]
    D --> E[Phase 14: Data Persistence & Observability]
    E --> F[Phase 15: Production Cloud Deployment & SSL]
```

### Phase 10: Code Hardening & Build Verification
**Goal**: Ensure clean production builds and 100% passing test suites.
- [ ] Fix 20 TypeScript errors in `apps/api` (`BlobPart` Buffer conversions, Prisma `include` typing, Express `x-user-id` header types).
- [ ] Add `build` script to `apps/api/package.json` (`tsc -p tsconfig.json` or `tsup`/`esbuild`) and verify `npm run build` across all workspaces.
- [ ] Fix `LiveSession` constructor and `handleClientSpeech` in `apps/api/src/live/session.ts` so unit tests pass when inference URL is unconfigured.
- [ ] Fix dynamic WebSocket URL resolution in `apps/web/src/components/LiveTranscription.tsx` (`wss://` vs `ws://` based on `window.location.protocol`).
- **Acceptance Criteria**:
  - `npm run build` succeeds cleanly in both `apps/api` and `apps/web`.
  - All existing unit tests pass (except owner learning task stubs in `eval/wer.ts`).

---

### Phase 11: Production Containerization
**Goal**: Package all services into reproducible Docker containers.
- [ ] Create multi-stage `apps/api/Dockerfile` (Node.js 22 alpine, FFmpeg installed, non-root user).
- [ ] Create multi-stage `apps/web/Dockerfile` (Next.js standalone build).
- [ ] Create `docker-compose.prod.yml` orchestrating API, Worker, Web, PostgreSQL, and Redis with health checks and volume persistence.
- [ ] Configure environment variables separation (`.env.production.example`).
- **Acceptance Criteria**:
  - `docker compose -f docker-compose.prod.yml up --build` boots the entire stack on clean machine with all services healthy.

---

### Phase 12: Cloud Object Storage & Multi-Tenancy
**Goal**: Decouple file storage from container disks and enforce database-level user isolation.
- [ ] Create an `AudioStorageProvider` abstraction:
  - `LocalStorageProvider` (for local development).
  - `S3StorageProvider` (AWS S3 or Cloudflare R2 with presigned upload/download URLs and byte-range streaming).
- [ ] Update Prisma schema:
  - Add `userId String` to `Job` with foreign key or tenant index.
  - Add migration script `prisma migrate dev --name add_user_id_and_storage`.
- [ ] Add Authentication Middleware:
  - Extract user ID from session cookie or JWT bearer token.
  - Enforce `userId` filtering in all Prisma queries (`Job.findMany({ where: { userId } })`).
- **Acceptance Criteria**:
  - Uploaded audio streams via range requests directly from object storage.
  - User A cannot access or delete User B's jobs or transcripts in database queries.

---

### Phase 13: Production GPU Inference Deployment
**Goal**: Migrate from Colab tunnel to a production, always-available or serverless GPU service.
- [ ] **Option A (Recommended — Lowest Cost)**: Deploy to **Modal** or **RunPod Serverless**:
  - Package `services/inference/main.py` into a serverless GPU endpoint (`T4` or `A10G`).
  - Configure warm pool / container concurrency to minimize cold starts.
  - Secure endpoint with an API secret key (`INFERENCE_API_KEY`).
- [ ] **Option B**: Deploy to dedicated cloud GPU VM (RunPod / Lambda Labs / GCP Compute Engine).
- [ ] Update `NemotronProvider` in Node API with authentication headers and retry backoff.
- **Acceptance Criteria**:
  - Permanent HTTPS URL for inference that does not reset or expire.
  - Benchmark inference latency on standard 100-second sample (`clip1.wav` < 5 seconds).

---

### Phase 14: Data Persistence & Production Observability
**Goal**: Eliminate memory leaks and persistent state loss.
- [x] Persist translations in PostgreSQL (`Translation` model linked to `Job`).
- [ ] Migrate `insightsStore` from memory map to PostgreSQL database storage.
- [ ] Enable PostgreSQL `pgvector` extension for persistent semantic search across transcripts.
- [ ] Implement structured JSON logging (e.g., `pino`) and error tracking (e.g., Sentry).
- **Acceptance Criteria**:
  - Server restart preserves all previous translations, job insights, and chat conversation history.
  - Search query retrieves historical transcripts across server restarts.

---

### Phase 15: Cloud Deployment & SSL / Domain Setup
**Goal**: Launch the live application to the public web.
- [ ] Deploy Next.js web frontend (Vercel, AWS Amplify, or Cloud Run).
- [ ] Deploy Node.js API and BullMQ worker (Render, Railway, Fly.io, or AWS ECS).
- [ ] Configure managed PostgreSQL (Supabase, Neon, or RDS) and managed Redis (Upstash or Redis Cloud).
- [ ] Configure custom domain, SSL certificates, and WebSocket proxy (`/ws/live` -> API with upgrade headers).
- [ ] End-to-end verification:
  - Full file upload, transcription, diarization, translation, insights chat, and live mic recording on production URL.
- **Acceptance Criteria**:
  - Application accessible on public HTTPS domain with all features functional and passing health checks.

---

## 4. Immediate Recommended Next Steps

1. **Review and approve this project plan.**
2. **Execute Phase 10** to fix the TypeScript compilation errors and broken live test, ensuring the codebase builds into production assets cleanly.
3. **Decide on GPU Hosting Strategy** (Modal vs RunPod vs dedicated GPU VM).
