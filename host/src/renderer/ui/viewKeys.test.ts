import { describe, expect, test, vi } from 'vitest'
import { hostKeys, toolKeys } from '../../shared/sceneTools'
import { backOfKey, cameraOfKey, displayOfKey, foldsParts, switchOfKey, toolOfKey, viewHears } from './viewKeys'

/** A key press from something: `inside` is the selector it would answer `closest` for. */
const press = (key: string, over: Partial<{ target: object; inside: string; defaultPrevented: boolean; repeat: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => {
  const { target = {}, inside, ...rest } = over
  return {
    key, defaultPrevented: false, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...rest,
    target: { ...target, closest: (selector: string) => (inside !== undefined && selector.includes(inside) ? {} : null) }
  } as unknown as KeyboardEvent
}

describe('the keys of a view', () => {
  test('are heard from the page, a button and a switch', () => {
    for (const target of [{ tagName: 'BODY' }, { tagName: 'BUTTON' }, { tagName: 'INPUT', type: 'checkbox' }]) expect(viewHears(press('f', { target }))).toBe(true)
  })

  test('never while something is typed: a field, the composer, a list or text that can be edited', () => {
    for (const target of [{ tagName: 'TEXTAREA' }, { tagName: 'INPUT' }, { tagName: 'INPUT', type: 'number' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }]) {
      expect([target, viewHears(press('f', { target }))]).toEqual([target, false])
    }
  })

  test('are not heard in a dialog or a menu, which have their own', () => {
    for (const inside of ['[role="dialog"]', '[role="menu"]']) expect(viewHears(press('f', { inside }))).toBe(false)
  })

  test('are not heard in a chord, as a key held down, or once something else took the key', () => {
    for (const over of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }, { defaultPrevented: true }]) expect(viewHears(press('f', over))).toBe(false)
  })

  test('turn Section and Explode on and off with S and E, and take Measure up and put it down with M', () => {
    expect([switchOfKey(press('s')), switchOfKey(press('e')), switchOfKey(press('m'))]).toEqual(['section', 'explode', null])
    expect([toolOfKey(press('m'), 'none'), toolOfKey(press('m'), 'pin'), toolOfKey(press('m'), 'measure')]).toEqual(['measure', 'measure', 'none'])
    // Escape puts Measure down as it does Pin.
    expect(toolOfKey(press('Escape'), 'measure')).toBe('none')
    expect(switchOfKey(press('s', { target: { tagName: 'INPUT' } }))).toBeNull()
  })

  test("leave an entry's card its own letters while it has the focus, and only those", () => {
    // E edits and M makes it the person's there.
    expect([switchOfKey(press('e', { inside: '[data-entry]' })), toolOfKey(press('m', { inside: '[data-entry]' }), 'none')]).toEqual([null, null])
    expect(switchOfKey(press('s', { inside: '[data-entry]' }))).toBe('section')
  })

  test('are kept from a toolkit: S, M and E are the host\'s', () => {
    expect(['S', 'M', 'E'].every((key) => hostKeys().has(key))).toBe(true)
  })

  test('turn to Iso, Front, Right and Top with 1 to 4, fit with F and change the projection with O', () => {
    expect(['1', '2', '3', '4'].map((key) => cameraOfKey(press(key)))).toEqual([{ view: 'iso' }, { view: 'front' }, { view: 'right' }, { view: 'top' }])
    expect(cameraOfKey(press('f'))).toBe('fit')
    expect(cameraOfKey(press('o'))).toBe('projection')
    expect(cameraOfKey(press('5'))).toBeNull()
    expect(cameraOfKey(press('1', { target: { tagName: 'INPUT' } }))).toBeNull()
    expect(cameraOfKey(press('f', { ctrlKey: true }))).toBeNull()
  })

  test('fold and unfold the tree of parts with L, which no toolkit tool is given', () => {
    expect(foldsParts(press('l'))).toBe(true)
    expect(foldsParts(press('p'))).toBe(false)
    for (const over of [{ target: { tagName: 'TEXTAREA' } }, { inside: '[role="dialog"]' }, { ctrlKey: true }, { repeat: true }]) {
      expect(foldsParts(press('l', over))).toBe(false)
    }
    expect(toolKeys([{ id: 'level', key: 'l' }], hostKeys()).dropped).toEqual([{ id: 'level', key: 'l', why: "the host's own key" }])
  })

  test('open and close the Display card with D and step the background with G, which no toolkit tool is given', () => {
    expect(displayOfKey(press('d'))).toBe('card')
    expect(displayOfKey(press('g'))).toBe('ground')
    expect(displayOfKey(press('f'))).toBeNull()
    for (const over of [{ target: { tagName: 'TEXTAREA' } }, { inside: '[role="dialog"]' }, { inside: '[role="menu"]' }, { ctrlKey: true }, { repeat: true }, { defaultPrevented: true }]) {
      expect([over, displayOfKey(press('d', over)), displayOfKey(press('g', over))]).toEqual([over, null, null])
    }
    // With the focus on a button, as on one of the card's, they are still heard.
    expect(displayOfKey(press('g', { target: { tagName: 'BUTTON' } }))).toBe('ground')
    expect(toolKeys([{ id: 'dig', key: 'd' }, { id: 'gauge', key: 'g' }], hostKeys()).dropped).toEqual([
      { id: 'dig', key: 'd', why: "the host's own key" },
      { id: 'gauge', key: 'g', why: "the host's own key" }
    ])
  })

  test('take up Select with V and Pin with P, and Escape goes back to Select', () => {
    expect(toolOfKey(press('v'), 'pin')).toBe('none')
    expect(toolOfKey(press('p'), 'none')).toBe('pin')
    expect(toolOfKey(press('Escape'), 'pin')).toBe('none')
    // With Select in hand Escape is not the tool bar's.
    expect(toolOfKey(press('Escape'), 'none')).toBeNull()
    expect(toolOfKey(press('x'), 'none')).toBeNull()
    expect(toolOfKey(press('p', { target: { tagName: 'TEXTAREA' } }), 'none')).toBeNull()
  })

  test("Escape goes back from Show only after a held tool and the pin, and before the chat's stop", () => {
    // A toolkit's held tool is let go first: its Escape is heard before the view's, and taken.
    expect(backOfKey(press('Escape'), 'none', true)).toBe(false)
    expect(backOfKey(press('Escape', { defaultPrevented: true }), 'none', false)).toBe(false)
    // Then the pin is put down, whichever of the two hears the key first.
    expect(toolOfKey(press('Escape'), 'pin')).toBe('none')
    expect(backOfKey(press('Escape'), 'pin', false)).toBe(false)
    // With Select in hand and no tool held, it is Show only's.
    expect(backOfKey(press('Escape'), 'none', false)).toBe(true)
    // In the composer Escape stops the turn, and is never the view's.
    expect(backOfKey(press('Escape', { target: { tagName: 'TEXTAREA' } }), 'none', false)).toBe(false)
    expect(backOfKey(press('Escape', { inside: '[role="dialog"]' }), 'none', false)).toBe(false)
    expect(backOfKey(press('x'), 'none', false)).toBe(false)
  })

  test('Escape puts away a card that is up, and goes back from Show only at the next press', () => {
    let up = true
    // The focus is on nothing, as when the switch of the card that had it is greyed.
    vi.stubGlobal('document', { querySelector: (selector: string) => (up && selector === '.popover' ? {} : null) })
    try {
      expect(backOfKey(press('Escape', { target: { tagName: 'BODY' } }), 'none', false)).toBe(false)
      up = false
      expect(backOfKey(press('Escape', { target: { tagName: 'BODY' } }), 'none', false)).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
