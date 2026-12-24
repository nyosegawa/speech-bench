"""Exercise the pause labels and scoring. Run with uv run python -m unittest test_score."""

import json
import unittest

import numpy as np

from score import SAMPLES, pauses, score


def recording(pattern):
    channels = {"a": [0.05, 0], "b": [0, 0.05], "-": [0, 0], "x": [0.05, 0.05]}
    return np.repeat([channels[c] for c in pattern], SAMPLES, axis=0)


def predictions(pattern, first):
    return [json.dumps(dict(time_sec=0.08 * (i + 1), p_now=[first.get(i, 0.5), 1 - first.get(i, 0.5)]))
            for i in range(len(pattern))]


class ScoreTest(unittest.TestCase):
    def test_prediction_precedes_silence_and_follows_the_previous_speaker(self):
        pattern = "aaa--bbb--bbb--aaa--aaa"
        # The first and third pauses change speaker. The predictions inside the pauses say the opposite.
        rows = predictions(pattern, {2: 0.1, 3: 0.9, 7: 0.1, 8: 0.9, 12: 0.9, 13: 0.1, 17: 0.9, 18: 0.1})
        result = score(recording(pattern), rows)
        self.assertEqual((result["shifts"], result["holds"]), (2, 2))
        self.assertEqual(result["shift_auc"], 1.0)
        self.assertEqual(score(recording(pattern)[:, ::-1], rows)["shift_auc"], 0.0)
        self.assertEqual(score(recording(pattern), predictions(pattern, {}))["shift_auc"], 0.5)

    def test_ambiguous_and_incomplete_pauses_are_excluded(self):
        for pattern in ("aa--bbb", "aaa--bb", "aaa--xxx", "xxx--bbb", "aaa--bxb", "aaa-bbb", "aaa---------bbb", "aaa--"):
            with self.subTest(pattern=pattern):
                self.assertEqual(list(pauses(recording(pattern))), [])
        self.assertEqual(list(pauses(recording("aaa--------bbb"))), [(2, 0, 1)])

    def test_missing_misaligned_and_nonfinite_frames_fail(self):
        pattern = "aaa--aaa--bbb"
        rows = predictions(pattern, {})
        for wrong in (rows[:-1], rows[::-1], predictions(pattern, {2: float("nan")})):
            with self.assertRaises(ValueError):
                score(recording(pattern), wrong)

    def test_auc_requires_both_classes(self):
        pattern = "aaa--bbb"
        with self.assertRaises(ValueError):
            score(recording(pattern), predictions(pattern, {}))


if __name__ == "__main__":
    unittest.main()
