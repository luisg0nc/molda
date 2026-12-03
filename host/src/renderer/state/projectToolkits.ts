// The open project's toolkits as the window draws them. Main alone says which are on and how each stands; the store
// only draws it, and holds the offer to restart a chat that was given what no longer holds.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { ProjectToolkit } from '../../shared/toolkits'
import { reason } from '../ui/reason'

interface ProjectToolkitsState {
  /** As main last listed them; null until it has. */
  list: ProjectToolkit[] | null
  /** One is being switched. */
  busy: boolean
  /** A change was made while a session ran, and none has started since. */
  restart: boolean
  /** Why the last change was not made, or the list not read. */
  problem: string | null
}

const FIRST: ProjectToolkitsState = { list: null, busy: false, restart: false, problem: null }

export const projectToolkitsStore = createStore<ProjectToolkitsState>(() => FIRST)

export const useProjectToolkits = <T>(pick: (s: ProjectToolkitsState) => T): T => useZustand(projectToolkitsStore, pick)

const say = (e: unknown): void => projectToolkitsStore.setState({ problem: reason(e) })

/** Each ask for the list is numbered: an answer older than the last ask, or of a project that was left, is let go. */
let listed = 0
/** Which project's screen this is: what is answered of the one before is of no one here. */
let screens = 0

export const projectToolkitActions = {
  async refresh(): Promise<void> {
    const ask = ++listed
    await window.molda.project.toolkits().then(
      (list) => {
        if (ask === listed) projectToolkitsStore.setState({ list })
      },
      (e: unknown) => {
        if (ask === listed) say(e)
      }
    )
  },
  async set(id: string, on: boolean): Promise<void> {
    const screen = screens
    projectToolkitsStore.setState({ busy: true, problem: null })
    try {
      const { restart } = await window.molda.project.setToolkit(id, on)
      if (restart && screen === screens) projectToolkitsStore.setState({ restart: true })
    } catch (e) {
      if (screen === screens) say(e)
    }
    // Refused or not, the file may now say something else.
    if (screen !== screens) return
    await projectToolkitActions.refresh()
    projectToolkitsStore.setState({ busy: false })
  },
  /** A session has started: it was given what holds now. */
  restarted(): void {
    projectToolkitsStore.setState({ restart: false })
  },
  /** As the window began: nothing of any project. */
  reset(): void {
    listed += 1
    screens += 1
    projectToolkitsStore.setState(FIRST, true)
  }
}

/** The list of the project on show, from now on. Returns what stops it, and forgets what was held of the project. */
export function connectProjectToolkits(): () => void {
  const off = window.molda.toolkits.onChange(() => void projectToolkitActions.refresh())
  void projectToolkitActions.refresh()
  return () => {
    off()
    projectToolkitActions.reset()
  }
}
