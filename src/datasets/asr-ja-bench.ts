import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { ensurePinned, type PinnedFile } from '../catalog/store.ts'
import { dataDir } from '../core/paths.ts'
import type { UtteranceSet } from './item.ts'

/**
 * libsndfile through soundfile in a Python environment of the bench's own, `decoders/flac/`, which decodes the FLAC
 * files: the WebAssembly build of libFLAC that @wasm-audio-decoders/flac 0.2.12 gives, through codec-parser 2.5.0,
 * drops the last frame of 15 of the benchmark's files, where libsndfile decodes every sample their headers count.
 */
const FLAC_DECODER = path.join(import.meta.dirname, '..', '..', 'decoders', 'flac')

/**
 * asr-ja-bench v1.1 (third-intelligence/asr-ja-bench): 18,318 Japanese utterances of five public test sets, JSUT, JVNV,
 * TEDxJP-10K, FLEURS and SpeechBSD, 23.38 hours, with known label defects corrected or the samples removed, on which
 * Haas-ja-v1.0's card reports its rates. The repository holds no audio or transcripts, since several corpora may not be
 * redistributed: its rebuild.py rebuilds them from the corpora into a folder, and the bench reads that folder, checking
 * each transcript against the hash the pinned repository lists. Neither the audio nor the transcripts leave the machine.
 */
const ASR_JA_BENCH = { repo: 'third-intelligence/asr-ja-bench', revision: 'e60cb55dedc9ffba954852dcc86f8c1210b95de0' }

/** The subsets in the order of the benchmark, each with the list of its samples and their hashes. */
export const ASR_JA_BENCH_SUBSETS: ReadonlyArray<{ name: string; samples: PinnedFile }> = [
  ['jsut', 1_065_519, '1b5a642ccf5bf6de3a9679cd54f2758ac653b926a9f2fc1a8fe21aaee8a4a1d6'],
  ['jvnv', 303_331, 'e3a8d6f212769b309982ef7d2107d7c58439bb50a2aff668401d1016d732d010'],
  ['tedxjp10k', 2_097_268, 'ec7a9a31b2a0877626476e0a2ef74a0d0cfab472a046c631306dd518d9cb0dc2'],
  ['fleurs', 142_383, 'e39cb416d004bded34e90db7aea9155fe5055f5a0018466c2eadea51bd3b4e60'],
  ['speech-bsd', 486_689, '080c6bb599ab458f6fa3c2351278e7068886c47a2dbbb680923f214ba68cd1b7']
].map(([name, bytes, sha256]) => ({
  name: name as string,
  samples: { kind: 'dataset', ...ASR_JA_BENCH, file: `data/${name as string}/samples.jsonl`, bytes: bytes as number, sha256: sha256 as string }
}))

/** The set's name, which runs over it share. */
export const ASR_JA_BENCH_SET = 'asr-ja-bench-v1.1'

/** Where the benchmark rebuilt by its rebuild.py (its --out) is read from: <subset>.jsonl and audio/<subset>/<id>.flac. */
export const asrJaBenchFolder = (): string => path.join(dataDir(), 'asr-ja-bench', ASR_JA_BENCH.revision)

/** One line of a subset's samples.jsonl in the repository. */
interface Sample {
  id: string
  duration: number
  text_sha256: string
}

/** One line of a rebuilt subset's <subset>.jsonl. */
export interface BenchRow {
  id: string
  audio: string
  text: string
  duration: number
}

const lines = <T>(file: string): T[] =>
  fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as T)

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')

/**
 * The rebuilt rows of a subset, refused unless they are the samples the repository lists, in its order, each
 * transcript matching its hash.
 */
export function checkedRows(subset: string, rows: readonly BenchRow[], samples: readonly Sample[]): BenchRow[] {
  if (rows.length !== samples.length) throw new Error(`${subset} has ${rows.length} rows where asr-ja-bench lists ${samples.length}; rebuild it with rebuild.py`)
  rows.forEach((row, index) => {
    const sample = samples[index]!
    if (row.id !== sample.id) throw new Error(`${subset} row ${index + 1} is ${row.id} where asr-ja-bench lists ${sample.id}; rebuild it with rebuild.py`)
    if (sha256(row.text) !== sample.text_sha256) throw new Error(`the transcript of ${subset}/${row.id} is not the one asr-ja-bench hashes; rebuild it with rebuild.py`)
  })
  return [...rows]
}

/** Decodes each FLAC file of `pairs`, [flac, wave], to its WAVE file through decoders/flac/decode.py. */
function decodeFlac(pairs: ReadonlyArray<[string, string]>): void {
  const list = path.join(asrJaBenchFolder(), 'wav', 'decode.tsv')
  fs.mkdirSync(path.dirname(list), { recursive: true })
  fs.writeFileSync(list, pairs.map(([flac, wave]) => `${flac}\t${wave}\n`).join(''))
  const synced = spawnSync('uv', ['sync', '--frozen', '--project', FLAC_DECODER], { encoding: 'utf8', windowsHide: true })
  if (synced.error) throw new Error(`the FLAC decoder runs through uv, which could not be started (${synced.error.message}); install uv from https://docs.astral.sh/uv/`)
  if (synced.status !== 0) throw new Error(`uv could not install the FLAC decoder's packages:\n${synced.stderr}`)
  process.stderr.write(`  decoding ${pairs.length} FLAC files of asr-ja-bench, once\n`)
  const decoded = spawnSync('uv', ['run', '--no-sync', '--project', FLAC_DECODER, 'python', path.join(FLAC_DECODER, 'decode.py'), list], { encoding: 'utf8', windowsHide: true })
  if (decoded.status !== 0) throw new Error(`the FLAC files of asr-ja-bench could not be decoded:\n${decoded.stderr.trim().split('\n').slice(-3).join('\n')}`)
  fs.rmSync(list)
}

/**
 * The whole benchmark as one set in its order, each utterance's id <subset>/<id>, its FLAC decoded once to a 16 kHz
 * WAVE file beside the rebuilt folder.
 */
export async function asrJaBenchSet(): Promise<UtteranceSet> {
  const folder = asrJaBenchFolder()
  const utterances: UtteranceSet['utterances'] = []
  const missing: Array<[string, string]> = []
  for (const subset of ASR_JA_BENCH_SUBSETS) {
    const rebuilt = path.join(folder, `${subset.name}.jsonl`)
    if (!fs.existsSync(rebuilt)) {
      throw new Error(`asr-ja-bench is not in ${folder}: run its rebuild.py from https://huggingface.co/datasets/${ASR_JA_BENCH.repo} at ${ASR_JA_BENCH.revision} with --out there`)
    }
    for (const row of checkedRows(subset.name, lines<BenchRow>(rebuilt), lines<Sample>(await ensurePinned(subset.samples)))) {
      const wave = path.join(folder, 'wav', subset.name, `${row.id}.wav`)
      if (!fs.existsSync(wave)) missing.push([path.join(folder, row.audio), wave])
      utterances.push({ id: `${subset.name}/${row.id}`, audio: wave, reference: row.text })
    }
  }
  if (missing.length > 0) decodeFlac(missing)
  return { name: ASR_JA_BENCH_SET, locale: 'ja-JP', utterances }
}
