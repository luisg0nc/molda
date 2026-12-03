import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { find } from '../../test/drive'
import { ChatResizer, chatDrag, chatKey, handleOf } from './chatResize'

describe('the keys of the handle of the chat', () => {
  // The handle is on the chat's left edge: moving it left makes the chat wider.
  test.each([
    ['ArrowLeft', false, 388],
    ['ArrowRight', false, 356],
    ['ArrowLeft', true, 436],
    ['ArrowRight', true, 308],
    ['Home', false, null]
  ])('%s (shift %j) from 372 asks for %j', (key, shift, asked) => {
    expect(chatKey(key, shift, 372, 1920)).toBe(asked)
  })

  test('stop at the least and the greatest of the window', () => {
    expect(chatKey('ArrowRight', true, 310, 1280)).toBe(300)
    expect(chatKey('ArrowLeft', true, 630, 1280)).toBe(640)
  })

  test.each(['ArrowUp', 'Enter', 'Tab', 'a'])('leave %s alone', (key) => {
    expect(chatKey(key, false, 372, 1920)).toBeUndefined()
  })
})

/** Frames that come when the test says. */
function frames() {
  const waiting = new Map<number, () => void>()
  let n = 0
  return {
    request: (fn: () => void): number => (waiting.set((n += 1), fn), n),
    cancel: (id: number): void => void waiting.delete(id),
    waiting: () => waiting.size,
    come(): void {
      const now = [...waiting.values()]
      waiting.clear()
      for (const fn of now) fn()
    }
  }
}

describe('a drag of the handle', () => {
  const start = () => {
    const shown: number[] = []
    const frame = frames()
    return { shown, frame, drag: chatDrag({ x: 1000, width: 372 }, () => 1920, (width) => shown.push(width), frame) }
  }

  test('draws once a frame, the last place the pointer was', () => {
    const { shown, frame, drag } = start()
    for (const x of [990, 980, 970]) drag.move(x)
    expect(shown).toEqual([])
    expect(frame.waiting()).toBe(1)
    frame.come()
    expect(shown).toEqual([402])
    drag.move(1010)
    frame.come()
    expect(shown).toEqual([402, 362])
  })

  test('draws nothing in a frame whose width is the one drawn', () => {
    const { shown, frame, drag } = start()
    drag.move(1000)
    frame.come()
    drag.move(300)
    frame.come()
    drag.move(100)
    frame.come()
    expect(shown).toEqual([720])
  })

  test('ends on the last place, which is drawn at once and answered to be kept, with no frame left waiting', () => {
    const { shown, frame, drag } = start()
    drag.move(950)
    expect(drag.end()).toBe(422)
    expect(shown).toEqual([422])
    expect(frame.waiting()).toBe(0)
  })

  test('that never moved the chat has nothing to keep: a click or a double click chooses no width', () => {
    const { shown, drag } = start()
    expect(drag.end()).toBeNull()
    drag.move(1000)
    expect(drag.end()).toBeNull()
    expect(shown).toEqual([])
  })
})

describe('the handle of the chat', () => {
  const props = { width: 372, windowWidth: 1280, onShow: vi.fn(), onKeep: vi.fn() }
  const handle = (over: Partial<typeof props> = {}) => find(handleOf({ ...props, ...over }, { current: null }), () => true)

  test('is a separator that says the width and its least and greatest', () => {
    const html = renderToStaticMarkup(<ChatResizer {...props} />)
    for (const said of ['role="separator"', 'aria-orientation="vertical"', 'aria-label="Chat width"', 'aria-valuenow="372"', 'aria-valuemin="300"', 'aria-valuemax="640"', 'aria-valuetext="372 pixels"', 'tabindex="0"']) {
      expect(html).toContain(said)
    }
  })

  test('keeps what a key asks for, and takes the key; a double click and Home keep the default', () => {
    const onKeep = vi.fn()
    const taken = vi.fn()
    const one = handle({ onKeep })
    one.props.onKeyDown({ key: 'ArrowLeft', shiftKey: false, preventDefault: taken })
    one.props.onKeyDown({ key: 'Home', shiftKey: false, preventDefault: taken })
    one.props.onKeyDown({ key: 'Tab', shiftKey: false, preventDefault: taken })
    one.props.onDoubleClick()
    expect(onKeep.mock.calls).toEqual([[388], [null], [null]])
    expect(taken).toHaveBeenCalledTimes(2)
  })

  test('is dragged with the main button alone, and keeps where it was let go', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const onKeep = vi.fn()
    const onShow = vi.fn()
    const one = handle({ onKeep, onShow })
    const target = { setPointerCapture: vi.fn(), focus: vi.fn() }
    const at = (clientX: number, button = 0) => ({ button, clientX, pointerId: 7, currentTarget: target, preventDefault: vi.fn() })
    one.props.onPointerDown(at(900, 2))
    one.props.onPointerMove(at(800))
    one.props.onPointerUp(at(800))
    expect(onKeep).not.toHaveBeenCalled()
    one.props.onPointerDown(at(900))
    expect(target.setPointerCapture).toHaveBeenCalledWith(7)
    expect(target.focus).toHaveBeenCalled()
    one.props.onPointerMove(at(850))
    // Up, and the capture that is lost with it, end one drag.
    one.props.onPointerUp(at(850))
    one.props.onLostPointerCapture(at(850))
    expect(onShow.mock.calls).toEqual([[422]])
    expect(onKeep.mock.calls).toEqual([[422]])
    vi.unstubAllGlobals()
  })
})
