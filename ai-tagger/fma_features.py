"""Shared column order for FMA tables and predictions on uploaded audio."""

from pathlib import Path

import librosa
import numpy as np
from scipy import stats

from config import HOP_LENGTH, N_FFT


FEATURES = {
    "chroma_cens": 12,
    "chroma_cqt": 12,
    "chroma_stft": 12,
    "mfcc": 20,
    "rmse": 1,
    "spectral_bandwidth": 1,
    "spectral_centroid": 1,
    "spectral_contrast": 7,
    "spectral_rolloff": 1,
    "zcr": 1,
}
STATISTICS = {
    "mean": np.mean,
    "std": np.std,
    "median": np.median,
    "skew": stats.skew,
    "kurtosis": stats.kurtosis,
}
COLUMNS = [
    (name, stat, f"{index:02d}")
    for name, size in FEATURES.items()
    for stat in STATISTICS
    for index in range(1, size + 1)
]
FMA_RATE = 44100
FMA_SECONDS = 30


def pool_chroma(features: np.ndarray) -> np.ndarray:
    """Sort pitch classes within each statistic to ignore the musical key."""
    result = features.copy()
    start = 0
    for name, size in FEATURES.items():
        end = start + size * len(STATISTICS)
        if name.startswith("chroma_"):
            block = result[..., start:end]
            block[...] = np.sort(block.reshape(-1, size), axis=-1).reshape(block.shape)
        start = end
    return result


def extract_fma_features(path: Path) -> tuple[np.ndarray, float, float]:
    """Approximate the FMA librosa 0.5 pipeline on a bounded central excerpt."""
    duration = float(librosa.get_duration(path=str(path)))
    y, sr = librosa.load(
        str(path), sr=FMA_RATE, mono=True, duration=FMA_SECONDS,
        offset=max(0.0, (duration - FMA_SECONDS) / 2),
    )
    if y.size < N_FFT or not np.isfinite(y).all() or not np.any(y):
        raise ValueError("File quá ngắn, im lặng hoặc không giải mã được.")

    magnitude = np.abs(librosa.stft(y, n_fft=N_FFT, hop_length=HOP_LENGTH, pad_mode="reflect"))
    power = magnitude ** 2
    mel = librosa.feature.melspectrogram(S=power, sr=sr)
    cqt = np.abs(librosa.cqt(y, sr=sr, hop_length=HOP_LENGTH, bins_per_octave=12, tuning=None))
    # FMA used the default 22050 Hz frequency grid for spectral statistics
    # and chroma, even on 44100 Hz recordings. MFCCs use the actual rate.
    spectral = dict(S=magnitude, sr=22050)
    series = {
        "chroma_cens": librosa.feature.chroma_cens(C=cqt, sr=sr, bins_per_octave=12),
        "chroma_cqt": librosa.feature.chroma_cqt(C=cqt, sr=sr, bins_per_octave=12),
        "chroma_stft": librosa.feature.chroma_stft(S=power, sr=22050),
        "mfcc": librosa.feature.mfcc(S=librosa.power_to_db(mel), n_mfcc=20),
        # librosa 0.5 rmse(S=...) averaged over frequency bins.
        "rmse": np.sqrt(power.mean(axis=0, keepdims=True)),
        "spectral_bandwidth": librosa.feature.spectral_bandwidth(**spectral),
        "spectral_centroid": librosa.feature.spectral_centroid(**spectral),
        "spectral_contrast": librosa.feature.spectral_contrast(**spectral),
        "spectral_rolloff": librosa.feature.spectral_rolloff(**spectral),
        "zcr": librosa.feature.zero_crossing_rate(y, frame_length=N_FFT, hop_length=HOP_LENGTH),
    }
    vector = np.concatenate([
        fn(series[name], axis=1) for name in FEATURES for fn in STATISTICS.values()
    ]).astype(np.float32)
    # Constant frequency bands can have undefined skewness and kurtosis.
    vector[~np.isfinite(vector)] = 0
    tempo, _ = librosa.beat.beat_track(y=y, sr=sr)
    return pool_chroma(vector), round(float(np.atleast_1d(tempo)[0]), 2), round(duration, 2)
