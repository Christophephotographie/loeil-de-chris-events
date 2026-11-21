#!/usr/bin/env python3
"""Evaluate photo matching offline and report aggregate counts."""

import argparse
from collections import Counter
import hashlib
import json
from math import isfinite
from pathlib import Path


def evaluate(probes, references, similarity, threshold):
    enrolled = {subject for subject, _ in references}
    counts = Counter(true_match=0, false_match=0, true_rejection=0,
                     missed_match=0, ambiguous_probes=0)
    for subject, probe in probes:
        scores = {}
        for known_subject, reference in references:
            score = similarity(probe, reference)
            if isfinite(score):
                scores[known_subject] = max(scores.get(known_subject, score), score)
        best = max(scores.values(), default=-float("inf"))
        winners = [name for name, score in scores.items() if score == best]
        if best >= threshold and len(winners) == 1:
            outcome = "true_match" if winners[0] == subject else "false_match"
        else:
            if best >= threshold and len(winners) > 1:
                counts["ambiguous_probes"] += 1
            outcome = "missed_match" if subject in enrolled else "true_rejection"
        counts[outcome] += 1
    return dict(counts)


def load_manifest(path):
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(manifest, dict):
        raise ValueError("Le manifeste doit être un objet JSON.")
    root = path.parent.resolve()
    paths = set()
    groups = {}
    # Check every consent before any image is opened.
    for group in ("references", "probes"):
        entries = manifest.get(group)
        if not isinstance(entries, list) or not entries:
            raise ValueError("Le manifeste doit contenir des sondes et des références.")
        group_entries = []
        for entry in entries:
            if (not isinstance(entry, dict) or entry.get("consented") is not True
                    or not isinstance(entry.get("subject"), str) or not entry["subject"].strip()
                    or not isinstance(entry.get("image"), str) or not entry["image"].strip()):
                raise ValueError("Chaque entrée exige une image, un pseudonyme et un consentement attesté.")
            relative = Path(entry["image"])
            image_path = (root / relative).resolve()
            if relative.is_absolute() or not image_path.is_relative_to(root):
                raise ValueError("Chaque image doit être située dans le dossier privé du manifeste.")
            if image_path in paths:
                raise ValueError("Chaque image doit être distincte.")
            paths.add(image_path)
            group_entries.append((entry["subject"], image_path))
        groups[group] = group_entries
    return groups


def describe(entries, detector, recognizer, decode, seen):
    features = []
    rejected = Counter(unreadable=0, no_face=0, multiple_faces=0)
    for subject, path in entries:
        try:
            contents = path.read_bytes()
        except OSError:
            rejected["unreadable"] += 1
            continue
        digest = hashlib.sha256(contents).digest()
        if digest in seen:
            raise ValueError("Le manifeste contient plusieurs copies d’une même image.")
        seen.add(digest)
        image = decode(contents)
        if image is None:
            rejected["unreadable"] += 1
            continue
        detector.setInputSize((image.shape[1], image.shape[0]))
        _, faces = detector.detect(image)
        if faces is None or len(faces) == 0:
            rejected["no_face"] += 1
            continue
        if len(faces) != 1:
            rejected["multiple_faces"] += 1
            continue
        aligned = recognizer.alignCrop(image, faces[0])
        features.append((subject, recognizer.feature(aligned)))
    return features, dict(rejected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--detector", type=Path, required=True)
    parser.add_argument("--recognizer", type=Path, required=True)
    parser.add_argument("--threshold", type=float, required=True)
    args = parser.parse_args()
    if not -1 <= args.threshold <= 1:
        parser.error("Le seuil cosinus doit être compris entre -1 et 1.")
    try:
        groups = load_manifest(args.manifest)
    except (OSError, ValueError, RuntimeError):
        parser.error("Manifeste invalide. Vérifiez les chemins, les doublons et les attestations de consentement.")

    import cv2
    import numpy as np

    detector = cv2.FaceDetectorYN.create(str(args.detector), "", (320, 320))
    recognizer = cv2.FaceRecognizerSF.create(str(args.recognizer), "")

    def decode(contents):
        return cv2.imdecode(np.frombuffer(contents, dtype=np.uint8), cv2.IMREAD_COLOR) if contents else None

    seen = set()
    try:
        references, reference_rejects = describe(groups["references"], detector, recognizer, decode, seen)
        probes, probe_rejects = describe(groups["probes"], detector, recognizer, decode, seen)
    except ValueError as error:
        parser.error(str(error))
    if not references or not probes:
        parser.error("Chaque groupe doit fournir au moins une image avec un seul visage.")
    counts = evaluate(probes, references, recognizer.match, args.threshold)
    print(json.dumps({"threshold": args.threshold, **counts,
                      "unusable_images": {"references": reference_rejects, "probes": probe_rejects}}))


if __name__ == "__main__":
    main()
