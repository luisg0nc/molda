import { describe, expect, test } from 'vitest'
import { MIN_WINDOW } from '../main/frame'
import { CHAT_LEAST, CHAT_MOST, chatWidthShown, defaultChatWidth, greatestChatWidth, isChatWidth, WORKSPACE_LEAST, workspaceRoom } from './chatWidth'

describe("the chat column's width", () => {
  test.each([
    [1120, 330],
    [1280, 330],
    [1340, 330],
    [1341, 372],
    [1920, 372]
  ])('by default, in a window %i px wide, is %i', (window, width) => {
    expect(defaultChatWidth(window)).toBe(width)
    expect(chatWidthShown(null, window)).toBe(width)
  })

  test.each([
    [1120, 480],
    [1280, 640],
    [1360, 720],
    [2560, CHAT_MOST]
  ])('is at most, in a window %i px wide, %i', (window, most) => {
    expect(greatestChatWidth(window)).toBe(most)
  })

  test('leaves neither the chat nor the workspace squeezed shut in any window there may be', () => {
    for (let window = MIN_WINDOW.width; window <= 4000; window += 1) {
      for (const asked of [null, -1, 0, CHAT_LEAST, 500, CHAT_MOST, 100_000]) {
        const shown = chatWidthShown(asked, window)
        expect(shown).toBeGreaterThanOrEqual(CHAT_LEAST)
        expect(workspaceRoom(asked, window)).toBe(window - shown)
        expect(window - shown).toBeGreaterThanOrEqual(WORKSPACE_LEAST)
      }
    }
  })

  test('never has a greatest below its least, even in a window narrower than the app allows', () => {
    expect(greatestChatWidth(500)).toBe(CHAT_LEAST)
    expect(chatWidthShown(600, 500)).toBe(CHAT_LEAST)
  })

  test("is the person's, in whole pixels, held to what the window has room for", () => {
    expect(chatWidthShown(500, 1920)).toBe(500)
    expect(chatWidthShown(500.6, 1920)).toBe(501)
    expect(chatWidthShown(10, 1920)).toBe(CHAT_LEAST)
    expect(chatWidthShown(700, 1120)).toBe(480)
  })

  test('that may be kept is a whole number from the least to the most there is', () => {
    for (const width of [CHAT_LEAST, 400, CHAT_MOST]) expect(isChatWidth(width)).toBe(true)
    for (const none of [CHAT_LEAST - 1, CHAT_MOST + 1, 400.5, NaN, Infinity, '400', null, undefined]) expect(isChatWidth(none)).toBe(false)
  })
})
