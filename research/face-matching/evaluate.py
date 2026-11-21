#!/usr/bin/env python3
"""Offline, consented photo matching evaluation. Prints aggregate counts only."""

import argparse
from collections import Counter
import json
from pathlib import Path


def evaluate(probes, references, similarity, threshold):
    counts = Counter(true_match=0, false_match=0, true_rejection=0, missed_match=0)
    for subject, probe in probes:
        ranked = sorted(
            ((similarity(probe, ref), known_subject) for known_subject, ref in references),
            reverse=True,
        )
        score, matched_subject = ranked[0]
        if score >= threshold:
            outcome = "true_match" if matched_subject == subject else "false_match"
        else:
            enrolled = any(known_subject == subject for known_subject, _ in references)
            outcome = "missed_match" if enrolled else "true_rejection"
        counts[outcome] += 1
    return dict(counts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--detector", type=Path, required=True)
    parser.add_argument("--recognizer", type=Path, required=True)
    parser.add_argument("--threshold", type=float, required=True)
    args = parser.parse_args()
    if not -1 <= args.threshold <= 1:
        parser.error("Le seuil cosinus doit être compris entre -1 et 1.")
    manifest = json.loads(args.manifest.read_text())
    if not all(manifest.get(group) for group in ("probes", "references")):
        parser.error("Le manifeste doit contenir des sondes et des références.")
    if any(
        entry.get("consented") is not True or not entry.get("subject")
        for group in ("probes", "references") for entry in manifest[group]
    ):
        parser.error("Chaque entrée exige un identifiant pseudonyme et un consentement attesté.")

    import cv2

    detector = cv2.FaceDetectorYN.create(str(args.detector), "", (320, 320))
    recognizer = cv2.FaceRecognizerSF.create(str(args.recognizer), "")
    consumed = set()
    rejected = Counter()

    def describe(entries, group):
        features = []
        for entry in entries:
            path = (args.manifest.parent / entry["image"]).resolve()
            if path in consumed:
                parser.error("Chaque image doit être distincte.")
            consumed.add(path)
            image = cv2.imread(str(path))
            if image is None:
                rejected[group] += 1
                continue
            detector.setInputSize((image.shape[1], image.shape[0]))
            _, faces = detector.detect(image)
            if faces is None or len(faces) != 1:
                rejected[group] += 1
                continue
            aligned = recognizer.alignCrop(image, faces[0])
            features.append((entry["subject"], recognizer.feature(aligned)))
        return features

    references = describe(manifest["references"], "references")
    probes = describe(manifest["probes"], "probes")
    if not references or not probes:
        parser.error("Chaque groupe doit fournir au moins une image avec un seul visage.")
    counts = evaluate(probes, references, recognizer.match, args.threshold)
    print(json.dumps({"threshold": args.threshold, **counts, "unusable_images": dict(rejected)}))


if __name__ == "__main__":
    main()
