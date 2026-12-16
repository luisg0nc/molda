// What "Only" took away, which a view draws as ghosts while the Display card says so: the parts hidden since it was
// pressed, and in the Assembly the items it switched off. What was hidden or switched off before it stays away.

import type { Ref } from '@molda/sdk'
import type { ItemState } from '../../shared/items'
import { assemblyOf } from '../../shared/place'

/** By item id, the refs hidden now that were not before. */
export function ghostParts(before: Readonly<Record<string, readonly Ref[]>>, now: Readonly<Record<string, readonly Ref[]>>): Record<string, Ref[]> {
  const found: Record<string, Ref[]> = {}
  for (const [item, refs] of Object.entries(now)) {
    const was = new Set(Object.hasOwn(before, item) ? before[item] : [])
    const more = refs.filter((ref) => !was.has(ref))
    if (more.length > 0) found[item] = more
  }
  return found
}

/** The placed items the Assembly drew with the switches before and does not with those now, in their order. */
export function ghostItems(items: ItemState[], before: ReadonlyMap<string, boolean>, now: ReadonlyMap<string, boolean>): ItemState[] {
  const drawn = new Set(assemblyOf(items, now).placed.map((item) => item.id))
  return assemblyOf(items, before).placed.filter((item) => !drawn.has(item.id))
}
