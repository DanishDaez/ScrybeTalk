from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_health_endpoint():
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["mode"] == "fixture"


def test_transcribe_fixture_mode():
    dummy_wav = b"RIFF....WAVEfmt ....data...."
    response = client.post(
        "/transcribe",
        files={"file": ("test.wav", dummy_wav, "audio/wav")},
        data={"language": "en-US"},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["language"] == "en-US"
    assert "words" in data
    assert len(data["words"]) > 0
    assert "speaker_segments" in data
    assert len(data["speaker_segments"]) > 0
    assert data["speaker_segments"][0]["speaker"] == 0
