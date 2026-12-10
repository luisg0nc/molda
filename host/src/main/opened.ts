// The project that is open, one at a time, and the rules of opening and leaving it. Main alone holds this. It writes
// nothing: what is remembered of an opened project is for whoever listens.

import type { ProjectInfo } from '../shared/project'
import { projectOf } from './project'
import type { ProjectBook } from './projectFile'

export interface Opened {
  project(): ProjectInfo | null
  /** The open project's file; null when no project is open. */
  book(): ProjectBook | null
  /**
   * Opens a folder, closing the project open before it. A folder that is refused leaves that one open. With `made`, it
   * is a project the app has just made, of which nothing is asked (`ask`).
   */
  open(dir: string, opts?: { made?: boolean }): Promise<ProjectInfo>
  /** Closes the open project. False when the person kept it open (`mayLeave`); true when none is open after. */
  close(): Promise<boolean>
  /** Runs what must see no project open or close while it runs, in the turn openings and closings take. */
  exclusive<T>(run: () => Promise<T>): Promise<T>
  /**
   * The project that is being left, from the moment a close or the open of another begins to leave it until it has been
   * left or kept open; null otherwise. What the person may no longer change of it asks.
   */
  leaving(): ProjectInfo | null
  /** Told of every project opened, and of null when one is closed and none takes its place. */
  onChange(cb: (p: ProjectInfo | null) => void): void
  /** Told of the open project when it is called otherwise: its file's name has changed (`projectFile.ts`). */
  onRename(cb: (p: ProjectInfo) => void): void
}

/** The person kept the open project open, when opening another would have lost its long build. */
export class KeptOpen extends Error {}

export interface OpenedDeps {
  /** Reads the file of a project that is about to be the open one. It does not reject. */
  openBook(p: ProjectInfo): Promise<ProjectBook>
  /**
   * Told of a folder that has just been opened, after whoever listens is, and not waited for: what the toolkits know of
   * it is asked here (`folders.ts`).
   */
  ask?(p: ProjectInfo): void
  /**
   * Asked first of a project that is about to be left: whether it may be, as when the person's yes is needed before a
   * long build of it is lost. A no keeps it open and does nothing else of the leaving.
   */
  mayLeave?(p: ProjectInfo): Promise<boolean>
  /**
   * Told of a project that is about to be left while it is still the open one, and waited for: what needs it open is
   * done here. It is left whatever becomes of that.
   */
  beforeLeave?(p: ProjectInfo): Promise<void>
  /** Ends what runs for a project that is about to be left. When it rejects, the project stays open. */
  beforeClose(p: ProjectInfo): Promise<void>
}

export function openedHolder(deps: OpenedDeps): Opened {
  let current: ProjectInfo | null = null
  let book: ProjectBook | null = null
  const listeners: Array<(p: ProjectInfo | null) => void> = []
  const renameListeners: Array<(p: ProjectInfo) => void> = []

  /** Tells of each new name of a project while it is the open one. */
  const hearName = (project: ProjectInfo, read: ProjectBook): void => {
    let said = project.name
    read.onChange?.(() => {
      if (current !== project || project.name === said) return
      said = project.name
      for (const listener of renameListeners) {
        try {
          listener(project)
        } catch (e) {
          console.error(e)
        }
      }
    })
  }

  /** One opening or closing at a time. */
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(change: () => Promise<T>): Promise<T> => {
    const done = turn.then(change)
    turn = done.catch(() => {})
    return done
  }

  /** The project being left, while it is. */
  let departing: ProjectInfo | null = null

  /** False when the person kept the project open. */
  const leave = async (): Promise<boolean> => {
    const leaving = current
    if (leaving === null) return true
    departing = leaving
    try {
      if (deps.mayLeave && !(await deps.mayLeave(leaving))) return false
      await deps.beforeLeave?.(leaving)?.catch((e: unknown) => console.error(e))
      // No longer the open one from here on, so that nothing new is started for it while it is closed.
      const its = book
      current = null
      book = null
      try {
        await deps.beforeClose(leaving)
      } catch (e) {
        current = leaving
        book = its
        throw e
      }
      return true
    } finally {
      departing = null
    }
  }

  const tell = (): void => {
    for (const listener of listeners) {
      try {
        listener(current)
      } catch (e) {
        // The project is open or closed whatever a listener makes of it.
        console.error(e)
      }
    }
  }

  return {
    project: () => current,
    book: () => book,
    open: (dir, opts) =>
      inTurn(async () => {
        // Looked at first: nothing is touched for a folder that is refused.
        const next = await projectOf(dir)
        // The one that is open: its session goes on.
        if (current?.id === next.id) return current
        const was = current
        if (!(await leave())) throw new KeptOpen(`${was!.name} was kept open, so that its long build goes on.`)
        // Read after the last one is left, and before anyone is told: whoever hears of the project finds its file read.
        const read = await deps.openBook(next)
        current = next
        book = read
        hearName(next, read)
        tell()
        if (!opts?.made) deps.ask?.(next)
        return next
      }),
    close: () =>
      inTurn(async () => {
        if (current === null) return true
        if (!(await leave())) return false
        tell()
        return true
      }),
    exclusive: (run) => inTurn(run),
    leaving: () => departing,
    onChange: (cb) => void listeners.push(cb),
    onRename: (cb) => void renameListeners.push(cb)
  }
}
