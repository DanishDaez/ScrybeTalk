# Inference Service Notes & GPU Deployment Findings

## 1. Model Profiles

### 1.1 Diarization: `nvidia/Nemotron-3-Diarization`

- **Architecture**: Audio frame classification with Rotary Position Embeddings (RoPE).
- **Size**: ~100M parameters, ~400 MB weights.
- **Environment Requirement**: PyPI NeMo 3.0.0 and stock Hugging Face Transformers <= 5.16 fail on `self_attention_model='rope'`. Must be installed from source:
  ```bash
  pip install git+https://github.com/huggingface/transformers
  ```
- **Input**: 16 kHz single-channel (mono) audio.
- **Output**: Frame-level logits (10 ms per frame) for up to 8 speakers, decoded to `[{"Start": float, "End": float, "Speaker": int}]`.
- **Chunking**: Supports streaming chunks (0.32 s to 1.04 s) with `speaker_cache`, or offline buffer (30.4 s chunks). For long files (> 10 min), memory scales linearly with time unless chunked.

---

### 1.2 ASR: `nvidia/nemotron-3.5-asr-streaming-0.6b`

- **Architecture**: Cache-aware streaming FastConformer RNNT.
- **Size**: ~600M parameters, ~2.4 GB weights.
- **Memory footprint**: ~3.5 GB VRAM in FP16 on CUDA.
- **Environment Requirement**: NeMo 3.0.0 (`pip install 'nemo-toolkit[asr]'`).
- **Input**: 16 kHz mono WAV.
- **Word Timestamps**: Requires `override_config.return_hypotheses = True` and `override_config.timestamps = True`.
- **Target Language**: Mandatory field (e.g. `"en-US"`, `"auto"`).

---

## 2. Long Audio Chunking Strategy

For recordings longer than 10 minutes:

1. **Diarization**: Split into 30.4 s overlapping windows (e.g. 5 s overlap) and map speaker IDs across chunks using cosine similarity of speaker embedding centroids.
2. **ASR**: FastConformer streaming RNNT processes audio in linear time with fixed chunk cache, keeping VRAM steady at ~3.5 GB regardless of recording length.

---

## 3. Dependency Compatibility & Colab Hosting

- In Colab Tesla T4, NeMo 3.0.0 and source-built Transformers can co-exist within the same Python process provided `torch` is not downgraded.
- Free Colab sessions reset after ~30-60 minutes of inactivity; `services/inference/colab_setup.ipynb` is designed as a single-click setup cell with a Cloudflare Tunnel for testing.

---

## 4. Serverless GPU Deployment with Modal.com

For automated, persistent deployment without manual Colab re-connections:
- Uses `services/inference/modal_app.py` on an NVIDIA T4 GPU.
- **Scale to zero**: Costs $0 when idle; scales up on demand. Fits within Modal's $30/month free tier.
- **Persistent model cache**: Caches Hugging Face and NeMo model weights in a `modal.Volume` so cold-starts don't re-download 2.8 GB.
- **Deploy command**:
  ```powershell
  python -m modal deploy services/inference/modal_app.py
  ```
- **Configuration**:
  Set the returned URL in `apps/api/.env`:
  ```ini
  PROVIDER="nemotron"
  INFERENCE_URL="https://your-inference-endpoint.example"
  ```
