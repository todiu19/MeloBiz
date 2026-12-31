import os
import tempfile
from pathlib import Path
from typing import List, Optional

import torch
import torch.nn.functional as F
from fastapi import FastAPI, File, HTTPException, UploadFile

from audio_features import estimate_energy_from_rms, extract_audio_features
from config import DEFAULT_GENRES, DEFAULT_MODEL_PATH, DEFAULT_MOODS
from fma_features import COLUMNS, extract_fma_features
from model import FmaTagger, MeloBizAudioTagger

MODEL_PATH = Path(os.getenv("MODEL_PATH", str(DEFAULT_MODEL_PATH)))
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
ALLOWED_EXTENSIONS = {".mp3", ".wav", ".m4a", ".ogg", ".flac"}

app = FastAPI(title="MeloBiz PyTorch Audio Tagger", version="1.0.0")

state = {
    "model": None,
    "genres": DEFAULT_GENRES,
    "moods": DEFAULT_MOODS,
    "architecture": None,
    "loaded": False,
}


def load_model_if_available() -> None:
    if not MODEL_PATH.exists():
        state.update(loaded=False, model=None, architecture=None, genres=DEFAULT_GENRES, moods=DEFAULT_MOODS)
        return

    checkpoint = torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
    genres: List[str] = checkpoint.get("genres", DEFAULT_GENRES)
    moods: List[str] = checkpoint.get("moods", DEFAULT_MOODS)

    architecture = checkpoint.get("architecture", "mel-cnn")
    if architecture == FmaTagger.architecture:
        if checkpoint.get("columns") != COLUMNS:
            raise ValueError("Model và bộ trích xuất đặc trưng FMA không cùng phiên bản.")
        model = FmaTagger(len(COLUMNS), len(genres), len(moods))
    elif architecture == "mel-cnn":
        model = MeloBizAudioTagger(num_genres=len(genres), num_moods=len(moods))
    else:
        raise ValueError(f"Kiến trúc model chưa được hỗ trợ: {architecture}")
    model.load_state_dict(checkpoint["state_dict"])
    model.eval()

    state["model"] = model
    state["genres"] = genres
    state["moods"] = moods
    state["architecture"] = architecture
    state["loaded"] = True


load_model_if_available()


@app.get("/health")
def health():
    return {
        "success": True,
        "service": "melobiz-ai-tagger",
        "modelLoaded": state["loaded"],
        "architecture": state["architecture"],
        "modelPath": str(MODEL_PATH),
        "genresCount": len(state["genres"]),
        "moodsCount": len(state["moods"]),
    }


@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    filename = file.filename or "audio.mp3"
    suffix = Path(filename).suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Định dạng chưa hỗ trợ ({suffix}). Chỉ nhận: {', '.join(sorted(ALLOWED_EXTENSIONS))}.",
        )

    data = await file.read()
    if not data or len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=400,
            detail="File audio rỗng hoặc vượt quá 25 MB.",
        )

    tmp_path: Optional[Path] = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp.write(data)
            tmp_path = Path(tmp.name)

        model = state["model"]
        if isinstance(model, FmaTagger):
            vector, bpm, duration_seconds = extract_fma_features(tmp_path)
            features = torch.from_numpy(vector)
        else:
            features, bpm, duration_seconds = extract_audio_features(tmp_path)

        if state["loaded"] and model is not None:
            with torch.inference_mode():
                out = model(features.unsqueeze(0))
                genre_probs = F.softmax(out["genre_logits"][0], dim=-1)
                mood_probs = F.softmax(out["mood_logits"][0], dim=-1)
                genre_idx = int(genre_probs.argmax().item())
                mood_idx = int(mood_probs.argmax().item())
                energy_val = float(out["energy_score"][0].item())

            return {
                "success": True,
                "source": "pytorch-model",
                "data": {
                    "genre": state["genres"][genre_idx],
                    "genreConfidence": round(float(genre_probs[genre_idx].item()), 4),
                    "mood": state["moods"][mood_idx],
                    "moodConfidence": round(float(mood_probs[mood_idx].item()), 4),
                    "energy": max(1, min(5, int(round(energy_val)))),
                    "energyScore": round(energy_val, 2),
                    "bpm": bpm,
                    "durationSeconds": duration_seconds,
                },
            }

        # Fallback khi chưa train file melobiz_tagger.pt
        energy = estimate_energy_from_rms(tmp_path)
        fallback_mood = "Tĩnh tại" if energy <= 1 else "Thư giãn" if energy == 2 else "Ấm áp" if energy == 3 else "Tươi sáng" if energy == 4 else "Năng lượng"
        fallback_genre = "Ambient" if bpm < 80 else "Lo-fi" if bpm < 100 else "Acoustic" if bpm < 118 else "Pop"

        return {
            "success": True,
            "source": "heuristic-untrained",
            "data": {
                "genre": fallback_genre,
                "genreConfidence": 0.0,
                "mood": fallback_mood,
                "moodConfidence": 0.0,
                "energy": energy,
                "energyScore": float(energy),
                "bpm": bpm,
                "durationSeconds": duration_seconds,
            },
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        if tmp_path and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
