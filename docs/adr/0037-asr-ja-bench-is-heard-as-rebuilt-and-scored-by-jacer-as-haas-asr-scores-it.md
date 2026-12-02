# asr-ja-bench is heard as rebuilt and scored by jacer as Haas-ASR scores it

asr-ja-bench v1.1 is a set beside FLEURS and Common Voice, `--set asr-ja-bench`, so that the Japanese recognizers the
bench runs can be compared with the rates Haas-ja-v1.0's card publishes for itself and five other models on the same
utterances. The comparison holds only when the bench measures as that card does, so the set departs from the bench's
other sets in three ways:

- **The audio is heard as rebuilt.** The bench trims the other sets to the voice and levels them by default
  (docs/adr/0001); Haas-ASR's `examples/evaluate_asr_ja_bench.py` gives each model the rebuilt audio as it is, so runs
  over this set default to `--edges as-recorded` with no silence added.
- **The rates are jacer's.** Haas-ASR scores with jacer 1.2.0 (metrics v1.2): CER strict, which the card headlines, flex
  and kana, micro-averaged within each subset, the whole weighted by each subset's hours, a transcript only stripped of
  the whitespace around it. jacer pins the dictionaries and tables its readings come from, and its scores move when they
  do, so it runs from a lock file of its own, `scorers/jacer/`, pinned by commit (b861959f), with nothing in that
  environment but what jacer installs, and each run's scores record `jacer.scoring_environment()`. Scoring the
  transcripts of japanese-hubert-base-k2-rs35kh that another scorer of the same version had scored gave its rates to the
  fourth decimal of a percent. The bench's own CER stays beside them; the accepted spellings, whose annotations cover
  FLEURS and Common Voice, do not.
- **The data is rebuilt, not downloaded.** The repository holds which samples it uses and the hashes of their
  transcripts, and its `rebuild.py` rebuilds the audio and text from the corpora, some of which may not be
  redistributed. The bench reads a rebuilt folder and checks every transcript against the pinned hashes. The FLAC files
  are decoded by libsndfile through soundfile in `decoders/flac/`: @wasm-audio-decoders/flac 0.2.12, the WebAssembly
  decoder that would match how the bench decodes Common Voice's MP3 (docs/adr/0016), drops the last frame of 15 of the
  18,318 files through codec-parser 2.5.0. FLAC is lossless, so any decoder that reads every frame gives the same
  samples.

The alternatives were turned down:

- Scoring the set with the bench's own CER and accepted spellings. Its folding differs from jacer's (jacer compares
  readings, so 子供 and 子ども agree in flex and kana), and the numbers would not be comparable with the card's.
- Trimming to the voice as the other sets are. The card's rates hear the whole rebuilt utterance.
- Jacer's environment holding the FLAC decoder too. A package beside jacer could move what it installs, and its scores
  with them.