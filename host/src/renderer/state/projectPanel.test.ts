import { beforeEach, describe, expect, test, vi } from 'vitest'
import { asksForProjectPanel, PANEL, projectPanelActions, projectPanelStore } from './projectPanel'

const button = {} as HTMLElement
const slot = {} as HTMLElement
const state = () => projectPanelStore.getState()

beforeEach(() => {
  vi.stubGlobal('window', { molda: { platform: 'linux' } })
  projectPanelActions.close()
})

describe("the panel of the project's name", () => {
  test('is shut at first, opens from its button, and a second press shuts it', () => {
    expect(state().button).toBeNull()
    projectPanelActions.slot(slot)
    projectPanelActions.toggle(button)
    expect([state().slot, state().button]).toEqual([slot, button])
    projectPanelActions.toggle(button)
    expect(state().button).toBeNull()
    expect(state().slot).toBe(slot)
  })
})

/** A target that is in the panel, a field, a list of choices, or none of those. */
const at = (what: 'page' | 'field' | 'select' | 'panel-field'): EventTarget =>
  ({
    tagName: what === 'select' ? 'SELECT' : what === 'page' ? 'DIV' : 'INPUT',
    closest: (selector: string) => (what === 'panel-field' && selector === PANEL ? {} : null),
    matches: () => what === 'field' || what === 'panel-field'
  }) as unknown as EventTarget

const press = (target: EventTarget, over: Partial<KeyboardEvent> = {}): KeyboardEvent =>
  ({ key: 'P', code: 'KeyP', ctrlKey: true, shiftKey: true, repeat: false, defaultPrevented: false, target, ...over }) as KeyboardEvent

describe('its key', () => {
  test('is heard on the page, and from inside the panel, its field too', () => {
    expect(asksForProjectPanel(press(at('page')), null)).toBe(true)
    expect(asksForProjectPanel(press(at('panel-field')), null)).toBe(true)
  })

  test('is not heard while something is typed or chosen from a list elsewhere', () => {
    expect(asksForProjectPanel(press(at('field')), null)).toBe(false)
    expect(asksForProjectPanel(press(at('select')), null)).toBe(false)
  })

  test('is not heard over another dialog', () => {
    expect(asksForProjectPanel(press(at('page')), {} as Element)).toBe(false)
  })

  test('is not heard held down, once taken, or as another key', () => {
    expect(asksForProjectPanel(press(at('page'), { repeat: true }), null)).toBe(false)
    expect(asksForProjectPanel(press(at('page'), { defaultPrevented: true }), null)).toBe(false)
    expect(asksForProjectPanel(press(at('page'), { shiftKey: false, key: 'p' }), null)).toBe(false)
  })
})
