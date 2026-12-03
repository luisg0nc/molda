// What main has to tell the person (`shared/notice.ts`): each is shown once for its id, and stays until dismissed.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { Notice } from '../../shared/notice'

export const noticesStore = createStore<{ shown: Notice[] }>(() => ({ shown: [] }))

export const useNotices = (): Notice[] => useZustand(noticesStore, (s) => s.shown)

/** The ids there have been, dismissed or not. */
const seen = new Set<string>()

export const noticeActions = {
  show(notice: Notice): void {
    if (seen.has(notice.id)) return
    seen.add(notice.id)
    noticesStore.setState(({ shown }) => ({ shown: [...shown, notice] }))
  },
  dismiss(id: string): void {
    noticesStore.setState(({ shown }) => ({ shown: shown.filter((n) => n.id !== id) }))
  },
  /** As the window began: for tests. */
  reset(): void {
    seen.clear()
    noticesStore.setState({ shown: [] })
  }
}

/** Hears main from now on, and is sent what it said before. Returns what stops it. */
export const connectNotices = (): (() => void) => window.molda.notices.onNotice(noticeActions.show)
