// The toolkits switched on in a project: what a session was given of them when it started, which is what holds while it
// runs, and what the window asks about the list and changes in it. The list itself is in `molda.json`.

import type { ProjectToolkit, ToolkitState } from '../../shared/toolkits'
import type { ProjectBook } from '../projectFile'
import { stateLight, stateWords } from './states'

export interface SwitchDeps {
  /** The ids switched on in the file of the project of this id; undefined when it is not the open one. */
  file(projectId: string): readonly string[] | undefined
  /** Whether a session of the project runs or is being started. */
  running(projectId: string): boolean
}

export class SessionSwitches {
  /** By project: what its newest session was given. */
  private readonly given = new Map<string, readonly string[]>()

  constructor(private readonly deps: SwitchDeps) {}

  /** For a session that starts now: the ids it is given, kept for as long as it runs. */
  take(projectId: string): readonly string[] {
    const on = [...(this.deps.file(projectId) ?? [])]
    this.given.set(projectId, on)
    return on
  }

  /** The ids that hold for the project: those its session was given, or with none running what its file has. */
  of(projectId: string): Set<string> | undefined {
    const on = this.deps.running(projectId) ? this.given.get(projectId) : this.deps.file(projectId)
    return on && new Set(on)
  }
}

export interface ProjectToolkitsDeps {
  /** The open project's file; null when no project is open. */
  book(): ProjectBook | null
  /** The toolkits there are, as they stand now. */
  states(): Promise<ToolkitState[]>
  /** Whether a session of the open project runs or is being started. */
  running(): boolean
  /** `SessionSwitches.of` the open project: what its running session was given, and with none running what its file has. */
  given(): ReadonlySet<string> | undefined
  /** A toolkit has been switched on in the open project, and its file has it. */
  switchedOn?(id: string): void
}

export interface ProjectToolkitsDesk {
  /** The toolkits there are, then those switched on that are not here. */
  list(): Promise<ProjectToolkit[]>
  /** `restart`: a session runs, which keeps what it was given until the next one starts. */
  set(id: string, on: boolean): Promise<{ restart: boolean }>
}

export function projectToolkitsDesk(deps: ProjectToolkitsDeps): ProjectToolkitsDesk {
  const mustHaveBook = (): ProjectBook => {
    const book = deps.book()
    if (!book) throw new Error('No project is open')
    return book
  }
  return {
    list: async () => {
      const states = await deps.states()
      // Asked after the states: the file is as it is when they are told.
      const switched = mustHaveBook().get().toolkits
      const given = deps.given()
      /** What the running chat holds of one, where that is not what the file says. */
      const inChat = (id: string, on: boolean): Pick<ProjectToolkit, 'chat'> => (!given || given.has(id) === on ? {} : { chat: on ? 'next' : 'kept' })
      const here = states.map((t) => {
        const on = switched.includes(t.id)
        return { id: t.id, name: t.name, on, state: stateWords(t), light: stateLight(t), ...(t.icon ? { icon: t.icon } : {}), ...inChat(t.id, on) }
      })
      const missing = [...new Set(switched)].filter((id) => !states.some((t) => t.id === id))
      return [...here, ...missing.map((id) => ({ id, name: id, on: true, state: 'not found', light: 'warn' as const }))]
    },
    set: async (id, on) => {
      const states = await deps.states()
      const book = mustHaveBook()
      // Before what is on is looked at: a refused file shows nothing of it.
      await book.readAgain()
      const switched = book.get().toolkits
      if (!switched.includes(id) && !states.some((t) => t.id === id)) throw new Error(`There is no toolkit ${JSON.stringify(id)}.`)
      // Nothing to change: the file is not written.
      if (switched.includes(id) === on) return { restart: false }
      await book.change((file) => ({ ...file, toolkits: on ? [...file.toolkits, id] : file.toolkits.filter((other) => other !== id) }))
      if (on) deps.switchedOn?.(id)
      return { restart: deps.running() }
    }
  }
}
