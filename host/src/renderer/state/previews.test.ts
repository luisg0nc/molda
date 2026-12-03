import { describe, expect, test } from 'vitest'
import type { PreviewShown } from '../../shared/preview'
import { PreviewShares } from './previews'

function source(): { asked: number; left: number; answer(src: string | null): Promise<void>; from: { ask: () => Promise<PreviewShown | null>; leave: () => Promise<void> } } {
  const waiting: Array<(shown: PreviewShown | null) => void> = []
  const of = {
    asked: 0,
    left: 0,
    answer: async (src: string | null) => {
      waiting.shift()!(src === null ? null : { src })
      await new Promise((resolve) => setTimeout(resolve, 0))
    },
    from: {
      ask: () => {
        of.asked++
        return new Promise<PreviewShown | null>((resolve) => waiting.push(resolve))
      },
      leave: async () => void of.left++
    }
  }
  return of
}

describe('the pictures on screen', () => {
  test('are asked for once however many places show one, and let go of when the last one goes', async () => {
    const shares = new PreviewShares()
    const one = source()
    const row: Array<string | null | undefined> = []
    const pane: Array<string | null | undefined> = []
    const offRow = shares.watch('k', 'alpha', one.from, (src) => row.push(src))
    const offPane = shares.watch('k', 'alpha', one.from, (src) => pane.push(src))
    expect(one.asked).toBe(1)
    await one.answer('data:x')
    expect([row.at(-1), pane.at(-1)]).toEqual(['data:x', 'data:x'])
    // One that comes later is told what is known, and nothing is asked.
    const late: Array<string | null | undefined> = []
    const offLate = shares.watch('k', 'alpha', one.from, (src) => late.push(src))
    expect(late).toEqual(['data:x'])
    offRow()
    offLate()
    expect(one.left).toBe(0)
    offPane()
    expect(one.left).toBe(1)
    expect(one.asked).toBe(1)
  })

  test('say nothing known until main has answered, and null where there is no picture', async () => {
    const shares = new PreviewShares()
    const one = source()
    const seen: Array<string | null | undefined> = []
    shares.watch('k', 'alpha', one.from, (src) => seen.push(src))
    expect(seen).toEqual([undefined])
    await one.answer(null)
    expect(seen).toEqual([undefined, null])
  })

  test('that gave none are asked again when their toolkit says so; drawn ones and other toolkits’ are not', async () => {
    const shares = new PreviewShares()
    const none = source()
    const drawn = source()
    const other = source()
    const seen: Array<string | null | undefined> = []
    shares.watch('none', 'alpha', none.from, (src) => seen.push(src))
    shares.watch('drawn', 'alpha', drawn.from, () => {})
    shares.watch('other', 'beta', other.from, () => {})
    await none.answer(null)
    await drawn.answer('data:x')
    await other.answer(null)
    shares.again('alpha')
    expect([none.asked, drawn.asked, other.asked]).toEqual([2, 1, 1])
    await none.answer('data:y')
    expect(seen.at(-1)).toBe('data:y')
  })

  test('on their way are asked anew, and the answer of the one before is dropped', async () => {
    const shares = new PreviewShares()
    const one = source()
    const seen: Array<string | null | undefined> = []
    shares.watch('k', 'alpha', one.from, (src) => seen.push(src))
    shares.again('alpha')
    expect(one.asked).toBe(2)
    await one.answer(null)
    expect(seen).toEqual([undefined])
    await one.answer('data:y')
    expect(seen).toEqual([undefined, 'data:y'])
  })
})
