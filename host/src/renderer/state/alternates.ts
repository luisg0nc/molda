// Which content of each item its own 3D view draws: the main one, or an alternate of its build (the SDK's
// `UiHost.scene.alternates`). The window's own, for the run and in no file. The Assembly, Compare and the host's pictures
// draw the main content whatever is chosen here, but a picture that is asked for an alternate by name.

import { buildsStore } from './builds'

/** By project, then item: the name of the alternate chosen; an item on its main content is not here. */
const chosen = new Map<string, Map<string, string>>()
const listeners = new Set<(projectId: string, itemId: string) => void>()
/** The alternate that an item's own view on screen draws, by project and item; a view that is not on screen says none. */
const seen = new Map<string, string>()
// No id has a line break.
const seenKey = (projectId: string, itemId: string): string => `${projectId}\n${itemId}`

export const alternates = {
  /** The name of the alternate chosen for an item's own view; null for the main content. */
  get: (projectId: string, itemId: string): string | null => chosen.get(projectId)?.get(itemId) ?? null,
  /** Whoever listens hears of a change, and of nothing else. It looks at no build: `drawable` does. */
  set(projectId: string, itemId: string, name: string | null): void {
    if (alternates.get(projectId, itemId) === name) return
    let items = chosen.get(projectId)
    if (!items) chosen.set(projectId, (items = new Map()))
    if (name === null) items.delete(itemId)
    else items.set(itemId, name)
    for (const listener of [...listeners]) {
      try {
        listener(projectId, itemId)
      } catch (e) {
        console.error(e)
      }
    }
  },
  /** Whether the build of an item that is drawn, in the project on show, has an alternate of this name. */
  drawable(projectId: string, itemId: string, name: string): boolean {
    const { items, of } = buildsStore.getState()
    return of === projectId && Object.hasOwn(items, itemId) && items[itemId]!.alternates?.some((one) => one.name === name) === true
  },
  subscribe(fn: (projectId: string, itemId: string) => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** The alternate the person sees: the one an item's own view draws while it is on screen; null for none. */
  onScreen: (projectId: string, itemId: string): string | null => seen.get(seenKey(projectId, itemId)) ?? null,
  /** What an item's own view on screen draws from now on: null for its main content, and as the view goes. */
  drawnOnScreen(projectId: string, itemId: string, name: string | null): void {
    if (name === null) seen.delete(seenKey(projectId, itemId))
    else seen.set(seenKey(projectId, itemId), name)
  },
  /** As the window began: for tests. */
  reset(): void {
    seen.clear()
    chosen.clear()
    listeners.clear()
  }
}

// A choice stands over later builds that have its name, and goes with the first good one that has not. While no build
// is said to be drawn, as when its folder is gone, nothing is known of it, and the choice is kept.
buildsStore.subscribe(({ items, of }) => {
  if (of === undefined) return
  for (const [itemId, name] of [...(chosen.get(of) ?? [])]) {
    if (Object.hasOwn(items, itemId) && items[itemId]!.good !== undefined && !alternates.drawable(of, itemId, name)) alternates.set(of, itemId, null)
  }
})
