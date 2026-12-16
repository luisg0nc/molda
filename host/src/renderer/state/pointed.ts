// What the pointer is over, in a 3D view or in its list of parts: the one thing lit faintly in both. Of the window, for
// the moment alone.

import type { Ref } from '@molda/sdk'

export interface Pointed {
  projectId: string
  /** Whose scene: `assembly`, or an item's id. */
  scene: string
  /** A part's ref, as the list has a row for it, or an item's id. */
  ref: string
  /** Where the pointer is: over the view, or over a row of the list (or the keys' focus on one). */
  from: 'scene' | 'list'
}

let now: Pointed | null = null
const listeners = new Set<() => void>()

/** A row of a scene's list of parts, which is lit while what is pointed at is it, or, folded, within it. */
export interface Row {
  projectId: string
  scene: string
  ref: Ref
  folded: boolean
  /** By a part's ref, the refs of the parts it is within. */
  above: Readonly<Record<string, readonly Ref[]>>
}

interface Watched {
  row: Row
  lit: boolean
  fn: () => void
}
const rows = new Set<Watched>()
const litNow = ({ projectId, scene, ref, folded, above }: Row): boolean => isPointed(now, projectId, scene, ref, folded, above)

const same = (a: Pointed | null, b: Pointed | null): boolean =>
  a === b || (a !== null && b !== null && a.projectId === b.projectId && a.scene === b.scene && a.ref === b.ref && a.from === b.from)

export const pointed = {
  get: (): Pointed | null => now,
  set(next: Pointed | null): void {
    if (same(next, now)) return
    now = next && { ...next }
    for (const listener of [...listeners]) listener()
    for (const watched of [...rows]) {
      const lit = litNow(watched.row)
      if (lit === watched.lit) continue
      watched.lit = lit
      watched.fn()
    }
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** Tells `fn` only when whether this row is lit changes: a move of the pointer draws the rows it leaves and reaches, no others. */
  watchRow(row: Row, fn: () => void): () => void {
    const watched = { row, lit: litNow(row), fn }
    rows.add(watched)
    return () => void rows.delete(watched)
  },
  /** As the window began: for tests. */
  reset(): void {
    now = null
    listeners.clear()
    rows.clear()
  }
}

/**
 * Whether a row of a scene's list is lit: it is what is pointed at, or, folded, what is pointed at is under it. `above`
 * says of a part's ref the refs of the parts it is within; an item's row is above all of its own.
 */
export function isPointed(at: Pointed | null, projectId: string, scene: string, row: Ref, folded: boolean, above: Readonly<Record<string, readonly Ref[]>>): boolean {
  if (!at || at.projectId !== projectId || at.scene !== scene) return false
  if (at.ref === row) return true
  if (!folded) return false
  return at.ref.startsWith(`${row}/`) || (Object.hasOwn(above, at.ref) && above[at.ref]!.includes(row))
}
