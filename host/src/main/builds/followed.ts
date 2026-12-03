// What else changes when a new good build of an item becomes the one drawn. A build that failed or was cancelled
// changes none of it.

import type { SceneDesk } from '../sceneContent'
import type { SelectionBook } from '../selection'
import type { Builds } from './index'

export function followGoodBuilds(
  builds: Pick<Builds, 'onRecord' | 'lasts' | 'carries'>,
  { selection, scene }: { selection: Pick<SelectionBook, 'rebuilt'>; scene: Pick<SceneDesk, 'changed'> }
): () => void {
  // A cancelled build lands no record, so an ok one is each new good build.
  return builds.onRecord((projectId, { item, status }) => {
    if (status !== 'ok') return
    // The selection first, so that the new content is not drawn with a face of the old one lit.
    // Of a kind with `carry`, what it lets go is put away until the refs have been carried (`carry.ts`).
    selection.rebuilt(projectId, item, (rest) => builds.lasts(item, rest), builds.carries(item))
    scene.changed(projectId, item)
  })
}
