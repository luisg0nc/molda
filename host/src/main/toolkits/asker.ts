// Who a toolkit is working for, as the app works it out: a toolkit never says. The app marks the two calls it makes into
// a toolkit on somebody's behalf, a tool's run (the agent's) and a handler of a call from its UI (the person's), and
// whatever those go on to do, past an `await` or a timer, carries the mark (`AsyncLocalStorage`). The mark ends with
// the call: a timer or a watcher the call left behind is nobody's, as is all that began outside one, such as a callback
// registered earlier or an event of an engine.

import { AsyncLocalStorage } from 'node:async_hooks'

export interface Asker {
  by: 'agent' | 'person'
  /** The prompt of the turn the agent's call was made in. */
  turn?: { prompt: string }
  /** Of the person's: the toolkit whose UI made the call, whose handler runs. */
  toolkit?: string
  /**
   * Of the person's: the window made the call in the handler of their own act, a press, a key or a choice in a field
   * (`renderer/state/press.ts`), with the browser's transient activation. What only such a call may do asks it.
   */
  pressed?: true
}

const calls = new AsyncLocalStorage<Asker & { over: boolean; pressedUntil: number }>()

/**
 * Runs one such call. It is marked until what `fn` answers has settled; its `pressed` only for `pressedFor` ms, the
 * time the window waits for the answer, after which the person was told it did not come.
 */
export async function asking<T>(who: Asker, fn: () => T | Promise<T>, { pressedFor = Infinity }: { pressedFor?: number } = {}): Promise<T> {
  const call = { ...who, over: false, pressedUntil: Date.now() + pressedFor }
  try {
    return await calls.run(call, async () => await fn())
  } finally {
    call.over = true
  }
}

/**
 * Runs `fn` as nobody's: what it starts, past an `await` or a timer too, carries no mark. For what a call lets go of on
 * the app's own behalf, such as a build that starts when a write of the person's frees the item's folder.
 */
export const unmarked = <T>(fn: () => T): T => calls.exit(fn)

/** Who the call under way here is for; null outside one, and in what outlived one. */
export function asker(): Asker | null {
  const call = calls.getStore()
  if (!call || call.over) return null
  const { over: _, pressedUntil, pressed, ...who } = call
  return pressed && Date.now() < pressedUntil ? { ...who, pressed } : who
}

/** Whether the call under way here is the person's press in the UI of the toolkit of this id, and its handler still runs. */
export const pressedIn = (toolkit: string): boolean => {
  const who = asker()
  return who?.by === 'person' && who.toolkit === toolkit && who.pressed === true
}

/**
 * A kind's `build` that runs, as the queue marks it (`builds/queue.ts`): its project, and why the host refused what it
 * asked of that project, once it did. Apart from who asks: a build's run is nobody's call. What it calls, another
 * toolkit's provided API and the engines it starts among them, past an `await` or a timer too, carries it.
 */
export interface BuildMark {
  project: { id: string; dir: string }
  /** Set by the host when it refuses the build what it asks of its project, as of one that is closed: why. */
  refused?: string
}

const builds = new AsyncLocalStorage<BuildMark>()

/** Runs a build's `fn` under its mark. The mark is the caller's, to be read after. */
export const inBuild = <T>(project: { id: string; dir: string }, fn: (mark: BuildMark) => T): T => {
  const mark: BuildMark = { project: { id: project.id, dir: project.dir } }
  return builds.run(mark, () => fn(mark))
}

/** The build whose run this is; null outside one. */
export const buildMark = (): BuildMark | null => builds.getStore() ?? null
