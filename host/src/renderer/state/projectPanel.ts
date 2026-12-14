// The panel of the open project, which hangs from its name in the bar (`ui/ProjectPanel.tsx`). The bar draws the name
// and keeps a place right after it; the project's screen, which holds what the panel shows, draws it there. So it is
// the next stop after the name by Tab.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { pressed } from './keys'
import { isTextField } from './nav'

interface ProjectPanelState {
  /** The bar's place for the panel. */
  slot: HTMLElement | null
  /** The name's button while the panel is open from it; null while it is shut. */
  button: HTMLElement | null
}

export const projectPanelStore = createStore<ProjectPanelState>(() => ({ slot: null, button: null }))

export const useProjectPanel = <T>(pick: (s: ProjectPanelState) => T): T => useZustand(projectPanelStore, pick)

export const projectPanelActions = {
  slot(slot: HTMLElement | null): void {
    projectPanelStore.setState({ slot })
  },
  /** A press on the name, or the panel's key. */
  toggle(button: HTMLElement | null): void {
    projectPanelStore.setState({ button: projectPanelStore.getState().button ? null : button })
  },
  close(): void {
    projectPanelStore.setState({ button: null })
  }
}

/** The panel's own element, by its class. */
export const PANEL = '.project-panel'
/** A dialog that is up and is not the panel. A native one that is open says no role of its own. */
export const OTHER_DIALOG = `:is(dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]):not(${PANEL})`

/**
 * Whether a key press asks for the panel, or puts it away: not while something is typed or chosen from a list, but
 * in the panel's own, and not over another dialog, which `dialog` is where one is up.
 */
export function asksForProjectPanel(e: KeyboardEvent, dialog: Element | null): boolean {
  if (e.defaultPrevented || e.repeat || !pressed(e, 'project.panel')) return false
  const target = e.target as (Element & { closest?: Element['closest'] }) | null
  if (target?.closest?.(PANEL)) return true
  return dialog === null && !isTextField(target) && target?.tagName !== 'SELECT'
}
