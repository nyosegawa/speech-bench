import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { asrJaBenchFolder, ASR_JA_BENCH_SET } from '../datasets/asr-ja-bench.ts'

/**
 * jacer, the character error rate asr-ja-bench's published rates are scored with, in a Python environment of the bench's
 * own, `scorers/jacer/`, whose lock file pins jacer by commit and the dictionaries and tables its readings come from: CER
 * strict, flex and kana, micro-averaged within each subset, the whole weighted by each subset's hours, as Haas-ASR's
 * examples/evaluate_asr_ja_bench.py scores them.
 */
const SCORER = path.join(import.meta.dirname, '..', '..', 'scorers', 'jacer')

/** The rates of one subset or of the whole. */
export interface JacerRates {
  cer_strict: number
  cer_flex: number
  cer_kana: number
}

/** A run's jacer scores, as scorers/jacer/score.py writes them beside its result file. */
export interface JacerScore {
  subsets: Record<string, JacerRates & { samples: number; hours: number }>
  weighted: JacerRates
  /** jacer.scoring_environment(): its version and those of the dictionaries and tables its scores depend on. */
  scoring: Record<string, unknown>
}

/** Where a run's jacer scores are kept: beside its result file, in its folder. */
export const jacerFileOf = (file: string): string => path.join(path.dirname(file), 'jacer.json')

/** Whether a result file is a run over asr-ja-bench, which jacer scores. */
export function isAsrJaBenchRun(file: string): boolean {
  const [first] = fs.readFileSync(file, 'utf8').split('\n', 1)
  const run = first ? (JSON.parse(first) as { task?: string; set?: { name?: string } }) : null
  return run?.task === 'asr' && run.set?.name === ASR_JA_BENCH_SET
}

/** A run's jacer scores, or null where none were made. */
export function readJacer(file: string): JacerScore | null {
  const scores = jacerFileOf(file)
  return fs.existsSync(scores) ? (JSON.parse(fs.readFileSync(scores, 'utf8')) as JacerScore) : null
}

/**
 * Scores whole runs over asr-ja-bench with jacer and writes each run's scores beside its result file; a run of another
 * set, or one cut short, is refused once the others' scores are written.
 */
export function scoreWithJacer(files: readonly string[]): void {
  if (files.length === 0) return
  const synced = spawnSync('uv', ['sync', '--frozen', '--project', SCORER], { encoding: 'utf8', windowsHide: true })
  if (synced.error) throw new Error(`jacer runs through uv, which could not be started (${synced.error.message}); install uv from https://docs.astral.sh/uv/`)
  if (synced.status !== 0) throw new Error(`uv could not install jacer's packages:\n${synced.stderr}`)
  const scored = spawnSync('uv', ['run', '--no-sync', '--project', SCORER, 'python', path.join(SCORER, 'score.py'), asrJaBenchFolder(), ...files], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 1 << 26
  })
  if (scored.error) throw new Error(`jacer could not be started (${scored.error.message})`)
  const written = new Set<string>()
  for (const line of scored.stdout.split('\n').filter((l) => l.trim() !== '')) {
    const { run, ...score } = JSON.parse(line) as { run: string } & JacerScore
    fs.writeFileSync(jacerFileOf(run), `${JSON.stringify(score, null, 1)}\n`)
    written.add(run)
  }
  if (scored.status !== 0) {
    const unscored = files.filter((file) => !written.has(file))
    throw new Error(`jacer scored ${written.size} of ${files.length} runs and not ${unscored.join(', ')}:\n${scored.stderr.trim().split('\n').slice(-5).join('\n')}`)
  }
}
