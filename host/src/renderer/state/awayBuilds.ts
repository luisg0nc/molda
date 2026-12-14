// The long builds that go on in projects that were closed, and those that have ended since, as main tells them: what the
// Projects room shows on each project's card, with a Cancel for one that runs.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { AwayBuild } from '../../shared/builds'
import { reason } from '../ui/reason'
import { actions } from './store'

export const awayStore = createStore<{ builds: readonly AwayBuild[] }>(() => ({ builds: [] }))

export const useAwayBuilds = (): readonly AwayBuild[] => useZustand(awayStore, (s) => s.builds)

/** Heard from the start, whatever the window shows. Returns what stops it. */
export function connectAwayBuilds(): () => void {
  // What is told after the ask is newer than its answer.
  let told = false
  const off = window.molda.builds.onAway((builds) => {
    told = true
    awayStore.setState({ builds })
  })
  void window.molda.builds.away().then(
    (builds) => {
      if (!told) awayStore.setState({ builds })
    },
    (e: unknown) => console.error(e)
  )
  return off
}

export const awayActions = {
  /** "Cancel" on a project's card. It does not reject: why it was refused is said. */
  async cancel(projectId: string, itemId: string): Promise<void> {
    try {
      await window.molda.builds.cancelAway(projectId, itemId)
    } catch (e) {
      actions.notice(reason(e))
    }
  }
}
