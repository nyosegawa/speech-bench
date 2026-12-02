import { parseArgs } from 'node:util'
import { ASR_MODELS, asrModel, SPEAKER_MODEL, TTS_MODELS, ttsModel } from '../catalog/models.ts'
import { localFile, withLocalFile } from '../catalog/local-file.ts'
import type { ModelFile } from '../catalog/model-file.ts'
import { analyzeRun } from '../analysis/run-analysis.ts'
import { SpeakerEmbedder } from '../engines/speaker-embedding.ts'
import { fleursLocales, fleursTestSet } from '../datasets/fleurs.ts'
import { commonVoiceLocales, commonVoiceTestSet } from '../datasets/common-voice.ts'
import { asrJaBenchSet } from '../datasets/asr-ja-bench.ts'
import { isAsrJaBenchRun, scoreWithJacer } from '../measure/jacer.ts'
import type { UtteranceSet } from '../datasets/item.ts'
import { recordingSet } from '../datasets/recordings.ts'
import { loadDesigns } from '../make/recipes.ts'
import { loadPrompts } from '../datasets/prompts.ts'
import { isLanguageTag } from '../core/language.ts'
import { campaignRuns, joinCampaign, readCampaign } from '../measure/campaigns.ts'
import { readPlan } from '../measure/plan-file/file.ts'
import { checkPlan, describeCombination, doneOf, runPlan, schedule } from '../measure/plans.ts'
import { allRunFiles, runFile, runIdOf } from '../measure/runs.ts'
import { loadReference } from '../make/references.ts'
import { formatReport, readSummaries } from '../measure/report.ts'
import { readResultFile } from '../measure/result-file/file.ts'
import type { NewPreparation } from '../measure/result-file/format.ts'
import { DEFAULT_SETUP, runAsr, TRIM_TO_VOICE } from '../measure/run-asr.ts'
import { runTts } from '../measure/run-tts.ts'

export function listModels(): void {
  const describe = (model: { id: string; label: string; runtime: string; license: string; languages: readonly string[] }): string =>
    `${model.id}\n  ${model.label}, ${model.runtime}, ${model.license}\n  model card languages: ${model.languages.join(', ')}`
  console.log(['Speech recognition', ...ASR_MODELS.map(describe), '', 'Speech synthesis', ...TTS_MODELS.map(describe)].join('\n'))
}

function audioPreparation(edges: string | undefined, margin: string | undefined, trailingSilence: string | undefined): NewPreparation {
  if (edges === 'voice') {
    if (trailingSilence !== undefined) throw new Error('--trailing-silence goes with --edges as-recorded')
    const marginSeconds = margin === undefined ? TRIM_TO_VOICE.marginSeconds : Number(margin)
    if (!Number.isFinite(marginSeconds) || marginSeconds < 0 || marginSeconds > 2) throw new Error('--margin is seconds of the recording kept around the voice, from 0 to 2')
    return { ...TRIM_TO_VOICE, marginSeconds }
  }
  if (edges === 'as-recorded') {
    if (margin !== undefined) throw new Error('--margin goes with --edges voice')
    const seconds = Number(trailingSilence ?? 0)
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('--trailing-silence is seconds, 0 or more')
    return { edges: 'as-recorded', trailingSilence: seconds }
  }
  throw new Error('--edges is voice or as-recorded')
}

/**
 * The models `--models` names, or the one it names with the file `--model-file` names in place of its pinned file,
 * which must have the sha256 `--model-sha256` gives.
 */
export function modelsNamed<M extends { id: string; label: string; files: readonly ModelFile[] }>(ids: string, find: (id: string) => M, file: string | undefined, sha256: string | undefined): M[] {
  const models = ids.split(',').map((id) => find(id.trim()))
  if (file === undefined && sha256 === undefined) return models
  if (file === undefined || sha256 === undefined) throw new Error('--model-file and --model-sha256 go together: a model file on this machine and the sha256 it must have')
  if (models.length !== 1) throw new Error(`--model-file takes the place of the file of one model, and --models names ${models.length}`)
  return [withLocalFile(models[0]!, localFile(file, sha256))]
}

/** The result files a command reads: those named, those of a campaign, or every run. */
export function runFilesOf(named: readonly string[], campaign: string | undefined): string[] {
  if (campaign === undefined) return named.length > 0 ? [...named] : allRunFiles()
  if (named.length > 0) throw new Error('name runs or a campaign, not both')
  return readCampaign(campaign).runs.map(runFile)
}

/** Scores runs over asr-ja-bench with jacer again, or those made before the bench scored them as they ended. */
export function jacer(args: string[]): void {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { campaign: { type: 'string' } } })
  const files = runFilesOf(positionals, values.campaign).filter(isAsrJaBenchRun)
  scoreWithJacer(files)
  console.log(`scored ${files.length} run${files.length === 1 ? '' : 's'} over asr-ja-bench with jacer`)
}

/** Analyzes the speech of synthesis runs made before a run was analyzed as it ended, or made again after a change. */
export async function analyze(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { campaign: { type: 'string' } } })
  const files = runFilesOf(positionals, values.campaign).filter((file) => readResultFile(file).run.task === 'tts')
  const embedder = await SpeakerEmbedder.open(SPEAKER_MODEL)
  files.forEach((file, index) => {
    process.stderr.write(`${index + 1}/${files.length} ${runIdOf(file)}\n`)
    analyzeRun(file, embedder)
  })
  console.log(`analyzed ${files.length} synthesis run${files.length === 1 ? '' : 's'}`)
}

export async function asr(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      locale: { type: 'string' },
      models: { type: 'string' },
      set: { type: 'string', default: 'fleurs' },
      count: { type: 'string' },
      speaker: { type: 'string' },
      edges: { type: 'string' },
      margin: { type: 'string' },
      'trailing-silence': { type: 'string' },
      campaign: { type: 'string' },
      'cold-load': { type: 'boolean', default: false },
      'model-file': { type: 'string' },
      'model-sha256': { type: 'string' }
    }
  })
  const locale = values.locale
  if (!locale || !isLanguageTag(locale)) throw new Error('--locale is a BCP 47 tag such as ja-JP or en-US')
  if (!values.models) throw new Error('--models names one or more models, separated by commas')
  const models = modelsNamed(values.models, asrModel, values['model-file'], values['model-sha256'])
  // asr-ja-bench's published rates hear each utterance as rebuilt, with nothing trimmed or added; the other sets are
  // trimmed to the voice by default.
  const audio = audioPreparation(values.edges ?? (values.set === 'asr-ja-bench' ? 'as-recorded' : 'voice'), values.margin, values['trailing-silence'])
  let set: UtteranceSet
  if (values.set === 'fleurs') {
    if (values.speaker !== undefined) throw new Error('--speaker goes with --set recordings')
    const count = Number(values.count ?? 100)
    if (!Number.isInteger(count) || count < 1) throw new Error('--count is a whole number of utterances')
    set = await fleursTestSet(locale, count)
  } else if (values.set === 'common-voice') {
    if (values.speaker !== undefined) throw new Error('--speaker goes with --set recordings')
    const count = Number(values.count ?? 100)
    if (!Number.isInteger(count) || count < 1) throw new Error('--count is a whole number of utterances')
    set = await commonVoiceTestSet(locale, count)
  } else if (values.set === 'asr-ja-bench') {
    if (values.count !== undefined || values.speaker !== undefined) throw new Error('--set asr-ja-bench is measured whole, without --count or --speaker')
    if (locale !== 'ja-JP') throw new Error('asr-ja-bench is Japanese; give --locale ja-JP')
    set = await asrJaBenchSet()
  } else if (values.set === 'recordings') {
    if (values.count !== undefined) throw new Error('--count goes with --set fleurs; a speaker\'s recordings are measured whole')
    if (!values.speaker) throw new Error('--set recordings needs --speaker, the name the recordings were made under')
    set = recordingSet({ locale, speaker: values.speaker })
  } else {
    throw new Error(`--set is fleurs (pinned for ${fleursLocales().join(', ')}), common-voice (${commonVoiceLocales().join(', ')}), asr-ja-bench (ja-JP) or recordings`)
  }
  const files: string[] = []
  for (const model of models) {
    process.stderr.write(`${model.id} on ${set.name}\n`)
    const file = await runAsr(model, set, audio, { ...DEFAULT_SETUP, coldLoad: values['cold-load'] })
    if (values.campaign !== undefined) joinCampaign(values.campaign, runIdOf(file))
    files.push(file)
  }
  if (values.set === 'asr-ja-bench') scoreWithJacer(files)
  console.log(formatReport(readSummaries(files)))
  console.log(`\n${files.join('\n')}`)
}

export async function tts(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      locale: { type: 'string' },
      models: { type: 'string' },
      voice: { type: 'string' },
      seeds: { type: 'string' },
      designs: { type: 'string' },
      reference: { type: 'string' },
      'duration-scale': { type: 'string' },
      sentences: { type: 'string' },
      only: { type: 'string' },
      campaign: { type: 'string' },
      'cold-load': { type: 'boolean', default: false },
      'model-file': { type: 'string' },
      'model-sha256': { type: 'string' }
    }
  })
  const locale = values.locale
  if (!locale || !isLanguageTag(locale)) throw new Error('--locale is a BCP 47 tag such as ja-JP or en-US')
  if (!values.models) throw new Error('--models names one or more synthesis models, separated by commas')
  const models = modelsNamed(values.models, ttsModel, values['model-file'], values['model-sha256'])
  const seeds = values.seeds === undefined ? [null] : seedList(values.seeds)
  const designs = values.designs === undefined ? [null] : loadDesigns(locale, values.designs.split(',').map((id) => id.trim()))
  const reference = values.reference === undefined ? null : await loadReference(values.reference)
  const durationScale = values['duration-scale'] === undefined ? null : Number(values['duration-scale'])
  if (durationScale !== null && !(durationScale > 0 && durationScale <= 4)) throw new Error(`--duration-scale multiplies the predicted length of each sentence, a number above 0 and up to 4, not ${JSON.stringify(values['duration-scale'])}`)
  const all = loadPrompts('speak', locale, values.sentences)
  const only = values.only?.split(',').map((id) => id.trim())
  const unknown = only?.filter((id) => !all.some((prompt) => prompt.id === id)) ?? []
  if (unknown.length > 0) throw new Error(`--only names sentences that are not in the list: ${unknown.join(', ')}`)
  const sentences = only ? all.filter((prompt) => only.includes(prompt.id)) : all
  const files: string[] = []
  for (const model of models) {
    for (const design of designs) {
      for (const seed of seeds) {
        const how = [design === null ? '' : ` as ${design.id}`, seed === null ? '' : ` with seed ${seed}`].join('')
        process.stderr.write(`${model.id}${how} speaking ${sentences.length} sentences\n`)
        const file = await runTts(model, locale, sentences, { voice: values.voice, seed, design, reference, durationScale }, { ...DEFAULT_SETUP, coldLoad: values['cold-load'] })
        if (values.campaign !== undefined) joinCampaign(values.campaign, runIdOf(file))
        files.push(file)
      }
    }
  }
  console.log(formatReport(readSummaries(files)))
  console.log(`\n${files.join('\n')}`)
}

export const seedList = (given: string): number[] => given.split(',').map((seed) => {
  const value = Number(seed.trim())
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`--seeds lists whole numbers from 0, separated by commas, not ${JSON.stringify(seed)}`)
  return value
})

/** Runs a measurement plan, or with --dry-run lists its runs in the order they would be made and which are made. */
export async function plan(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { 'dry-run': { type: 'boolean', default: false } } })
  if (positionals.length !== 1) throw new Error('plan takes one plan file')
  const measurement = readPlan(positionals[0]!)
  checkPlan(measurement)
  if (values['dry-run']) {
    const steps = schedule(measurement, doneOf(campaignRuns(measurement.campaign).map((run) => readResultFile(runFile(run)).run)))
    for (const { round, combination, done } of steps) console.log(`${done ? 'made ' : 'to do'}  round ${round}  ${describeCombination(combination)}`)
    return
  }
  await runPlan(measurement)
  console.log(formatReport(readSummaries(campaignRuns(measurement.campaign).map(runFile))))
}
