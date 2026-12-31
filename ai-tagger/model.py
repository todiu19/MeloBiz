from typing import Dict

import torch
import torch.nn as nn


class ConvBlock(nn.Module):
    def __init__(self, in_channels: int, out_channels: int) -> None:
        super().__init__()
        self.block = nn.Sequential(
            nn.Conv2d(in_channels, out_channels, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(out_channels),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(kernel_size=2),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.block(x)


class MeloBizAudioTagger(nn.Module):
    """
    Mô hình CNN đa tác vụ (Multi-Task) nhận Mel-Spectrogram (B, 1, 128, T)
    và dự đoán đồng thời:
      - genre_logits: phân loại thể loại
      - mood_logits: phân loại tâm trạng
      - energy_score: hồi quy mức năng lượng [1.0, 5.0]
    """

    def __init__(self, num_genres: int, num_moods: int, dropout: float = 0.3) -> None:
        super().__init__()
        self.features = nn.Sequential(
            ConvBlock(1, 32),
            ConvBlock(32, 64),
            ConvBlock(64, 128),
            ConvBlock(128, 256),
            nn.AdaptiveAvgPool2d((1, 1)),
            nn.Flatten(),
        )
        self.shared = nn.Sequential(
            nn.Linear(256, 128),
            nn.ReLU(inplace=True),
            nn.Dropout(dropout),
        )
        self.genre_head = nn.Linear(128, num_genres)
        self.mood_head = nn.Linear(128, num_moods)
        self.energy_head = nn.Linear(128, 1)

    def forward(self, x: torch.Tensor) -> Dict[str, torch.Tensor]:
        encoded = self.shared(self.features(x))
        energy = 1.0 + 4.0 * torch.sigmoid(self.energy_head(encoded)).squeeze(-1)
        return {
            "genre_logits": self.genre_head(encoded),
            "mood_logits": self.mood_head(encoded),
            "energy_score": energy,
        }


class FmaTagger(nn.Module):
    """Multi-task classifier for precomputed and live FMA feature vectors."""

    architecture = "fma-mlp-v1"

    def __init__(self, num_features: int, num_genres: int, num_moods: int) -> None:
        super().__init__()
        self.register_buffer("center", torch.zeros(num_features))
        self.register_buffer("scale", torch.ones(num_features))
        self.shared = nn.Sequential(
            nn.Linear(num_features, 256),
            nn.BatchNorm1d(256),
            nn.GELU(),
            nn.Dropout(0.35),
            nn.Linear(256, 128),
            nn.BatchNorm1d(128),
            nn.GELU(),
            nn.Dropout(0.3),
        )
        self.genre_head = nn.Linear(128, num_genres)
        self.mood_head = nn.Linear(128, num_moods)
        self.energy_head = nn.Linear(128, 1)

    def fit_scaler(self, training_features: torch.Tensor) -> None:
        # Bound extreme skew and kurtosis before computing training statistics.
        lower, upper = torch.quantile(training_features, torch.tensor([0.01, 0.99]), dim=0)
        clipped = training_features.clamp(lower, upper)
        self.center.copy_(clipped.mean(dim=0))
        self.scale.copy_(clipped.std(dim=0).clamp_min(1e-6))

    def forward(self, x: torch.Tensor) -> Dict[str, torch.Tensor]:
        encoded = self.shared(((x - self.center) / self.scale).clamp(-4, 4))
        return {
            "genre_logits": self.genre_head(encoded),
            "mood_logits": self.mood_head(encoded),
            "energy_score": 1 + 4 * torch.sigmoid(self.energy_head(encoded).squeeze(-1)),
        }
