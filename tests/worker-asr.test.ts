import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AsrModel, SpeechCppOptions } from '../src/catalog/models.ts'
import { encodeWav16, type Pcm } from '../src/core/wav.ts'
import { WorkerAsr } from '../src/engines/worker-asr.ts'

describe('WorkerAsr', () => {
  let data: string
  beforeEach(() => {
    data = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-bench-test-'))
    process.env.SPEECH_BENCH_DATA = data
  })
  afterEach(() => {
    delete process.env.SPEECH_BENCH_DATA
    fs.rmSync(data, { recursive: true, force: true })
  })

  const fakeRecognizer = (steers: boolean, languageHint: AsrModel['languageHint'], options: SpeechCppOptions = {}, offered = ''): WorkerAsr => new WorkerAsr(
    {
      name: 'fake',
      executable: process.execPath,
      args: [path.join(import.meta.dirname, 'fixtures', 'fake-recognizer.mjs')],
      env: { FAKE_WORKER_STEERS: String(steers), FAKE_WORKER_DECODINGS: offered }
    },
    { id: 'fake', languageHint, options }
  )

  /** 2.5 s at 8 kHz whose first 16-bit sample is `first`, which picks how the fake answers. */
  const utterance = (first: number): Pcm => ({
    sampleRate: 8_000,
    samples: Float32Array.from({ length: 20_000 }, (_, index) => (index === 0 ? first / 32767 : index === 19_999 ? -0.25 : 0.1 * Math.sin(index / 5)))
  })

  /** Runs `use` on a started worker and stops it whatever happens. */
  async function withWorker(worker: WorkerAsr, use: (worker: WorkerAsr) => Promise<void>): Promise<void> {
    await worker.start()
    try {
      await use(worker)
    } finally {
      await worker.stop()
    }
  }

  it('sends an utterance as the samples of its WAVE file in chunks numbered from 0, then transcribe with its rate, and times the wait to the end', async () => {
    await withWorker(fakeRecognizer(true, 'optional'), async (worker) => {
      const pcm = utterance(16_384)
      const wav = encodeWav16(pcm)
      const { text, seconds } = await worker.transcribe(pcm, 'ja-JP')
      expect(text).toBe(`20000 samples at 8000 Hz, first ${wav.readInt16LE(44)}, last ${wav.readInt16LE(wav.length - 2)}`)
      // The fake reports progress at once and ends the request 0.1 s later.
      expect(seconds).toBeGreaterThanOrEqual(0.09)
    })
  })

  it('sends the language without its region, which a model refuses when it does not list it', async () => {
    await withWorker(fakeRecognizer(false, 'none'), async (worker) => {
      await expect(worker.transcribe(utterance(0), 'en-US')).rejects.toThrow('out_of_range (language): no en')
      expect((await worker.transcribe(utterance(0), 'ja-JP')).text).toMatch(/^20000 samples/)
    })
  })

  it('refuses a model file whose language steers it where the catalog says it cannot be told the language, and the reverse', async () => {
    for (const worker of [fakeRecognizer(true, 'none'), fakeRecognizer(false, 'optional')]) {
      try {
        await expect(worker.start()).rejects.toThrow(/correct languageHint/)
      } finally {
        await worker.stop()
      }
    }
  })

  it('sets the request options the catalog names on every request, and none for the model\'s defaults', async () => {
    await withWorker(fakeRecognizer(false, 'none', { decoding: 'greedy', chunk_size_ms: 160 }, 'beam,greedy'), async (worker) => {
      expect((await worker.transcribe(utterance(0), 'ja-JP')).text).toMatch(/last -?\d+, chunk_size_ms 160, decoding greedy$/)
    })
    await withWorker(fakeRecognizer(false, 'none', {}, 'beam,greedy'), async (worker) => {
      expect((await worker.transcribe(utterance(0), 'ja-JP')).text).toMatch(/last -?\d+$/)
    })
  })

  it('refuses a model file without an option the catalog sets, or without its value among the choices, before an utterance is measured', async () => {
    const cases: [SpeechCppOptions, string, RegExp][] = [
      [{ decoding: 'greedy' }, '', /it takes no option decoding/],
      [{ decoding: 'greedy' }, 'beam', /its option decoding is one of beam/],
      [{ transcript_mode: 'intended' }, 'beam,greedy', /it takes no option transcript_mode/]
    ]
    for (const [options, offered, why] of cases) {
      const worker = fakeRecognizer(false, 'none', options, offered)
      try {
        await expect(worker.start()).rejects.toThrow(why)
      } finally {
        await worker.stop()
      }
    }
  })

  it('leaves the range of a number to the worker, which refuses the request', async () => {
    await withWorker(fakeRecognizer(false, 'none', { chunk_size_ms: 40 }), async (worker) => {
      await expect(worker.transcribe(utterance(0), 'ja-JP')).rejects.toThrow('out_of_range (chunk_size_ms)')
    })
  })

  it('keeps the text of a recognition that stopped at the most tokens the model writes', async () => {
    await withWorker(fakeRecognizer(true, 'optional'), async (worker) => {
      expect((await worker.transcribe(utterance(4), 'ja-JP')).text).toMatch(/^20000 samples/)
    })
  })

  it('takes an audio chunk for recognition as the worker\'s defect, which fails every request after it', async () => {
    await withWorker(fakeRecognizer(true, 'optional'), async (worker) => {
      await expect(worker.transcribe(utterance(1), 'ja-JP')).rejects.toThrow(/sent chunk for recognition request/)
      await expect(worker.transcribe(utterance(0), 'ja-JP')).rejects.toThrow(/sent chunk for recognition request/)
    })
  })

  it('takes an end without a text, or with a stop a recognition does not have, as the worker\'s defect', async () => {
    await withWorker(fakeRecognizer(true, 'optional'), async (worker) => {
      await expect(worker.transcribe(utterance(2), 'ja-JP')).rejects.toThrow(/without a text/)
    })
    await withWorker(fakeRecognizer(true, 'optional'), async (worker) => {
      await expect(worker.transcribe(utterance(3), 'ja-JP')).rejects.toThrow(/stop "max_seconds"/)
    })
  })
})
