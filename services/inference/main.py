import os
import re
import tempfile
from contextlib import asynccontextmanager
from typing import List, Optional, Dict, Any
from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from pydantic import BaseModel

# ------------------------------------------------------------------------------
# Configuration & Mode
# ------------------------------------------------------------------------------
# MODE can be "fixture" (no GPU, returns saved data) or "real" (runs Nemotron models)
MODE = os.getenv("MODE", "fixture").lower()
DEVICE = "cuda" if os.getenv("FORCE_CPU", "0") != "1" else "cpu"

# Global model references (loaded once at startup if in real mode)
diarization_model = None
diarization_processor = None
asr_model = None


# ------------------------------------------------------------------------------
# Pydantic Response Schemas
# ------------------------------------------------------------------------------
class WordItem(BaseModel):
    word: string = "" if False else str
    start: float
    end: float


class SpeakerSegmentItem(BaseModel):
    start: float
    end: float
    speaker: int


class TranscribeResponse(BaseModel):
    language: str
    words: List[Dict[str, Any]]
    speaker_segments: List[SpeakerSegmentItem]


# ------------------------------------------------------------------------------
# Fixture Data for clip1 (AI in healthcare)
# ------------------------------------------------------------------------------
FIXTURE_SEGMENTS = [
    {"start": 0.18, "end": 4.23, "speaker": 0},
    {"start": 4.24, "end": 4.26, "speaker": 0},
    {"start": 4.46, "end": 7.96, "speaker": 0},
    {"start": 8.78, "end": 12.36, "speaker": 1},
    {"start": 12.75, "end": 16.30, "speaker": 1},
    {"start": 16.62, "end": 19.53, "speaker": 1},
    {"start": 20.18, "end": 24.23, "speaker": 2},
    {"start": 24.69, "end": 32.93, "speaker": 2},
    {"start": 33.35, "end": 36.61, "speaker": 1},
    {"start": 36.67, "end": 38.51, "speaker": 1},
    {"start": 38.83, "end": 45.99, "speaker": 1},
    {"start": 46.50, "end": 48.91, "speaker": 2},
    {"start": 49.28, "end": 57.08, "speaker": 2},
    {"start": 57.57, "end": 60.47, "speaker": 1},
    {"start": 61.15, "end": 64.74, "speaker": 1},
    {"start": 65.29, "end": 69.67, "speaker": 1},
    {"start": 69.99, "end": 71.58, "speaker": 1},
    {"start": 72.02, "end": 73.05, "speaker": 1},
    {"start": 73.33, "end": 77.59, "speaker": 1},
    {"start": 78.02, "end": 82.01, "speaker": 1},
    {"start": 82.58, "end": 86.03, "speaker": 2},
    {"start": 86.35, "end": 88.29, "speaker": 2},
    {"start": 88.65, "end": 89.63, "speaker": 1},
    {"start": 89.95, "end": 92.94, "speaker": 1},
    {"start": 93.39, "end": 101.28, "speaker": 1},
]

FIXTURE_WORDS = [
    {"word": "Here's", "start": 0.40, "end": 0.85},
    {"word": "a", "start": 0.86, "end": 0.95},
    {"word": "one", "start": 0.96, "end": 1.25},
    {"word": "to", "start": 1.26, "end": 1.45},
    {"word": "two", "start": 1.46, "end": 1.75},
    {"word": "minute", "start": 1.76, "end": 2.15},
    {"word": "multi", "start": 2.16, "end": 2.55},
    {"word": "speaker", "start": 2.56, "end": 2.95},
    {"word": "dialogue", "start": 2.96, "end": 3.45},
    {"word": "on", "start": 3.46, "end": 3.65},
    {"word": "AI", "start": 3.66, "end": 4.10},
    {"word": "and", "start": 4.11, "end": 4.30},
    {"word": "healthcare", "start": 4.46, "end": 5.20},
    {"word": "designed", "start": 5.21, "end": 5.75},
    {"word": "to", "start": 5.76, "end": 5.90},
    {"word": "sound", "start": 5.91, "end": 6.30},
    {"word": "natural", "start": 6.31, "end": 6.85},
    {"word": "for", "start": 6.86, "end": 7.05},
    {"word": "text", "start": 7.06, "end": 7.45},
    {"word": "to", "start": 7.46, "end": 7.60},
    {"word": "speech", "start": 7.61, "end": 8.05},
    {"word": "with", "start": 8.06, "end": 8.30},
    {"word": "clear", "start": 8.31, "end": 8.65},
    {"word": "speaker", "start": 8.66, "end": 9.04},
    {"word": "changes.", "start": 9.05, "end": 9.08},
    {"word": "Have", "start": 9.12, "end": 9.40},
    {"word": "you", "start": 9.41, "end": 9.55},
    {"word": "ever", "start": 9.56, "end": 9.85},
    {"word": "wondered", "start": 9.86, "end": 10.35},
    {"word": "how", "start": 10.36, "end": 10.55},
    {"word": "artificial", "start": 10.56, "end": 11.20},
    {"word": "intelligence", "start": 11.21, "end": 11.85},
    {"word": "is", "start": 11.86, "end": 12.05},
    {"word": "changing", "start": 12.06, "end": 12.55},
    {"word": "healthcare", "start": 12.56, "end": 13.20},
]


# ------------------------------------------------------------------------------
# Lifespan: Load AI models once at startup when in real mode
# ------------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    global diarization_model, diarization_processor, asr_model

    if MODE == "real":
        print(f"[Inference] Initializing models on {DEVICE}...")
        try:
            import torch
            from transformers import AutoModelForAudioFrameClassification, AutoProcessor
            import nemo.collections.asr as nemo_asr

            # 1. Load Nemotron Diarization model
            diar_id = "nvidia/Nemotron-3-Diarization"
            print(f"[Inference] Loading diarization model: {diar_id}")
            diarization_processor = AutoProcessor.from_pretrained(diar_id)
            diarization_model = (
                AutoModelForAudioFrameClassification.from_pretrained(diar_id)
                .to(DEVICE)
                .eval()
            )

            # 2. Load Nemotron Streaming ASR model
            asr_id = "nvidia/nemotron-3.5-asr-streaming-0.6b"
            print(f"[Inference] Loading ASR model: {asr_id}")
            asr_model = nemo_asr.models.ASRModel.from_pretrained(asr_id)
            asr_model.eval()
            if DEVICE == "cuda":
                asr_model = asr_model.to("cuda")

            print("[Inference] Both models loaded successfully!")
        except Exception as e:
            print(f"[Inference] Error loading models: {e}")
            raise e
    else:
        print("[Inference] Starting in FIXTURE mode (mock responses, no GPU required).")

    yield

    # Clean up models on shutdown
    diarization_model = None
    diarization_processor = None
    asr_model = None


app = FastAPI(title="Nemotron Inference Service", lifespan=lifespan)


# ------------------------------------------------------------------------------
# API Endpoints
# ------------------------------------------------------------------------------
@app.get("/health")
async def health():
    return {
        "status": "ok",
        "mode": MODE,
        "device": DEVICE,
        "models_loaded": diarization_model is not None and asr_model is not None,
    }


@app.post("/transcribe", response_model=TranscribeResponse)
async def transcribe(
    file: UploadFile = File(...),
    language: Optional[str] = Form("en-US"),
):
    if MODE == "fixture":
        return {
            "language": language or "en-US",
            "words": FIXTURE_WORDS,
            "speaker_segments": FIXTURE_SEGMENTS,
        }

    # Real inference execution on GPU
    if diarization_model is None or asr_model is None:
        raise HTTPException(
            status_code=503,
            detail="Inference models are not initialized.",
        )

    import torch
    import librosa

    # Save uploaded audio to a temporary file
    with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as temp_audio:
        temp_audio.write(await file.read())
        temp_audio_path = temp_audio.name

    try:
        # 1. Run Diarization: load audio at model's required 16 kHz sample rate
        sr = diarization_processor.feature_extractor.sampling_rate
        audio, _ = librosa.load(temp_audio_path, sr=sr, mono=True)
        inputs = diarization_processor(audio, sampling_rate=sr).to(
            diarization_model.device, dtype=diarization_model.dtype
        )

        with torch.inference_mode():
            logits = diarization_model(**inputs).logits
        att_mask = getattr(inputs, "attention_mask", None)
        if att_mask is None and isinstance(inputs, dict) and "attention_mask" in inputs:
            att_mask = inputs["attention_mask"]
        raw_segments = diarization_processor.extract_speaker_dict(
            logits, att_mask
        )[0]

        speaker_segments = [
            {
                "start": seg.get("Start", seg.get("start", 0.0)),
                "end": seg.get("End", seg.get("end", 0.0)),
                "speaker": seg.get("Speaker", seg.get("speaker", 0)),
            }
            for seg in raw_segments
        ]
        print(f"[Inference] Diarization: {len(speaker_segments)} segments. Unique speakers: {set(s['speaker'] for s in speaker_segments)}")

        # 2. Run ASR with word timestamps
        cfg = asr_model.get_transcribe_config()
        cfg.target_lang = language or "en-US"
        cfg.timestamps = True
        cfg.return_hypotheses = True

        out = asr_model.transcribe([temp_audio_path], override_config=cfg)
        hyp = out[0]
        if isinstance(hyp, (list, tuple)):
            hyp = hyp[0]

        ts = getattr(hyp, "timestamp", None) or getattr(hyp, "timestep", None) or {}
        raw_words = ts.get("word", [])

        # Clean words: strip language tags <...> and convert frame offsets if needed
        words = []
        for w in raw_words:
            cleaned_token = re.sub(r"<[^>]+>", "", w.get("word", "")).strip()
            if not cleaned_token:
                continue
            start_sec = w.get("start", w.get("start_offset", 0) * 0.08)
            end_sec = w.get("end", w.get("end_offset", 0) * 0.08)
            words.append({"word": cleaned_token, "start": start_sec, "end": end_sec})

        return {
            "language": language or "en-US",
            "words": words,
            "speaker_segments": speaker_segments,
        }
    finally:
        if os.path.exists(temp_audio_path):
            os.remove(temp_audio_path)
