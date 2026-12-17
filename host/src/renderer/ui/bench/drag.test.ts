import { describe, expect, test } from 'vitest'
import { followDrag } from './drag'

const pointer = (type: string, x = 0, y = 0): Event => Object.assign(new Event(type), { clientX: x, clientY: y })
const key = (name: string): Event => Object.assign(new Event('keydown', { cancelable: true }), { key: name })

describe("a drag of the bench's", () => {
  test('follows the pointer until it is let go, and hears nothing after', () => {
    const [el, keys] = [new EventTarget(), new EventTarget()]
    const seen: string[] = []
    followDrag(el, keys, { move: (x, y) => seen.push(`${x},${y}`), back: () => seen.push('back') })
    el.dispatchEvent(pointer('pointermove', 5, 6))
    el.dispatchEvent(pointer('pointerup'))
    el.dispatchEvent(pointer('pointermove', 9, 9))
    keys.dispatchEvent(key('Escape'))
    expect(seen).toEqual(['5,6'])
  })

  test('ends at Escape and puts back where it began, the key going no further; another key does nothing', () => {
    const [el, keys] = [new EventTarget(), new EventTarget()]
    const seen: string[] = []
    let heard = 0
    followDrag(el, keys, { move: (x) => seen.push(`${x}`), back: () => seen.push('back') })
    // What else hears the window's keys: the view's Escape, which would put the tool down.
    keys.addEventListener('keydown', () => heard++)
    el.dispatchEvent(pointer('pointermove', 5))
    keys.dispatchEvent(key('x'))
    expect(heard).toBe(1)
    const escape = key('Escape')
    keys.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    expect(heard).toBe(1)
    el.dispatchEvent(pointer('pointermove', 7))
    expect(seen).toEqual(['5', 'back'])
  })
})
