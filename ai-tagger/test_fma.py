import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import torch

import app
from fma_features import COLUMNS, pool_chroma
from model import FmaTagger, MeloBizAudioTagger
from prepare_fma import genre_label, mood_label
from train_fma import batch_loss, calibrate


class FmaTests(unittest.TestCase):
    def test_labels(self):
        self.assertEqual(genre_label({5}, {"piano"}), "Piano")
        self.assertEqual(genre_label({42, 15}, set()), "Ambient")
        self.assertEqual(genre_label({15}, set()), "")
        self.assertEqual(mood_label(0.34, 0.49), "Tĩnh tại")
        self.assertEqual(mood_label(0.35, 0.5), "Tươi sáng")
        self.assertEqual(mood_label(0.70, 0.50), "Rộn ràng")

    def test_training_and_upload_share_feature_order(self):
        x = np.random.default_rng(21).normal(size=(3, len(COLUMNS)))
        batch = pool_chroma(x)
        np.testing.assert_array_equal(batch, np.stack([pool_chroma(row) for row in x]))
        for i, (name, _, number) in enumerate(COLUMNS):
            if name.startswith("chroma_") and number == "01":
                np.testing.assert_array_equal(batch[:, i:i+12], np.sort(x[:, i:i+12], axis=1))
            if not name.startswith("chroma_"):
                np.testing.assert_array_equal(batch[:, i], x[:, i])

    def test_partial_labels_do_not_backpropagate_missing_targets(self):
        out = {
            "genre_logits": torch.zeros(2, 2, requires_grad=True),
            "mood_logits": torch.zeros(2, 2, requires_grad=True),
            "energy_score": torch.ones(2, requires_grad=True),
        }
        loss = batch_loss(out, torch.tensor([0, -1]), torch.tensor([-1, 1]),
                          torch.tensor([float("nan"), 4.0]), torch.ones(2))
        self.assertTrue(torch.isfinite(loss))
        loss.backward()
        self.assertEqual(out["genre_logits"].grad[1].abs().sum(), 0)
        self.assertEqual(out["mood_logits"].grad[0].abs().sum(), 0)
        self.assertEqual(out["energy_score"].grad[0], 0)
        self.assertNotEqual(out["energy_score"].grad[1], 0)

    def test_calibration_preserves_predictions(self):
        x = torch.randn(8, len(COLUMNS))
        model = FmaTagger(len(COLUMNS), 2, 2).eval()
        model.fit_scaler(x)
        y = torch.arange(8) % 2
        before = model(x)
        calibrate(model, (x, y, y, None))
        after = model(x)
        for key in ("genre_logits", "mood_logits"):
            self.assertTrue(torch.equal(before[key].argmax(1), after[key].argmax(1)))
        torch.testing.assert_close(before["energy_score"], after["energy_score"])

    def test_load_both_architectures_and_missing_file(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(app.state):
            path = Path(folder) / "tagger.pt"
            with patch.object(app, "MODEL_PATH", path):
                app.load_model_if_available()
                self.assertFalse(app.health()["modelLoaded"])
                checkpoint = {"genres": ["Jazz"], "moods": ["Ấm áp"],
                              "state_dict": MeloBizAudioTagger(1, 1).state_dict()}
                torch.save(checkpoint, path)
                app.load_model_if_available()
                self.assertIsInstance(app.state["model"], MeloBizAudioTagger)
                checkpoint.update(architecture=FmaTagger.architecture, columns=COLUMNS,
                                  state_dict=FmaTagger(len(COLUMNS), 1, 1).state_dict())
                torch.save(checkpoint, path)
                app.load_model_if_available()
                self.assertIsInstance(app.state["model"], FmaTagger)
                torch.save({**checkpoint, "columns": COLUMNS[::-1]}, path)
                with self.assertRaises(ValueError):
                    app.load_model_if_available()


if __name__ == "__main__":
    unittest.main()
