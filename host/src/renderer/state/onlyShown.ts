// "Show only this", as a toggle: what the person showed alone in a scene, and what was shown before it, so that the
// same press, or Escape, puts that back exactly. Kept for the run, in this window, for each project, of the scene it was
// pressed in (`assembly`, or an item's id): leaving that view keeps it.
//
// It keeps, from the first press, the project's Assembly switches and each item's `hidden`. Any other change of either
// ends it and leaves what is drawn as that change made it: an eye, an item's switch, Show all, a chip, a toolkit or
// Claude's show. A cut or a move apart is no such change, and going back writes `hidden` and the switches alone.

import type { Ref } from '@molda/sdk'
import { sceneControls } from '../scene/controls'
import { assemblySwitches } from './assemblySwitches'

export interface Only {
  /** Whose scene it was pressed in: `assembly`, or an item's id. */
  scene: string
  /** A part's ref, or in the Assembly an item's id. */
  ref: string
  /** What the person reads of it. */
  name: string
}

interface Shown {
  only: Only
  /** As it was before the first press. */
  before: { switches: ReadonlyMap<string, boolean>; hidden: Record<string, Ref[]> }
  /** As it was after its own last write, which tells another's change from its own. */
  known: { switches: ReadonlyMap<string, boolean>; hidden: Record<string, string> }
}

/** By project. */
const kept = new Map<string, Shown>()
const listeners = new Set<() => void>()
/** While it writes, what it hears is its own. */
let writing = false
/** What it hears while one is on. */
let offs: Array<() => void> = []

const hiddenNow = (projectId: string): Record<string, Ref[]> =>
  Object.fromEntries(Object.entries(sceneControls.of(projectId)).flatMap(([item, controls]) => (controls.hidden.length > 0 ? [[item, controls.hidden]] : [])))

const knownNow = (projectId: string): Shown['known'] => ({
  switches: assemblySwitches.of(projectId),
  hidden: Object.fromEntries(Object.entries(hiddenNow(projectId)).map(([item, refs]) => [item, JSON.stringify(refs)]))
})

/** Whether what is shown alone is an item, in the Assembly, rather than a part. */
const isItem = (ref: string): boolean => !ref.includes('/')

/** Puts each item's `hidden` back as it was kept, and empties it of an item that hid nothing then. */
function putHidden(projectId: string, hidden: Record<string, Ref[]>): void {
  for (const item of new Set([...Object.keys(hiddenNow(projectId)), ...Object.keys(hidden)])) sceneControls.set(projectId, item, { hidden: hidden[item] ?? [] })
}

function told(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch (e) {
      console.error(e)
    }
  }
}

function own(write: () => void): void {
  writing = true
  try {
    write()
  } finally {
    writing = false
  }
}

function forget(projectId: string): void {
  if (!kept.delete(projectId)) return
  if (kept.size === 0) {
    for (const off of offs) off()
    offs = []
  }
  told()
}

function hear(): void {
  if (offs.length > 0) return
  offs = [
    sceneControls.subscribe((projectId, itemId) => {
      const shown = kept.get(projectId)
      if (writing || !shown) return
      const now = JSON.stringify(sceneControls.get(projectId, itemId).hidden)
      if (now !== (shown.known.hidden[itemId] ?? '[]')) forget(projectId)
    }),
    assemblySwitches.subscribe(() => {
      if (writing) return
      for (const [projectId, shown] of [...kept]) if (assemblySwitches.of(projectId) !== shown.known.switches) forget(projectId)
    })
  ]
}

export const onlyShown = {
  /** What is shown alone in a project; null where nothing is. */
  of(projectId: string): Only | null {
    return kept.get(projectId)?.only ?? null
  },
  /**
   * The press of "Show only": `show` writes the switches or `hidden` that show it alone. Pressed on what is shown alone,
   * it goes back; on another while one is on, that one is shown alone, and going back is still to what was before the
   * first.
   */
  toggle(projectId: string, only: Only, show: () => void): void {
    const was = kept.get(projectId)
    if (was && was.only.scene === only.scene && was.only.ref === only.ref) {
      onlyShown.back(projectId)
      return
    }
    const before = was?.before ?? { switches: assemblySwitches.of(projectId), hidden: hiddenNow(projectId) }
    hear()
    own(() => {
      // An item shown alone is drawn by its switch alone: what a part shown alone before it hid of it goes back first.
      // A part shown alone after an item keeps the switches, since the items left out have no parts read to hide.
      if (was && isItem(only.ref)) putHidden(projectId, before.hidden)
      show()
    })
    kept.set(projectId, { only: { ...only }, before, known: knownNow(projectId) })
    told()
  },
  /** What was shown before the first press, while something is shown alone; null where nothing is. */
  before(projectId: string): Shown['before'] | null {
    return kept.get(projectId)?.before ?? null
  },
  /** Puts back what was shown before; false where nothing is shown alone. */
  back(projectId: string): boolean {
    const shown = kept.get(projectId)
    if (!shown) return false
    const { switches, hidden } = shown.before
    own(() => {
      assemblySwitches.put(projectId, switches)
      putHidden(projectId, hidden)
    })
    forget(projectId)
    return true
  },
  /** Forgets it, and changes nothing that is drawn. */
  end(projectId: string): void {
    forget(projectId)
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    for (const off of offs) off()
    offs = []
    kept.clear()
    listeners.clear()
    writing = false
  }
}
