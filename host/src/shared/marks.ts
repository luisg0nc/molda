// The rules of a mark, as main holds them and the window says them: its limits, what its anchor may be, and how the
// place it is on is named.

import type { Mark, MarkAnchor, Vec3 } from '@molda/sdk'
import { parseRef } from './ref'

/** The most open marks of one project, drafts and sent ones. The resolved ones are kept, and are not counted. */
export const MOST_MARKS = 500
/** The most characters of a mark's note, and of what is said when it is resolved. */
export const MAX_NOTE = 2000
/** The most bytes of a view anchor's data, as JSON. */
export const MAX_ANCHOR_DATA = 4 * 1024

/**
 * A mark as the host holds it. `adopted`, the host's own field, is the id of the toolkit that brought it over with a
 * folder it knew (`main/folders.ts`).
 */
export type HostMark = Mark & { adopted?: string }

/** What a new mark is asked for with. */
export interface NewMark {
  item: string
  anchor: MarkAnchor
  note: string
  /** The build of the item the window drew when the pin was put there, which its ref is of. */
  drawn?: number
}

/** Where a mark is, as it is said: the ref it is on, its item, or the view it is in. */
export const markWhere = ({ item, anchor }: Pick<Mark, 'item' | 'anchor'>): string => (anchor.in === 'view' ? anchor.view : (anchor.ref ?? item))

/** Why this cannot be a note, or null when it can. */
export function noteProblem(note: unknown): string | null {
  if (typeof note !== 'string') return "A mark's note is text."
  if (note.length > MAX_NOTE) return `A mark's note is at most ${MAX_NOTE} characters, and this one has ${note.length}.`
  return null
}

const BAD_ANCHOR = "A mark's anchor is in the scene, with a ref or null and a point of three numbers, or in a view, with the view and its data."

const isPoint = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n))

/**
 * An anchor on `item`, copied as JSON carries it, with nothing but what an anchor has; or why it is none. `views` are
 * those of the item that a mark can be in: the toolkit's own, since a mark in the app's 3D view is a scene anchor.
 */
export function readAnchor(item: string, anchor: unknown, views: string[]): { ok: true; anchor: MarkAnchor } | { ok: false; problem: string } {
  const refused = (problem: string): { ok: false; problem: string } => ({ ok: false, problem })
  const given = (typeof anchor === 'object' && anchor !== null ? anchor : {}) as Record<string, unknown>
  if (given.in === 'scene') {
    const { ref, point } = given
    if (!isPoint(point) || (ref !== null && typeof ref !== 'string')) return refused(BAD_ANCHOR)
    if (ref !== null && parseRef(ref)?.item !== item) return refused(`${JSON.stringify(ref)} is not a ref of ${item}.`)
    return { ok: true, anchor: { in: 'scene', ref, point: [...point] } }
  }
  if (given.in !== 'view' || typeof given.view !== 'string') return refused(BAD_ANCHOR)
  const named = views.map((id) => `${item}/${id}`)
  if (!named.includes(given.view)) {
    const there = named.length ? `Those are ${named.join(', ')}.` : 'It has none.'
    return refused(`${JSON.stringify(given.view)} is not a view of ${item} a mark can be in. ${there}`)
  }
  let text: string | undefined
  try {
    text = JSON.stringify(given.data)
  } catch {
    // A circle, a BigInt, or a `toJSON` that throws.
  }
  if (text === undefined) return refused("A view anchor's data is JSON, and this is not.")
  if (new TextEncoder().encode(text).length > MAX_ANCHOR_DATA) return refused(`A view anchor's data is at most ${MAX_ANCHOR_DATA / 1024} KB of JSON, and this is more.`)
  return { ok: true, anchor: { in: 'view', view: given.view, data: JSON.parse(text) as unknown } }
}
