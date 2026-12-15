// What the person switched in the Assembly: whether an item is drawn there, where it is not as the Assembly begins,
// which draws every placed item but those that stand on another (`shared/place.ts`, `drawnInAssembly`). Kept for the
// run, in this window, for each project. It changes what is drawn and nothing of the project.

const NONE: ReadonlyMap<string, boolean> = new Map()
/** By project: by item id, what was switched. A map is never changed, so that one read is the same until it is another. */
const kept = new Map<string, ReadonlyMap<string, boolean>>()
const listeners = new Set<() => void>()

function hold(projectId: string, next: ReadonlyMap<string, boolean>): void {
  kept.set(projectId, next)
  for (const listener of [...listeners]) listener()
}

export const assemblySwitches = {
  /** What was switched in a project, by item id: whether each is drawn. */
  of(projectId: string): ReadonlyMap<string, boolean> {
    return kept.get(projectId) ?? NONE
  },
  set(projectId: string, itemId: string, drawn: boolean): void {
    const was = assemblySwitches.of(projectId)
    if (was.get(itemId) !== drawn) hold(projectId, new Map(was).set(itemId, drawn))
  },
  /** Draws this one alone of the items named. */
  only(projectId: string, itemId: string, all: readonly string[]): void {
    hold(projectId, new Map(all.map((id) => [id, id === itemId])))
  },
  /** Puts these back as they were, whole: what "Show only" kept of them before it was pressed. */
  put(projectId: string, all: ReadonlyMap<string, boolean>): void {
    const next = all.size === 0 ? NONE : all
    if (next !== assemblySwitches.of(projectId)) hold(projectId, next)
  },
  /** As the Assembly begins. */
  showAll(projectId: string): void {
    if (assemblySwitches.of(projectId).size > 0) hold(projectId, NONE)
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    kept.clear()
    listeners.clear()
  }
}
