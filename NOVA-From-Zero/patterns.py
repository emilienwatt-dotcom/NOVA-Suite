"""Supervised next-item lessons. Independent of the NOVA language model."""
from collections import defaultdict
import json
import math
import re
from pathlib import Path
from random import Random
from threading import Lock

from flask import Blueprint, jsonify, request


patterns_bp = Blueprint("patterns", __name__)
STATE_FILE = Path(__file__).resolve().parent / "data" / "pattern_weights_v1.json"
STATE_LOCK = Lock()
LESSONS = {
    "repeating": ("Repeating motifs", "Predict the next symbol in repeating two-, three-, or four-symbol motifs."),
    "counting": ("Counting sequences", "Continue arithmetic sequences with positive and negative steps."),
    "alternating": ("Alternating steps", "Continue number sequences that switch between two different steps."),
}

def examples(lesson, split):
    """Generate independent inputs; held-out symbols, start ranges or steps never occur in training."""
    test = split == "test"
    rng = Random(3719 if test else 827)
    target = 40 if test else 96
    rows, used = [], set()
    while len(rows) < target:
        if lesson == "repeating":
            alphabet = "HIJKLMN" if test else "ABCDEFG"
            period = rng.randint(2, 4)
            motif = rng.sample(alphabet, period)
            n = rng.randint(period * 2, period * 2 + 3)
            sequence = [motif[i % period] for i in range(n + 1)]
        else:
            starts = (120, 420) if test else (-80, 80)
            steps = [-13, -11, -9, 9, 11, 13] if test else [-6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6]
            a = rng.choice(steps)
            b = a if lesson == "counting" else rng.choice([d for d in steps if d != a])
            sequence = [rng.randint(*starts)]
            for i in range(rng.randint(5, 10)):
                sequence.append(sequence[-1] + (a if i % 2 == 0 else b))
        key = tuple(sequence[:-1])
        if key not in used:
            used.add(key)
            rows.append((key, sequence[-1]))
    return rows


FEATURES = ("last", "cycle", "count", "alternate", "reverse", "constant")


def choices(sequence):
    """Generic candidate rules; learned weights, not lesson IDs, rank their predictions."""
    candidates = defaultdict(lambda: [0.0] * len(FEATURES))
    def offer(value, feature, strength=1.0):
        scores = candidates[value]
        scores[feature] = max(scores[feature], strength)
    offer(sequence[-1], 0)
    offer(sequence[0], 5)
    for period in range(2, min(4, len(sequence) // 2) + 1):
        agreement = sum(sequence[i] == sequence[i - period] for i in range(period, len(sequence)))
        offer(sequence[-period], 1, agreement / (len(sequence) - period))
    if isinstance(sequence[-1], int):
        delta = [v - w for w, v in zip(sequence, sequence[1:])]
        for d in set(delta):
            offer(sequence[-1] + d, 2, delta.count(d) / len(delta))
        for d in set(delta[-2:]):
            same_phase = delta[-2::-2]
            offer(sequence[-1] + d, 3, same_phase.count(d) / len(same_phase))
        offer(sequence[-1] - delta[-1], 4)
    return candidates


def score(weights, features):
    return sum(w * f for w, f in zip(weights, features))


def update(weights, rows):
    """Fit a multiclass linear ranker using only labelled training rows."""
    weights = list(weights)
    rng = Random(221)
    encoded = [(choices(seq), expected) for seq, expected in rows]
    for _ in range(18):
        rng.shuffle(encoded)
        for candidates, expected in encoded:
            logits = [score(weights, f) for f in candidates.values()]
            largest = max(logits)
            masses = [math.exp(value - largest) for value in logits]
            norm = sum(masses)
            observed = candidates[expected]
            for j in range(len(weights)):
                average = sum(f[j] * m for f, m in zip(candidates.values(), masses)) / norm
                weights[j] += 0.18 * (observed[j] - average - 0.002 * weights[j])
    return [round(w, 7) for w in weights]


def evaluate(weights, rows):
    results = []
    for sequence, expected in rows:
        candidates = choices(sequence)
        predicted = max(candidates, key=lambda k: score(weights, candidates[k]))
        results.append({"input": " ".join(str(v) for v in sequence) + " → ?", "expected": expected,
                        "predicted": predicted, "correct": predicted == expected})
    correct = sum(r["correct"] for r in results)
    return {"correct": correct, "total": len(results), "accuracy": round(100 * correct / len(results), 1),
            "examples": results[:6]}


def read_state():
    try:
        state = json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"version": 1, "weights": {}, "reports": {}}
    if not isinstance(state, dict) or state.get("version") != 1:
        raise ValueError("Unsupported pattern checkpoint.")
    return state


def write_state(state):
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    temp = STATE_FILE.with_suffix(".tmp")
    temp.write_text(json.dumps(state, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    temp.replace(STATE_FILE)


@patterns_bp.errorhandler(OSError)
@patterns_bp.errorhandler(ValueError)
def pattern_storage_error(error):
    return jsonify(error="Could not read or save the pattern checkpoint."), 503


@patterns_bp.get("/api/patterns")
def list_patterns():
    with STATE_LOCK:
        reports = read_state()["reports"]
    return jsonify(lessons=[{"id": key, "title": title, "description": desc, "train_count": 96, "test_count": 40}
                            for key, (title, desc) in LESSONS.items()], reports=reports)


def requested_lesson():
    data = request.get_json(silent=True)
    lesson = data.get("lesson") if isinstance(data, dict) else None
    return lesson if isinstance(lesson, str) and lesson in LESSONS else None


@patterns_bp.post("/api/patterns/learn")
def learn_patterns():
    lesson = requested_lesson()
    if lesson is None:
        return jsonify(error="Choose a listed pattern lesson."), 400
    train, test = examples(lesson, "train"), examples(lesson, "test")
    with STATE_LOCK:
        state = read_state()
        prior = state["weights"].get(lesson, [0.0] * len(FEATURES))
        before = evaluate(prior, test)
        fitted = update(prior, train)
        after = evaluate(fitted, test)
        report = {"lesson": lesson, "before": before, "after": after,
                  "improvement_pp": round(after["accuracy"] - before["accuracy"], 1)}
        state["weights"][lesson] = fitted
        state["reports"][lesson] = report
        write_state(state)
    return jsonify(report)


@patterns_bp.post("/api/patterns/test")
def test_patterns():
    lesson = requested_lesson()
    if lesson is None:
        return jsonify(error="Choose a listed pattern lesson."), 400
    with STATE_LOCK:
        weights = read_state()["weights"].get(lesson, [0.0] * len(FEATURES))
    return jsonify(lesson=lesson, metrics=evaluate(weights, examples(lesson, "test")))



@patterns_bp.post("/api/patterns/predict")
def predict_pattern():
    lesson = requested_lesson()
    if lesson is None:
        return jsonify(error="Choose a listed pattern lesson."), 400
    data = request.get_json(silent=True)
    raw = data.get("sequence")
    if not isinstance(raw, str) or not raw.strip() or len(raw) > 256:
        return jsonify(error="Enter a sequence of up to 256 characters."), 400
    parts = raw.replace(",", " ").split()
    if not 4 <= len(parts) <= 24:
        return jsonify(error="Enter between 4 and 24 items."), 400
    if lesson == "repeating":
        if not all(len(part) == 1 and part.isascii() and part.isalpha() for part in parts):
            return jsonify(error="Enter single letters A–Z separated by spaces or commas."), 400
        sequence = tuple(part.upper() for part in parts)
    else:
        if not all(re.fullmatch(r'[+-]?[0-9]{1,7}', part) for part in parts):
            return jsonify(error="Enter whole numbers separated by spaces or commas."), 400
        sequence = tuple(int(part) for part in parts)
        if any(abs(value) > 100_000 for value in sequence):
            return jsonify(error="Use whole numbers between -100,000 and 100,000."), 400
    with STATE_LOCK:
        stored = read_state()["weights"]
        trained = lesson in stored
        weights = stored.get(lesson, [0.0] * len(FEATURES))
    candidates = choices(sequence)
    prediction = max(candidates, key=lambda k: score(weights, candidates[k]))
    return jsonify(prediction=prediction, trained=trained)
