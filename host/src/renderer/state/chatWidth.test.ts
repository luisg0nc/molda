import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { chatWidthActions, chatWidthStore, connectChatWidth } from './chatWidth'

const layout = { chatWidth: vi.fn<() => Promise<number | null>>(), setChatWidth: vi.fn<(width: number | null) => Promise<void>>() }
const chosen = (): number | null => chatWidthStore.getState().chosen
const answered = (): Promise<void> => new Promise((done) => setTimeout(done))

beforeEach(() => {
  chatWidthActions.reset()
  layout.chatWidth.mockReset().mockResolvedValue(null)
  layout.setChatWidth.mockReset().mockResolvedValue()
  vi.stubGlobal('window', { molda: { layout } })
})
afterEach(() => vi.unstubAllGlobals())

describe("the chat's width in the window", () => {
  test('is the default until main says the one kept for this computer', async () => {
    layout.chatWidth.mockResolvedValue(500)
    connectChatWidth()
    expect(chosen()).toBeNull()
    await answered()
    expect(chosen()).toBe(500)
  })

  test('shown during a drag is not kept', () => {
    chatWidthActions.show(500)
    expect(chosen()).toBe(500)
    expect(layout.setChatWidth).not.toHaveBeenCalled()
  })

  test('chosen is shown and kept, and null goes back to the default', () => {
    chatWidthActions.keep(500)
    chatWidthActions.keep(null)
    expect(chosen()).toBeNull()
    expect(layout.setChatWidth.mock.calls).toEqual([[500], [null]])
  })

  test('is the one chosen meanwhile when main answers late', async () => {
    layout.chatWidth.mockResolvedValue(600)
    connectChatWidth()
    chatWidthActions.keep(null)
    await answered()
    expect(chosen()).toBeNull()
  })

  test('is asked of main again by the next project screen, which then holds what was kept', async () => {
    chatWidthActions.keep(500)
    layout.chatWidth.mockResolvedValue(500)
    connectChatWidth()
    await answered()
    expect(chosen()).toBe(500)
  })

  test('stays as shown when it cannot be saved', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    layout.setChatWidth.mockRejectedValue(new Error('no room'))
    chatWidthActions.keep(500)
    await answered()
    expect(chosen()).toBe(500)
    expect(said).toHaveBeenCalled()
  })
})
