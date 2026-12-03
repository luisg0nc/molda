// What a scene's view says, and what a click in it selects.

import type { Ref } from '@molda/sdk'
import type { SceneStatus } from '../scene/content'
import type { Pick } from '../scene/Scene'

export const SCENE_HINT = 'Drag turns, right drag pans, scroll zooms'

export const notDrawn = ({ id, problem, empty }: { id: string; problem: string; empty?: true }): string =>
  empty ? `${id}: Nothing built yet` : `${id}: Nothing to draw (${problem})`

/**
 * The line in the place of a scene that draws nothing because none of it has anything built; null for any other scene,
 * one with a fault to tell among them.
 */
export const emptyLine = ({ drawn, problems, loading }: SceneStatus): string | null =>
  !loading && drawn.length === 0 && problems.length > 0 && problems.every((one) => one.empty) ? 'Nothing built yet.' : null

export const saidStale = ({ id, words }: { id: string; words: string }): string => `${id}: ${words}`

/** The ref there; the item itself where its map names nothing there; nothing off every item. */
export const selectionOfClick = ({ ref, item }: Pick): Ref[] => {
  const picked = ref ?? item
  return picked === null ? [] : [picked]
}
