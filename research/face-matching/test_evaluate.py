import json
import os
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest

from evaluate import describe, evaluate, load_manifest


class EvaluationTest(unittest.TestCase):
    def test_open_set_outcomes_threshold_and_ties(self):
        scores = {
            "match": {"a": .8, "b": .2}, "wrong": {"a": .9, "b": .1},
            "miss": {"a": .79, "b": .2}, "unknown": {"a": .3, "b": .1},
            "tie": {"a": .9, "b": .9}, "nan": {"a": float("nan"), "b": float("nan")},
        }
        probes = [("a", "match"), ("x", "wrong"), ("a", "miss"),
                  ("x", "unknown"), ("a", "tie"), ("x", "nan")]
        references = [("a", "a"), ("b", "b"), ("a", "a")]
        expected = dict(true_match=1, false_match=1, true_rejection=2,
                        missed_match=2, ambiguous_probes=1)
        for ordered in (references, list(reversed(references))):
            self.assertEqual(evaluate(probes, ordered, lambda p, r: scores[p][r], .8), expected)

    def test_manifest_requires_consent_unique_paths_and_private_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "manifest.json"
            reference = dict(subject="a", image="reference.jpg", consented=True)
            probe = dict(subject="a", image="probe.jpg", consented=True)
            path.write_text(json.dumps(dict(references=[reference], probes=[probe])))
            self.assertEqual(load_manifest(path)["probes"], [("a", root / "probe.jpg")])
            (root / "shortcut").symlink_to(root.parent, target_is_directory=True)
            for invalid in [dict(consented=1), dict(subject=[]), dict(image="../outside.jpg"),
                            dict(image="/outside.jpg"), dict(image="shortcut/outside.jpg"),
                            dict(image="reference.jpg"), dict(image=None)]:
                with self.subTest(invalid=invalid):
                    path.write_text(json.dumps(dict(references=[reference], probes=[probe | invalid])))
                    with self.assertRaises(ValueError):
                        load_manifest(path)

    def test_image_rejections_and_copied_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name, content in {"one": b"1", "none": b"0", "many": b"2",
                                  "corrupt": b"?", "copy": b"1"}.items():
                (root / name).write_bytes(content)
            detector = SimpleNamespace(setInputSize=lambda size: self.assertEqual(size, (4, 3)),
                                       detect=lambda image: (None, list(range(image.count))))
            recognizer = SimpleNamespace(alignCrop=lambda image, face: face, feature=lambda face: [face])
            def decode(data):
                return None if data == b"?" else SimpleNamespace(shape=(3, 4), count=int(data))
            seen = set()
            entries = [("a", root / name) for name in ("one", "none", "many", "corrupt", "missing")]
            features, rejects = describe(entries, detector, recognizer, decode, seen)
            self.assertEqual(features, [("a", [0])])
            self.assertEqual(rejects, dict(no_face=1, multiple_faces=1, unreadable=2))
            with self.assertRaises(ValueError):
                describe([("b", root / "copy")], detector, recognizer, decode, seen)

    @unittest.skipUnless(os.environ.get("V10_FACE_MODELS"), "Modèles locaux non configurés")
    def test_opencv_models_on_synthetic_pixels(self):
        import cv2
        import numpy as np

        models = Path(os.environ["V10_FACE_MODELS"])
        detector = cv2.FaceDetectorYN.create(str(models / "yunet.onnx"), "", (320, 320))
        recognizer = cv2.FaceRecognizerSF.create(str(models / "sface.onnx"), "")
        blank = np.zeros((320, 320, 3), dtype=np.uint8)
        self.assertIsNone(detector.detect(blank)[1])
        face = np.array([45, 45, 220, 220, 102, 128, 219, 127, 160, 171, 110, 217, 208, 217, 1],
                        dtype=np.float32)
        aligned = recognizer.alignCrop(blank, face)
        feature = recognizer.feature(aligned)
        self.assertEqual(feature.shape, (1, 128))
        self.assertTrue(np.isfinite(feature).all())
        self.assertAlmostEqual(recognizer.match(feature, feature), 1, places=5)


if __name__ == "__main__":
    unittest.main()
