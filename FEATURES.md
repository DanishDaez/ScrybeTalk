# Transcribe Studio — Complete Features, Architecture & Implementation Guide

A comprehensive, production-grade platform for **speaker-labelled transcription, real-time live streaming diarization, multi-language translation, and cross-transcript AI meeting intelligence**.

Designed to run **100% locally on Windows without an NVIDIA GPU** via offline fixtures, mock fallbacks, and modular providers, with optional cloud GPU inference via Google Colab.

---

## Table of Contents

1. [System Architecture & Data Flow](#1-system-architecture--data-flow)
2. [Complete Feature Breakdown](#2-complete-feature-breakdown)
   - [2.1 File Upload & Audio Normalization (Phase 2)](#21-file-upload--audio-normalization-phase-2)
   - [2.2 Interactive Transcript Studio & Player (Phases 1, 3 & 5)](#22-interactive-transcript-studio--player-phases-1-3--5)
   - [2.3 Multi-Format Subtitle Exporters (Phase 5)](#23-multi-format-subtitle-exporters-phase-5)
   - [2.4 Multi-Language Translation (Phase 6)](#24-multi-language-translation-phase-6)
   - [2.5 Live Microphone Streaming via WebSockets (Phase 7)](#25-live-microphone-streaming-via-websockets-phase-7)
   - [2.6 AI Meeting Insights & Action Items (Phase 8)](#26-ai-meeting-insights--action-items-phase-8)
   - [2.7 Cross-Transcript Conversational Agent (Phase 8)](#27-cross-transcript-conversational-agent-phase-8)
   - [2.8 Zero-GPU Windows Offline Resilience & Fallbacks](#28-zero-gpu-windows-offline-resilience--fallbacks)
3. [AI Model Pipeline & Colab Tunnel (Phase 4)](#3-ai-model-pipeline--colab-tunnel-phase-4)
4. [Data Contracts & Schemas](#4-data-contracts--schemas)
5. [Evaluation & Benchmarking Suite (Phase 9)](#5-evaluation--benchmarking-suite-phase-9)
6. [Testing Stack & Automation](#6-testing-stack--automation)
7. [Environment Variables & Configuration](#7-environment-variables--configuration)

---

## 1. System Architecture & Data Flow

```mermaid
flowchart TB
    subgraph Frontend["Frontend Client (Next.js 15 + React 19, Port 3000)"]
        UploadUI["Drag & Drop UploadDropzone\n(50MB Limit, Mime & Duration validation)"]
        StudioUI["TranscriptViewer & Player\n(Range Seeking, Auto-Scroll, Scrubbing)"]
        Worklet["AudioWorklet Processor\n(16 kHz Mono PCM Downsampler)"]
        LiveUI["LiveTranscription Component\n(WebSocket ws://localhost:4000/ws/live)"]
        InsightsUI["TranscriptInsightsView\n(Overview, Topics, Decisions, Actions)"]
        AgentUI["AgentChatView\n(Clickable Audio Citations)"]
    end

    subgraph Backend["API & Processing Layer (Node.js + Express + TypeScript, Port 4000)"]
        ExpressRouter["Express REST Handlers\n(/api/jobs, /api/transcripts, /api/audio)"]
        RangeHandler["RFC 7233 Audio Streamer\n(HTTP 206 Partial Content)"]
        WSServer["WebSocket Server\n(/ws/live Streaming & VAD)"]
        JobQueue["BullMQ Background Worker\n(Redis-backed concurrency)"]
        FFmpegEngine["FFmpeg Engine\n(16 kHz Mono PCM WAV Normalization)"]
        MergeEngine["Word & Speaker Merge Engine\n(Midpoint Assignment & Boundary Snapping)"]
        LLMEngine["LLM Provider (Gemini / Fixture)\n(Translation, Insights, Agent Q&A)"]
    end

    subgraph Database["Data & Cache Layer"]
        Postgres[("PostgreSQL\n(Jobs, Transcripts, Cascading Deletes)")]
        RedisDB[("Redis\n(BullMQ Queues & Locks)")]
        DiskStorage[("Local File Storage\n(apps/api/data/uploads)")]
    end

    subgraph Models["Inference Providers (Modular Architecture)"]
        FixtureProvider["FixtureProvider\n(clip1 synthetic dialogue, 0 GPU)"]
        NemotronProvider["NemotronProvider\n(FastAPI Python Microservice)"]
        ColabPipeline["NVIDIA Nemotron Models\n(Nemotron-3 Diarization + Nemotron-3.5 ASR)"]
    end

    UploadUI -->|Multipart Upload| ExpressRouter
    ExpressRouter -->|Store File| DiskStorage
    ExpressRouter -->|Enqueue Job| JobQueue
    JobQueue -->|Normalise Audio| FFmpegEngine
    FFmpegEngine --> DiskStorage
    JobQueue -->|Request Transcription| Models
    Models --> MergeEngine
    MergeEngine --> JobQueue
    JobQueue -->|Persist Result| Postgres
    JobQueue --> RedisDB

    Worklet -->|16 kHz PCM Chunks| WSServer
    WSServer --> LiveUI

    StudioUI -->|HTTP 206 Range Request| RangeHandler
    RangeHandler --> DiskStorage
    StudioUI -->|Fetch Transcript| ExpressRouter
    ExpressRouter --> Postgres

    InsightsUI --> ExpressRouter
    AgentUI --> ExpressRouter
    ExpressRouter --> LLMEngine
```

---

## 2. Complete Feature Breakdown

### 2.1 File Upload & Audio Normalization (Phase 2)

- **Multi-Format Support**: Ingests WAV, MP3, M4A, FLAC, OGG, AAC, MP4, WebM, and MOV up to 50 MB.
- **Client-Side Duration Sniffing**: Uses browser `Audio()` decode buffer to calculate duration prior to transmission.
- **FFmpeg 16 kHz Mono Normalization**: Background worker automatically runs:
  ```bash
  ffmpeg -y -i input_file -ar 16000 -ac 1 -c:a pcm_s16le output.wav
  ```
- **Job Lifecycle & Status Tracking**: Tracks states: `queued` $\rightarrow$ `processing` $\rightarrow$ `done` | `failed`.
- **Cascading File Cleanup**: Deleting a job removes the database records (Job, Transcript) and purges raw and normalized audio files from disk.

### 2.2 Interactive Transcript Studio & Player (Phases 1, 3 & 5)

- **Synchronized Turn Highlighting**: Active speaker card lights up in real time based on audio playback time.
- **Selective Auto-Scroll (No Stutter)**: Auto-scroll triggers strictly when the active turn index changes, completely eliminating jitter.
- **Smart Manual Scroll Detection**: When a user scrolls up to read earlier dialogue during playback, auto-scrolling automatically pauses and displays a floating pill: **"Auto-scroll paused • Click to resume"**.
- **Player Bar Auto-Scroll Toggle**: Quick toggle in the player bar to enable/disable auto-scrolling on demand.
- **Non-Destructive Scrubbing**: Dragging the timeline slider scrubs audio without forcibly playing paused audio.
- **Click-to-Seek**: Clicking any speaker card or timestamp seeks audio to the exact second.
- **Interactive Speaker Renaming**: Inline renaming with instant badge update and automatic `localStorage` persistence.
- **Speed Control**: Fine-grained playback speed selector (`0.5x`, `0.75x`, `1.0x`, `1.25x`, `1.5x`, `2.0x`).
- **Inline Keyword Search Highlighting**: Real-time filtering with matches highlighted via `<mark>` badges.
- **Speaker Colour Themes**: Distinct color-coded themes per speaker (Indigo, Emerald, Amber, Purple).

### 2.3 Multi-Format Subtitle Exporters (Phase 5)

- **SubRip Subtitles (`.srt`)**: Formatted with standard timestamps (`00:01:23,456 --> 00:01:26,789`) and speaker tags `[Speaker Name]`.
- **WebVTT (`.vtt`)**: Web-standard format (`00:01:23.456 --> 00:01:26.789`) with voice tags `<v Speaker Name>`.
- **Plain Text (`.txt`)**: Clean readable transcript with formatted speaker tags and timestamps.
- **Structured JSON (`.json`)**: Raw timestamped payload with turns, words, and speaker maps.
- **One-Click Clipboard Copy**: Copies the full formatted transcript directly to the clipboard.

### 2.4 Multi-Language Translation (Phase 6)

- **Context-Aware LLM Translation**: Translates turns in contextual batches while strictly preserving turn timestamps, durations, and speaker IDs.
- **Supported Target Languages**: Spanish (`es`), French (`fr`), German (`de`), Japanese (`ja`), Hindi (`hi`), Chinese (`zh`), Italian (`it`), Portuguese (`pt`).
- **Language Switcher Bar**: Seamless UI toggle between the original language and any generated translations.
- **In-Memory Caching**: Caches translations per job and target language for instant switching.

### 2.5 Live Microphone Streaming via WebSockets (Phase 7)

- **In-Browser AudioWorklet Downsampler**: Custom AudioWorklet captures microphone audio and downsamples directly to 16 kHz mono 16-bit PCM chunks.
- **Streaming WebSocket Server (`/ws/live`)**: Receives binary PCM buffers, runs Voice Activity Detection (VAD), and pushes real-time partial turns.
- **Session Auto-Finalization**: On stream stop, compiles PCM chunks into a standard 16 kHz WAV file and persists a complete transcript.
- **Network Resilience**: Automatic reconnection with exponential backoff and connection state banners.

### 2.6 AI Meeting Insights & Action Items (Phase 8)

- **Executive Overview**: High-level summary of the entire dialogue.
- **Key Discussion Topics**: Segmented topics with speaker attribution.
- **Decisions Made**: Explicit agreements and resolutions with mandatory timestamp citations.
- **Action Items & Owners**: Action items with assigned owners, tasks, and clickable timestamp references.
- **10-Minute Map-Reduce Chunking**: Scales to 2+ hour recordings without exceeding LLM context windows.

### 2.7 Cross-Transcript Conversational Agent (Phase 8)

- **Cross-Meeting Q&A**: Chat interface capable of querying across multiple transcripts.
- **Clickable Timestamp Audio Citations**: Every claim in the agent's answer includes interactive badges (e.g. `[01:24]`) that jump directly to that point in audio.
- **Multi-Tenant Security Enforcement**: Hard-coded user ID filtering on database queries and search indices.
- **Prompt Injection Defense**: Sanitizes transcript text and isolates untrusted user dialogue from system instructions.

### 2.8 Zero-GPU Windows Offline Resilience & Fallbacks

- **Zero-Dependency Local Testing**: Fully operational without Docker or an NVIDIA GPU via `FixtureProvider`.
- **Database Offline Guard**: Detects if PostgreSQL / Redis is offline and displays a helpful banner (`docker compose up -d`) while offering a 1-click shortcut to the bundled sample dialogue.
- **RFC 7233 Audio Seeking**: Express range request handler serves sample audio with seeking out-of-the-box.

---

## 3. AI Model Pipeline & Colab Tunnel (Phase 4)

| Task                         | Model                                    | Size       | Details                                                                                                                        |
| :--------------------------- | :--------------------------------------- | :--------- | :----------------------------------------------------------------------------------------------------------------------------- |
| **Speaker Diarization**      | `nvidia/Nemotron-3-Diarization`          | ~100M      | Up to 8 speakers; rotary position embeddings (RoPE); 10 ms frame logits. Requires Hugging Face Transformers built from source. |
| **Speech Recognition (ASR)** | `nvidia/nemotron-3.5-asr-streaming-0.6b` | 600M       | 40 language-locales; streaming FastConformer RNNT; word timestamps via `return_hypotheses=True`.                               |
| **Word-Speaker Merge**       | Pure TypeScript (`apps/api/src/merge/`)  | Pure Logic | Word midpoint assignment $\rightarrow$ Boundary snapping (`max_stray=3`) $\rightarrow$ Consecutive turn aggregation.           |

### Colab GPU Tunnel Setup

1. Open Google Colab with a free Tesla T4 GPU.
2. Run `services/inference/colab_setup.ipynb` (installs source Transformers, NeMo 3.0.0, and starts FastAPI).
3. Copy the Cloudflare tunnel URL (e.g. `https://xxxx.trycloudflare.com`) into `apps/api/.env`:
   ```env
   TRANSCRIPTION_PROVIDER=nemotron
   INFERENCE_URL=https://xxxx.trycloudflare.com
   ```

---

## 4. Data Contracts & Schemas

### Shared TypeScript Types (`packages/shared/src/types.ts`)

```typescript
export interface Word {
  word: string;
  start: number; // Seconds
  end: number; // Seconds
}

export interface SpeakerSegment {
  speaker: number; // 0-based
  start: number;
  end: number;
}

export interface Turn {
  speaker: number; // 0-based
  start: number;
  end: number;
  text: string;
}

export interface Job {
  id: string;
  status: "queued" | "processing" | "done" | "failed";
  originalFilename: string;
  mimeType: string;
  duration: number | null;
  language: string | null;
  error?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface Transcript {
  jobId: string;
  provider: string;
  turns: Turn[];
  words?: Word[];
  createdAt: string;
}
```

### Prisma Schema (`apps/api/prisma/schema.prisma`)

```prisma
model Job {
  id               String      @id @default(uuid())
  status           String      @default("queued")
  originalFilename String
  mimeType         String
  filePath         String
  normalizedPath   String?
  duration         Float?
  language         String?     @default("en-US")
  error            String?
  createdAt        DateTime    @default(now())
  updatedAt        DateTime    @updatedAt
  transcript       Transcript?

  @@index([status])
  @@index([createdAt])
}

model Transcript {
  id         String   @id @default(uuid())
  jobId      String   @unique
  job        Job      @relation(fields: [jobId], references: [id], onDelete: Cascade)
  provider   String   @default("fixture")
  turnsJson  Json
  wordsJson  Json?
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
}
```

---

## 5. Evaluation & Benchmarking Suite (Phase 9)

Located in `eval/`:

- **DER (Diarization Error Rate)**: `eval/der.ts` computes Missed Speech, False Alarm, and Speaker Confusion rates across ground-truth RTTM segments.
- **WER (Word Error Rate)**: `eval/wer.ts` computes Levenshtein edit distance (Substitutions, Deletions, Insertions).
- **Diagnostics CLI**: `eval/pipeline_diagnostic.ts` runs automated health checks across REST endpoints, WebSocket streaming latency, and audio conversion.

---

## 6. Testing Stack & Automation

The repository maintains full automated test coverage:

| Test Layer                   | Framework                            | Scope                                                                                                                                                 |
| :--------------------------- | :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit & Component Tests**   | Vitest (`apps/api/vitest.config.ts`) | 101 tests: Pure merge logic, exporters (SRT, VTT, TXT, JSON), player ergonomics, speed controls, LLM translation schemas, DER metrics.                |
| **End-to-End Browser Tests** | Playwright (`playwright.config.ts`)  | 9 E2E tests: Audio range seeking, turn highlighting, auto-scroll toggle, search keyword highlighting, speaker renaming, and live WebSocket streaming. |
| **Lint & Style Check**       | ESLint 9 + Prettier 3                | Zero lint errors; monorepo code style enforcement.                                                                                                    |

### Commands to Run

```powershell
# Run all unit tests
npm test

# Run Playwright E2E browser test suite
npx playwright test

# Verify linting
npm run lint

# Verify code formatting
npm run format:check
```

---

## 7. Environment Variables & Configuration

### `apps/api/.env`

```env
PORT=4000
NODE_ENV=development

# Database & Queue
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/transcribe?schema=public"
REDIS_URL="redis://localhost:6379"

# Provider Settings (fixture | nemotron)
TRANSCRIPTION_PROVIDER=fixture
INFERENCE_URL=http://localhost:8000

# LLM Intelligence (fixture | gemini)
LLM_PROVIDER=fixture
GEMINI_API_KEY=""

# Limits & Paths
UPLOAD_DIR="apps/api/data/uploads"
MAX_FILE_SIZE_MB=50
MAX_DURATION_SECONDS=1800
```

### `apps/web/.env.local`

```env
NEXT_PUBLIC_API_URL="http://localhost:4000"
NEXT_PUBLIC_WS_URL="ws://localhost:4000/ws/live"
```
