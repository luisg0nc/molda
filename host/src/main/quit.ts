import type { LeaveQuestion } from './builds/lost'
import { NotHeard } from './window'

/**
 * How long a quit waits, for what runs to end and for what is being written: more than sessions that will not leave
 * (2 s), a toolkit whose `deactivate` takes all of its 5 s and the engines after it need together.
 */
export const QUIT_LIMIT_MS = 12_000

/** What runs, and how a quit ends it. */
export interface Leaving {
  sessions: { busy: boolean; stopAll(): Promise<unknown> } | undefined
  /** `leaving`: whether any has a `deactivate` that is still to be called. */
  toolkits: { leaving: boolean; deactivateAll(): Promise<unknown> } | undefined
  engines: { busy: boolean; disposeAll(): Promise<unknown> }
}

/**
 * Ends what runs, in this order: the sessions, which may be calling toolkits; the toolkits, which end what is their
 * own while the host still answers them; the engines the host started for them, whatever is left of them. One that
 * fails does not keep the next from being ended. Answers what a quit has to wait for, or null when nothing runs. It
 * starts once: a second quit is given the same.
 */
export function leaveOnce(running: () => Leaving): () => Promise<void> | null {
  let under: Promise<void> | null = null
  return () => {
    if (under) return under
    const { sessions, toolkits, engines } = running()
    if (!sessions?.busy && !toolkits?.leaving && !engines.busy) return null
    const then = async (end: () => Promise<unknown> | undefined): Promise<void> => {
      try {
        await end()
      } catch (e) {
        console.error(e)
      }
    }
    under = (async () => {
      if (sessions?.busy) await then(() => sessions.stopAll())
      if (toolkits?.leaving) await then(() => toolkits.deactivateAll())
      if (engines.busy) await then(() => engines.disposeAll())
    })()
    return under
  }
}

/**
 * Whether a quit has to wait for what is still being written, and for how
 * long. Each call is one attempt to quit, given what is under way then (null
 * for a store with nothing under way). It answers null when the quit may go
 * through, or a promise to quit again after: resolved once all of it is
 * done, written or failed, and after `limitMs` at the latest.
 *
 * It waits once. Every attempt after the first wait is let through, whatever
 * is under way: a write that never ends must not keep the app from quitting.
 */
export function quitGate(limitMs: number): (writing: ReadonlyArray<Promise<unknown> | null>) => Promise<void> | null {
  let waited = false
  return (writing) => {
    const under = writing.filter((one): one is Promise<unknown> => one !== null)
    if (waited || under.length === 0) return null
    waited = true
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, limitMs)
      void Promise.allSettled(under).then(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
}

/**
 * The person's yes before a quit loses a build of a long kind (`builds/lost.ts`). Each call is one attempt to quit: null
 * when it may go through now, as with no such build running or after a yes, or else the answer to the question, which
 * is asked one at a time: an attempt while it is open waits for the same answer. A no keeps MOLDA open, and the next
 * attempt asks again; a question that gets no answer is a no. A failed exit and a crash go by no attempt, and ask
 * nothing.
 */
export function askBeforeQuit(deps: { question(): LeaveQuestion | null; ask(question: LeaveQuestion): Promise<boolean> }): () => Promise<boolean> | null {
  let yes = false
  let open: Promise<boolean> | null = null
  return () => {
    if (yes) return null
    if (open) return open
    const question = deps.question()
    if (!question) return null
    open = deps
      .ask(question)
      .catch((e: unknown) => {
        console.error(e)
        return false
      })
      .then((answer) => {
        open = null
        yes = answer
        return answer
      })
    return open
  }
}

/**
 * What the question before a long build is lost comes to: the person's answer; a yes where the window could not take
 * it (`NotHeard`: none, closed, a page that is gone or does not respond, or no word that it had it in time), since there
 * is nobody to ask and MOLDA must still go; a no where it took it and no answer came, or anything else went wrong.
 */
/**
 * What the question before an open of another project ends long builds comes to (`builds/openAsk.ts`): the person's
 * answer, and a no for anything else, a window that could not take it among them, since nothing has to go.
 */
export async function openAnswer(asking: Promise<boolean>): Promise<boolean> {
  try {
    return await asking
  } catch (e) {
    console.error(e)
    return false
  }
}

export async function leaveAnswer(asking: Promise<boolean>): Promise<boolean> {
  try {
    return await asking
  } catch (e) {
    if (e instanceof NotHeard) return true
    console.error(e)
    return false
  }
}
