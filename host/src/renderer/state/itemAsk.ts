// The question main asks before it makes an item a toolkit's UI asked for (`view:ask`, kind `confirm`), until the
// person answers it. What it says is main's: the window only draws it.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { ConfirmItemRequest } from '../../shared/items'

export interface ItemQuestion {
  /** Of the question main waits on. */
  id: number
  label: string
  lines: string[]
}

export const itemAskStore = createStore<{ asked: ItemQuestion | null }>(() => ({ asked: null }))

export const useItemAsk = (): ItemQuestion | null => useZustand(itemAskStore, (s) => s.asked)

/** Takes away a question once main has stopped waiting for its answer. */
let gone: ReturnType<typeof setTimeout> | undefined

function take(): ItemQuestion | null {
  const { asked } = itemAskStore.getState()
  clearTimeout(gone)
  itemAskStore.setState({ asked: null })
  return asked
}

export const itemAskActions = {
  answer(yes: boolean): void {
    const asked = take()
    if (asked) window.molda.view.answer(asked.id, { yes })
  }
}

/** The questions main asks of this project, from now on. Returns what stops it, with a no to one that is open. */
export function connectItemAsk(project: string): () => void {
  const off = window.molda.view.onAsk(({ id, kind, request }) => {
    if (kind !== 'confirm') return
    const { projectId, label, lines, timeoutMs } = request as ConfirmItemRequest
    if (projectId !== project) return window.molda.view.answer(id, { yes: false })
    // Main asks one at a time: one still here is one it has given up.
    itemAskActions.answer(false)
    itemAskStore.setState({ asked: { id, label, lines } })
    gone = setTimeout(take, timeoutMs)
  })
  return () => {
    off()
    itemAskActions.answer(false)
  }
}
