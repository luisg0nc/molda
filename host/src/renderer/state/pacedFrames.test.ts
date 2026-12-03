import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FRAME_MS, pacedFrames } from './pacedFrames'

/** A window with no frame-rate limit: a frame asked of it comes at once. */
const unlimited = {
  request: (fn: FrameRequestCallback): number => setTimeout(() => fn(performance.now()), 0) as unknown as number,
  cancel: (id: number): void => clearTimeout(id)
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('frames paced under test', () => {
  test('a loop that asks for a frame from each frame draws 60 a second, not as many as it can', async () => {
    const frames = pacedFrames(unlimited)
    let drawn = 0
    const draw = (): void => {
      drawn++
      frames.request(draw)
    }
    frames.request(draw)
    await vi.advanceTimersByTimeAsync(1000)
    expect(drawn).toBeGreaterThan(50)
    expect(drawn).toBeLessThanOrEqual(61)
  })

  test('what is asked for between two frames is run in one, in the order asked', async () => {
    const frames = pacedFrames(unlimited)
    const ran: Array<[string, number]> = []
    frames.request((now) => ran.push(['a', now]))
    frames.request((now) => ran.push(['b', now]))
    await vi.advanceTimersByTimeAsync(FRAME_MS)
    expect(ran.map(([name]) => name)).toEqual(['a', 'b'])
    expect(ran[0]![1]).toBe(ran[1]![1])
  })

  test('a frame cancelled is not run, one cancelled by another of its own frame too', async () => {
    const frames = pacedFrames(unlimited)
    const ran: string[] = []
    const early = frames.request(() => ran.push('early'))
    let later = 0
    frames.request(() => {
      ran.push('first')
      frames.cancel(later)
    })
    later = frames.request(() => ran.push('later'))
    frames.cancel(early)
    await vi.advanceTimersByTimeAsync(100)
    expect(ran).toEqual(['first'])
  })

  test('one that throws does not keep the others from running', async () => {
    const reported: unknown[] = []
    const frames = pacedFrames(unlimited, (e) => reported.push(e))
    const ran: string[] = []
    frames.request(() => {
      throw new Error('no')
    })
    frames.request(() => ran.push('next'))
    await vi.advanceTimersByTimeAsync(100)
    expect(ran).toEqual(['next'])
    expect(reported).toEqual([new Error('no')])
  })
})
