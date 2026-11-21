import json
import os
from pathlib import Path
import subprocess
import sys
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
        portrait = np.full((320, 320, 3), 160, dtype=np.uint8)
        cv2.ellipse(portrait, (160, 164), (83, 115), 0, 0, 360, (110, 160, 220), -1)
        cv2.ellipse(portrait, (160, 80), (75, 40), 0, 185, 355, (22, 38, 55), -1)
        for x in (124, 196):
            cv2.ellipse(portrait, (x, 143), (18, 9), 0, 0, 360, (223, 231, 233), -1)
            cv2.circle(portrait, (x, 143), 7, (64, 77, 60), -1)
            cv2.circle(portrait, (x, 143), 3, (14, 17, 19), -1)
            cv2.circle(portrait, (x-1, 141), 1, (247, 247, 247), -1)
            cv2.ellipse(portrait, (x, 133), (21, 7), 0, 180, 350, (20, 43, 75), 3)
        cv2.ellipse(portrait, (160, 182), (10, 21), 0, 0, 360, (102, 137, 195), -1)
        cv2.ellipse(portrait, (160, 218), (29, 9), 0, 0, 180, (68, 73, 145), -1)
        cv2.ellipse(portrait, (160, 214), (28, 7), 0, 8, 180, (218, 218, 225), -1)
        blurred = cv2.GaussianBlur(portrait, (7, 7), 0)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            images = {
                "reference.png": portrait, "probe.png": blurred,
                "blank.png": np.zeros_like(portrait),
                "multiple.png": np.concatenate((portrait, blurred), axis=1),
            }
            for name, pixels in images.items():
                self.assertTrue(cv2.imwrite(str(root / name), pixels))
            (root / "corrupt.png").write_bytes(b"invalid image")
            manifest = root / "manifest.json"
            def entry(filename):
                return dict(image=filename, subject="virtual-a", consented=True)
            manifest.write_text(json.dumps({
                "references": [entry("reference.png")],
                "probes": [entry(name) for name in ("probe.png", "blank.png", "multiple.png", "corrupt.png")],
            }))
            run = subprocess.run([sys.executable, "-B", str(Path(__file__).with_name("evaluate.py")),
                                  str(manifest), "--detector", str(models / "yunet.onnx"),
                                  "--recognizer", str(models / "sface.onnx"), "--threshold", "0.4"],
                                 check=True, capture_output=True, text=True, timeout=45)
            result = json.loads(run.stdout)
            self.assertEqual(result["true_match"], 1)
            self.assertEqual(result["false_match"], 0)
            self.assertEqual(result["unusable_images"]["probes"],
                             dict(no_face=1, multiple_faces=1, unreadable=1))
            self.assertNotIn("virtual-a", run.stdout)



if __name__ == "__main__":
    unittest.main()
