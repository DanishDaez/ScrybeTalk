# ScrybeTalk

ScrybeTalk is a transcription workspace for reviewing speaker-labelled conversations, translating transcript turns, and finding decisions or action items with timestamps. The application is called Transcribe Studio in the interface and project notes.

- Review uploaded audio with synchronized playback, searchable turns, and editable speaker names.
- Capture a microphone session and save it as a transcript.
- Export SRT, WebVTT, TXT, or JSON.
- Translate transcripts, generate meeting summaries, and ask questions across transcripts.

## Run locally on Windows

Install Git, Node.js 22 or newer, and FFmpeg. Make both `ffmpeg` and `ffprobe` available on your `PATH`. Create a PostgreSQL database and obtain its pooled and direct connection strings. The steps below use Neon and PowerShell. Fixture mode uses sample output for transcription and AI features and runs without Docker, Redis, or an NVIDIA GPU.

```powershell
git clone https://github.com/DanishDaez/ScrybeTalk.git
Set-Location ScrybeTalk
npm ci
Copy-Item apps/api/.env.example apps/api/.env
```

Fill in `DATABASE_URL` and `DIRECT_URL` in `apps/api/.env`. Keep `PROVIDER=fixture` for a local walkthrough, then generate Prisma Client and apply the checked-in migrations.

```powershell
npm run prisma:generate
Push-Location apps/api
npx prisma migrate deploy --schema=prisma/schema.prisma
Pop-Location
```

Run `npm run dev:api` and `npm run dev:web` in separate terminals from the repository root. Open [the web app](http://localhost:3000). The API listens on port 4000. To exercise playback, upload an audio file you have permission to use. The sample transcript is included in the repository, and its optional audio requires a local `apps/api/data/clip1.wav`.

## Project layout

| Path | Purpose |
| --- | --- |
| [apps/web](apps/web) | Next.js and React frontend, playback, and microphone capture |
| [apps/api](apps/api) | Express API, WebSocket streaming, FFmpeg normalization, and PostgreSQL-backed job queue |
| [packages/shared](packages/shared) | Transcript types and subtitle exporters |
| [services/inference](services/inference) | Optional FastAPI inference service for Nemotron |
| [eval](eval) | Word and diarization error metrics with reference fixtures |

## Verification

```powershell
npm test
npm run build
```

The Next.js build fetches Geist fonts from Google Fonts. See the [manual testing guide](docs/manual_test_guide.html) for browser checks and [inference notes](docs/inference-notes.md) for the optional Nemotron setup.

## Project status

The API is intended for local development. Add authentication before exposing it to untrusted users. Audio uploads are stored on local disk, and meeting insights are kept in memory. Fresh Neon migration and real GPU inference still need end-to-end verification. Configuring remote inference can send audio to the inference service, and enabling Gemini can send transcript text to Google. See the [privacy and retention notes](docs/privacy-and-retention.md) and [project status](STATUS.md).
