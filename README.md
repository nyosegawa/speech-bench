# speech-bench

Measures local speech recognition and speech synthesis models under one set of conditions, across the runtimes
they run in and the machines they run on, so that [speech.cpp](https://github.com/nyosegawa/speech.cpp) takes up
a model on numbers, and a port can be checked against the model it was ported from. It runs pinned releases
(llama.cpp, CrispASR, speech.cpp, NeMo-Speech.cpp, audio.cpp), and a pinned commit of NeMo-Speech.cpp it builds itself,
on macOS with Metal and on Windows with Vulkan, and on
Linux with an NVIDIA GPU, as a machine rented in the cloud is, for a model or a GPU the other two cannot hold. It also
makes voices for models that have none built in, from a description and lines in character.

## Requirements

- macOS on Apple Silicon, Windows x64 with a discrete GPU, or Linux x64 with an NVIDIA GPU and its driver
  (`nvidia-smi`); on Linux speech.cpp and llama.cpp run their Vulkan builds, which need the Vulkan loader
  (`libvulkan.so.1`) and `libEGL.so.1`, which NVIDIA's Vulkan driver loads and without which it does not start
  (Ubuntu's `libvulkan1` and `libegl1`), and, in a container, the driver's Vulkan, which `NVIDIA_DRIVER_CAPABILITIES`
  including `graphics` (or `all`) gives it, and the bench unpacks the runtimes' zip archives with `bsdtar`
  (`libarchive-tools`), since GNU tar reads no zip; CrispASR, NeMo-Speech.cpp, audio.cpp and mlx-audio do not run there
- Node.js 22.18 or later (TypeScript runs directly through type stripping)
- [uv](https://docs.astral.sh/uv/) 0.11 or later, only for the implementations the adapters run (the official ones of Irodori-TTS,
  Qwen3-TTS, Qwen3-ASR and the recognition models of `src/catalog/official-asr.ts`, and mlx-audio) and for
  NeMo-Speech.cpp's converter and its build, and Git, which fetches the
  converter and the source; on Windows and Linux the official implementations need an NVIDIA GPU, on which they run
  through CUDA, and on Linux an adapter runs only where its lock file includes Linux
- the Xcode Command Line Tools, only on a Mac to build NeMo-Speech.cpp's speech-LLM and the quantizer its converter
  builds (CMake and Ninja come pinned through uv)
- [GitHub CLI](https://cli.github.com/), logged in, only to measure a build of speech.cpp's CI

```sh
npm install
npm --prefix web install
npm run web:build
```

## Use

```sh
# The models, and the languages each one transcribes
node src/cli.ts models

# Three models on the first 100 utterances of the Japanese FLEURS test split
node src/cli.ts asr --locale ja-JP --models qwen3-asr-1.7b,parakeet-tdt_ctc-0.6b-ja,reazonspeech-nemo-v2 --count 100

# Speech synthesis: the Japanese sentences of prompts/speak-ja-JP.json, spoken and then transcribed
node src/cli.ts tts --locale ja-JP --models qwen3-tts-0.6b,qwen3-tts-1.7b

# Irodori-TTS v4.1 in speech.cpp, which speaks like a reference voice
node src/cli.ts tts --locale ja-JP --models irodori-tts-v4.1-small-mf,irodori-tts-v4.1-small-16steps --reference voice-bright-young-woman --seeds 1

# The same in Irodori-TTS's official PyTorch runtime, to check speech.cpp's port against it (through uv, on the GPU)
node src/cli.ts tts --locale ja-JP --models irodori-tts-v4.1-small-mf-official --reference voice-bright-young-woman --seeds 1

# Qwen3-TTS in its official PyTorch implementation, beside speech.cpp's port
node src/cli.ts tts --locale ja-JP --models qwen3-tts-0.6b-official,qwen3-tts-0.6b --seeds 1

# The same in mlx-audio's port, on a Mac through MLX
node src/cli.ts tts --locale ja-JP --models irodori-tts-v4.1-small-mf-mlx --reference voice-bright-young-woman --seeds 1

# Ten of those sentences from each of five seeds, to hear which seed gives a voice worth keeping
node src/cli.ts tts --locale ja-JP --models irodori-tts-v4-small-q8_0-16steps --seeds 1,2,3,4,5 \
  --only aizuchi-hai,aizuchi-naruhodo,reply-weather,reply-meeting,reply-sorry,number-date,mixed-github,question-which,long-plan,long-cause

# The test split of Common Voice 8.0 Japanese, which Japanese models report their rates on (4,483 clips)
node src/cli.ts asr --locale ja-JP --models qwen3-asr-1.7b --set common-voice --count 4483

# Qwen3-ASR in llama.cpp, in speech.cpp and in its official code, on the same clips
node src/cli.ts asr --locale ja-JP --models qwen3-asr-1.7b,qwen3-asr-1.7b-speech.cpp,qwen3-asr-1.7b-official --set common-voice --count 100

# The same in a local build of speech.cpp, a release candidate, in place of the pinned release
SPEECH_BENCH_SPEECH_CPP=~/src/speech.cpp/build node src/cli.ts asr --locale ja-JP --models qwen3-asr-1.7b-speech.cpp --set common-voice --count 100

# ReazonSpeech NeMo v2 with its beam search and with greedy decoding, which only speech.cpp's main branch offers
SPEECH_BENCH_SPEECH_CPP=~/src/speech.cpp/build node src/cli.ts asr --locale ja-JP \
  --models reazonspeech-nemo-v2-speech.cpp,reazonspeech-nemo-v2-greedy-speech.cpp --set common-voice --count 4483

# parakeet-tdt-0.6b-v3 in speech.cpp and in NVIDIA's NeMo-Speech.cpp, from F16 files of the same checkpoint
node src/cli.ts asr --locale fr-FR --models parakeet-tdt-0.6b-v3-speech.cpp,parakeet-tdt-0.6b-v3-nemo-speech.cpp --count 100

# Nemotron 3.5 Transcribe, a speech-LLM, in NeMo-Speech.cpp built at a pinned commit and in mlx-audio, on a Mac
node src/cli.ts asr --locale ja-JP --models nemotron-3.5-transcribe-30b-a4b-nemo-speech.cpp,nemotron-3.5-transcribe-30b-a4b-ea-mlx --count 100

# Measure on your own utterances, recorded under Record in the web app (see below)
node src/cli.ts asr --locale ja-JP --models qwen3-asr-1.7b --set recordings --speaker guest

# One table of every result so far
node src/cli.ts report

# The same ten sentences in each voice described in prompts/voices-ja-JP.json, all from seed 1
node src/cli.ts tts --locale ja-JP --models irodori-tts-v4-small-q8_0-16steps --seeds 1 \
  --designs young-woman-words,young-woman-caption,young-woman-detailed --only aizuchi-hai,reply-weather,long-plan

# The web app at http://127.0.0.1:5280/: every run, and the speech of chosen runs side by side
node src/cli.ts web
```

## Data

Downloads, recordings, logs and results live outside the repository, in `~/speech-bench-data`, or in the
folder `SPEECH_BENCH_DATA` names.

```text
~/speech-bench-data/
  models/      model files from Hugging Face, by repository and revision, cloned from Hugging Face's own cache when it holds them
  converted/   model files converted from checkpoints, by converter and commit
  converters/  the converters at their commits and their Python environments
  builders/    the CMake and Ninja that build a runtime from its source
  datasets/    FLEURS transcriptions and audio archives, and the copy of Common Voice 8.0
  fleurs/      the FLEURS recordings unpacked for measuring
  common-voice/ the Common Voice clips decoded to 16 kHz WAVE for measuring
  asr-ja-bench/ asr-ja-bench v1.1 as its rebuild.py rebuilds it, by revision, and its FLAC decoded to WAVE in wav/
  spellings/   the work directories of annotating accepted spellings
  huggingface/ the annotations of Common Voice as they are uploaded to Hugging Face
  runtimes/    llama.cpp, CrispASR, speech.cpp, NeMo-Speech.cpp and audio.cpp releases, speech.cpp's CI builds by run, and
               NeMo-Speech.cpp built at a commit
  recordings/  your recordings, <locale>/<speaker>/manifest.jsonl
  references/  reference voices made from synthesized takes, <name>.wav and <name>.json
  voice-files/ voice files made from the references for speech.cpp, by reference, codec and release or build
  adapters/    the Python environments of the adapters
  cold/        copies of model files for a cold load, while the run lasts
  logs/        server output
  runs/        a folder per run: run.jsonl, the speech of each sentence and analysis.json
  campaigns/   the runs of each experiment, <name>.json
```

`run.jsonl` holds what was measured, one JSON line for the run and one per utterance or sentence. It, the
campaigns, the manifests of the reference voices and of your recordings carry the version of their form, and the
bench reads an earlier version as the current one; a version it does not know is refused with the file named.
`analysis.json` holds what is read from the speech (its voice, pitch and speaker embedding). A synthesis run makes it
as it ends, so that a page does not read the speech again, and it is made again when the speaker model or the way
it is computed changes, or when it no longer matches the run's sentences.
`node src/cli.ts analyze` makes it for the runs made before, which a page would otherwise analyze while it loads
(640 takes took 225 s on an Apple M5). `--campaign name` on `asr` or `tts` adds the run to an experiment, which
`report` and `analyze` then take with `--campaign name` and the web app's runs page filters by.

### asr-ja-bench

asr-ja-bench publishes no audio or transcripts, since several of its corpora may not be redistributed (SpeechBSD is
CC BY-NC-SA and needs its terms accepted on Hugging Face; TEDxJP-10K is rebuilt from YouTube). Run its `rebuild.py` at
revision `e60cb55dedc9ffba954852dcc86f8c1210b95de0` with `--out ~/speech-bench-data/asr-ja-bench/e60cb55dedc9ffba954852dcc86f8c1210b95de0`,
or put a copy rebuilt elsewhere there. The bench checks every transcript against the hash the pinned repository lists,
and decodes the FLAC files once with libsndfile in `decoders/flac/`. Never commit or upload the audio or the
transcripts; the scores may be published.

### Your own recordings

The web app's Record page starts a speaker, named in lower-case letters, digits, - and _, or continues one. It
shows the prompts of `prompts/record-<locale>.json` one by one (short answers, requests with names and technical words, numbers, mixed English, fillers and
long utterances, the kinds of speech an assistant hears), records the microphone without echo cancellation, noise
suppression or automatic gain, and saves 16 kHz WAVE files with the text that was said. The controls, the
progress and an input level meter stay at the top while a long prompt is read; each saved recording shows its
waveform, its loudest sample and the level of the room around the voice, and says when it is too quiet or
clipped. A prompt's text can be edited before recording when it will be said differently, and free recordings can
be added. Space records and stops, the arrow keys move between prompts and P plays the saved recording.

Each speaker's recordings are kept apart under the speaker's name, and each speaker is measured
as a set of their own (`--set recordings --speaker guest`), so that a model that hears one voice well and
another badly shows it. The recordings are listed in `recordings/<locale>/<speaker>/manifest.jsonl`: a first
line with the version of its form, then one object per recording, with `audio` relative to the manifest.

```json
{"format": 1}
{"id": "short-hai", "audio": "short-hai.wav", "text": "はい"}
```

## How the audio is prepared

By default each utterance is trimmed to its voice: Silero VAD finds where the voice begins and ends, the
recording is kept from `--margin` seconds before the first stretch of voice to as long after the last (0.2 s,
as far as the recording reaches), and scaled to a peak of 0.9, so that every model hears the same stretch at
the same level. An utterance in which Silero finds no voice is not sent: the result records it as dropped,
and the report counts it in its own column and leaves it out of the error rate and the timings.
`--edges as-recorded` sends the recording as it is, with `--trailing-silence` seconds of silence after it,
which shows how a model takes long silences.

## What is measured

### Speech recognition

- **Error rate**: characters (CER) for Japanese, Korean and Chinese, words (WER) for the other languages,
  compared as written after folding only what never changes the word: NFKC, case, traditional kanji forms into
  the forms in use, spaces and the punctuation that is not read. Marks that are read stay (27% and 27 differ),
  and 一ドル against 1ドル or あー against ああ count as written (docs/adr/0015). The errors of the whole set are divided by the length of its references,
  rather than averaging the rates of single utterances. Errors are counted when a report is made, from the
  texts the result files keep, so that every result is scored by the same rules.
- **Error rate with accepted spellings**: for Japanese, the errors left when a transcription may write any part
  of the reference in the kana of its reading, hiragana or katakana, and a stretch as one of the other spellings
  the sentence is annotated with (三時 as 3時, 打ち合わせ as 打合せ). Another kanji with the same sound stays an
  error. The annotations are in `spellings/<source>-<locale>.jsonl`, one sentence per line, readings written
  `明日《あした》` and other spellings `［九《く》時《じ》／9時］` (docs/adr/0013). A run gets the rate once every
  utterance it heard is annotated; until then the report says how many are.
- **Time**: from sending the whole utterance to receiving its text, which is what a speaker waits for once
  an application's VAD has closed the utterance, reported at the 50th, 90th and 99th percentiles (p50, p90, p99),
  each a time that was measured (the nearest rank). The first utterance is transcribed once more, untimed, because it
  pays for the GPU's first use.
- **RTFx**: the duration of the audio heard over the time taken to transcribe it, summed over the set, as NeMo and
  Hugging Face's Open ASR Leaderboard report it; larger is faster.
- **Empty results**: utterances that came back without text.
- **asr-ja-bench** (`--set asr-ja-bench`, Japanese): the 18,318 utterances (23.38 h) of
  [third-intelligence/asr-ja-bench](https://huggingface.co/datasets/third-intelligence/asr-ja-bench) v1.1, five public
  test sets (JSUT, JVNV, TEDxJP-10K, FLEURS, SpeechBSD) with label defects corrected, on which Haas-ja-v1.0's card reports
  its rates. Each utterance is heard as rebuilt, with nothing trimmed or added, and each run is scored with jacer
  1.2.0 (metrics v1.2) as Haas-ASR's `examples/evaluate_asr_ja_bench.py` scores it: CER strict, flex and kana,
  micro-averaged within each subset, the whole weighted by each subset's hours; a transcript is only stripped of the
  whitespace around it (docs/adr/0037). The scores, with jacer's scoring environment, go into `jacer.json` beside the
  run's `run.jsonl` as the run ends, and `node src/cli.ts jacer` scores runs again. The report gives the three rates and
  the bench's own CER beside them.

Qwen3-ASR runs in llama.cpp's llama-server from ggml-org's files, the NeMo models in CrispASR, and all five in
speech.cpp from the files speech.cpp converts from their checkpoints, Qwen3-ASR in Q8_0 and the NeMo models in F16;
the ids of the speech.cpp entries end in `-speech.cpp`. speech.cpp's Qwen3-ASR writes the official implementation's
prompt, with its system turn, where llama.cpp's has none and other audio tokens, so that a run of each on one set
shows what that changes. Both are told the language the same way, as the start of the answer. The NeMo models in
speech.cpp only check the language they are sent, and parakeet-tdt-0.6b-v3 finds it itself there as in CrispASR.
speech.cpp's worker is reached through its worker protocol 3 or 4 (docs/adr/0008): an utterance goes as chunks of the
16-bit samples the servers are sent as a WAVE file, then a request for its text, and the wait runs from the first
chunk to the text. ReazonSpeech NeMo v2 decodes with its checkpoint's beam search, and
`reazonspeech-nemo-v2-greedy-speech.cpp` asks every request for greedy decoding, which speech.cpp v0.8.0 and later
offer (docs/adr/0020). An entry sets the request options it names on every request, and a worker whose model does not
take one of them, or not the value it is given, stops the run before it measures.

`qwen3-asr-0.6b-official` and `qwen3-asr-1.7b-official` run Qwen3-ASR in its official code, from the checkpoints
speech.cpp converts, in an adapter that speaks the same protocol (docs/adr/0012): transformers' model in BF16 with
qwen-asr's handling of the audio, its prompt and its parse of the output, as speech.cpp's port is checked against
(docs/adr/0024). They are told the language as the other Qwen3-ASR entries are.

Japanese models speech.cpp does not run, and two it runs, are measured in their official code, each with the code of its
model card and in the dtype the card loads it in on CUDA, under ids ending in `-official` (docs/adr/0036):
`adapters/transformers-asr/` runs Whisper large-v3, Kotoba-Whisper v2.2 (without its pipeline's diarization and
punctuation), Moonshine Tiny Japanese, Granite Speech 5.0 2B, Cohere Transcribe 03-2026 and Voxtral Mini 4B Realtime
2602 in transformers, and the same worker runs ReazonSpeech's six CTC models (wav2vec 2.0, HuBERT and Zipformer, with
the character and the BPE vocabularies) in transformers 4.57 through `adapters/transformers-4-asr/`, and Cohere
Transcribe 2.0 and 2.0 Nano, told the language in verbatim mode, at a commit of transformers' main branch, since no
release of transformers has their model yet, through `adapters/transformers-main-asr/`;
`adapters/nemo-asr/` runs ReazonSpeech NeMo v2 through ReazonSpeech's package, parakeet-tdt_ctc-0.6b-ja and DeNA's dialogue
fine-tune of it and KLab-ASR v1.0 in NeMo, and Nemotron 3.5 ASR Streaming and DeNA's Japanese fine-tune of it through NeMo's cache-aware
streaming script, at the chunk each card's command runs (1,120 and 560 ms);
`adapters/reazonspeech-k2/` runs reazonspeech-k2-v2 through ReazonSpeech's package on one thread of the CPU, as the
package runs it by default; `adapters/kanaria/` runs Kanaria v1.0 through its card's example, `recognize.py`, pinned
with the model, in ONNX Runtime on the CPU, with the FP32 encoder under `kanaria-v1.0-official` and the INT8 one the
card's command takes under `kanaria-v1.0-official-q8`; and `adapters/vibevoice-asr/` runs VibeVoice-ASR-Streaming 7B in VibeVoice, its noise
seeded before each utterance. Cohere Transcribe 03-2026 is gated on Hugging Face: accept its terms there, then fetch it
with `hf download CohereLabs/cohere-transcribe-03-2026`, and the bench takes it from Hugging Face's cache; Cohere
Transcribe 2.0 is not gated.

KLab-ASR v1.0 and Kanaria v1.0 also run in speech.cpp from its files, F16, Q8_0, Q6_K, Q5_K and Q4_K, under the ids
ending in `-speech.cpp-<type>`. Kanaria decodes greedily there, as its card's example does, and under the ids ending in
`-beam` with the beam search of Parakeet's Parapper, of the width its file holds, 4 (docs/adr/0020). speech.cpp reads
them from 0.17.0 on, so a run names a local build of it (`SPEECH_BENCH_SPEECH_CPP`, docs/adr/0019) until the bench
runs such a release by default.

Haas-ja-v1.5 runs in speech.cpp from its files of the same five types, under `haas-ja-v1.5-speech.cpp-<type>`, which
writes the verbatim transcript of the whole utterance, its default; under the ids ending in `-intended`, which ask for
its intended transcript, without fillers and restarts; and under those ending in `-stream-160ms`, which stream each
utterance in chunks of 160 ms with 640 ms of right context, Haas-ASR's default window. It needs a local build of
speech.cpp at 0a21657 or later until a release reads its files.

parakeet-tdt-0.6b-v3 and ReazonSpeech NeMo v2 also run in NVIDIA's NeMo-Speech.cpp, its `nemo-speech serve` asked
as CrispASR is, with the utterance whole, batching off and the model's own text (docs/adr/0021). NVIDIA publishes
parakeet-tdt-0.6b-v3 for it in Q8_0 alone and ReazonSpeech not at all, so the bench converts both checkpoints to F16,
the weight type of speech.cpp's files, with NeMo-Speech.cpp's converter at the commit of the release it runs: it
fetches the converter with Git, installs the packages `converters/nemo-speech.cpp/` locks through uv, and keeps the
file only when its size and sha256 are the ones pinned. NeMo-Speech.cpp decodes an RNN-T model greedily, so its
ReazonSpeech compares with `reazonspeech-nemo-v2-greedy-speech.cpp`.

Nemotron 3.5 Transcribe 30B-A4B, NVIDIA's speech-LLM, runs on a Mac in the two runtimes that run it besides NVIDIA's
own. NeMo-Speech.cpp runs it from commit 66d50d91, which no release has yet, so the bench builds that commit itself,
with the CMake and Ninja that `builders/nemo-speech.cpp/` locks and the Xcode Command Line Tools, and converts
NVIDIA's checkpoint with the converter of the same commit to a decoder with IQ4_NL experts and its F16 encoder file,
the type NeMo-Speech.cpp's guide gives Metal (docs/adr/0033). The converter writes the decoder in BF16, 66 GB, before
it quantizes it, so a conversion needs about 90 GB free beside the 67.5 GB checkpoint for a quarter of an hour on an
Apple M5; the bench takes the checkpoint from Hugging Face's cache when `hf download` put it there (docs/adr/0035),
and keeps the two files it makes, 22 GB. The server is asked through its chat completions, with one decode slot. At
that commit it answers a clip whose speaker branch hears no one with nothing, without decoding it, which a run counts
as an empty transcription: 17 of 99 Common Voice clips trimmed to the voice
(docs/measurements/nemotron-3.5-transcribe-on-an-apple-m5-2026-10-29.md). mlx-audio runs nativ-community's 4-bit MLX
conversion through `adapters/mlx-audio-asr/`, which was made from the early-access checkpoint of NVIDIA's NGC, whose
weights are not the release's, so its ids say `ea`. Both decode greedily without reasoning and are not told the
language; they are given the instruction the model card recommends for verbatim transcription, and under the ids
ending in `-runtime-instruction` the one both write when given none (docs/adr/0034). speech.cpp runs it from its own
files, F16, Q8_0 and IQ4_NL, which it gives the card's verbatim instruction, under the ids ending in `-speech.cpp-<type>`;
speech.cpp reads them from 0.9.1 on, so a run names v0.9.2 (`SPEECH_BENCH_SPEECH_CPP=v0.9.2`, or a plan's builds) until
the bench runs such a release by default (docs/measurements/nemotron-3.5-transcribe-in-speech-cpp-2026-10-29.md).

Recognition runs of one set, chosen on the web app's runs page, open the transcripts page: what every run heard of
each utterance, as it was scored, with what it heard for another unit, heard but was not said, and did not hear
marked against the reference, its errors beside it. It shows the utterances some run heard wrong, or those the runs
heard differently, in the set's order or the most errors first. Where the sentences are annotated, it lines each
transcription up with their readings and accepted spellings and marks what passed as one, with the stretch as
written in its title; a switch shows the alignment as written. The runs page and the transcripts page give the
error rate with accepted spellings beside the plain one.

The Spellings page shows the annotations of each source: every sentence with its readings above the parts they
read, the other spellings after each bracketed stretch, its note, and the agent, skill and day that made it.

### Annotating accepted spellings

The annotations behind the error rate with accepted spellings are made by Codex with the skill in
`skills/accepted-spellings/`, from the reference sentences alone (docs/adr/0014). It needs the Codex CLI, 0.160
or later for gpt-6.1-sol.

```sh
# Annotate the sentences of a source no annotation file holds yet, in work directories of up to 1,000
node src/cli.ts spellings annotate --source fleurs-ja-JP --sessions 4

# Merge a work directory whose session stopped, once its draft is whole
node src/cli.ts spellings merge ~/speech-bench-data/spellings/fleurs-ja-JP/<work directory>
```

The sources are `fleurs-<locale>`, the test split of FLEURS, `common-voice-8-<locale>`, the test split of Common
Voice 8.0, and `record-<locale>`, the prompts of the Record page. Each work directory, under `spellings/<source>/` of the data folder, holds the sentences, the agent's
draft and its log; a draft is merged into `spellings/<source>.jsonl` only when every sentence has a line that
reads, with the agent, its model, the commit of the skill and the day. The skill must be committed first.

The annotations of the test split of Common Voice 8.0 Japanese are published on Hugging Face as
[sakasegawa/common-voice-ja-accepted-spellings](https://huggingface.co/datasets/sakasegawa/common-voice-ja-accepted-spellings),
CC0 like Common Voice: a row for each clip with its sentence and annotation, and `score.py`, which counts in
Python as the bench does (docs/adr/0017). The card and the scorer are kept in
`huggingface/common-voice-ja-accepted-spellings/`; `spellings export` writes them with the rows into the data folder,
ready to upload:

```sh
node src/cli.ts spellings export
hf upload sakasegawa/common-voice-ja-accepted-spellings ~/speech-bench-data/huggingface/common-voice-ja-accepted-spellings . --repo-type dataset
```

### Speech synthesis

- **First audio**: from sending a sentence to receiving its first audio, at p50, p90 and p99. speech.cpp's Qwen3-TTS streams audio
  frame by frame while it generates, and its Irodori-TTS makes a sentence at once and streams it as the codec
  decodes it; audio.cpp's Irodori-TTS answers with the whole sentence, so its first audio arrives with the
  last.
- **RTFx**: the length of the speech over the time taken to synthesize it, summed over the set; larger is faster.
- **Inter-chunk latency**: for a runtime that streams, the time between two pieces of a sentence's audio, at p50, p90
  and p99 over the run.
- **Least audio in hand**: for a runtime that streams, the least audio a player held that started playing as the
  first piece arrived, at the moment each later piece arrived, over the run (docs/adr/0028). Below zero the playback
  would have stopped to wait. A runtime that answers with the whole sentence is written `whole`. Each sentence keeps
  when each of its pieces arrived and how much speech it held, so these are counted again from the record.
- **Heard error rate**: the speech is transcribed by Qwen3-ASR 1.7B, after the synthesis model has
  stopped, and compared with the sentence after NFKC and without punctuation, symbols and spaces, Japanese
  numbers read as Arabic digits and a long vowel mark as the vowel it lengthens (docs/adr/0002, 0006). A
  sentence counts at most all of its characters as errors, so that one take that runs on cannot decide the
  rate of a voice. It counts
  misreadings, dropped or repeated words, and speech that runs on past the sentence.
- **Heard error rate, second recognizer**: the same rate from ReazonSpeech NeMo v2, a FastConformer of another
  family than Qwen3-ASR, with its beam search in the release of speech.cpp the bench pins, whatever build the run
  measures, so that Qwen3-TTS is not judged only by a recognizer of its own family (docs/adr/0031). It transcribes
  Japanese alone; a run of another language has none.
- **Heard error rate by kind**: the same rate for each kind of sentence the prompts name (aizuchi, replies,
  numbers and dates, mixed English, questions, long sentences), in a table of its own under each synthesis table.
- **Heard as said**: the sentences the recognizer heard as they were written, apart from how it spells them
  (in Japanese katakana or hiragana, small or full-size vowels, あー or ああ), but not shorter, longer or with a
  word more. A take that passes is one an application could keep, as when it makes short replies ahead of
  time and keeps the takes heard right.
- **Seconds per character**: the pace of the speech, which shows a model that rushes or runs on.
- The speech of every sentence is saved as a WAVE file in the run's folder, for listening.

A model without built-in voices (Irodori-TTS here) makes a voice up for every sentence from the seed it is
sampled with, which audio.cpp picks at random for each request. `--seeds` gives one run for each seed: audio.cpp
samples every sentence of a run from it, and speech.cpp and the adapters the first request, each later one from
the next seed. A seed does not keep the voice:
Irodori-TTS follows the sentence more than the seed. `--designs` describes the voice in words instead, with the
descriptions of the voices in `prompts/voices-<locale>.json` (Irodori-TTS's `instruction`), one run for each.

Runtimes run as a process, speech.cpp's worker among them, are reached through speech.cpp's worker protocol 3 or 4
(docs/adr/0008): JSON lines, a request per line, the speech streamed back in base64 16-bit chunks. A worker of
another protocol, or one that answers a request it was not sent or answers one twice, stops the run. Irodori-TTS
v4.1 and v4 Large in speech.cpp have no voice of their own and need `--reference`, and so does Fish Audio Drama 3
(`drama-3`, the Q4_K file, and its other types, under the Fish Audio Community License). v4 Large's files
(`irodori-tts-v4-large`, `-16steps` and `-f16-16steps`) need speech.cpp 0.8.7 or later and Drama 3's 0.8.8 or later,
which the pinned release is; a run that names 0.8.4 or 0.8.2 stops on them.
The reference goes to the worker as a voice file, which `speech voice` makes once on the CPU, with the texts of the
reference's takes for a model that clones a voice from its words as Drama 3 does, and `voice-files/` keeps by the
reference, the codec the model file names and the release of speech.cpp, so that a release that refuses the voice
files of the ones before it, as v0.7.0 does, makes its own from the reference.

A model's official implementation runs in an adapter of the bench's own that speaks the same protocol
(docs/adr/0012), on the GPU: through MPS on a Mac and through CUDA on Windows, where an adapter that finds no CUDA
device stops the run rather than run on the CPU. `adapters/irodori-tts/` runs Irodori-TTS v4.1's official PyTorch
runtime at FP32, from the revisions of the checkpoints speech.cpp's GGUFs were converted from, and v4 Large's at FP32
(`irodori-tts-v4-large-official`, a 13.2 GB checkpoint) or, on CUDA alone, at BF16
(`irodori-tts-v4-large-official-bf16`). v4 Large is under the Gemma Terms of Use. The adapter encodes the
reference voice's WAVE file once, as the runtime would, and gives every sentence the latent, as speech.cpp's
worker is given a voice file. `adapters/qwen3-tts/` runs Qwen3-TTS CustomVoice 0.6B and 1.7B in their official
implementation in BF16, with the checkpoint's sampling settings, as `qwen3-tts-0.6b-official` and
`qwen3-tts-1.7b-official`. `adapters/drama3/` runs Fish Audio Drama 3 in fish-speech as `drama-3-official`, on Linux
alone, with a GPU of SM89 or later and 80 GB (41.5 GB of weights): BF16 with the experts in FP8, the model card's
sampling, and the reference voice cloned from its WAVE file and the texts of its takes; it is under the Fish Audio
Community License. uv installs the packages the adapter's lock file pins, on Windows PyTorch's CUDA build,
into `adapters/` of the data folder on the first run, before the timing starts; uv keeps what it downloads in its
cache (`UV_CACHE_DIR`), about 2.9 GB for each CUDA build of PyTorch. Neither official implementation streams, so the
first audio arrives with the last.

`adapters/sglang-omni/` serves Drama 3 with SGLang Omni, the server of Fish Audio's cookbook, as `drama-3-sglang`, the
official checkpoint in BF16 with the experts in FP8, and `drama-3-int4-sglang`, fishaudio/drama-3-int4, an unofficial
GPTQ quantization whose experts and attention projections run in int4 as W4A16 (24.0 GB of files against 41.5 GB). It
runs on Linux x64 alone, with glibc 2.34 or later and an NVIDIA GPU whose driver runs CUDA 13 (580 or later), since
SGLang Omni's packages are built for CUDA 13, and its environment is about 5 GB of wheels to download. The adapter
starts `sgl-omni serve` on the checkpoint, encodes the reference voice with a short request before it reports ready,
and streams each sentence from `/v1/audio/speech` as the server sends it, with the reference's WAVE file, the texts of
its takes as its transcript, and the model card's sampling. SGLang Omni takes no seed for Drama 3, so these entries
run without `--seeds`. The server's engine fills 0.70 of the GPU's memory with the weights and a KV cache, whatever one
sentence needs, beside budgets of 0.10 for its vocoder and 6 GiB for its preprocessing, so the VRAM a run records is
mostly that share. Both checkpoints are under the Fish Audio Community License.

`adapters/mlx-audio/` runs mlx-audio's port of Irodori-TTS v4.1 on the Mac's GPU through MLX, from
mlx-community's FP16 conversions. `generate()` encodes the reference for every sentence, so the adapter keeps
the latent of the voice it loaded and hands it back; mlx-audio does not stream Irodori-TTS either. Called in one
process, without the worker protocol, mlx-audio's MF took 1.41 s at the median over the 20 sentences, against
the 1.44 s the bench measured (Apple M5, 2026-10-05).

On a Mac, audio.cpp's Irodori-TTS v4 Small runs its codec on the CPU. audio.cpp's Metal codec (v0.8.2 and v0.9.0) adds a distorted copy of the
voice, heard as a doubled voice with a low hum, which its CPU and Vulkan codecs do not; the CPU codec takes 4 to
7 times as long, which the Mac's times to the first audio include. The options a runtime was loaded with are
recorded with each result and shown in the report. A model with built-in voices
speaks with the voice native to the locale, or the one `--voice` names.

The web app lists every run, sortable and filtered by set, campaign and text. Synthesis runs of one set, once
chosen, open the listening page, which shows each run as a voice: its sentences play in a row, to hear whether it
stays the same voice, and each sentence plays in every voice in turn, to compare them. Voices can be starred while
listening. Blind hides the names and shuffles the voices, and says which is which at the end; otherwise the page
opens with a summary: a table of the voices, sortable and marked green or red, and a chart with a point for each
sentence of each voice, which plays it. For each voice it gives:

- **Same voice**: how alike the sentences sound, the mean cosine similarity of the speaker embeddings
  (3D-Speaker ERes2NetV2) of every pair of sentences with 1.5 s of voice or more. One real speaker's recordings
  are 0.84 alike and 0.33 like other men's, Qwen3-TTS's ono_anna 0.76, and Irodori-TTS without a description 0.47 to 0.57.
  Each sentence also shows how much it sounds like the rest, which singles out one spoken in another voice.
- **Pitch spread**: the standard deviation of the sentences' median pitch in semitones; ono_anna 1.5 to 1.8,
  Irodori-TTS without a description 3.6 to 6.6.
- What the recognizer heard, the sentences that broke down (more than 30% of their characters heard wrong),
  and the time to the first audio.

The web app's Neighbors page takes the synthesis runs chosen on the runs page, or a voice's gathered takes, groups
the takes meant to be one voice (one model with one voice or description, loaded the same way on the same GPU,
whatever the seed or sentence) and shows a map of how alike every pair is, ordered so that one voice shows as a block, each take's
nearest and farthest takes, and the largest set of takes at least a chosen similarity to one center, one take per
sentence, to be heard in a row. One voice rates a sentence it says twice about 0.07 more alike than two different
sentences (Qwen3-TTS's ono_anna, 0.82 against 0.74), so a set of one sentence said with many seeds would hold
together for the wrong reason.

`reference` makes a reference voice out of such takes: the largest set in which every pair is at least the
threshold alike (0.8 by default, which sounds like one voice by ear), one take per sentence, joined in order of
likeness to its center with 0.3 s of silence between, up to the length asked for (30 s by default, which
Irodori-TTS's README says captures most of the gain; at most 120 s). It goes to `references/<name>.wav` with a
manifest of its takes. `--candidates n` makes up to n references of the length instead, from all the takes rather
than the largest set, which can be too small for more than one: groups in which every pair holds and no sentence
is said twice, no take in two, the most alike first. `--takes sentence@seed,...` makes one from takes named by
hand. `tts --reference name` then has the model speak like it; the listening page shows how much each run sounds
like the reference it spoke like, or like the one chosen at the top of the page. `tts --duration-scale 0.5`
multiplies the length Irodori-TTS predicts for each sentence, which it otherwise leaves as predicted; the factor is
kept in the result file and tells runs apart on the listening page.

```sh
node src/cli.ts reference --name bright-young-woman-30s --seconds 30 ~/speech-bench-data/runs/tts-*-young-woman-words-*-speak-ja-JP-60/run.jsonl
node src/cli.ts tts --locale ja-JP --models irodori-tts-v4-small-q8_0-16steps --reference bright-young-woman-30s --seeds 1
```

### Load, memory, power and the machine

Every recognition and synthesis run also records what its runtime cost besides its speed, from starting the runtime
to stopping it, which the report and the web app's runs page show after the speed:

- **Load time**: from starting the runtime to its being ready.
- **Cold load time**: with `--cold-load`, the load time from copies of the model files that no file cache holds,
  made before the runtime starts and removed after it stops, without administrator rights: APFS clones (`cp -c`) on a
  Mac, `robocopy /J` on Windows (docs/adr/0029). The report writes such a load time `cold`. Linux has no such copy
  without root, and refuses `--cold-load`.
- **First request**: the first utterance or sentence after loading, run once more untimed, apart from the rest, since
  it pays for the GPU's first use (Vulkan and Metal prepare their shaders then).
- **Peak memory**: the resident memory of the process the bench starts and every process under it (uv and the Python
  it runs, for an adapter), looked at every 100 ms, the largest sum over those processes in one look
  (docs/adr/0026): RSS on macOS and Linux (from `/proc`), the working set on Windows. On a Mac it holds the weights
  ggml gives Metal from its own memory and a model file llama.cpp maps into memory.
- **VRAM**: on Windows the dedicated GPU memory Windows counts for each of those processes, read from its performance
  counters (no administrator rights needed); a machine on which no process holds dedicated GPU memory records none. A
  Mac's GPU shares its memory with the CPU, and its figure is **GPU memory (Metal)**: the memory macOS tags as
  graphics, which Metal's driver allocated for the runtime and the GPU or the CPU has written. A buffer allocated but
  never written takes no memory and is not counted. On Linux VRAM is the memory `nvidia-smi` lists for each of those
  processes among the GPUs' compute processes, a Vulkan runtime's included (docs/adr/0032).
- **Memory (RSS + Metal)**: on a Mac, the peak of the two summed in one look, which is what the runtime held of the
  memory the CPU and the GPU share, and the figure to compare runtimes by. Neither part alone compares them: ggml's
  runtimes give Metal buffers of their own memory, which count in RSS, while PyTorch (MPS) and MLX have Metal allocate
  theirs, which count as GPU memory (Metal). For a run made before it was recorded the report and the runs page give
  the sum of the two peaks, written `≤`, since the two may have peaked at different times. Windows and Linux have no
  such figure: the resident memory and VRAM are different memories.
- **GPU power**: on Windows and Linux with an NVIDIA GPU, its power every 100 ms from `nvidia-smi` (in `System32` on
  Windows, installed with the driver, and on the `PATH` on Linux), the peak and the mean. It is the whole GPU's,
  whatever else runs on it.

Each run also records the machine it ran on (docs/adr/0027): the system and its version (with its build on a Mac),
the CPU, the memory, each GPU with its driver's version on Windows and Linux, a Mac's power source and Low Power Mode,
and how busy the machine was over the second before the runtime started and the second after it stopped (the share of
the CPUs' time spent working, and on a Mac and Linux the load average), so that a figure that does not agree with the
others can be
traced to the machine. A run cut short, and every run made before these were recorded, records none of them, which
the report writes as `not measured`.

### Making a voice

A voice for a model without built-in voices is made from its recipe in `prompts/voices-<locale>.json`: an id, a
description in words, lines it would say in character, and, once chosen, the reference it speaks like with that
reference's sha256. `voice` takes a recipe through four steps, and every run it makes joins the campaign
`voice-<id>`:

```sh
node src/cli.ts voice gather soft-young-woman --locale ja-JP        # its lines with seeds 1 to 5, described in words
node src/cli.ts voice candidates soft-young-woman --locale ja-JP    # three references of 10 s from takes 0.8 alike
node src/cli.ts voice try soft-young-woman --locale ja-JP           # the measured sentences like each, in speech.cpp
node src/cli.ts web                                                 # Voices: hear and compare them, and choose one
```

`gather` has Irodori-TTS v4 Small in audio.cpp, the model that takes a description, say the lines; `candidates`
makes the references from those takes as `--candidates` does below, and never writes over candidates already
made, since runs name them; `try` has Irodori-TTS v4.1 Small MF in speech.cpp speak the sentences of
`prompts/speak-<locale>.json` like each candidate with seeds 1 and 2; `choose` copies the candidate to
`voice-<id>`, which it never replaces with other audio, and writes the choice into the recipe. `voice list`
shows the recipes and their choices, and `voice choose <id> <candidate>` chooses without the web app.

The web app's Voices page lists the recipes and how far each voice has been made, and sets the chosen voices side
by side on the sentences the most of them were tried with: their figures, the other voice each sounds most like,
and how alike every two of them are, so that two voices that would sound like one person stand out. A voice's page
shows the steps with their commands and a button that runs each with the command's defaults (one at a time, since
each holds the GPU; the Jobs page keeps their output and the header shows the one running), and the candidates as the model spoke like them, on the sentences and length
factor chosen at the top: each candidate summed up over every sentence of every seed (how alike its takes are, how
much they sound like its reference, what the recognizer heard and how many takes broke down), the one with the
smallest share of broken takes and then the most alike takes marked, the references and every take to play, and
a button that chooses one.


## Measurement plans

A measurement of several runtimes, builds and models is written as a plan, a JSON file, which `plan` runs whole
(docs/adr/0030):

```sh
node src/cli.ts plan speech-cpp-0-8-5-mac.json --dry-run   # the runs in the order they will be made, and those made
node src/cli.ts plan speech-cpp-0-8-5-mac.json             # make the runs not made yet, then report the campaign
```

```json
{
  "format": 1,
  "campaign": "speech-cpp-0-8-5-mac",
  "rounds": 3,
  "entries": [
    { "task": "asr", "models": ["qwen3-asr-0.6b-speech.cpp", "qwen3-asr-0.6b", "qwen3-asr-0.6b-official"],
      "builds": ["v0.8.4", "ci:18276543210"], "locale": "ja-JP", "set": "common-voice", "count": 500 },
    { "task": "asr", "models": ["parakeet-tdt-0.6b-v3-speech.cpp"], "builds": ["v0.8.4", "ci:18276543210"],
      "devices": [null, "CPU"], "coldLoad": true, "locale": "en-US", "set": "fleurs", "count": 100 },
    { "task": "tts", "models": ["irodori-tts-v4.1-small-mf", "irodori-tts-v4.1-small-mf-official"],
      "builds": ["v0.8.4", "ci:18276543210"], "locale": "ja-JP", "seeds": [1, 2, 3],
      "reference": "voice-bright-young-woman", "only": ["reply-weather", "number-date"] }
  ]
}
```

Each entry runs every model it names in every build, device and seed it lists. `builds` names builds of speech.cpp
as `SPEECH_BENCH_SPEECH_CPP` does (a pinned release's tag, a local build directory or `ci:<run id>`; `null` for the
release the bench pins) and applies to the speech.cpp entries alone: a model of another runtime runs once, in its
pinned release. `devices` names ggml devices, such as `CPU`, for speech.cpp, llama.cpp and NeMo-Speech.cpp (`null`
for the GPU), and a run records a device it was given among its options. `coldLoad` measures every run's load time
cold, and `modelFile` (`{"file": ..., "sha256": ...}`) runs an entry's one model from a file on the machine, as
`--model-file` does. A recognition entry trims each utterance to its voice, as `asr` does by default.

Each round runs every combination once, in an order shuffled for that round, so that builds and runtimes alternate
and none always runs first or after the same one. Every run records its combination and round and joins the plan's
campaign; `plan` checks every combination before it starts, stops at a run that fails, and run again it makes only
what the campaign's runs have not made yet, in the same order.

## Pinned inputs

Every download is pinned by URL and sha256; a Hugging Face file by repository, revision, size and sha256.

| Input | Version |
|---|---|
| llama.cpp | b11246, its Vulkan build on Windows and Linux |
| CrispASR | v0.8.38 (its macOS build needs macOS 26) |
| Qwen3-ASR 1.7B and 0.6B in llama.cpp | ggml-org Q8_0, each with its audio projector |
| parakeet-tdt-0.6b-v3, parakeet-tdt_ctc-0.6b-ja, ReazonSpeech NeMo v2 in CrispASR | cstr Q8_0 |
| FLEURS | google/fleurs at revision 70bb2e84: ja-JP, en-US, fr-FR, de-DE, hi-IN, id-ID, it-IT, ko-KR, pt-BR and es-419 (it has no Spanish of Spain) |
| speech.cpp | v0.13.0, its one executable `speech`, whose worker runs the synthesis and recognition models and whose `speech voice` makes voice files; v0.11.4, v0.11.3, v0.9.2, v0.8.8, v0.8.4 and v0.8.2 too, which a plan or `SPEECH_BENCH_SPEECH_CPP=v0.11.3` names; on Linux their Vulkan builds |
| Qwen3-ASR 1.7B and 0.6B in speech.cpp | sakasegawa/Qwen3-ASR-1.7B-GGUF and sakasegawa/Qwen3-ASR-0.6B-GGUF, one Q8_0 file each with the audio encoder inside, the layout speech.cpp v0.7.0 reads |
| parakeet-tdt-0.6b-v3, parakeet-tdt_ctc-0.6b-ja, ReazonSpeech NeMo v2 in speech.cpp | sakasegawa/parakeet-tdt-0.6b-v3-GGUF, sakasegawa/parakeet-tdt_ctc-0.6b-ja-GGUF and sakasegawa/reazonspeech-nemo-v2-GGUF, one F16 file each, the layout speech.cpp v0.7.0 reads |
| Qwen3-TTS 0.6B and 1.7B CustomVoice | sakasegawa/Qwen3-TTS-12Hz-0.6B-CustomVoice-GGUF and sakasegawa/Qwen3-TTS-12Hz-1.7B-CustomVoice-GGUF, one Q8_0 file each with the F16 codec inside, the layout speech.cpp v0.7.0 reads |
| Irodori-TTS v4.1 Small, MF and RF | sakasegawa/Irodori-TTS-v4.1-Small-MF-GGUF and sakasegawa/Irodori-TTS-v4.1-Small-GGUF, one F16 file each with the F32 codec inside, the layout speech.cpp v0.7.0 reads |
| Irodori-TTS v4.1 Small, official | Aratako/Irodori-TTS-v4.1-Small-MF and Aratako/Irodori-TTS-v4.1-Small with Aratako/Semantic-DACVAE-Japanese-32dim, in Irodori-TTS at 89f9d8fb with the packages of `adapters/irodori-tts/uv.lock` |
| Qwen3-TTS 0.6B and 1.7B CustomVoice, official | Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice at 85e237c1 and Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice at 0c0e3051, in qwen-tts at 022e286b with the packages of `adapters/qwen3-tts/uv.lock` |
| Qwen3-ASR 0.6B and 1.7B, official | Qwen/Qwen3-ASR-0.6B at 5eb14417 and Qwen/Qwen3-ASR-1.7B at 7278e1e7, in transformers 5.18.0 with qwen-asr 0.0.6 and the packages of `adapters/qwen3-asr/uv.lock` |
| Whisper, Kotoba-Whisper, Moonshine, Granite Speech, Cohere Transcribe and Voxtral Realtime, official | openai/whisper-large-v3 at 06f233fe, kotoba-tech/kotoba-whisper-v2.2 at 9d33482a, moonshine-ai/moonshine-tiny-ja at 02ca41b3, ibm-granite/granite-speech-5.0-2b at c684620b, CohereLabs/cohere-transcribe-03-2026 at d552dadc and mistralai/Voxtral-Mini-4B-Realtime-2602 at 2769294d, in transformers 5.22.0 with the packages of `adapters/transformers-asr/uv.lock` |
| Cohere Transcribe 2.0 and 2.0 Nano, official | CohereLabs/cohere-transcribe-2.0 at 48365bd7 and CohereLabs/cohere-transcribe-2.0-nano at 5c711e69, in transformers at 1c5aa9c0 of its main branch with the packages of `adapters/transformers-main-asr/uv.lock` |
| ReazonSpeech's CTC models, official | reazon-research's japanese-wav2vec2-base-rs35kh, japanese-wav2vec2-large-rs35kh, japanese-hubert-base-k2-rs35kh, japanese-zipformer-base-k2-rs35kh and the last two's `-bpe` models, at the revisions `src/catalog/official-asr.ts` pins, in transformers 4.57.6 with the packages of `adapters/transformers-4-asr/uv.lock` |
| ReazonSpeech NeMo v2 and parakeet-tdt_ctc-0.6b-ja, official | reazon-research/reazonspeech-nemo-v2 at 33693408 through reazonspeech-nemo-asr at 2d4d4762, and nvidia/parakeet-tdt_ctc-0.6b-ja at 44edb27e, in NeMo 3.0.0 with the packages of `adapters/nemo-asr/uv.lock` |
| DeNA's dialogue fine-tunes and Nemotron 3.5 ASR Streaming, official | dena-ai/parakeet-tdt_ctc-0.6b-ja-dialogue at 839ce250, nvidia/nemotron-3.5-asr-streaming-0.6b at ea30d66d and dena-ai/nemotron-3.5-asr-streaming-0.6b-ja-dialogue at 066a0579, in the same NeMo |
| KLab-ASR v1.0, official | TUT-SLP-lab/KLab-ASR-v1.0 at 558b8782, in the same NeMo |
| Kanaria v1.0, official | Parakeet-Inc/kanaria at fcacf1ed (its tag v1.0), through its `examples/v1_0/python/recognize.py`, in ONNX Runtime 1.24.4 with kaldi-native-fbank 1.23.0, as the example's requirements pin them, and the packages of `adapters/kanaria/uv.lock` |
| KLab-ASR v1.0 and Kanaria v1.0 in speech.cpp | sakasegawa/KLab-ASR-v1.0-GGUF at 103eb276 and sakasegawa/kanaria-GGUF at 45114f2b, one file of each weight type, which speech.cpp 0.17.0 reads |
| Haas-ja-v1.5 in speech.cpp | sakasegawa/Haas-ja-v1.5-GGUF at 49b03ef0, one file of each weight type, which speech.cpp 0.20.0 reads |
| reazonspeech-k2-v2, official | reazon-research/reazonspeech-k2-v2 at 291488c8, in reazonspeech-k2-asr at 2d4d4762 with sherpa-onnx 2.0.1 and the packages of `adapters/reazonspeech-k2/uv.lock` |
| VibeVoice-ASR-Streaming 7B, official | microsoft/VibeVoice-ASR-Streaming-7B at 60d858b5, in VibeVoice at 16fb2cb1 with transformers 4.57.6 and the packages of `adapters/vibevoice-asr/uv.lock` |
| Fish Audio Drama 3, official | fishaudio/drama-3 at e0a9218a, in fish-speech at 54156693 with the packages of `adapters/drama3/uv.lock` |
| Fish Audio Drama 3 in SGLang Omni | fishaudio/drama-3 at e0a9218a and fishaudio/drama-3-int4 at a6f58869, in SGLang Omni at 549dd1b9 with the packages of `adapters/sglang-omni/uv.lock`, SGLang 0.5.21 and PyTorch 2.13.0 among them |
| PyTorch for the official implementations | PyPI's on a Mac and on Linux, where it is a CUDA build; on Windows the CUDA 12.8 build from PyTorch's index, pinned in each adapter's lock file |
| NeMo-Speech.cpp | v0.2.0, `nemo-speech serve` |
| parakeet-tdt-0.6b-v3 and ReazonSpeech NeMo v2 in NeMo-Speech.cpp | nvidia/parakeet-tdt-0.6b-v3 and reazon-research/reazonspeech-nemo-v2, the `.nemo` checkpoints speech.cpp's files were converted from, converted to F16 by NeMo-Speech.cpp's `convert_model.py` at v0.2.0 (6a3ca369) with the packages of `converters/nemo-speech.cpp/uv.lock`, and pinned by the size and sha256 of the result |
| NeMo-Speech.cpp with SALM | commit 66d50d91, built by the bench with its `llama.cpp` and `cpp-httplib` submodules, SentencePiece at the commit its script pins, and the CMake 4.1.2 and Ninja 1.13.0 of `builders/nemo-speech.cpp/uv.lock` |
| Nemotron 3.5 Transcribe 30B-A4B in NeMo-Speech.cpp | nvidia/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B at ef905575, converted to an IQ4_NL decoder and its F16 encoder file by NeMo-Speech.cpp's `convert_model.py` at 66d50d91 with the packages of `converters/nemo-speech.cpp/uv.lock`, and pinned by the size and sha256 of both |
| Nemotron 3.5 Transcribe 30B-A4B early access in mlx-audio | nativ-community/Nemotron-3.5-Transcribe-30B-A4B-EA-4bit at c47153ca, converted from NVIDIA's early-access checkpoint, in mlx-audio at 92decb75 with the packages of `adapters/mlx-audio-asr/uv.lock` |
| audio.cpp | v0.9.0 |
| Irodori-TTS v4 Small | audio-cpp/audio.cpp-gguf Q8_0 |
| sherpa-onnx | 1.13.8, the Node addon of its npm packages for macOS arm64, Windows x64 and Linux x64, for speaker embeddings and the VAD; on Windows its ONNX Runtime is renamed so that Windows ML's copy in System32 is not loaded in its place (docs/adr/0018) |
| Common Voice 8.0 | japanese-asr/ja_asr.common_voice_8_0 at revision bf8819e8: the test split of ja-JP, one Parquet file of MP3 clips and sentences, copied from Mozilla's release (CC0) |
| hyparquet | 1.31.2, its npm package, which reads the Parquet file |
| mpg123-decoder | 1.0.3 with the packages it imports, mpg123 in WebAssembly, which decodes the MP3 to the same samples on every machine |
| 3D-Speaker ERes2NetV2 | csukuangfj/speaker-embedding-models, the speaker embedding model |
| Silero VAD v4 | csukuangfj/vad, which finds the voice of an utterance |

### A build of speech.cpp before its release

`SPEECH_BENCH_SPEECH_CPP` names a build of speech.cpp whose `speech` every run then starts in place of the pinned
release's, to measure a release candidate before it is released: a local build, or a build of speech.cpp's CI.
The build must speak worker protocol 3 or 4, as speech.cpp v0.8.0 and later do.

A local build is named by its CMake build directory (`cmake -B build`, then `cmake --build build --config Release`)
(docs/adr/0019). The bench refuses a directory that is not a Release build of speech.cpp, and a source with changes
that are not committed. A result records the release number the build reports and the commit it was built from, and
the report writes its runtime as `speech.cpp 0.8.8, local build eacd7865c0d4`, so that it is not taken for the
release's. Build it just before measuring: the bench cannot tell an executable built before the last `git pull`.

A build of speech.cpp's CI is named as `ci:<run id>`, a run of its workflow `build` (docs/adr/0022), which packs on
every run the archive a release publishes. This is how a candidate is measured on a machine with no build environment,
such as Windows: only [GitHub CLI](https://cli.github.com/), logged in with `gh auth login`, is needed, since GitHub
serves artifacts only to a signed-in user. On Windows, in PowerShell:

```powershell
# The runs of the workflow, newest first; take one of a push, or start one on a branch
gh run list -R nyosegawa/speech.cpp --workflow build
gh workflow run build -R nyosegawa/speech.cpp --ref <branch>

$env:SPEECH_BENCH_SPEECH_CPP = 'ci:37818860464'
node src/cli.ts asr --locale ja-JP --models qwen3-asr-1.7b-speech.cpp --set common-voice --count 100

# Back to the pinned release
Remove-Item Env:SPEECH_BENCH_SPEECH_CPP
```

The bench asks GitHub for the run each time, and takes it only when it ran for a push or was started by hand, and its
job that packs the system's archive (`windows-vulkan`, or `macos-metal` on a Mac) passed. A run of a pull request
builds the merge of the branch into its base rather than the branch's head, so it is refused. The first use downloads
the artifact, checks its sha256 against the one GitHub gives, unpacks `speech-<version>-windows-x64-vulkan.zip` from it
into `runtimes/speech.cpp-ci-<run id>` and checks that `speech --version` reports that version. A result records the
version, the run's commit and the run, and the report writes its runtime as
`speech.cpp 0.8.8, CI build eacd7865c0d4 (run 37818860464)`.

### A model file before it is published

`--model-file` runs a model file on this machine in place of the one pinned file of the model `--models` names, so
that a file speech.cpp makes for its next release, such as a weight type it quantizes or a file of a new layout, is
measured before it is on Hugging Face and compared with the published one (docs/adr/0023). `--model-sha256` names the
file by its sha256, which the bench checks before every run that uses it. The rest of the model stays as it is: its
runtime, its request options or steps and its languages. A result records the file's name, size and sha256 as a local file,
and the run is kept under an id and label of its own that carry the start of the sha256, such as
`local Qwen3-ASR-1.7B-Q6_K.gguf (sha256 3c5d2a8e41f0) as qwen3-asr-1.7b-speech.cpp`, so that it is never taken for a
run of the published file, nor for one of a file made again under the same name.

```sh
# The Q6_K file of Qwen3-ASR 1.7B that speech.cpp made, in a local build of speech.cpp, beside the published Q8_0
file=~/src/github.com/nyosegawa/speech.cpp/models/quantized/Qwen3-ASR-1.7B-Q6_K.gguf
SPEECH_BENCH_SPEECH_CPP=~/src/github.com/nyosegawa/speech.cpp/build node src/cli.ts asr --locale ja-JP \
  --models qwen3-asr-1.7b-speech.cpp --model-file "$file" --model-sha256 "$(shasum -a 256 "$file" | cut -d ' ' -f 1)" \
  --set common-voice --count 4483

# Irodori-TTS v4.1 Small MF in layout 2
file=~/src/github.com/nyosegawa/speech.cpp/models/layout-2/Irodori-TTS-866M-MF-v4.1-F16.gguf
SPEECH_BENCH_SPEECH_CPP=~/src/github.com/nyosegawa/speech.cpp/build node src/cli.ts tts --locale ja-JP \
  --models irodori-tts-v4.1-small-mf --model-file "$file" --model-sha256 "$(shasum -a 256 "$file" | cut -d ' ' -f 1)" \
  --reference voice-bright-young-woman --seeds 1
```

On Windows, `(Get-FileHash <file>).Hash` gives the sha256.

## Development

```sh
npm test
npm run typecheck
npm run web:build
```

`npm run web:dev` serves the app from its source on port 5173, reloading on each change, and passes `/api` and
`/audio` to `node src/cli.ts web`, which must be running on port 5280.

AGENTS.md holds the rules for changing the code.

## License

MIT. The models and datasets have licenses of their own, which `node src/cli.ts models` lists.

## Turn taking

The standalone [MaAI VAP v3 adapter](adapters/maai-vap/measure.py) measures one prediction per 80 ms of aligned
16 kHz stereo audio, with one speaker on each channel. Check out MaAI at `4d7077e01471329ef508ce8398ce210817b23149`.
Use the local weights folder prepared by speech.cpp's `reference/maai-vap/pins.py ROOT MODEL --stream`. The adapter
checks each file against [its pins](adapters/maai-vap/files.json) before measuring. Run from `adapters/maai-vap`.

```sh
uv run --locked python measure.py "$MAAI" "$ROOT" vap_v3_small_mc_jp_kyoto "$MAAI/example/wav_sample/jpn_mix_16k.wav" \
  --seconds 266 --predictions "$ROOT/frames.jsonl"
uv run --locked python score.py "$MAAI/example/wav_sample/jpn_mix_16k.wav" "$ROOT/frames.jsonl"
```

The CPU runs small and medium in float32 and medium+ with the 8-bit Nemotron graph. Large needs `--device cuda`.
The first frame is timed separately. Percentiles cover subsequent frames. RTFx includes the first frame and excludes
loading. The scorer also reads the JSON lines from `speech vap` for the same recording. It measures how well the other
speaker's score before a pause predicts a change of speaker. The labels come from signal levels, so noise and speech
leaking across channels can change them. This diagnostic uses no manually annotated test set.
