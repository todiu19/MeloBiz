from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_MODEL_PATH = BASE_DIR / "models" / "melobiz_tagger.pt"

SAMPLE_RATE = 22050
CLIP_SECONDS = 20
N_MELS = 128
N_FFT = 2048
HOP_LENGTH = 512
TARGET_FRAMES = 862  # ~20s @ 22050 Hz, hop=512

DEFAULT_GENRES = [
    "Acoustic",
    "Ambient",
    "Bossa",
    "Classical",
    "EDM",
    "Indie",
    "Jazz",
    "Lo-fi",
    "Lounge",
    "Piano",
    "Pop",
    "Soul",
]

DEFAULT_MOODS = [
    "Ấm áp",
    "Dễ chịu",
    "Hiện đại",
    "Lãng mạn",
    "Năng lượng",
    "Nhẹ nhàng",
    "Rộn ràng",
    "Thư giãn",
    "Tinh tế",
    "Tĩnh tại",
    "Tươi sáng",
]
