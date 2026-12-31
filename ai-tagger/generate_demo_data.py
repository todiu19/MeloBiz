"""
Tạo bộ dữ liệu âm thanh tổng hợp (.wav) để kiểm thử end-to-end pipeline
train PyTorch + FastAPI trước khi nạp dataset nhạc thật (FMA / GTZAN / MTG-Jamendo).
"""

import csv
import wave
from pathlib import Path

import numpy as np

SAMPLE_RATE = 22050
DURATION_SEC = 6
BASE_DIR = Path(__file__).resolve().parent
AUDIO_DIR = BASE_DIR / "data" / "audio"
CSV_PATH = BASE_DIR / "data" / "labels.csv"

PROFILES = [
    ("Ambient", "Tĩnh tại", 1, 64),
    ("Piano", "Nhẹ nhàng", 2, 76),
    ("Lo-fi", "Thư giãn", 2, 88),
    ("Acoustic", "Ấm áp", 3, 108),
    ("EDM", "Năng lượng", 5, 128),
]


def save_wav(path: Path, samples: np.ndarray) -> None:
    clipped = np.clip(samples, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())


def synthesize(genre: str, bpm: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    t = np.linspace(0, DURATION_SEC, SAMPLE_RATE * DURATION_SEC, endpoint=False)
    beat_period = 60.0 / (bpm + rng.uniform(-3.0, 3.0))
    base_freq = float(rng.choice([196.0, 220.0, 246.94, 261.63, 293.66]))

    if genre == "Ambient":
        lfo = 0.55 + 0.45 * np.sin(2 * np.pi * rng.uniform(0.15, 0.35) * t)
        pad = (
            np.sin(2 * np.pi * (base_freq * 0.5) * t)
            + 0.6 * np.sin(2 * np.pi * (base_freq * 0.75) * t)
        )
        return 0.08 * lfo * pad

    if genre == "Piano":
        sig = np.zeros_like(t)
        step = beat_period
        pos = 0.0
        ratios = [1.0, 1.25, 1.5, 1.875, 2.0]
        while pos < DURATION_SEC:
            note_t = t - pos
            mask = (note_t >= 0) & (note_t < 1.8)
            freq = base_freq * float(rng.choice(ratios))
            env = np.exp(-3.2 * note_t[mask])
            sig[mask] += env * (
                np.sin(2 * np.pi * freq * note_t[mask])
                + 0.35 * np.sin(2 * np.pi * 2 * freq * note_t[mask])
            )
            pos += step * float(rng.choice([0.5, 1.0]))
        return 0.16 * sig

    if genre == "Lo-fi":
        chord = (
            np.sin(2 * np.pi * base_freq * 0.75 * t)
            + 0.6 * np.sin(2 * np.pi * base_freq * t)
            + 0.4 * np.sin(2 * np.pi * base_freq * 1.189 * t)
        )
        pulse_phase = (t % beat_period) / beat_period
        kick = np.exp(-16.0 * pulse_phase) * np.sin(2 * np.pi * 65.0 * (t % beat_period))
        crackle = rng.normal(0.0, 0.015, size=t.shape)
        return 0.09 * chord + 0.18 * kick + crackle

    if genre == "Acoustic":
        sig = np.zeros_like(t)
        step = beat_period * 0.5
        pos = 0.0
        ratios = [1.0, 1.25, 1.5, 1.667, 2.0]
        while pos < DURATION_SEC:
            nt = t - pos
            mask = (nt >= 0) & (nt < 0.7)
            f = base_freq * float(rng.choice(ratios))
            env = np.exp(-5.8 * nt[mask])
            sig[mask] += env * (
                0.7 * np.sin(2 * np.pi * f * nt[mask])
                + 0.5 * np.sin(2 * np.pi * 2 * f * nt[mask])
                + 0.3 * np.sin(2 * np.pi * 3 * f * nt[mask])
            )
            pos += step
        return 0.24 * sig

    # EDM
    beat_t = t % beat_period
    kick = np.exp(-12.0 * beat_t) * np.sin(2 * np.pi * (55.0 + 70.0 * np.exp(-25 * beat_t)) * beat_t)
    offbeat = ((t + beat_period * 0.5) % beat_period) < 0.06
    hihat = offbeat.astype(np.float32) * rng.normal(0.0, 0.22, size=t.shape)
    lead_freq = base_freq * 2.0 * (1.0 + 0.25 * (np.floor(t / (beat_period * 2)) % 2))
    lead = np.sign(np.sin(2 * np.pi * lead_freq * t)) * 0.16
    return 0.55 * kick + hihat + lead


def main(samples_per_genre: int = 8) -> None:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    CSV_PATH.parent.mkdir(parents=True, exist_ok=True)

    rows = []
    seed = 100
    for genre, mood, energy, bpm in PROFILES:
        for i in range(1, samples_per_genre + 1):
            seed += 1
            file_name = f"{genre.lower()}_{i:02d}.wav"
            out_path = AUDIO_DIR / file_name
            wav = synthesize(genre, bpm, seed)
            save_wav(out_path, wav)
            rows.append(
                {
                    "path": f"audio/{file_name}",
                    "genre": genre,
                    "mood": mood,
                    "energy": str(energy),
                }
            )

    with CSV_PATH.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=["path", "genre", "mood", "energy"])
        writer.writeheader()
        writer.writerows(rows)

    print(f"Đã tạo {len(rows)} file audio mẫu tại {AUDIO_DIR} và cập nhật {CSV_PATH}.")


if __name__ == "__main__":
    main()
