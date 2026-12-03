// What is selected in the project on show, as main holds it. Main alone changes it: the window asks, and draws what
// it is told. `get`, `set` with its source, and `on` are what a view, and a toolkit's UI, reach it by.

import type { Ref, Selection } from '@molda/sdk'
import { createStore } from 'zustand/vanilla'
import type { SelectionResult } from '../../shared/bridge'
import { reason } from '../ui/reason'
import { store } from './store'

const NOTHING: Selection = { refs: [], from: 'person' }

export const selectionStore = createStore<{ selection: Selection }>(() => ({ selection: NOTHING }))

export const selectionActions = {
  get: (): Selection => selectionStore.getState().selection,
  /**
   * Takes the place of the whole selection of the project on show. `drawn` is, by item, the build the window drew where
   * the refs were picked. It does not reject.
   */
  async set(refs: Ref[], from: Selection['from'], drawn?: Record<string, number>): Promise<SelectionResult> {
    const project = store.getState().project
    if (!project) return { ok: false, problem: 'No project is open.' }
    try {
      return await window.molda.selection.set(project.id, refs, from, drawn)
    } catch (e) {
      return { ok: false, problem: reason(e) }
    }
  },
  /** Told of each other selection from now on. Returns what stops it. */
  on(fn: (selection: Selection) => void): () => void {
    return selectionStore.subscribe(({ selection }) => fn(selection))
  },
  /** As the window began: for tests. */
  reset(): void {
    selectionStore.setState({ selection: NOTHING }, true)
  }
}

/** What main tells of the selection from now on, and what it holds for each project shown. Returns what stops it. */
export function connectSelection(): () => void {
  /** What is on show, and each thing heard of it, numbered: an answer older than the last of these is let go. */
  let latest = 0
  let shown: string | undefined

  const offMain = window.molda.selection.onChange(({ projectId, selection }) => {
    if (projectId !== shown) return
    latest++
    selectionStore.setState({ selection })
  })

  const follow = (): void => {
    const id = store.getState().project?.id
    if (id === shown) return
    shown = id
    const ask = ++latest
    if (selectionStore.getState().selection !== NOTHING) selectionStore.setState({ selection: NOTHING })
    if (id === undefined) return
    void window.molda.selection.get(id).then(
      (selection) => {
        if (ask === latest) selectionStore.setState({ selection })
      },
      (e: unknown) => console.error(e)
    )
  }
  const offStore = store.subscribe(follow)
  follow()

  return () => {
    offMain()
    offStore()
  }
}
