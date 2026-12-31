from pathlib import Path
from typing import Tuple

import librosa
import numpy as np
import torch

from config import (
    CLIP_SECONDS,
    HOP_LENGTH,
    N_FFT,
    N_MELS,
    SAMPLE_RATE,
    TARGET_FRAMES,
)


def extract_audio_features(file_path: Path) -> Tuple[torch.Tensor, float, float]:
    """
    Đọc file audio, trích xuất Mel-Spectrogram chuẩn hóa kích thước cố định
    (1, N_MELS, TARGET_FRAMES) cùng BPM và tổng thời lượng (giây).
    """
    duration_seconds = float(librosa.get_duration(path=str(file_path)))
    offset = max(0.0, (duration_seconds - CLIP_SECONDS) / 2.0)

    waveform, sr = librosa.load(
        str(file_path),
        sr=SAMPLE_RATE,
        mono=True,
        offset=offset,
        duration=CLIP_SECONDS,
    )

    if waveform.size == 0:
        raise ValueError("File audio rỗng hoặc không giải mã được.")

    tempo, _ = librosa.beat.beat_track(y=waveform, sr=sr)
    bpm = float(np.atleast_1d(tempo)[0]) if tempo is not None else 0.0

    mel = librosa.feature.melspectrogram(
        y=waveform,
        sr=sr,
        n_fft=N_FFT,
        hop_length=HOP_LENGTH,
        n_mels=N_MELS,
        fmax=8000,
    )
    log_mel = librosa.power_to_db(mel, ref=np.max)

    # Chuẩn hóa mean=0, std=1
    mean = float(log_mel.mean())
    std = float(log_mel.std()) or 1.0
    norm = (log_mel - mean) / std

    # Pad hoặc cắt về độ dài cố định TARGET_FRAMES
    frames = norm.shape[1]
    if frames < TARGET_FRAMES:
        norm = np.pad(norm, ((0, 0), (0, TARGET_FRAMES - frames)), mode="constant")
    elif frames > TARGET_FRAMES:
        norm = norm[:, :TARGET_FRAMES]

    tensor = torch.from_numpy(norm.astype(np.float32)).unsqueeze(0)  # (1, N_MELS, T)
    return tensor, round(bpm, 2), round(duration_seconds, 2)


def estimate_energy_from_rms(file_path: Path) -> int:
    """Ước lượng thô năng lượng 1-5 từ RMS khi chưa có model .pt đã train."""
    waveform, _ = librosa.load(str(file_path), sr=SAMPLE_RATE, mono=True, duration=CLIP_SECONDS)
    if waveform.size == 0:
        return 3
    rms = float(np.mean(librosa.feature.rms(y=waveform)))
    if rms < 0.04:
        return 1
    if rms < 0.08:
        return 2
    if rms < 0.14:
        return 3
    if rms < 0.22:
        return 4
    return 5
