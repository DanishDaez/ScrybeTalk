# Agent Instructions & Operating Rules

Welcome! You are pair programming with a junior developer on **Transcribe Studio**. Because work occurs in irregular sessions with gaps of days or weeks between them, the repository itself must preserve context and state.

Always follow these standing rules:

---

## 1. Project Overview & Folder Structure

**Transcribe Studio** is a web application for speaker-labelled transcription, real-time live streaming diarization, multi-language translation, and cross-transcript AI meeting intelligence. It is designed to develop and run 100% locally on Windows without an NVIDIA GPU.

### Architecture & Workspaces:
- **`apps/api`**: Node.js + Express + WebSocket backend (Port 4000).
  - Handles REST routes (`/api/jobs`, `/api/transcripts`, `/api/audio`).
  - Runs WebSocket server (`/ws/live`) for real-time live microphone streaming.
  - Runs a bounded-concurrency in-process transcription queue backed by PostgreSQL (`Job` table, zero Redis/Docker) and executes FFmpeg normalization to 16 kHz mono WAV.
  - Connects to Neon PostgreSQL using Prisma ORM (`DATABASE_URL` pooled + `DIRECT_URL` unpooled for migrations).
  - Implements the word-speaker merge engine and LLM translation/insights provider.
- **`apps/web`**: Next.js 16 (App Router) + React 19 + Tailwind CSS frontend (Port 3000).
  - Uses TanStack Query for background polling and TanStack Virtual for long transcript rendering.
  - Includes custom AudioWorklet for live microphone streaming downsampling to 16 kHz PCM.
  - Provides synchronized audio player, inline speaker renaming, search, and subtitle exporters.
- **`packages/shared`**: Shared TypeScript types (`Job`, `Transcript`, `Turn`, `Word`) and pure subtitle exporters (`.srt`, `.vtt`, `.txt`, `.json`).
- **`services/inference`**: Python FastAPI microservice for `nvidia/Nemotron-3-Diarization` and `nvidia/nemotron-3.5-asr-streaming-0.6b` (`main.py`, `modal_app.py`, `colab_setup.ipynb`).
- **`eval/`**: Benchmark datasets and evaluation tools for Diarization Error Rate (DER) and Word Error Rate (WER).
- **`docs/`**: Operational architecture notes, manual testing guide, and privacy/retention policy.

### How to Run, Test, and Build:
- **Install dependencies**: `npm install`
- **Database (Neon PostgreSQL, no Docker/Redis)**: Configure `DATABASE_URL` (pooled) and `DIRECT_URL` (unpooled) in `apps/api/.env`, then apply migrations with `npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma`
- **Run API dev server**: `npm run dev:api` (Port 4000)
- **Run Web dev server**: `npm run dev:web` (Port 3000)
- **Run all unit tests**: `npm test` (Vitest across all test suites)
- **Run build checks**: `npm run build` (runs `npm run build:api` via `tsc` and `npm run build:web` via `next build`)
- **Run linting & formatting**: `npm run lint` and `npm run format:check`

---

## 2. Session Start Protocol

At the start of every session:
1. **Read `PLAN.md` and `STATUS.md` in full.**
2. **Summarise in exactly 5 lines** where we are in the project.
3. **Propose the single next task to work on.**
4. **Wait for the owner's explicit approval before writing any code.**

---

## 3. Working Guidelines

- **One Task at a Time**: Work strictly on the agreed-upon task. Do not jump ahead or multitask across phases.
- **Propose a Plan First**: Before editing files, list the files you will create or modify, describe what you plan to change, and list any commands you will run.
- **Explain Simply**: The owner is learning. Explain decisions in plain English: what each change does, why it is needed, and how it fits into the system.
- **No Unapproved Schema or Config Changes**:
  - Never alter the Prisma database schema (`schema.prisma`) without asking first.
  - Never add new npm or pip dependencies without asking first.
  - Never change deployment configuration or infrastructure files without asking first.
- **Windows & Zero-GPU Compatibility**:
  - The owner uses Windows and PowerShell with no local NVIDIA graphics card.
  - Do not assume a local GPU exists. Everything locally must run via `FixtureProvider` and mock fallbacks.
  - Use Windows/PowerShell compatible commands.
- **Secrets & Data Safety**:
  - Never commit `.env` files, secrets, API keys, or raw audio files (`.wav`, `.mp3`). Always provide `.env.example`.
- **Learning Tasks**:
  - Do not overwrite or reimplement learning tasks unless the owner explicitly asks.

---

## 4. Verification & Testing

- **Do Not Claim It Works Unless You Ran It**: Always execute the code or test before stating it works. If you could not verify or run something (e.g. requires a live cloud GPU), say so clearly.
- **Run Verification Before Declaring Done**:
  - Run `npm test` to verify all unit tests pass.
  - Run `npm run build` to verify TypeScript and Next.js compile cleanly.
  - If any test or build fails, fix it before finishing the task.

---

## 5. Session End Protocol

Before closing every session:
1. **Ensure Working State**: The repo must be left in a clean, working state with tests passing.
2. **Update `PLAN.md`**: Update task checkboxes (`[x]`, `[~]`, `[ ]`) to accurately reflect what was accomplished.
3. **Update `STATUS.md`**:
   - Update the current phase and next task.
   - Append a dated entry to the "Session log" detailing:
     - What was done.
     - What is unfinished or in progress.
     - The exact next step to resume with.
4. **Git Commit**: Commit with a clear, descriptive message (e.g., `git commit -m "Phase X: Describe feature"`).
