import { describe, expect, test } from 'vitest'
import { chatMoved, saysOnceAFrame } from './chatMoved'

describe('whether the chat moved on its own, which no resize of the window says', () => {
  test('when it is another width in the same window', () => {
    expect(chatMoved({ chat: 372, window: 1440 }, { chat: 400, window: 1440 })).toBe(true)
  })

  test.each([
    ['nothing changed', { chat: 372, window: 1440 }],
    ['the window changed, which says it itself', { chat: 330, window: 1280 }],
    ['the window changed and the chat did not', { chat: 372, window: 1920 }]
  ])('not when %s', (_when, now) => {
    expect(chatMoved({ chat: 372, window: 1440 }, now)).toBe(false)
  })
})

describe('telling the window that it was resized', () => {
  test('at once where nothing was said in this frame, and a second one in the next frame, once for all that asked', () => {
    const frames: Array<() => void> = []
    let told = 0
    const say = saysOnceAFrame(() => told++, (fn) => void frames.push(fn))
    say()
    expect(told).toBe(1)
    say()
    say()
    expect(told).toBe(1)
    frames.shift()!()
    expect(told).toBe(2)
    say()
    expect(told).toBe(2)
    frames.shift()!()
    expect(told).toBe(3)
    frames.shift()!()
    expect(frames).toEqual([])
    say()
    expect(told).toBe(4)
  })
})
