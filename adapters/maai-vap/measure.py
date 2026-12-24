"""Measure one 80 ms prediction at a time using the official MaAI v3 streaming modules.

Usage: uv run python measure.py SOURCE WEIGHTS MODEL STEREO.wav [--seconds 40] [--threads 8]
SOURCE is the pinned MaAI checkout. WEIGHTS contains the pinned repositories by owner and name.
"""

import argparse
from contextlib import redirect_stdout
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from types import ModuleType, SimpleNamespace

import numpy as np
import soundfile as sf
import torch


REVISION = "4d7077e01471329ef508ce8398ce210817b23149"
FILES = json.loads(Path(__file__).with_name("files.json").read_text())
MODELS = {Path(name).stem: name for name in FILES if "/vap_v3_" in name}
CPC = "60k_epoch4-d0f474de.pt"


def verify(root, name, device):
    if "_large_" in name and device != "cuda":
        raise ValueError("use --device cuda for the official large model")
    if "_mediump_" in name and device != "cpu":
        raise ValueError("use --device cpu for the 8-bit Nemotron graph")
    files = [MODELS[name]]
    if "_small_" in name:
        files.append(CPC)
    elif "_large_" in name:
        files.extend(k for k in FILES if k.startswith("mistralai/"))
    else:
        files.extend(k for k in FILES if "continuous-mimi-onnx" in k)
        if "_mediump_" in name:
            prefix = "nemotron-speech-" if name.endswith("_en") else "nemotron-3.5-"
            files.extend(k for k in FILES if "/" + prefix in k)
    for file in files:
        if file == CPC:
            size, sha = 7379446, "d0f474de968c7243c20f43dee1626681618f2f150d3e638e82b79e22563b17f1"
        else:
            _, size, sha = FILES[file]
        with (root / file).open("rb") as fp:
            if (root / file).stat().st_size != size or hashlib.file_digest(fp, "sha256").hexdigest() != sha:
                raise ValueError(f"replace {file} with the pinned weights")
    return root / MODELS[name]


def load_source(source):
    if subprocess.check_output(["git", "-C", source, "rev-parse", "HEAD"], text=True).strip() != REVISION:
        raise ValueError(f"check out MaAI at {REVISION}")
    # Importing maai itself starts the GUI and microphone imports, which the model does not need.
    package = ModuleType("maai")
    package.__path__ = [str(source / "src/maai")]
    sys.modules["maai"] = package
    from maai.models import vap_v3
    return vap_v3


def load(vap, root, model, device):
    obj = torch.load(model, weights_only=True, map_location="cpu")
    mimi = root / "maai-kyoto/continuous-mimi-onnx/continuous_mimi_alllayers_b2_fp32"
    nemo = "nemotron-speech-streaming-en-0.6b" if model.stem.endswith("_en") else "nemotron-3.5-asr-streaming-0.6b"
    conf = SimpleNamespace(mimi_onnx_fp32_path=str(mimi.with_suffix(".onnx")),
                           mimi_onnx_fp32_meta_path=str(mimi.with_suffix(".json")),
                           nemotron_onnx_dir=str(root / "maai-kyoto/nemotron-streaming-onnx" / nemo))
    if obj["format"] == "maai_v3_teacher":
        obj["config"]["base_model"] = str(root / obj["config"]["base_model"])
    return vap.load_v3(obj, device=device, conf=conf, cpc_model=str(root / CPC))


@torch.inference_mode()
def stream(vap, model, audio):
    cache = {}
    for i in range(0, audio.shape[-1] - 1279, 1280):
        chunk = audio[:, max(0, i - 320):i + 1280]
        if not i:
            chunk = torch.nn.functional.pad(chunk, (320, 0))
        begin = time.perf_counter()
        features = model.encode_audio(chunk[:1], chunk[1:])
        out, cache = model(*features, cache=cache)
        cache = vap.trim_cache(cache, model.window - 1)
        yield out, (time.perf_counter() - begin) * 1000


def main():
    parser = argparse.ArgumentParser()
    for name in ("source", "root"):
        parser.add_argument(name, type=Path)
    parser.add_argument("model", choices=MODELS)
    parser.add_argument("wav", type=Path)
    parser.add_argument("--predictions", type=Path)
    parser.add_argument("--seconds", type=float, default=40)
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--device", choices=["cpu", "cuda"], default="cpu")
    args = parser.parse_args()
    os.environ["HF_HUB_OFFLINE"] = "1"
    if not np.isfinite(args.seconds) or args.seconds < 0.16 or args.threads < 1:
        parser.error("give at least 0.16 seconds and a positive thread count")
    torch.set_num_threads(args.threads)
    data, rate = sf.read(args.wav, always_2d=True, dtype="float32", frames=int(16000 * args.seconds))
    if rate != 16000 or data.shape[1] != 2 or len(data) < 2560 or not np.isfinite(data).all():
        parser.error("give at least 160 ms of finite 16 kHz stereo audio")
    path = verify(args.root, args.model, args.device)
    vap = load_source(args.source)
    audio = torch.from_numpy(data.T.copy()).to(args.device)
    start = time.perf_counter()
    with redirect_stdout(sys.stderr):
        model = load(vap, args.root, path, args.device)
    load_time = time.perf_counter() - start
    rows, timings = zip(*stream(vap, model, audio))
    probs = np.array([r["vad"] for r in rows])
    if not np.isfinite(probs).all():
        raise ValueError("non-finite VAD probabilities")
    if args.predictions:
        with args.predictions.open("x", encoding="utf-8") as fp:
            for i, row in enumerate(rows, 1):
                print(json.dumps({"time_sec": i * 0.08, **row}, allow_nan=False), file=fp)
    print(json.dumps(dict(model=args.model, device=args.device, source=REVISION, threads=args.threads, frames=len(rows), load_s=load_time, first_ms=timings[0],
                          p50_p90_p99_ms=np.percentile(timings[1:], [50, 90, 99]).tolist(),
                          rtfx=len(rows) * 80 / sum(timings), mean_vad=probs.mean(0).tolist())))


if __name__ == "__main__":
    main()
