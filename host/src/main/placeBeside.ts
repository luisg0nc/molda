// The Assembly's Place button: an item that has no place is put beside what is placed (`shared/place.ts`), through the
// items' own `place`, so `molda.json` is written by the project's book as ever.

import type { ProjectInfo } from '../shared/project'
import { besidePlaced, type Box, boxAt } from '../shared/place'
import type { Items } from './items'

export interface PlacerDeps {
  items: Pick<Items, 'list' | 'place'>
  /** The box of what an item draws, in its own frame; null where it draws nothing. It does not reject. */
  box(project: ProjectInfo, itemId: string): Promise<Box | null>
}

/** Places an item beside the others; one that has a place keeps it. */
export function placerBeside({ items, box }: PlacerDeps): (project: ProjectInfo, itemId: string) => Promise<void> {
  // One at a time, so that two never take the same place.
  let turn: Promise<unknown> = Promise.resolve()
  const place = async (project: ProjectInfo, itemId: string): Promise<void> => {
    const listed = await items.list(project)
    const item = listed.find((one) => one.id === itemId)
    if (!item) throw new Error(`There is no item ${JSON.stringify(itemId)}.`)
    // One that stands on another goes on to the items, which refuse it in words.
    if (item.frame && !item.placedWith) return
    // What stands on another takes no room of its own.
    const placed = await Promise.all(
      listed.flatMap(({ id, frame, placedWith }) => (frame && !placedWith ? [box(project, id).then((own) => boxAt(own, frame))] : []))
    )
    // With nothing placed, its own box says nothing of where it goes.
    await items.place(project, itemId, besidePlaced(placed, placed.length ? await box(project, itemId) : null))
  }
  return (project, itemId) => {
    const done = turn.then(() => place(project, itemId))
    turn = done.catch(() => {})
    return done
  }
}
