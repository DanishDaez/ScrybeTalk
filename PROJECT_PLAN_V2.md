# Transcribe Studio — Project Plan V2: Production Hardening & Cloud Deployment

Read this document in full before beginning any task. Work one phase at a time and stop when its acceptance criteria pass.

---

## 1. Executive Summary & V1 Baseline

The initial prototype (Phases 1 through 9) described in `PROJECT_PLAN.md` has been successfully implemented and verified:
- **Test Suite**: 101/101 unit tests passing across all 14 test suites in `apps/api`, `apps/web`, `packages/shared`, and `eval/`.
- **Learning Tasks**: All 5 owner learning tasks (including `calculateWer` in `eval/wer.ts`) are fully implemented and green.
- **Production Builds**: `npm run build:api` (`tsc`) and `npm run build:web` (`next build`) compile cleanly with zero errors.
- **Offline / Windows Capability**: Operates 100% locally on Windows without an NVIDIA GPU via `FixtureProvider`.

### The Next Frontier (V2 Goal)
Transform Transcribe Studio from a single-machine local prototype into a secure, multi-tenant, cloud-ready production platform with persistent cloud storage, serverless GPU inference, and automated deployment.

---

## 2. Ground Rules for the Agent

1. Work strictly on the phase the owner names. Stop when its acceptance criteria pass.
2. Before changing files, list the files you will create or modify and the commands you will run.
3. Never commit secrets, `.env` files, or audio files. Provide `.env.example` templates.
4. Keep the Windows + PowerShell local development experience working without requiring a local GPU.
5. All background tasks and workers must remain resilient when external services (PostgreSQL, Redis, GPU inference) are offline.
6. Do not claim something works unless you ran it.

---

## 3. Target Production Architecture

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        Browser["Next.js Web Client\n(Vercel / Cloud Run)"]
        LiveMic["AudioWorklet Mic Streamer\n(16 kHz PCM)"]
    end

    subgraph Edge["Routing & Security"]
        CDN["Reverse Proxy & CDN\n(Cloudflare / Custom Domain)"]
    end

    subgraph Backend["API & Processing Layer"]
        API["Node.js Express Server\n(Render / Fly.io / ECS)"]
        WS["WebSocket Server\n(Live Mic wss://)"]
        Worker["BullMQ Background Worker\n(FFmpeg 16 kHz Normalization)"]
    end

    subgraph Storage["Persistence & Caching"]
        S3[("Object Storage\n(Cloudflare R2 / AWS S3)")]
        DB[("PostgreSQL + pgvector\n(Supabase / Neon / RDS)")]
        RedisDB[("Redis\n(Upstash / Redis Cloud)")]
    end

    subgraph Inference["Inference Tier"]
        ServerlessGPU["Serverless GPU Microservice\n(Modal / RunPod - T4 or A10G)"]
        LLM["LLM Provider\n(Gemini Flash / Claude)"]
    end

    Browser -->|HTTPS| CDN
    LiveMic -->|WSS| CDN
    CDN --> API
    CDN --> WS
    API --> DB
    API --> RedisDB
    API --> S3
    API --> LLM
    Worker --> RedisDB
    Worker --> S3
    Worker --> ServerlessGPU
    WS --> ServerlessGPU
    WS --> S3
    WS --> DB
```

---

## 4. Phase Breakdown & Acceptance Criteria

### Phase 10: Git Baseline & Formatting Hygiene
- Stage and create a clean git checkpoint for the completed Phase 1–9 baseline.
- Update `.prettierignore` to exclude `.delta/`, `playwright-report/`, and `test-results/` so `npm run format:check` and `npm run lint` report 0 warnings and 0 errors across the repo.
- Verify `npm test` remains 101/101 passing.
- **Acceptance Criteria**:
  - `git status` shows clean tracking on a release branch or master.
  - `npm run lint` and `npm run format:check` pass without warnings or errors.

---

### Phase 11: Production Containerization
- Create a multi-stage `apps/api/Dockerfile` using `node:22-alpine` with `ffmpeg` installed, running under a non-root user.
- Create an optimized `apps/web/Dockerfile` utilizing Next.js standalone output.
- Create `docker-compose.prod.yml` coordinating API server, background worker, web client, PostgreSQL, and Redis with health checks.
- Add `.env.production.example` documents for all workspace apps.
- **Acceptance Criteria**:
  - `docker compose -f docker-compose.prod.yml up --build` launches the full stack on a clean machine.
  - Health check endpoints (`/api/health`) return 200 OK.

---

### Phase 12: Cloud Object Storage & Multi-Tenancy
- Create an `AudioStorageProvider` abstraction:
  - `LocalStorageProvider` (for zero-config local development).
  - `S3StorageProvider` (AWS S3 or Cloudflare R2 using `@aws-sdk/client-s3` and presigned upload/download URLs with RFC 7233 byte-range seeking).
- Update Prisma database schema:
  - Add `userId` to `Job` and `Transcript` with relational indexes.
  - Add database migration: `add_user_id_and_storage_keys`.
- Implement authentication middleware:
  - Enforce user identity on all REST and WebSocket routes.
  - Guarantee User A cannot view, transcribe, or delete User B's audio or transcripts.
- **Acceptance Criteria**:
  - Audio uploads stream directly to/from S3-compatible cloud storage.
  - Automated test proves multi-tenant data isolation.

---

### Phase 13: Dedicated Serverless GPU Inference (Modal / RunPod)
- Replace the ephemeral Colab tunnel with a dedicated serverless GPU microservice:
  - Deploy `services/inference/modal_app.py` or RunPod Serverless template running `nvidia/Nemotron-3-Diarization` and `nvidia/nemotron-3.5-asr-streaming-0.6b`.
  - Secure the endpoint with bearer token authorization (`INFERENCE_API_KEY`).
  - Configure warm-pool keep-alive to eliminate cold starts for active users.
- Update `NemotronProvider` in the API to pass authorization headers and support exponential backoff retries.
- **Acceptance Criteria**:
  - Permanent HTTPS inference endpoint available 24/7.
  - End-to-end transcription of `clip1.wav` completes in < 5 seconds.

---

### Phase 14: Data Persistence & Semantic Search (`pgvector`)
- Eliminate in-memory Map caches:
  - Store multi-language translations in a PostgreSQL `Translation` table.
  - Persist generated meeting insights (overview, topics, action items) in PostgreSQL.
- Upgrade PostgreSQL with the `pgvector` extension:
  - Compute embeddings for each speaker turn.
  - Replace the in-memory term frequency search with vector cosine-similarity queries.
- **Acceptance Criteria**:
  - Server restart preserves 100% of generated translations, insights, and chat history.
  - Cross-transcript queries retrieve relevant turns across multiple historical sessions.

---

### Phase 15: Public Cloud Deployment & Production Verification
- Deploy `apps/web` to Vercel or Google Cloud Run with custom domain and SSL.
- Deploy `apps/api` and background workers to Render, Railway, or Fly.io.
- Set up managed PostgreSQL (Supabase / Neon) and managed Redis (Upstash).
- Configure WebSocket upgrade proxies for `/ws/live` with secure `wss://`.
- Run full synthetic end-to-end verification in production:
  - Upload audio file $\rightarrow$ normalization $\rightarrow$ GPU transcription $\rightarrow$ translation $\rightarrow$ export $\rightarrow$ live microphone stream.
- **Acceptance Criteria**:
  - Public HTTPS URL active with live mic streaming and file upload operational.

---

## 5. Decision Matrix & Recommended Next Steps

| Step | Priority | Effort | Description |
| :--- | :---: | :---: | :--- |
| **Step 1: Phase 10** | Immediate | Low | Clean git checkpoint & ignore formatting noise (`.delta/`). |
| **Step 2: Phase 11** | High | Medium | Build production Dockerfiles and Compose stack. |
| **Step 3: Phase 12** | High | Medium | Decouple storage to Cloudflare R2 / S3 and enforce auth. |
| **Step 4: Phase 13** | Critical | Medium | Move GPU inference from Colab to Modal / RunPod Serverless. |
| **Step 5: Phase 14** | Medium | Medium | Add `pgvector` and database persistence for insights/translations. |
| **Step 6: Phase 15** | Final | High | Cloud staging and production domain cutover. |
