"""Score the next speaker after short pauses in separated 16 kHz stereo speech.

Usage: uv run python score.py STEREO.wav PREDICTIONS.jsonl
Predictions cover every complete 80 ms frame, with time_sec at the frame end and p_now in channel order.

This is a diagnostic on energy-defined events. It has no manual labels and does not reproduce MaAI's
held-out evaluation. Noise, bleed, quiet speech and short interjections can change the event labels.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 16000
SAMPLES = 1280
ACTIVE_DBFS = -50
SPEECH_FRAMES = 3
MIN_PAUSE = 2
MAX_PAUSE = 8


def predictions(lines, frames):
    scores = []
    for i, line in enumerate(lines, 1):
        row = json.loads(line)
        if not np.isclose(row["time_sec"], i * SAMPLES / RATE, rtol=0, atol=1e-5):
            raise ValueError(f"frame {i}: time_sec must be the end of the next 80 ms frame")
        pair = np.asarray(row["p_now"], dtype=np.float64)
        if pair.shape != (2,) or not np.all((pair >= 0) & (pair <= 1)):
            raise ValueError(f"frame {i}: p_now must contain two finite probabilities")
        scores.append(pair)
    if len(scores) != frames:
        raise ValueError(f"expected {frames} complete frames, got {len(scores)} predictions")
    return np.asarray(scores)


def pauses(audio):
    """Yield the last frame before a pause, the previous channel, and the channel that resumes."""
    if audio.ndim != 2 or audio.shape[1] != 2 or not np.isfinite(audio).all():
        raise ValueError("use two finite channels with one speaker on each")
    n = len(audio) // SAMPLES
    frames = audio[:n * SAMPLES].reshape(n, SAMPLES, 2)
    power = np.square(frames, dtype=np.float64).mean(axis=1)
    # A fixed absolute threshold keeps the activity decision independent of the rest of the recording.
    state = (power >= 10 ** (ACTIVE_DBFS / 10)) @ np.array([1, 2])
    for first in np.flatnonzero((state[:-1] != 0) & (state[1:] == 0)) + 1:
        prior = state[first - 1]
        if first < SPEECH_FRAMES or prior == 3 or np.any(state[first - SPEECH_FRAMES:first] != prior):
            continue
        end = first + 1
        while end < n and state[end] == 0:
            end += 1
        if end + SPEECH_FRAMES > n or not MIN_PAUSE <= end - first <= MAX_PAUSE:
            continue
        after = state[end]
        if after != 3 and np.all(state[end:end + SPEECH_FRAMES] == after):
            yield int(first - 1), int(prior - 1), int(after - 1)


def score(audio, lines):
    p_now = predictions(lines, len(audio) // SAMPLES)
    shifts, holds = [], []
    for i, prior, after in pauses(audio):
        # At the pause boundary no sample of the pause or the resumed speech has reached the model.
        (holds if prior == after else shifts).append(p_now[i, 1 - prior])
    if not shifts or not holds:
        raise ValueError("ROC AUC requires a recording with both shifts and holds")
    ordered = np.sort(holds)
    wins = np.searchsorted(ordered, shifts, side="left") + np.searchsorted(ordered, shifts, side="right")
    return dict(frames=len(p_now), threshold_dbfs=ACTIVE_DBFS, speech_frames=SPEECH_FRAMES,
                min_pause_frames=MIN_PAUSE, max_pause_frames=MAX_PAUSE, shifts=len(shifts), holds=len(holds),
                shift_auc=float(wins.mean() / (2 * len(holds))))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wav", type=Path)
    parser.add_argument("predictions", type=Path)
    args = parser.parse_args()
    data, rate = sf.read(args.wav, always_2d=True)
    if rate != RATE:
        parser.error("give a stereo recording at 16 kHz")
    with args.predictions.open(encoding="utf-8") as lines:
        print(json.dumps(score(data, lines)))
