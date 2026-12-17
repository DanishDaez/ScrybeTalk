import modal

# ------------------------------------------------------------------------------
# 1. Container Image Definition
# ------------------------------------------------------------------------------
# We build a Debian Linux container with GPU/CUDA drivers, system audio libraries,
# NeMo ASR, and Transformers compiled from source (for Nemotron Diarization RoPE).
inference_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "libsndfile1", "git")
    .pip_install(
        "torch>=2.1.0",
        "fastapi[standard]>=0.115.0",
        "uvicorn[standard]>=0.30.0",
        "python-multipart>=0.0.9",
        "pydantic>=2.0.0",
        "requests>=2.32.0",
        "soundfile>=0.12.1",
        "librosa>=0.10.2",
    )
    .pip_install("git+https://github.com/huggingface/transformers")
    .pip_install("nemo-toolkit[asr]>=3.0.0")
    .env({"MODE": "real", "FORCE_CPU": "0"})
    .add_local_python_source("services")
)

# ------------------------------------------------------------------------------
# 2. Persistent Model Cache Volume
# ------------------------------------------------------------------------------
# Hugging Face and NeMo download ~2.8 GB of weights. Storing /root/.cache on a
# Modal Volume ensures weights are downloaded only ONCE and persist forever.
cache_volume = modal.Volume.from_name("transcribe-cache", create_if_missing=True)

# ------------------------------------------------------------------------------
# 3. Modal App & Serverless ASGI Function
# ------------------------------------------------------------------------------
app = modal.App("transcribe-studio-inference")


@app.function(
    image=inference_image,
    gpu="T4",
    timeout=600,
    scaledown_window=300,  # Keep container warm for 5 minutes after inference
    volumes={"/root/.cache": cache_volume},
    secrets=[modal.Secret.from_name("huggingface-secret")],
)
@modal.asgi_app()
def fastapi_app():
    """Mounts the existing FastAPI app from services/inference/main.py."""
    try:
        from services.inference.main import app as web_app
    except ImportError:
        from main import app as web_app

    return web_app
