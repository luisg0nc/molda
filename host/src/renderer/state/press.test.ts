import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { inPress } from './press'
import { type DealOptions, pressRig } from './pressRig'

let rig: ReturnType<typeof pressRig>
beforeEach(() => (rig = pressRig()))
afterEach(() => rig.stop())

/** What `inPress` says inside the handler of an event. */
function during(type: string, options?: DealOptions): boolean {
  let said = false
  rig.deal(type, () => void (said = inPress()), options)
  return said
}

describe('inPress', () => {
  test.each(['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'change', 'submit'])(
    'is true while a %s of the person is dealt, and false once it is over',
    (type) => {
      expect(inPress()).toBe(false)
      expect(during(type)).toBe(true)
      expect(inPress()).toBe(false)
    }
  )

  test.each(['input', 'keypress', 'pointermove', 'mousemove', 'wheel', 'scroll', 'focus', 'focusin', 'blur'])('is false while a %s is dealt', (type) => {
    expect(during(type)).toBe(false)
  })

  test('is not made by an event that is not the person`s', () => {
    expect(during('click', { untrusted: true })).toBe(false)
  })

  test('is still true after an event dealt inside a press, the person`s or not', () => {
    const after: boolean[] = []
    rig.deal('click', () => {
      rig.deal('click', () => {}, { untrusted: true })
      after.push(inPress())
      rig.deal('submit')
      after.push(inPress())
    })
    expect(after).toEqual([true, true])
    expect(inPress()).toBe(false)
  })

  test('is not true again when a script deals an event of the person`s a second time', () => {
    const event = rig.deal('click')
    event.isTrusted = false
    event.eventPhase = 2
    expect(inPress()).toBe(false)
  })

  test('is no longer told once the watching stops', () => {
    rig.stop()
    expect(during('click')).toBe(false)
  })
})
