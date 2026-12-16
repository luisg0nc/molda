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

const same = (a: Pointed | null, b: Pointed | null): boolean =>
  a === b || (a !== null && b !== null && a.projectId === b.projectId && a.scene === b.scene && a.ref === b.ref && a.from === b.from)

export const pointed = {
  get: (): Pointed | null => now,
  set(next: Pointed | null): void {
    if (same(next, now)) return
    now = next && { ...next }
    for (const listener of [...listeners]) listener()
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    now = null
    listeners.clear()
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
