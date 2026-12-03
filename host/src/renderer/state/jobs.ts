// The long jobs that run in the project on show, as main tells them, and their Cancel. Main alone runs them; the window
// asks, and draws what it is told.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { JobState } from '../../shared/jobs'
import { reason } from '../ui/reason'
import { actions } from './store'

/** Oldest first. */
export const jobsStore = createStore<{ running: JobState[] }>(() => ({ running: [] }))

export const useJobs = <T>(pick: (running: JobState[]) => T): T => useZustand(jobsStore, (s) => pick(s.running))

export const jobActions = {
  /** Cancel. It does not reject. */
  async cancel(projectId: string, itemId: string): Promise<void> {
    try {
      await window.molda.jobs.cancel(projectId, itemId)
    } catch (e) {
      actions.notice(reason(e))
    }
  },
  /** As the window began: nothing of a project. */
  reset(): void {
    jobsStore.setState({ running: [] })
  }
}

/** The jobs of this project, from now on and as they are now. Returns what stops it and puts them away. */
export function connectJobs(projectId: string): () => void {
  /** Main answers in order with what it tells: whatever was told holds what an answer on its way would say, or more. */
  let told = false
  let gone = false
  const off = window.molda.jobs.onChange(({ projectId: of, jobs }) => {
    if (of !== projectId) return
    told = true
    jobsStore.setState({ running: jobs })
  })
  void window.molda.jobs.list(projectId).then(
    (running) => {
      if (!gone && !told) jobsStore.setState({ running })
    },
    (e: unknown) => console.error(e)
  )
  return () => {
    gone = true
    off()
    jobActions.reset()
  }
}
