import { parseArgs } from 'node:util'
import { describeError } from './core/errors.ts'
import { dataDir } from './core/paths.ts'
import { formatReport, readSummaries } from './measure/report.ts'
import { analyze, asr, jacer, listModels, plan, runFilesOf, tts } from './cli/measure.ts'
import { web } from './cli/web.ts'
import { reference, voice } from './cli/voices.ts'
import { spellings } from './cli/spellings.ts'

const USAGE = `usage:
  node src/cli.ts models
  node src/cli.ts asr --locale ja-JP --models qwen3-asr-1.7b,parakeet-tdt_ctc-0.6b-ja [--set fleurs|common-voice [--count 100] | --set asr-ja-bench | --set recordings --speaker name]
      [--edges voice [--margin 0.2] | --edges as-recorded [--trailing-silence 0]] [--cold-load] [--campaign name] [--model-file file.gguf --model-sha256 hex]
  node src/cli.ts tts --locale ja-JP --models qwen3-tts-0.6b,irodori-tts-v4-small-q8_0 [--voice ono_anna] [--seeds 1,2,3]
      [--designs young-woman-caption,young-man-caption] [--reference name] [--duration-scale 0.5] [--sentences sentences.json] [--only aizuchi-hai,reply-weather]
      [--cold-load] [--campaign name] [--model-file file.gguf --model-sha256 hex]
  node src/cli.ts plan plan.json [--dry-run]
  node src/cli.ts report [--campaign name | run.jsonl ...]
  node src/cli.ts analyze [--campaign name | run.jsonl ...]
  node src/cli.ts jacer [--campaign name | run.jsonl ...]
  node src/cli.ts web [--port 5280]
  node src/cli.ts reference --name name [--threshold 0.8] [--seconds 30] [--candidates 6 | --takes sentence@seed,...] result.jsonl ...
  node src/cli.ts voice list --locale ja-JP
  node src/cli.ts voice gather <voice> --locale ja-JP [--model irodori-tts-v4-small-q8_0-16steps] [--seeds 1,2,3,4,5]
  node src/cli.ts voice candidates <voice> --locale ja-JP [--threshold 0.8] [--seconds 10] [--count 3]
  node src/cli.ts voice try <voice> --locale ja-JP [--model irodori-tts-v4.1-small-mf] [--seeds 1,2]
  node src/cli.ts voice choose <voice> <candidate> --locale ja-JP
  node src/cli.ts spellings annotate --source fleurs-ja-JP [--size 1000] [--sessions 4] [--model gpt-6.1-sol] [--effort medium]
  node src/cli.ts spellings merge <work directory> ...
  node src/cli.ts spellings export [--out folder]

Downloads, recordings and results go to ${dataDir()} (SPEECH_BENCH_DATA moves them).`

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)
  if (command === 'models') listModels()
  else if (command === 'asr') await asr(rest)
  else if (command === 'tts') await tts(rest)
  else if (command === 'plan') await plan(rest)
  else if (command === 'web') await web(rest)
  else if (command === 'analyze') await analyze(rest)
  else if (command === 'jacer') jacer(rest)
  else if (command === 'reference') await reference(rest)
  else if (command === 'voice') await voice(rest)
  else if (command === 'spellings') await spellings(rest)
  else if (command === 'report') {
    const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { campaign: { type: 'string' } } })
    console.log(formatReport(readSummaries(runFilesOf(positionals, values.campaign))))
  } else {
    console.error(USAGE)
    process.exitCode = 2
  }
}

main().catch((error: unknown) => {
  console.error(describeError(error))
  process.exitCode = 1
})
