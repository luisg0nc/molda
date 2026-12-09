// The question main asks before a quit of MOLDA or a close of the project loses a build of a long kind (`view:ask`,
// kind `leave`), until the person answers it. It is heard whatever the window shows. What it says is main's: the window
// only draws it.

import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { LeaveQuestion, LeaveRequest } from '../../shared/builds'

export interface LeaveAsked extends LeaveQuestion {
  /** Of the question main waits on. */
  id: number
}

export const leaveAskStore = createStore<{ asked: LeaveAsked | null }>(() => ({ asked: null }))

export const useLeaveAsk = (): LeaveAsked | null => useZustand(leaveAskStore, (s) => s.asked)

/** Takes away a question once main has stopped waiting for its answer. */
let gone: ReturnType<typeof setTimeout> | undefined

function take(): LeaveAsked | null {
  const { asked } = leaveAskStore.getState()
  clearTimeout(gone)
  leaveAskStore.setState({ asked: null })
  return asked
}

export const leaveAskActions = {
  answer(yes: boolean): void {
    const asked = take()
    if (asked) window.molda.view.answer(asked.id, { yes })
  }
}

/** The questions main asks before a quit or a close, from now on. Returns what stops it, with a no to one that is open. */
export function connectLeaveAsk(): () => void {
  const off = window.molda.view.onAsk(({ id, kind, request }) => {
    if (kind !== 'leave') return
    // Main takes a page that does not say so at once for one that cannot ask, and goes on with the quit or the close.
    window.molda.view.heard(id)
    const { label, lines, accept, cancel, timeoutMs } = request as LeaveRequest
    // One question is drawn at a time. Main may have two open, a close's and then a quit's: the newer takes the place
    // of the older, which is answered no, so that what it held stays as it was.
    leaveAskActions.answer(false)
    leaveAskStore.setState({ asked: { id, label, lines, accept, cancel } })
    gone = setTimeout(take, timeoutMs)
  })
  return () => {
    off()
    leaveAskActions.answer(false)
  }
}
