"""Decodes FLAC files to 16-bit WAVE files, each checked to hold every sample its FLAC header counts.

usage: uv run --no-sync --project decoders/flac python decoders/flac/decode.py <list>

<list> is a file of lines "<flac path>\\t<wave path>". A WAVE file is written beside its place and renamed into it, so
that a file that exists is whole. FLAC is lossless, so the samples are the ones the corpus recorded.
"""

import os
import sys

import soundfile


def main(argv):
    if len(argv) != 1:
        raise SystemExit(__doc__)
    with open(argv[0], encoding="utf-8") as f:
        pairs = [line.rstrip("\n").split("\t") for line in f if line.strip()]
    for source, target in pairs:
        info = soundfile.info(source)
        samples, rate = soundfile.read(source, dtype="int16")
        if len(samples) != info.frames or info.channels != 1:
            raise SystemExit(f"{source} decodes to {len(samples)} samples of {info.channels} channels where its header counts {info.frames} of one")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        soundfile.write(f"{target}.partial", samples, rate, subtype="PCM_16", format="WAV")
        os.replace(f"{target}.partial", target)


if __name__ == "__main__":
    main(sys.argv[1:])
