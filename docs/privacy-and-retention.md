# Privacy, Data Retention, and Model Licences

## 1. Privacy Notice

Transcribe Studio is engineered with a **local-first, privacy-by-design** architecture:

- **Local Processing**: Audio normalization, transcription storage, database records, and WebSocket streaming run entirely on your local infrastructure or private self-hosted servers.
- **No Third-Party Telemetry**: The application collects no telemetry, tracking cookies, or analytics data.
- **Multi-Tenant User Isolation**: Every database query, audio range stream, search tool, and AI agent operation strictly enforces `userId` scoping in application code. User A can never access, search, or elicit transcripts or action items belonging to User B.
- **Prompt Injection Defense**: Dialogue transcript text is treated as untrusted user input. Dialogue content is sanitized and isolated inside defensive boundary tags (`<untrusted_transcript_data>`) to prevent adversarial prompt injection attacks from hijacking AI agents.

---

## 2. Data Retention & Deletion Behavior

### Storage Locations

1. **Raw Audio Uploads**: Stored locally on the file system in `apps/api/data/uploads/` (or private S3 buckets in cloud deployments).
2. **Normalized WAV Audio**: Converted to 16 kHz mono 16-bit PCM by FFmpeg and stored alongside uploaded media.
3. **Structured Transcripts & Metadata**: Persisted in PostgreSQL via Prisma (`jobs` and `transcripts` tables).
4. **Translations**: Persisted in PostgreSQL (`translations` table), one row per job and target language, so generated translations survive an API restart.
5. **AI Insights & Summaries**: Generated structured insights and action items cached by `jobId`.

### Cascading Deletion Policy

When a user deletes a job (`DELETE /api/jobs/:id`):

1. **File System Cleanup**: The original uploaded file is permanently unlinked and deleted from local disk.
2. **Normalized Audio Cleanup**: The normalized 16 kHz mono WAV file is permanently unlinked from local disk.
3. **Database Cascade**: Due to `onDelete: Cascade` in the Prisma schema, the `Job` record and its associated `Transcript` and `Translation` records are automatically deleted from PostgreSQL in a single database transaction.
4. **Memory / Cache Invalidation**: Any in-memory search vectors or cached insights associated with the job ID are immediately purged.

---

## 3. Model Licences & Third-Party Terms

### NVIDIA Nemotron-3 Diarization & ASR

- **Models**:
  - `nvidia/Nemotron-3-Diarization` (released 2026-09-23)
  - `nvidia/nemotron-3.5-asr-streaming-0.6b`
- **Licence**: **OpenMDW 1.1 (Open Model Derived Work)**
  - Grants permissive use, reproduction, and distribution of the model weights and derived works.
  - Requires attribution and inclusion of the OpenMDW licence text with any distributed model weights or fine-tuned derivatives.
- **NeMo Toolkit**: Licensed under the **Apache 2.0** licence.

### Google Gemini Flash API (Phase 6 Translation & Phase 8 Insights)

- When configured via `GEMINI_API_KEY`, requests are sent securely over HTTPS directly from the Node API backend to Google's Gemini Flash endpoint (`gemini-3.5-flash`).
- API keys are strictly kept server-side in environment variables and never exposed to the client browser.
- Operates under Google Cloud AI / Google AI Studio Terms of Service.

---

## 4. Comparison: Self-Hosted Nemotron vs. Hosted Muse Voice Transcribe

| Feature                 | Self-Hosted Nemotron Pipeline                                                                               | Hosted Muse Voice Transcribe                                  |
| :---------------------- | :---------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
| **Data Sovereignty**    | **100% Local / Self-Hosted** — Audio and transcripts never leave your infrastructure.                       | Third-party cloud — Audio streamed to Muse hosted servers.    |
| **Cost Model**          | Zero per-minute API fees; pay only for your compute/GPU.                                                    | Variable pay-as-you-go per audio minute.                      |
| **Diarization & Merge** | Raw ASR words and raw speaker segments merged in Node.js TypeScript with configurable boundary snapping.    | Pre-merged speaker turns returned directly from API endpoint. |
| **GPU Requirements**    | Requires GPU for real-time inference (Tesla T4 or better in Colab/Cloud); local dev uses `FixtureProvider`. | Zero local GPU needed; fully managed cloud API.               |
| **Offline Development** | **Fully supported** out-of-the-box via `FixtureProvider` and deterministic agents.                          | Requires continuous internet access and active API key.       |
