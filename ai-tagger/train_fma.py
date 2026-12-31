"""Train MeloBiz on FMA's artist-disjoint splits and partial labels."""

import argparse
from copy import deepcopy
import json
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from config import DEFAULT_MODEL_PATH
from fma_features import COLUMNS, pool_chroma
from model import FmaTagger
from prepare_fma import DATASET, FMA_SHA1, GENRES, MOODS


def encode(values, labels):
    indices = {label: index for index, label in enumerate(labels)}
    return torch.tensor([indices[value] if value else -1 for value in values])


def load_splits(path: Path):
    splits = {}
    seen_artists = set()
    with np.load(path, allow_pickle=False) as dataset:
        if not np.array_equal(dataset["columns"], COLUMNS):
            raise ValueError("Sai thứ tự đặc trưng. Hãy chạy lại prepare_fma.py.")
        for name in ("training", "validation", "test"):
            rows = dataset["split"] == name
            artists = set(dataset["artist"][rows])
            if seen_artists & artists:
                raise ValueError("Trùng nghệ sĩ giữa các tập dữ liệu.")
            seen_artists.update(artists)
            x = torch.from_numpy(pool_chroma(dataset["features"][rows]))
            g = encode(dataset["genre"][rows], GENRES)
            m = encode(dataset["mood"][rows], MOODS)
            e = torch.from_numpy(dataset["energy"][rows])
            splits[name] = (x, g, m, e)
            print(f"{name}: {len(x)} tracks, {len(artists)} artists, "
                  f"{int((g >= 0).sum())} genre, {int((m >= 0).sum())} mood/energy")
    return splits


def batch_loss(out, genre, mood, energy, genre_weights):
    # Some tracks have only genre, others only Echo Nest scores.
    loss = 0.0
    labeled = genre >= 0
    if labeled.any():
        loss = F.cross_entropy(out["genre_logits"][labeled], genre[labeled], weight=genre_weights)
    labeled = mood >= 0
    if labeled.any():
        loss = loss + 0.5 * F.cross_entropy(out["mood_logits"][labeled], mood[labeled])
    labeled = torch.isfinite(energy)
    if labeled.any():
        loss = loss + 0.5 * F.mse_loss(out["energy_score"][labeled], energy[labeled])
    return loss


def classification_metrics(logits, targets, labels):
    valid = targets >= 0
    y = targets[valid]
    confidence, pred = logits[valid].softmax(dim=1).max(dim=1)
    n = len(labels)
    matrix = torch.bincount(y * n + pred, minlength=n * n).view(n, n)
    support = matrix.sum(dim=1)
    f1 = 2 * matrix.diag() / (support + matrix.sum(dim=0)).clamp_min(1)
    return {
        "count": len(y),
        "accuracy": float((pred == y).float().mean()),
        "mean_confidence": float(confidence.mean()),
        "macro_f1": float(f1.mean()),
        "per_class": {
            label: {"count": int(count), "f1": float(score)}
            for label, count, score in zip(labels, support, f1)
        },
    }


@torch.no_grad()
def calibrate(model, validation):
    """Fit one temperature per classification head on validation scores only."""
    model.eval()
    x, g, m, _ = validation
    out = model(x)
    temperatures = {}
    for key, head, targets in (("genre", model.genre_head, g), ("mood", model.mood_head, m)):
        valid = targets >= 0
        logits, y = out[f"{key}_logits"][valid], targets[valid]
        candidates = [i / 20 for i in range(10, 81)]
        temperature = min(candidates, key=lambda t: float(F.cross_entropy(logits / t, y)))
        # Fold calibration into the head so that inference uses a single softmax.
        head.weight.div_(temperature)
        head.bias.div_(temperature)
        temperatures[key] = temperature
    return temperatures


@torch.inference_mode()
def evaluate(model, split):
    model.eval()
    x, g, m, e = split
    out = model(x)
    labeled = torch.isfinite(e)
    return {
        "tracks": len(x),
        "genre": classification_metrics(out["genre_logits"], g, GENRES),
        "mood": classification_metrics(out["mood_logits"], m, MOODS),
        "energy_mae": float(F.l1_loss(out["energy_score"][labeled], e[labeled])),
    }


def train(args):
    torch.manual_seed(args.seed)
    torch.set_num_threads(min(4, torch.get_num_threads()))
    splits = load_splits(args.data)
    x, g, m, e = splits["training"]
    model = FmaTagger(len(COLUMNS), len(GENRES), len(MOODS))
    model.fit_scaler(x)
    counts = torch.bincount(g[g >= 0], minlength=len(GENRES))
    genre_weights = counts.float().clamp_min(1).rsqrt()
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.002)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)
    best_score = -float("inf")
    for epoch in range(1, args.epochs + 1):
        model.train()
        for idx in torch.randperm(len(x)).split(256):
            if len(idx) < 2:  # BatchNorm needs at least two samples.
                continue
            optimizer.zero_grad(set_to_none=True)
            loss = batch_loss(model(x[idx]), g[idx], m[idx], e[idx], genre_weights)
            loss.backward()
            optimizer.step()
        scheduler.step()
        val = evaluate(model, splits["validation"])
        genre_f1 = val["genre"]["macro_f1"]
        mood_f1 = val["mood"]["macro_f1"]
        mae = val["energy_mae"]
        # Scale MAE by the width of [1, 5] to compare the three tasks.
        score = genre_f1 + mood_f1 - mae / 4
        print(f"Epoch {epoch:02d} | val genre F1={genre_f1:.4f} "
              f"mood F1={mood_f1:.4f} energy MAE={mae:.4f}", flush=True)
        if score > best_score:
            best_score = score
            best_state = deepcopy(model.state_dict())
            best_epoch = epoch

    model.load_state_dict(best_state)
    temperatures = calibrate(model, splits["validation"])
    best_val = evaluate(model, splits["validation"])
    report = {
        "architecture": model.architecture, "source": "https://github.com/mdeff/fma",
        "metadata_sha1": FMA_SHA1, "weak_mood_labels": True,
        "seed": args.seed, "epochs": args.epochs, "best_epoch": best_epoch,
        "training": {"tracks": len(x), "genre": int(counts.sum()), "mood_energy": int((m >= 0).sum())},
        "temperatures": temperatures, "validation": best_val,
    }
    if args.test:
        report["test"] = evaluate(model, splits["test"])
        test = report["test"]
        print(f"Test | genre acc={test['genre']['accuracy']:.4f} "
              f"mood acc={test['mood']['accuracy']:.4f} energy MAE={test['energy_mae']:.4f}")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    torch.save({
        "architecture": model.architecture, "state_dict": model.state_dict(),
        "genres": GENRES, "moods": MOODS, "columns": COLUMNS,
        "val_genre_acc": best_val["genre"]["accuracy"], "metrics": report,
    }, args.output)
    args.output.with_suffix(".metrics.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8",
    )
    print(f"Saved epoch {best_epoch} to {args.output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=DATASET)
    parser.add_argument("--output", type=Path, default=DEFAULT_MODEL_PATH)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--test", action="store_true", help="Evaluate the selected model on held-out artists")
    args = parser.parse_args()
    if args.epochs < 1:
        parser.error("--epochs must be positive")
    train(args)
