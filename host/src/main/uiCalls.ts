// What passes between the two sides of a toolkit, by main: what its UI asks (`host.call`) reaches the handler its main
// side registered (`ui.handle`), and what that side sends (`ui.send`) is told to the window, each under the toolkit's
// id. A toolkit's faults cost their own call alone.

import type { MainHost } from '@molda/sdk'
import type { ProjectInfo } from '../shared/project'
import type { CallResult, ToolkitEvent } from '../shared/toolkits'
import { jsonBody } from '../shared/uiBody'
import { said, within } from '../shared/within'
import { asking } from './toolkits/asker'

export const CALL_TIMEOUT_MS = 30_000

type Handler = Parameters<MainHost['ui']['handle']>[1]

export interface UiCallsDeps {
  /** The toolkit's name, as the person reads it; its id when it has none. */
  name(id: string): string
  /** The project that is open. */
  project(): ProjectInfo | null
}

export class UiCalls {
  /** By toolkit, then by op. */
  private readonly handlers = new Map<string, Map<string, Handler>>()
  private readonly listeners = new Set<(message: ToolkitEvent) => void>()

  constructor(private readonly deps: UiCallsDeps) {}

  handle(id: string, op: string, fn: Handler): void {
    if (typeof op !== 'string' || op === '') throw new Error('ui.handle takes an op and a function: an op is a name')
    if (typeof fn !== 'function') throw new Error(`ui.handle takes an op and a function, and ${JSON.stringify(op)} was given no function`)
    let mine = this.handlers.get(id)
    if (!mine) this.handlers.set(id, (mine = new Map()))
    if (mine.has(op)) throw new Error(`ui.handle is called once for ${JSON.stringify(op)}`)
    mine.set(op, fn)
  }

  /** Takes away the handlers of a toolkit. */
  remove(id: string): void {
    this.handlers.delete(id)
  }

  /**
   * What the UI of the toolkit of this id asks. It does not reject. `pressed`: the window made the call in the handler of
   * the person's own act, which the handler's mark says (`Asker.pressed`); only `true` counts.
   */
  async call(id: string, op: string, body: unknown, pressed?: unknown): Promise<CallResult> {
    const refused = (problem: string): CallResult => ({ ok: false, problem })
    const name = this.deps.name(id)
    const handler = this.handlers.get(id)?.get(op)
    if (!handler) return refused(`${name} has no "${String(op)}"`)
    // The window is not taken at its word.
    const read = jsonBody(body)
    if (!read.ok) return refused(read.problem)
    const project = this.deps.project()
    try {
      const done = await within(
        // What it goes on to ask of the app is the person's, in this toolkit's UI; a press, only while the window waits.
        asking(
          { by: 'person', toolkit: id, ...(pressed === true ? { pressed: true as const } : {}) },
          () => handler(read.body, { project: project && { ...project } }),
          { pressedFor: CALL_TIMEOUT_MS }
        ),
        CALL_TIMEOUT_MS
      )
      if (!done) return refused(`${name} did not answer "${op}" in ${CALL_TIMEOUT_MS / 1000} s`)
      const answer = jsonBody(done.value)
      if (answer.ok) return { ok: true, value: answer.body }
      return refused(`${name} answered "${op}" with what cannot be passed on: ${answer.problem.replace(/^the body/, 'it')}`)
    } catch (e) {
      return refused(said(e))
    }
  }

  /** What the main side of a toolkit sends its UI. It throws, to the toolkit, for what cannot be passed on. */
  send(id: string, event: string, body?: unknown): void {
    if (typeof event !== 'string' || event === '') throw new Error('ui.send takes an event and a body: an event is a name')
    const read = jsonBody(body)
    if (!read.ok) throw new Error(read.problem)
    for (const listener of this.listeners) {
      try {
        listener({ id, event, body: read.body })
      } catch (e) {
        console.error(e)
      }
    }
  }

  onSend(cb: (message: ToolkitEvent) => void): () => void {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }
}
