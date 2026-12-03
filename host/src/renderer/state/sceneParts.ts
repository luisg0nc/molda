// What each scene on show has read of its parts, for the tree of them in the column beside the view (`ui/PartsPanel.tsx`),
// and the way to bring one into view there. A side of Compare says nothing here.

import type { Ref } from '@molda/sdk'
import type { ScenePart } from '../scene/parts'

export interface SceneParts {
  /** Of every item of the scene, what is covered too (`Scene.parts`). */
  parts: ScenePart[]
  frame: (ref: Ref) => void
  /** Of an item's own scene that draws an alternate of it, which has no parts: which, and the way back from it. */
  alternate?: { item: string; label: string; onBack: () => void }
}

/** By whose scene it is: `assembly`, or an item's id. */
const shown = new Map<string, SceneParts>()
const listeners = new Set<() => void>()

const told = (): void => {
  for (const listener of [...listeners]) listener()
}

export const sceneParts = {
  of(scene: string): SceneParts | null {
    return shown.get(scene) ?? null
  },
  /** Returns what takes it back, which leaves what the scene has said since. */
  show(scene: string, read: SceneParts): () => void {
    shown.set(scene, read)
    told()
    return () => {
      if (shown.get(scene) !== read) return
      shown.delete(scene)
      told()
    }
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    shown.clear()
    listeners.clear()
  }
}
