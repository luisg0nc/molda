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
}

const calls = new AsyncLocalStorage<Asker & { over: boolean }>()

/** Runs one such call. It is marked until what `fn` answers has settled. */
export async function asking<T>(who: Asker, fn: () => T | Promise<T>): Promise<T> {
  const call = { ...who, over: false }
  try {
    return await calls.run(call, async () => await fn())
  } finally {
    call.over = true
  }
}

/** Who the call under way here is for; null outside one, and in what outlived one. */
export function asker(): Asker | null {
  const call = calls.getStore()
  return call && !call.over ? { by: call.by, ...(call.turn ? { turn: call.turn } : {}) } : null
}
