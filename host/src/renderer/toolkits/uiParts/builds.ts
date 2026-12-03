// `UiHost.builds.on`: how an item's builds stand, as a toolkit's main side is told it. Main says it with each state it
// tells the window (`BuildState.standing`).

import type { UiHost } from '@molda/sdk/ui'
import { ITEM_ID } from '../../../shared/ref'
import { buildsStore } from '../../state/builds'
import { store } from '../../state/store'
import type { UiPartContext } from './part'

export function buildsOn(part: UiPartContext): UiHost['builds']['on'] {
  return (itemId, fn) => {
    part.check()
    if (typeof itemId !== 'string' || !ITEM_ID.test(itemId)) throw new Error(`${JSON.stringify(itemId)} is not an item id`)
    const project = store.getState().project?.id
    if (project === undefined) throw new Error('No project is open.')

    let stopped = false
    /** What it was last told, in words: the same again is no change. */
    let last: string | undefined
    const look = (): void => {
      const { items, of } = buildsStore.getState()
      if (stopped || of !== project) return
      // One that main says nothing of has no builds.
      const now = (Object.hasOwn(items, itemId) ? items[itemId]!.standing : undefined) ?? { item: itemId, status: 'idle', number: null, stale: false }
      const words = JSON.stringify(now)
      if (words === last) return
      last = words
      try {
        // Its own copy.
        fn(JSON.parse(words))
      } catch (e) {
        console.error(e)
      }
    }
    const unsubscribe = buildsStore.subscribe(look)
    // Not before the caller has what stops it.
    queueMicrotask(look)
    return part.listen(() => {
      stopped = true
      unsubscribe()
    })
  }
}
