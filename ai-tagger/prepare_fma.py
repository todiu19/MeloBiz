"""Build a compact training set from FMA metadata, without audio downloads."""

import ast
import csv
import hashlib
import io
from pathlib import Path
from zipfile import ZipFile

import numpy as np

from config import BASE_DIR
from fma_features import COLUMNS


ARCHIVE = BASE_DIR / "data" / "fma_metadata.zip"
DATASET = BASE_DIR / "data" / "fma.npz"
FMA_SHA1 = "f0df49ffe5f2a6008d7dc83c6915b31835dfe733"

# Specific tags take priority over broad parents on multi-genre tracks.
# IDs refer to genres.csv and include inferred parents via track.genres_all.
GENRE_IDS = {
    "Lounge": {311, 810},
    "Soul": {14},
    "EDM": {181, 182, 296, 337, 468, 695},
    "Lo-fi": {27},
    "Indie": {66},
    "Jazz": {4},
    "Classical": {5},
    "Ambient": {42, 107},
    "Pop": {10},
}
GENRES = ["Piano", "Acoustic", *GENRE_IDS]
MOODS = ["Tĩnh tại", "Thư giãn", "Ấm áp", "Tươi sáng", "Năng lượng", "Rộn ràng"]


def genre_label(ids: set[int], tags: set[str]) -> str:
    if "piano" in tags:
        return "Piano"
    if tags & {"acoustic", "acoustic guitar"}:
        return "Acoustic"
    return next((label for label, group in GENRE_IDS.items() if group & ids), "")


def mood_label(energy: float, valence: float) -> str:
    """Weak labels only, inferred from two Echo Nest scores."""
    band = 0 if energy < 0.35 else 1 if energy < 0.70 else 2
    return MOODS[2 * band + int(valence >= 0.5)]


def table(archive: ZipFile, name: str, levels: int):
    with archive.open(f"fma_metadata/{name}.csv") as raw:
        rows = csv.reader(io.TextIOWrapper(raw, encoding="utf-8", newline=""))
        yield {key: i for i, key in enumerate(zip(*(next(rows) for _ in range(levels))))}
        if next(rows)[0] != "track_id":
            raise ValueError(f"Thiếu track_id trong {name}.csv")
        yield from rows


def load_labels(archive: ZipFile) -> dict:
    echo = table(archive, "echonest", 3)
    header = next(echo)
    energy_col, valence_col = [header["echonest", "audio_features", k] for k in ("energy", "valence")]
    scores = {}
    for row in echo:
        energy, valence = float(row[energy_col]), float(row[valence_col])
        if 0 <= energy <= 1 and 0 <= valence <= 1:
            scores[int(row[0])] = (mood_label(energy, valence), 1 + 4 * energy)

    tracks = table(archive, "tracks", 2)
    header = next(tracks)
    labels = {}
    artist_splits = {}
    for row in tracks:
        track_id = int(row[0])
        artist = int(row[header["artist", "id"]])
        split = row[header["set", "split"]]
        if artist_splits.setdefault(artist, split) != split:
            raise ValueError(f"Nghệ sĩ {artist} có trong nhiều tập dữ liệu.")
        ids = set(ast.literal_eval(row[header["track", "genres_all"]]))
        tags = {
            tag.strip().lower()
            for level in ("track", "album")
            for tag in ast.literal_eval(row[header[level, "tags"]])
        }
        genre = genre_label(ids, tags)
        mood, energy = scores.get(track_id, ("", np.nan))
        if genre or mood:
            labels[track_id] = (artist, split, genre, mood, energy)
    return labels


def prepare(archive_path: Path, output: Path) -> None:
    digest = hashlib.sha1()
    with archive_path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 ** 2), b""):
            digest.update(chunk)
    if digest.hexdigest() != FMA_SHA1:
        raise ValueError("Checksum của fma_metadata.zip không khớp bản phát hành FMA.")

    with ZipFile(archive_path) as archive:
        labels = load_labels(archive)
        print(f"{len(labels)} tracks with at least one target", flush=True)
        features = table(archive, "features", 3)
        header = next(features)
        indices = [header[key] for key in COLUMNS]
        records, vectors, seen = [], [], set()
        for row in features:
            track_id = int(row[0])
            if track_id not in labels:
                continue
            vector = np.asarray([row[i] or "nan" for i in indices], dtype=np.float32)
            if not np.isfinite(vector).all() or not vector.any():
                continue
            fingerprint = vector.tobytes()
            if fingerprint in seen:
                continue
            seen.add(fingerprint)
            vectors.append(vector)
            records.append((track_id, *labels[track_id]))

    track_id, artist, split, genre, mood, energy = zip(*records)
    np.savez(
        output, features=np.stack(vectors), columns=COLUMNS, track_id=track_id,
        artist=artist, split=split, genre=genre, mood=mood, energy=np.float32(energy),
    )
    print(f"{len(records)} unique, finite rows saved to {output}")


if __name__ == "__main__":
    prepare(ARCHIVE, DATASET)
