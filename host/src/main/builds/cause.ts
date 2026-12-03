// What a record says of what led to its build: its cause, and the sources that changed. The host writes both; no answer
// of a toolkit's, and nothing from a tool or the window, is taken for them but a toolkit's note. What a line on disk
// says is held to the same shape, since `.molda/builds/` is kept in git.

import type { BuildCause, BuildRecord } from '@molda/sdk'

/** The most characters of a toolkit's note. */
export const MOST_NOTE = 200
/** The most characters of a `by` read from a line: one a later MOLDA wrote is kept as it is. */
const MOST_BY = 40
/** The most characters of a prompt's id read from a line. */
const MOST_PROMPT_ID = 100

/** A toolkit's note as it is kept: one line, cut. Undefined for none, and for what is no text. */
export function noteOf(note: unknown): string | undefined {
  if (typeof note !== 'string') return undefined
  return note.replace(/\s+/g, ' ').trim().slice(0, MOST_NOTE) || undefined
}

/** A cause of these, with the prompt of its turn and its note, where it has them. */
export function causeWith(by: BuildCause['by'], prompt: string | undefined, note?: string): BuildCause {
  return { by, ...(prompt === undefined ? {} : { turn: { prompt } }), ...(note === undefined ? {} : { note }) }
}

/**
 * The cause of a change to these sources, seen now. It is the agent's only when a write or an edit of its own named
 * each of them, and none by another turn than the one that runs: `running` is its prompt, and `named` says by path.
 */
export function filesCause(paths: readonly string[], running: string | undefined, named: (path: string) => { turn?: { prompt: string } } | undefined): BuildCause {
  const writes = paths.map(named)
  const its = writes.every((write) => write !== undefined && (running === undefined || write.turn?.prompt === running))
  return its && writes.length > 0 ? causeWith('agent', running ?? writes.at(-1)!.turn?.prompt) : causeWith('outside', running)
}

/** What a line says its cause was, if it says it as a record does. A `by` this host does not know is kept. */
export function causeOf(cause: unknown): { cause?: BuildCause } {
  const { by, turn, note } = (typeof cause === 'object' && cause !== null ? cause : {}) as { by?: unknown; turn?: { prompt?: unknown } | null; note?: unknown }
  if (typeof by !== 'string' || by === '' || by.length > MOST_BY) return {}
  const prompt = typeof turn?.prompt === 'string' && turn.prompt.length <= MOST_PROMPT_ID ? turn.prompt : undefined
  return { cause: causeWith(by as BuildCause['by'], prompt, noteOf(note)) }
}

/** The most paths a record names of the sources that changed; `changedMore` counts the rest. */
export const MOST_CHANGED = 50

export type Changed = Pick<BuildRecord, 'changed' | 'changedShared' | 'changedMore'>

/** The sources added, removed or changed from `before` to `now`, each by its path inside the item, in order. */
export function changedFrom(before: Record<string, string>, now: Record<string, string>): Changed {
  const all = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((path) => !Object.hasOwn(before, path) || !Object.hasOwn(now, path) || before[path] !== now[path]).sort()
  const more = all.length - MOST_CHANGED
  return { changed: all.slice(0, MOST_CHANGED), ...(more > 0 ? { changedMore: more } : {}) }
}

const isPaths = (paths: unknown): paths is string[] => Array.isArray(paths) && paths.length <= MOST_CHANGED && paths.every((path) => typeof path === 'string')

/** What a line says changed, if it says it as a record does. */
export function changedOf(changed: unknown, changedMore: unknown, changedShared?: unknown): Changed {
  const shared = isPaths(changedShared) && changedShared.length > 0 ? { changedShared } : {}
  const more = Number.isSafeInteger(changedMore) && (changedMore as number) >= 1 ? { changedMore: changedMore as number } : {}
  if (!isPaths(changed)) return Object.keys(shared).length > 0 ? { ...shared, ...more } : {}
  return { changed, ...shared, ...more }
}

/**
 * What differs between two reads of an item and its project: its sources by their paths inside the item, and its shared
 * files by their paths from the project's folder. `changedShared` is left out when no shared file differs, and
 * `changedMore` counts what is past the first 50 of both lists.
 */
export function changedBetween(before: { sources: Record<string, string>; shared?: Record<string, string> }, now: { sources: Record<string, string>; shared: Record<string, string> }): Changed {
  const own = changedFrom(before.sources, now.sources)
  const shared = changedFrom(before.shared ?? {}, now.shared)
  const more = (own.changedMore ?? 0) + (shared.changedMore ?? 0)
  return {
    changed: own.changed,
    ...(shared.changed!.length > 0 ? { changedShared: shared.changed } : {}),
    ...(more > 0 ? { changedMore: more } : {})
  }
}
