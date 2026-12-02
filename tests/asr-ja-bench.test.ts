import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { checkedRows, type BenchRow } from '../src/datasets/asr-ja-bench.ts'

const hash = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')
const row = (id: string, text: string): BenchRow => ({ id, audio: `audio/jsut/${id}.flac`, text, duration: 1 })
const sample = (id: string, text: string) => ({ id, duration: 1, text_sha256: hash(text) })

describe('checkedRows', () => {
  it('takes the rows the repository lists, in its order, each transcript matching its hash', () => {
    const rows = [row('a', '水を買う。'), row('b', '木曜日。')]
    expect(checkedRows('jsut', rows, [sample('a', '水を買う。'), sample('b', '木曜日。')])).toEqual(rows)
  })

  it('refuses a transcript that is not the one the repository hashes', () => {
    expect(() => checkedRows('jsut', [row('a', '水を買う')], [sample('a', '水を買う。')])).toThrow(/jsut\/a is not the one asr-ja-bench hashes/)
  })

  it('refuses rows in another order or of another number', () => {
    expect(() => checkedRows('jsut', [row('b', 'x'), row('a', 'y')], [sample('a', 'y'), sample('b', 'x')])).toThrow(/row 1 is b where asr-ja-bench lists a/)
    expect(() => checkedRows('jsut', [row('a', 'y')], [sample('a', 'y'), sample('b', 'x')])).toThrow(/1 rows where asr-ja-bench lists 2/)
  })
})
