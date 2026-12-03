import { afterEach, describe, expect, test, vi } from 'vitest'
import { asksForShelf, shelfKey } from './keys'

/** A target of a press, which is in what `selectors` name and in nothing else. */
class Target {
  constructor(private readonly inside: string[]) {}
  closest(selector: string): object | null {
    return selector.split(', ').some((one) => this.inside.includes(one)) ? {} : null
  }
  matches(): boolean {
    return false
  }
  hasAttribute(): boolean {
    return false
  }
}

describe('Ctrl with a number in the shelf', () => {
  afterEach(() => vi.unstubAllGlobals())

  function heard(inside: string[]): { spent: boolean; places: string[] } {
    vi.stubGlobal('Element', Target)
    vi.stubGlobal('document', { body: {} })
    const places: string[] = []
    const root = { querySelector: () => null } as unknown as HTMLElement
    const e = { key: '2', code: 'Digit2', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, target: new Target(inside) as unknown as EventTarget }
    const spent = shelfKey(e, root, { places: ['shelf', 'example/stock'], onPlace: (to) => places.push(to), ids: [], chosen: null, onChoose: () => {}, enter: () => {}, back: () => false })
    return { spent, places }
  }

  test('goes to the place', () => {
    expect(heard([])).toEqual({ spent: true, places: ['example/stock'] })
  })

  test('is not heard while a question or a menu is open: it would go away from under it', () => {
    expect(heard(['[role="alertdialog"]'])).toEqual({ spent: false, places: [] })
    expect(heard(['[role="menu"]'])).toEqual({ spent: false, places: [] })
  })
})

const press = (over: object = {}) => ({ key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true, repeat: false, defaultPrevented: false, ...over })

describe('the key that opens the shelf over a project', () => {
  test('is heard once, and not when something else took the press', () => {
    expect(asksForShelf(press(), null)).toBe(true)
    expect(asksForShelf(press({ shiftKey: false }), null)).toBe(false)
    expect(asksForShelf(press({ repeat: true }), null)).toBe(false)
    expect(asksForShelf(press({ defaultPrevented: true }), null)).toBe(false)
  })

  test('opens nothing over another dialog, and puts the shelf itself away', () => {
    expect(asksForShelf(press(), { matches: () => false })).toBe(false)
    expect(asksForShelf(press(), { matches: (selector: string) => selector === '.shelf-drawer' })).toBe(true)
  })
})
