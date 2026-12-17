# Speaker-Labelled Transcription App — Project Plan and Agent Brief

Read this whole file before doing anything. Work one phase at a time. Stop at the end of each phase and wait for review.

## 1. Goal

A web app that takes audio, video, or live microphone input and produces a **speaker-labelled transcript** with **translation** into supported languages. Later: an AI agent that summarises each transcript (per-speaker key points, decisions, action items) and can search across previous transcripts.

Purpose: help other people and serve as a portfolio project. The owner is a junior developer who wants to learn, so explain decisions briefly and keep code readable.

## 2. Ground rules for the agent

1. One phase at a time. Small, reviewable commits with clear messages.
2. **Learning tasks (section 9) are written by the owner.** Create the file, the function signature, a docstring, and failing tests. Do NOT implement the body unless the owner asks.
3. Never commit secrets. Use `.env` (already git-ignored) and provide `.env.example`. Never print tokens.
4. Ask before adding heavy dependencies or changing the stack.
5. Write unit tests for pure logic (merging, exporters, parsers). Run them before finishing a phase.
6. Do not claim something works unless you ran it. If you could not verify, say so.
7. The owner develops on **Windows with no NVIDIA GPU**. Everything except the model service must run locally without a GPU. Use PowerShell-compatible commands in instructions.
8. Treat transcript text as untrusted input (it may later be sent to an LLM).
9. Do not invent model API details. Where this file says "verify", inspect the real output first.

## 3. Current repo state (already built and working)

```
transcribe-app/
  .gitignore                # node_modules, .env, *.wav
  apps/
    api/                    # Node + Express + TypeScript, run with tsx, port 4000
      data/
        clip1_transcript.json   # sample output from the Colab pipeline
        clip1.wav               # sample audio (git-ignored)
      src/index.ts
    web/                    # Next.js (App Router, TypeScript, Tailwind, src dir), port 3000
      src/app/page.tsx
```

API routes today (`apps/api/src/index.ts`): `GET /api/health`, `GET /api/transcripts/sample`, `GET /api/audio/sample` (uses `res.sendFile`, which supports range requests so the audio slider can seek). CORS is enabled.

Web today (`page.tsx`): fetches the sample transcript, shows one coloured card per speaker turn, an audio player pointed at `http://localhost:4000/api/audio/sample`, click a turn to seek, and the active turn is highlighted from `onTimeUpdate`.

Current data shape:

```ts
type Turn = { speaker: number; start: number; end: number; text: string }; // seconds, speaker is 0-based
type Transcript = { id: string; title: string; turns: Turn[] };
```

There is no workspace tooling yet (each app has its own `npm install`), no database, no queue, no upload, no Python service.

## 4. What was done in Colab (model prototyping, results and gotchas)

Environment: Google Colab free tier, Tesla T4 GPU, Python 3.13.15. Colab sessions reset when idle or when the laptop sleeps, and all installs and uploaded files are lost, so everything must be re-runnable from a single setup cell.

Test audio: `clip1.wav`, about 101 s, a synthetic dialogue about AI in healthcare with an intro line and two speakers, converted to 16 kHz mono WAV with ffmpeg.

### 4.1 Diarization: `nvidia/Nemotron-3-Diarization` (released 2026-09-23, about 100M params, up to 8 speakers, OpenMDW 1.1 licence)

- **NeMo 3.0.0 from PyPI could NOT load it.** Error: `self_attention_model='rope' is not supported`. (The model uses rotary position embeddings.)
- **Hugging Face Transformers 5.16.1 (Colab default) also failed:** `model type nemotron3_diarization` unknown.
- **Working route:** install Transformers from source, then restart the session:
  `pip install git+https://github.com/huggingface/transformers`
- Requires a Hugging Face token (Colab secret named `HF_TOKEN`).
- Working offline code:

```python
import torch, librosa
from transformers import AutoModelForAudioFrameClassification, AutoProcessor

model_id = "nvidia/Nemotron-3-Diarization"
processor = AutoProcessor.from_pretrained(model_id)
model = AutoModelForAudioFrameClassification.from_pretrained(model_id).to("cuda").eval()

sr = processor.feature_extractor.sampling_rate          # 16000
audio, _ = librosa.load("clip1.wav", sr=sr, mono=True)
inputs = processor(audio, sampling_rate=sr).to(model.device, dtype=model.dtype)
with torch.inference_mode():
    logits = model(**inputs).logits                      # (1, frames, 8), 10 ms per frame
segments = processor.extract_speaker_dict(logits, inputs.attention_mask)[0]
# -> [{"Start": 0.18, "End": 4.23, "Speaker": 0}, ...]
```

- Output on clip1: 3 speakers found. Speaker 0 speaks only in the first ~8 s (the intro line). Raw segments are fragmented (many short consecutive same-speaker segments, one 20 ms segment). Speakers are numbered by order of first arrival.
- Harmless log noise: `[ERROR] image_like_kwargs ...`.
- The model card also documents a streaming mode (latencies 0.32 s to 1.04 s) and an offline mode (30.4 s buffer). The Transformers streaming API uses `processor.set_streaming_mode(...)` and passes a `speaker_cache` between chunks. Not yet tested by us.
- Known accuracy behaviour (from the model card benchmarks): error rises sharply above about 4 speakers, and speaker counting is less reliable in low-latency modes.

### 4.2 ASR: `nvidia/nemotron-3.5-asr-streaming-0.6b` (600M params, 40 language-locales, cache-aware streaming FastConformer RNNT)

- Loads and runs with plain **NeMo 3.0.0** (`pip install 'nemo-toolkit[asr]'`, plus `apt-get install libsndfile1 ffmpeg`). Model download is about 2.4 GB. pip prints dependency-conflict warnings about Colab's own packages (`requests`, `protobuf`); they were harmless.
- **`target_lang` is mandatory** (a prompt-conditioned model). Use a locale such as `"en-US"`, or `"auto"`. The accepted keys were printed in the model log (e.g. `en-US`, `hi-IN`, `de-DE`, `ja-JP`, `auto`, and many more).
- **Word timestamps need `return_hypotheses=True`.** Passing your own `override_config` resets it to False, and then `timestamp` comes back as an empty list. Working code:

```python
import nemo.collections.asr as nemo_asr
asr = nemo_asr.models.ASRModel.from_pretrained("nvidia/nemotron-3.5-asr-streaming-0.6b")
asr.eval()

cfg = asr.get_transcribe_config()
cfg.target_lang = "en-US"
cfg.timestamps = True
cfg.return_hypotheses = True
out = asr.transcribe(["clip1.wav"], override_config=cfg)

hyp = out[0]
if isinstance(hyp, (list, tuple)):
    hyp = hyp[0]
ts = getattr(hyp, "timestamp", None) or getattr(hyp, "timestep", None)
words = ts["word"]        # VERIFY exact field names before hard-coding
```

- **Verify:** the prototype's `clean_words` accepted either `start`/`end` (seconds) or `start_offset`/`end_offset` (frames, at 0.08 s per frame). It worked, but the exact field names were not recorded. Inspect `words[:3]` and hard-code the right ones.
- The text contains language tags such as `<en-US>` after sentences. Strip them with `re.sub(r"<[^>]+>", "", token)`.
- The model often omits full stops between sentences, which affects sentence-based logic.
- Diarization (dev Transformers) and ASR (NeMo) were run in **separate notebooks** because the source-built Transformers might conflict with NeMo's pinned dependencies. Whether they can share one Python environment is **untested**. Plan for two virtual environments or two processes if they conflict.

### 4.3 Merge logic (words + speaker segments to speaker turns), prototype in Python

1. Clean words: strip `<...>` tags, drop empty tokens, produce `{word, start, end}`.
2. `assign_speaker(word)`: take the word midpoint `(start+end)/2`; return the speaker of the diarization segment containing it; if it falls in a gap, use the nearest segment.
3. `snap_boundaries(words, max_stray=3)`: if a speaker change happens in the middle of a sentence (previous word does not end in `.?!`), and the smaller side of the boundary has 3 words or fewer, reassign those stray words to the larger side. If both sides are longer than 3 words, keep the change (it may be real).
4. `turns_from_words`: join consecutive words with the same speaker into `{speaker, start, end, text}`.

Results on clip1: an earlier "sentence majority vote" version fixed most mid-sentence cuts but swallowed a real speaker change when the ASR omitted punctuation; the `snap_boundaries` version fixed that. One suspicious boundary remains near 45 s ("...huge amounts of information | quickly, and AI can also help patients directly"), which the owner did not verify by ear. It is either a diarization error or a real change. Do not assume either.

Reference implementation is in Appendix A.

## 5. Target architecture

```
Browser (Next.js)
   |  upload / poll job / live audio (WebSocket)
   v
Node API (Express + TypeScript)  ---- Postgres (jobs, transcripts, later pgvector)
   |  BullMQ jobs (Redis)             Local disk storage for uploads (S3-compatible later)
   |
   |-- ffmpeg: normalise to 16 kHz mono WAV, extract audio from video
   |-- TranscriptionProvider (interface)
   |       |- FixtureProvider          (returns clip1 data; for dev without a GPU)
   |       |- NemotronProvider         (HTTP call to the Python inference service, then merge in Node)
   |       |- MuseProvider             (optional, hosted API, returns speaker-labelled segments)
   |-- LLMProvider (interface)        (translation now, insights and agent later)
   v
Python inference service (FastAPI, GPU)   -- runs Nemotron diarization + ASR
```

Design decisions:

- **Provider interface** hides the model. Contract:

```ts
type Word = { word: string; start: number; end: number };
type SpeakerSegment = { start: number; end: number; speaker: number };
type Turn = { speaker: number; start: number; end: number; text: string };
type TranscriptionResult = { language: string; turns: Turn[]; words?: Word[] };

interface TranscriptionProvider {
  transcribe(audioPath: string, opts: { language?: string }): Promise<TranscriptionResult>;
}
```

- **The Python service returns raw model outputs only:** `{ language, words: Word[], speaker_segments: SpeakerSegment[] }`. The **merge lives in Node** (TypeScript, unit-tested), so product logic is separate from model code and works for any provider. Hosted providers that already return labelled segments skip the merge.
- **No GPU locally.** The Python service must be runnable in three ways: (a) fixture mode (returns saved JSON, no model), (b) real inference inside Colab exposed with a tunnel for testing (do not treat free Colab as production hosting; check its terms), (c) a rented GPU host later. The Node app only needs a `INFERENCE_URL` environment variable.
- **Live transcription** comes after the file pipeline and uses the streaming modes of the models.
- **Security:** every DB query and agent tool must filter by the current user id in code, never rely on the LLM to do it. Delete audio, transcript, and embeddings together when a user deletes a job.

## 6. Phases

Each phase has acceptance criteria. Do not start the next phase until the current one passes.

### Phase 1: Foundations

- Turn the repo into a workspace (npm or pnpm workspaces): `apps/api`, `apps/web`, `packages/shared` (shared TypeScript types from section 5), later `services/inference`.
- Add ESLint and Prettier, a test runner (Vitest) in `apps/api`, and a root README with setup steps for Windows.
- Add `.env.example` files and typed config loading in the API.
- Move all API response types into `packages/shared` and use them in both apps.
- **Accept:** `npm run dev` starts both apps; `npm test` runs and passes; the current viewer still works.

### Phase 2: Jobs, upload, and audio normalisation

- Add `docker-compose.yml` for Postgres and Redis. Use Prisma for the DB schema: `Job` (id, status, original filename, mime type, duration, language, error, createdAt) and `Transcript` (jobId, turnsJson, wordsJson, provider, createdAt). Statuses: `queued`, `processing`, `done`, `failed`.
- `POST /api/jobs` (multipart upload): validate type and size and duration limits, store the file on local disk, create the job, enqueue it.
- BullMQ worker: run ffmpeg to produce 16 kHz mono WAV (`ffmpeg -i in -ar 16000 -ac 1 -c:a pcm_s16le out.wav`), then call the provider.
- `GET /api/jobs/:id`, `GET /api/jobs/:id/transcript`, `GET /api/jobs/:id/audio` (must support range requests), `DELETE /api/jobs/:id`.
- Use `FixtureProvider` so this works with no GPU.
- **Accept:** upload any short audio or video, see the job go queued, processing, done, and fetch the fixture transcript; audio seeking works; unsupported or oversized files are rejected with a clear error; a test covers job status transitions.

### Phase 3: Provider interface and merge (owner writes the merge)

- Create the `TranscriptionProvider` interface and `FixtureProvider`.
- Create stubs and failing tests for the learning tasks (section 9).
- **Accept:** tests exist and fail only where the owner has not yet implemented; app still works via `FixtureProvider`.

### Phase 4: Python inference service

- `services/inference` (FastAPI). Endpoints: `GET /health`, `POST /transcribe` (audio file, optional `language`) returning `{ language, words, speaker_segments }`.
- Implement the Colab pipeline from section 4. Use a `MODE=fixture|real` switch. Load models once at startup. Pin dependency versions. Document that diarization needs source-built Transformers and test whether both models can share one environment; if not, run two processes or two virtual environments behind one service.
- Long audio: chunk it (diarization supports chunked inference with no fixed maximum; for ASR verify memory use and chunk if needed). Record findings in `docs/inference-notes.md`.
- Provide a Colab notebook `services/inference/colab_setup.ipynb` that installs everything from scratch in one run, downloads models with `HF_TOKEN`, starts the service, and prints a tunnel URL.
- `NemotronProvider` in the Node API calls the service and runs the merge.
- **Accept:** with the service running in fixture mode, the full upload flow works; with real mode in Colab, clip1 produces turns similar to the prototype output.

### Phase 5: Frontend

- Use TanStack Query for data fetching and job polling, and TanStack Virtual for long transcripts.
- Pages: upload (drag and drop with progress), job list, job detail with status, transcript viewer (existing player and click-to-seek, active-turn highlight, auto-scroll), language dropdown, speaker renaming (stored per job), export menu.
- Exporters (SRT, VTT, TXT, JSON) as pure functions in `packages/shared` with tests.
- Handle empty, loading, error, and failed-job states.
- **Accept:** a user can upload a file, wait, see labelled turns, rename speakers, and download SRT.

### Phase 6: Translation

- `LLMProvider` interface. First implementation uses an Anthropic SDK or another LLM SDK (owner will choose; keep the API key server-side only).
- Translate turns in batches with neighbouring context, preserving speaker and timestamps. Output structured JSON validated with a schema. Store translations per language. Add a UI toggle between original and translated.
- Restrict offered target languages to a configured list; show which source languages the chosen transcription model supports.
- **Accept:** translate the sample into two languages, with timestamps and speakers unchanged and a test for JSON validation failure handling.

### Phase 7: Live transcription

- WebSocket endpoint in the API; browser captures microphone with an AudioWorklet at 16 kHz mono PCM and streams chunks.
- Use the streaming diarization configuration and streaming ASR; show partial results that get replaced by final ones.
- Add a fallback message for browsers that block mic access; require HTTPS or localhost.
- **Accept:** speak into the mic and see text appear with about a second of delay; stopping the session saves it as a normal transcript.

### Phase 8: Insights and previous-transcripts agent

- Per-transcript analysis job: structured output with overview, topics, per-speaker key points, decisions, action items, open questions. **Every claim must cite segment ids or timestamps**, and the UI links them to the audio.
- Long transcripts: map-reduce over roughly 10-minute windows.
- Cross-transcript search in layers: Postgres full-text search, then pgvector embeddings (chunk by speaker turn, keep transcript id, speaker, and time as metadata), then a chat agent with read-only tools such as `search_transcripts`, `get_segments`, `list_action_items`, always answering with citations.
- Security: user id filtering enforced in code in every tool; treat transcript text as untrusted (prompt injection); tools are read-only.
- **Accept:** a question about an earlier transcript returns an answer with clickable citations, and a test proves user A cannot retrieve user B's data.

### Phase 9: Evaluation, docs, and deployment

- `eval/` folder with 3-5 hand-checked recordings and correct transcripts. Scripts for WER (transcription) and DER (diarization). Report results in the README, including known limitations (more than about 4 speakers, overlapping speech, the 45 s boundary case).
- Optional side-by-side comparison with the hosted Muse Voice Transcribe provider.
- Privacy notice, retention and deletion behaviour, licence notes for the models (check the OpenMDW licence and any API terms).
- README with architecture diagram, a two-minute demo video plan, and setup instructions that work on Windows without a GPU.

## 7. Risks and open questions

- Nemotron 3 Diarization is very new (released 2026-09-23); documentation and library support are still changing. Pin versions and re-test after upgrades.
- Dependency conflict between source-built Transformers and NeMo is unknown.
- Public demo needs a GPU somewhere; options are a rented GPU by the hour, serverless GPU, the hosted Muse provider, or a recorded demo plus sample outputs.
- Whether the owner can get access to the Meta Model API from their region is unverified.
- Free Colab has no persistence and disconnects; never rely on it for anything but experiments.
- Supported language list for the product is undecided and must be the intersection of ASR support and translation quality.

## 8. Suggested first prompt for the agent

"Read PROJECT_PLAN.md fully. Do Phase 1 only. Before changing anything, list the files you will create or modify and the commands you will run. Keep the current viewer working. Stop when the Phase 1 acceptance criteria pass and summarise what you did and any decisions you made."

## 9. Learning tasks the owner writes (agent: stubs and tests only)

1. `mergeWordsAndSpeakers` (words + speaker segments to turns), including `assignSpeaker` and `snapBoundaries`, in `apps/api/src/merge/`.
2. The SRT exporter.
3. The `TranscriptionProvider` interface and the `FixtureProvider`.
4. The WER script in `eval/`.
5. A playback-speed control in the viewer.

For each: create the file, the exported function signature, a short docstring, and Vitest tests with clear expected values (use the outputs described in section 4.3). Leave the body throwing `not implemented`.

## Appendix A: Python prototype of the merge (reference only; port to TypeScript)

```python
import re

def clean_words(ts_words):
    words = []
    for w in ts_words:
        text = re.sub(r"<[^>]+>", "", w["word"]).strip()
        if not text:
            continue
        start = w.get("start", w.get("start_offset", 0) * 0.08)
        end = w.get("end", w.get("end_offset", 0) * 0.08)
        words.append({"word": text, "start": start, "end": end})
    return words

def assign_speaker(word, segments):            # segments: [(start, end, speaker)]
    mid = (word["start"] + word["end"]) / 2
    for s_start, s_end, spk in segments:
        if s_start <= mid <= s_end:
            return spk
    return min(segments, key=lambda s: min(abs(mid - s[0]), abs(mid - s[1])))[2]

def is_end(w):
    return w["word"].endswith((".", "?", "!"))

def snap_boundaries(words, max_stray=3):
    for i in range(1, len(words)):
        if words[i]["speaker"] != words[i-1]["speaker"] and not is_end(words[i-1]):
            j = i
            while j < len(words) - 1 and not is_end(words[j]):
                j += 1
            k = i - 1
            while k > 0 and not is_end(words[k-1]):
                k -= 1
            tail, head = j - i + 1, i - k
            if tail <= head and tail <= max_stray:
                for x in range(i, j + 1):
                    words[x]["speaker"] = words[i-1]["speaker"]
            elif head < tail and head <= max_stray:
                for x in range(k, i):
                    words[x]["speaker"] = words[i]["speaker"]
    return words

def turns_from_words(words):
    turns = []
    for w in words:
        if turns and turns[-1]["speaker"] == w["speaker"]:
            turns[-1]["text"] += " " + w["word"]
            turns[-1]["end"] = w["end"]
        else:
            turns.append({"speaker": w["speaker"], "start": w["start"],
                          "end": w["end"], "text": w["word"]})
    return turns
```

Segments from clip1 used in the prototype (start, end, speaker), useful as a test fixture:

```
(0.18,4.23,0) (4.24,4.26,0) (4.46,7.96,0) (8.78,12.36,1) (12.75,16.30,1) (16.62,19.53,1)
(20.18,24.23,2) (24.69,32.93,2) (33.35,36.61,1) (36.67,38.51,1) (38.83,45.99,1)
(46.50,48.91,2) (49.28,57.08,2) (57.57,60.47,1) (61.15,64.74,1) (65.29,69.67,1)
(69.99,71.58,1) (72.02,73.05,1) (73.33,77.59,1) (78.02,82.01,1) (82.58,86.03,2)
(86.35,88.29,2) (88.65,89.63,1) (89.95,92.94,1) (93.39,101.28,1)
```

Expected turns from the latest prototype run (speaker numbers are 1-based in the printout):

```
[ 0.40 - 9.04]  S1  Here's a one to two minute multi speaker dialogue ... clear speaker changes.
[ 9.12 - 19.68] S2  Have you ever wondered ... AI is becoming an important part of modern medicine.
[20.48 - 33.52] S3  Absolutely one of the most interesting applications ... difficult for humans to notice.
[33.52 - 45.20] S2  That's right, but AI isn't here to replace doctors ... huge amounts of information
[45.76 - 57.84] S3  quickly, and AI can also help patients directly. Virtual assistance ... health information.
[57.84 - 82.96] S2  Another exciting area is personalized medicine ... carefully tested and responsibly used.
[82.96 - 88.32] S3  So the future of healthcare may not be humans versus AI, but humans working with AI
[89.28 - 101.52] S2 exactly when technology and human expertise work together AI has the potential ...
```
