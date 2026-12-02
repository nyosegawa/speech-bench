"""Scores runs of asr-ja-bench v1.1 with jacer, as Haas-ASR's examples/evaluate_asr_ja_bench.py scores the benchmark:
CER strict, flex and kana, micro-averaged within each subset, the whole weighted by each subset's hours of audio. A
transcript is stripped of the whitespace around it and changed in no other way.

usage: uv run --no-sync --project scorers/jacer python scorers/jacer/score.py <bench folder> <run.jsonl>...

The bench folder holds the benchmark as asr-ja-bench's rebuild.py writes it, <subset>.jsonl with each utterance's id,
text and duration. A run must hold every utterance of the benchmark, each with the id <subset>/<id> and the
benchmark's text as its reference; an utterance no model heard counts as an empty transcript. Prints one JSON object per
run as it is scored: its file, each subset's samples, hours and rates, the weighted rates, and jacer's scoring
environment, which pins the versions of its dictionaries and tables, on which the scores depend. A run it refuses, one
cut short among them, is named on stderr and the others are scored; the exit status is then 1.
"""

import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

# The results keep the stdout the caller gave; descriptor 1 then writes to stderr, so that what jacer's dependencies
# print while they load, pyopenjtalk-plus's note that ONNX Runtime is not installed among it, lands in the log.
RESULTS = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)
sys.stdout = sys.stderr

SUBSETS = ("jsut", "jvnv", "tedxjp10k", "fleurs", "speech-bsd")


def bench_rows(bench, subset):
    with open(Path(bench) / f"{subset}.jsonl", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


class Refused(Exception):
    """A run that cannot be scored, with the reason."""


def run_transcripts(path):
    """The transcript of each utterance of a run by its id, refusing a run of another set or with another reference."""
    transcripts, references = {}, {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            record = json.loads(line)
            if record.get("type") == "run" and not record["set"]["name"].startswith("asr-ja-bench-v1.1"):
                raise Refused(f"{path} is a run of {record['set']['name']}, not of asr-ja-bench v1.1")
            if record.get("type") != "utterance":
                continue
            transcripts[record["id"]] = record.get("text", "")
            references[record["id"]] = record["reference"]
    return transcripts, references


def score_subset(job):
    import jacer

    bench, subset, hypotheses = job
    rows = bench_rows(bench, subset)
    cer = jacer.cer([r["text"] for r in rows], hypotheses, jacer.METRICS)
    return subset, {"samples": len(rows), "hours": sum(r["duration"] for r in rows) / 3600, **cer}


def hypotheses(bench, run):
    """The jobs that score a run, one per subset, refusing a run that lacks an utterance or holds another reference."""
    transcripts, references = run_transcripts(run)
    jobs = []
    for subset in SUBSETS:
        rows = bench_rows(bench, subset)
        ids = [f"{subset}/{r['id']}" for r in rows]
        missing = [i for i in ids if i not in transcripts]
        if missing:
            raise Refused(f"{run} lacks {len(missing)} utterances of {subset}, {missing[0]} first; score a whole run")
        wrong = [i for i, r in zip(ids, rows) if references[i] != r["text"]]
        if wrong:
            raise Refused(f"{run}: the reference of {wrong[0]} is not the benchmark's text")
        jobs.append((bench, subset, [transcripts[i].strip() for i in ids]))
    return jobs


def main(argv):
    if len(argv) < 2:
        raise SystemExit(__doc__)
    bench, runs = argv[0], argv[1:]
    import jacer

    refused = 0
    for run in runs:
        try:
            jobs = hypotheses(bench, run)
        except Refused as reason:
            print(reason, file=sys.stderr)
            refused += 1
            continue
        with ProcessPoolExecutor(len(SUBSETS)) as pool:
            subsets = dict(pool.map(score_subset, jobs))
        hours = sum(s["hours"] for s in subsets.values())
        weighted = {m: sum(s[m] * s["hours"] for s in subsets.values()) / hours for m in jacer.METRICS}
        print(json.dumps({"run": str(run), "benchmark": "asr-ja-bench v1.1", "subsets": {s: subsets[s] for s in SUBSETS},
                          "weighted": weighted, "scoring": jacer.scoring_environment()}, ensure_ascii=False), file=RESULTS, flush=True)
    if refused:
        raise SystemExit(1)


if __name__ == "__main__":
    main(sys.argv[1:])
