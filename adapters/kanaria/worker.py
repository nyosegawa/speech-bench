"""Kanaria v1.0 as its model card's example, examples/v1_0/python/recognize.py, runs it, behind speech.cpp's worker
protocol 3, so that the bench measures it the way it measures the other runtimes.

usage: worker.py --model FOLDER --encoder fp32|q8 --edges none|parapper

FOLDER holds Parakeet-Inc/kanaria as its repository publishes it at one revision: the example under
examples/v1_0/python/ and, under onnx/v1_0/, the encoder the example's --encoder names (encoder.onnx for fp32,
encoder.q8.onnx for q8, the card's default), decoder.onnx, joiner.onnx and tokens.txt. Each utterance goes through the
example's own recognize(): its Kaldi filterbank, the encoder on four threads and the decoder and joiner on one, all in
ONNX Runtime on the CPU, and its greedy decoding. recognize() makes its three sessions anew for every file it is
given; the worker makes them once while it loads, by giving recognize() one second of silence, and recognize() then
takes them from the worker instead, so that loading the models is not timed with every utterance.

A recognition request is its audio in `chunk` messages of base64 16-bit PCM numbered from 0, then `transcribe` with
`sample_rate` and, optionally, `language` as a BCP 47 tag, which the model only checks. The audio reaches recognize()
as a 16-bit WAVE file in memory at the request's rate, which the example reads and resamples to 16 kHz as it reads a
file. The example refuses an utterance outside 0.09 to 60 s, and the request then fails with its message.

With --edges parapper the example hears each utterance as Parakeet's Parapper (MIT) gives it to Kanaria in its offline
transcription, which Parakeet says the model needs and the example of v1.0 leaves out: 320 ms of zeros on either side
and the first and last 10 ms of the audio faded linearly in and out, in float32 (prepare_asr_input_audio() of
crates/parapper-stt-engine/src/transcription/preprocess.rs at Parapper-ASR's commit 88f91f47), at the request's rate,
in a WAVE file of float32 samples.
"""

import argparse
import base64
import importlib.metadata
import importlib.util
import io
import json
import os
import sys
import traceback
from pathlib import Path

# The protocol keeps the stdout the bench gave; descriptor 1 then writes to stderr, so whatever a package prints
# to stdout while it loads or runs lands in the log instead of between two messages.
PROTOCOL = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)
sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
sys.stdout = sys.stderr

import numpy as np  # noqa: E402
import soundfile  # noqa: E402

# The options of speech.cpp's vocabulary, of which this adapter takes those in TRANSCRIBE besides `type`, `id` and
# `sample_rate`.
VOCABULARY = {"language", "prompt", "timestamps", "decoding", "max_seconds"}
TRANSCRIBE = {"language"}
SAMPLE_RATE = 16000
LANGUAGES = ["ja"]
EXAMPLE = os.path.join("examples", "v1_0", "python", "recognize.py")
MODELS = os.path.join("onnx", "v1_0")


class RequestError(Exception):
    """A request refused as speech.cpp's worker refuses one: the library's code, the input at fault and why."""

    def __init__(self, code, option, message):
        super().__init__(message)
        self.error = {"code": code, "option": option, "message": message}


def send(message):
    print(json.dumps(message, ensure_ascii=False), file=PROTOCOL, flush=True)


def whole(value):
    """Whether a JSON value is an integer; Python reads `true` as one."""
    return isinstance(value, int) and not isinstance(value, bool)


def wave(samples, rate, subtype="PCM_16"):
    """The samples as a WAVE file in memory, which the example reads where it reads a file's path."""
    file = io.BytesIO()
    soundfile.write(file, samples, rate, format="WAV", subtype=subtype)
    file.seek(0)
    return file


EDGE_SILENCE_MS = 320
EDGE_FADE_MS = 10


def with_edges(samples, rate):
    """16-bit `samples` as float32 with Parapper's silence and fades around them."""
    audio = samples.astype(np.float32) / np.float32(32768)
    edge, fade = rate * EDGE_SILENCE_MS // 1000, min(rate * EDGE_FADE_MS // 1000, audio.size)
    audio[:fade] *= np.arange(fade, dtype=np.float32) / np.float32(fade)
    audio[audio.size - fade :] *= (np.float32(fade) - np.arange(fade, dtype=np.float32)) / np.float32(fade)
    return np.concatenate([np.zeros(edge, np.float32), audio, np.zeros(edge, np.float32)])


class Kanaria:
    """The example as a module, whose session() hands recognize() the sessions it made while loading."""

    def __init__(self, folder, encoder, edges):
        path = os.path.join(folder, EXAMPLE)
        if not os.path.isfile(path):
            raise RuntimeError(f"{folder} has no {EXAMPLE}")
        spec = importlib.util.spec_from_file_location("kanaria_recognize", path)
        self.example = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.example)
        self.models = Path(folder) / MODELS
        self.encoder = encoder
        self.edges = edges
        made = self.example.session
        sessions = {}

        def session(file, threads):
            key = (str(file), threads)
            if key not in sessions:
                sessions[key] = made(file, threads)
            return sessions[key]

        self.example.session = session
        self.recognize(np.zeros(SAMPLE_RATE, dtype=np.int16), SAMPLE_RATE)

    def recognize(self, samples, rate):
        heard = wave(with_edges(samples, rate), rate, "FLOAT") if self.edges else wave(samples, rate)
        return self.example.recognize(heard, self.models, self.encoder)


def model_info():
    return {
        "architecture": "kanaria",
        "task": "recognition",
        "sample_rate": SAMPLE_RATE,
        "languages": LANGUAGES,
        "options": [{"name": "language", "type": "string", "required": False, "steers": False}],
        "device": "cpu",
    }


def check_members(request, taken):
    """Refuses a member the request's type does not have, and an option of the vocabulary the adapter does not take."""
    for name, value in request.items():
        if name in ("type", "id") or name in taken or value is None:
            continue
        if name in VOCABULARY:
            raise RequestError("unsupported", name, f"the Kanaria adapter takes no {name}")
        raise RequestError("invalid_argument", name, f"{request['type']} has no member {name}")


def take_chunk(audio, request):
    """Adds a chunk's samples to the audio of its request, which must come in the order they are numbered."""
    check_members(request, {"seq", "pcm"})
    pieces = audio.setdefault(request["id"], [])
    if request.get("seq") != len(pieces):
        raise RequestError("invalid_argument", "seq", f"chunk {request.get('seq')} came where chunk {len(pieces)} was due")
    if not isinstance(request.get("pcm"), str):
        raise RequestError("invalid_argument", "pcm", "a chunk carries base64 16-bit PCM")
    pieces.append(np.frombuffer(base64.b64decode(request["pcm"]), dtype="<i2"))


def transcribe(model, pieces, request):
    check_members(request, TRANSCRIBE | {"sample_rate"})
    rate = request.get("sample_rate")
    if not (whole(rate) and rate > 0):
        raise RequestError("invalid_argument", "sample_rate", "a recognition needs the sample rate of its chunks")
    tag = request.get("language")
    if tag is not None and (not isinstance(tag, str) or tag.split("-")[0].lower() not in LANGUAGES):
        raise RequestError("out_of_range", "language", f"Kanaria does not recognize {tag}; it recognizes Japanese alone")
    if not pieces:
        raise RequestError("invalid_argument", "pcm", "a recognition needs audio")
    text = model.recognize(np.concatenate(pieces), rate)
    send({"type": "end", "id": request["id"], "text": text, "stop": "complete"})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--encoder", required=True, choices=["fp32", "q8"])
    parser.add_argument("--edges", required=True, choices=["none", "parapper"])
    args = parser.parse_args()

    try:
        version = importlib.metadata.version("onnxruntime")
        model = Kanaria(args.model, args.encoder, args.edges == "parapper")
    except Exception as error:
        traceback.print_exc()
        send({"type": "fatal", "error": {"code": "model_file", "option": None, "message": str(error)}})
        return 1
    send({"type": "ready", "protocol": 3, "version": version, "model": model_info()})

    # The audio of each request whose transcribe has not come, and the requests refused before it came, whose later
    # lines are passed over until then.
    audio, refused = {}, set()
    # The lines are read as bytes, which json.loads() decodes as UTF-8, the protocol's encoding.
    for line in sys.stdin.buffer:
        try:
            request = json.loads(line)
        except ValueError:
            request = None
        if not isinstance(request, dict) or not isinstance(request.get("id"), str) or not request["id"]:
            send({"type": "error", "error": {"code": "invalid_argument", "option": "id", "message": "a line must be a JSON object with a non-empty string id"}})
            continue
        kind, rid = request.get("type"), request["id"]
        if rid in refused:
            if kind == "transcribe":
                refused.discard(rid)
            continue
        if kind == "cancel":
            if set(request) != {"type", "id"}:
                send({"type": "error", "error": {"code": "invalid_argument", "option": "type", "message": "a cancel has an id and nothing more"}})
            continue
        try:
            if kind == "chunk":
                take_chunk(audio, request)
            elif kind == "transcribe":
                transcribe(model, audio.pop(rid, []), request)
            elif kind == "info":
                check_members(request, set())
                send({"type": "end", "id": rid, "model": model_info()})
            else:
                raise RequestError("unsupported", "type", f"the Kanaria adapter takes no {kind}")
        except Exception as error:
            if not isinstance(error, RequestError):
                traceback.print_exc()
            if kind == "chunk":
                audio.pop(rid, None)
                refused.add(rid)
            failure = error.error if isinstance(error, RequestError) else {"code": "internal", "option": None, "message": str(error)}
            send({"type": "error", "id": rid, "error": failure})
    return 0


if __name__ == "__main__":
    sys.exit(main())
