// Something the person asks of main from an entry or a form: one at a time, with why it was refused said where it was
// asked.

import { useRef, useState } from 'react'
import { shownWords } from '../../state/home'
import { reason } from '../reason'

/** Runs what asks main, and gives why it was refused, in words: what it answered with, or what it rejected with. */
export async function attempt(ask: () => unknown): Promise<string | null> {
  try {
    const answered = (await ask()) as { ok?: unknown; refusal?: unknown } | undefined
    return answered?.ok === false ? shownWords(String(answered.refusal)) : null
  } catch (e) {
    return reason(e)
  }
}

export interface Act {
  /** One is on its way. */
  busy: boolean
  /** Why the last one was refused. */
  problem: string | null
  /**
   * Does nothing while one is on its way. `done` hears of one main took. With `stay`, the buttons stay put by after
   * that: what main then tells takes them away.
   */
  run(ask: () => unknown, done?: () => void, stay?: boolean): void
}

export function useAct(): Act {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // Beside the state, which a second press before the next draw would still read as it was.
  const going = useRef(false)
  return {
    busy,
    problem,
    run(ask, done, stay = false) {
      if (going.current) return
      going.current = true
      setBusy(true)
      setProblem(null)
      // `attempt` asks at once, in the person's own press.
      void attempt(ask).then((why) => {
        if (why === null) done?.()
        else setProblem(why)
        if (why === null && stay) return
        going.current = false
        setBusy(false)
      })
    }
  }
}
