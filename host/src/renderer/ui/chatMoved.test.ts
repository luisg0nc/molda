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
  test('once a frame at most, however many moves were drawn before it', () => {
    const frames: Array<() => void> = []
    let told = 0
    const say = saysOnceAFrame(() => told++, (fn) => void frames.push(fn))
    say()
    say()
    say()
    expect(told).toBe(0)
    expect(frames.length).toBe(1)
    frames.shift()!()
    expect(told).toBe(1)
    say()
    frames.shift()!()
    expect(told).toBe(2)
  })
})
