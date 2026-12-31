"""
Script huấn luyện mô hình PyTorch đa tác vụ cho MeloBiz Audio Auto-Tagger.

Chế độ 1 (CSV đầy đủ genre + mood + energy):
  python train.py --csv data/labels.csv --epochs 20 --batch-size 16

  Định dạng labels.csv:
    path,genre,mood,energy
    data/audio/slow-pour.mp3,Lo-fi,Thư giãn,2

Chế độ 2 (Thư mục theo thể loại kiểu GTZAN/FMA):
  python train.py --genre-dir data/genres --epochs 20 --batch-size 16
"""

import argparse
import csv
import random
from pathlib import Path
from typing import List, Optional, Tuple

import torch
import torch.nn as nn
from torch.utils.data import DataLoader, Dataset

from audio_features import extract_audio_features
from config import DEFAULT_GENRES, DEFAULT_MODEL_PATH, DEFAULT_MOODS
from model import MeloBizAudioTagger


Sample = Tuple[Path, int, int, float, bool]  # path, genre_idx, mood_idx, energy, has_mood_energy


class AudioTagDataset(Dataset):
    def __init__(self, samples: List[Sample]) -> None:
        self.samples = samples

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int):
        audio_path, genre_idx, mood_idx, energy, has_mood_energy = self.samples[idx]
        mel, _, _ = extract_audio_features(audio_path)
        return (
            mel,
            torch.tensor(genre_idx, dtype=torch.long),
            torch.tensor(mood_idx, dtype=torch.long),
            torch.tensor(energy, dtype=torch.float32),
            torch.tensor(1.0 if has_mood_energy else 0.0, dtype=torch.float32),
        )


def load_from_csv(csv_path: Path) -> Tuple[List[Sample], List[str], List[str]]:
    rows = []
    with csv_path.open("r", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            rows.append(row)

    genres = sorted({r["genre"].strip() for r in rows if r.get("genre", "").strip()})
    moods = sorted({r["mood"].strip() for r in rows if r.get("mood", "").strip()}) or DEFAULT_MOODS
    genre_to_idx = {g: i for i, g in enumerate(genres)}
    mood_to_idx = {m: i for i, m in enumerate(moods)}

    samples: List[Sample] = []
    for row in rows:
        p = Path(row["path"].strip())
        if not p.is_absolute():
            p = csv_path.parent / p
        if not p.exists():
            continue
        g_idx = genre_to_idx[row["genre"].strip()]
        mood_val = row.get("mood", "").strip()
        energy_raw = row.get("energy", "").strip()
        has_extra = bool(mood_val and energy_raw)
        m_idx = mood_to_idx.get(mood_val, 0)
        energy = float(energy_raw) if energy_raw else 3.0
        samples.append((p, g_idx, m_idx, max(1.0, min(5.0, energy)), has_extra))

    return samples, genres, moods


def load_from_genre_dir(genre_dir: Path) -> Tuple[List[Sample], List[str], List[str]]:
    audio_exts = {".mp3", ".wav", ".m4a", ".ogg", ".flac", ".au"}
    genre_folders = sorted([p for p in genre_dir.iterdir() if p.is_dir()])
    genres = [p.name for p in genre_folders]
    moods = list(DEFAULT_MOODS)
    samples: List[Sample] = []

    for g_idx, folder in enumerate(genre_folders):
        for file_path in folder.rglob("*"):
            if file_path.suffix.lower() in audio_exts:
                samples.append((file_path, g_idx, 0, 3.0, False))

    return samples, genres, moods


def select_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def train(args: argparse.Namespace) -> None:
    if args.csv:
        samples, genres, moods = load_from_csv(Path(args.csv))
    elif args.genre_dir:
        samples, genres, moods = load_from_genre_dir(Path(args.genre_dir))
    else:
        raise ValueError("Cần truyền --csv hoặc --genre-dir.")

    if len(samples) < 4:
        raise ValueError(f"Quá ít dữ liệu audio hợp lệ ({len(samples)} file).")

    random.seed(42)
    random.shuffle(samples)
    split_idx = max(1, int(len(samples) * 0.8))
    train_samples = samples[:split_idx]
    val_samples = samples[split_idx:] or samples[:1]

    device = select_device()
    print(f"Device: {device} | Train: {len(train_samples)} | Val: {len(val_samples)}")
    print(f"Genres ({len(genres)}): {genres}")

    train_loader = DataLoader(AudioTagDataset(train_samples), batch_size=args.batch_size, shuffle=True)
    val_loader = DataLoader(AudioTagDataset(val_samples), batch_size=args.batch_size, shuffle=False)

    model = MeloBizAudioTagger(num_genres=len(genres), num_moods=len(moods)).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    ce_loss = nn.CrossEntropyLoss()
    mse_loss = nn.MSELoss(reduction="none")

    best_val_acc = -1.0
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    for epoch in range(1, args.epochs + 1):
        model.train()
        total_loss = 0.0
        for mel, g_target, m_target, e_target, extra_mask in train_loader:
            mel = mel.to(device)
            g_target = g_target.to(device)
            m_target = m_target.to(device)
            e_target = e_target.to(device)
            extra_mask = extra_mask.to(device)

            optimizer.zero_grad()
            out = model(mel)
            loss = ce_loss(out["genre_logits"], g_target)

            if extra_mask.sum() > 0:
                mood_loss = (
                    nn.functional.cross_entropy(out["mood_logits"], m_target, reduction="none")
                    * extra_mask
                ).sum() / extra_mask.sum()
                energy_loss = (mse_loss(out["energy_score"], e_target) * extra_mask).sum() / extra_mask.sum()
                loss = loss + 0.7 * mood_loss + 0.5 * energy_loss

            loss.backward()
            optimizer.step()
            total_loss += float(loss.item())

        model.eval()
        correct = 0
        total = 0
        with torch.no_grad():
            for mel, g_target, _, _, _ in val_loader:
                mel = mel.to(device)
                g_target = g_target.to(device)
                preds = model(mel)["genre_logits"].argmax(dim=-1)
                correct += int((preds == g_target).sum().item())
                total += int(g_target.size(0))

        val_acc = correct / max(1, total)
        print(f"Epoch {epoch:02d}/{args.epochs} | train_loss={total_loss / len(train_loader):.4f} | val_genre_acc={val_acc:.3f}")

        if val_acc >= best_val_acc:
            best_val_acc = val_acc
            torch.save(
                {
                    "state_dict": model.state_dict(),
                    "genres": genres,
                    "moods": moods,
                    "val_genre_acc": best_val_acc,
                },
                output_path,
            )

    print(f"Đã lưu model tốt nhất tại {output_path} (val_genre_acc={best_val_acc:.3f}).")


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train MeloBiz PyTorch Audio Auto-Tagger")
    parser.add_argument("--csv", type=str, help="Đường dẫn file CSV (path,genre,mood,energy)")
    parser.add_argument("--genre-dir", type=str, help="Thư mục dữ liệu theo subfolder thể loại")
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--lr", type=float, default=1e-3)
    parser.add_argument("--output", type=str, default=str(DEFAULT_MODEL_PATH))
    return parser.parse_args(argv)


if __name__ == "__main__":
    train(parse_args())
