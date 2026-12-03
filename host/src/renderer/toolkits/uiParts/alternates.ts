// `UiHost.scene.alternates`: which content of an item its own 3D view draws.

import type { UiHost } from '@molda/sdk/ui'
import { ITEM_ID } from '../../../shared/ref'
import { alternates } from '../../state/alternates'
import { store } from '../../state/store'
import type { UiPartContext } from './part'

export function alternatesPart(part: UiPartContext): UiHost['scene']['alternates'] {
  /** The open project, for an item a toolkit names. */
  const projectOf = (itemId: string): string => {
    part.check()
    if (typeof itemId !== 'string' || !ITEM_ID.test(itemId)) throw new Error(`${JSON.stringify(itemId)} is not an item id`)
    const project = store.getState().project
    if (!project) throw new Error('No project is open.')
    return project.id
  }

  return {
    get: (itemId) => alternates.get(projectOf(itemId), itemId),
    show: (itemId, name) => {
      const projectId = projectOf(itemId)
      if (name !== null && (typeof name !== 'string' || !alternates.drawable(projectId, itemId, name))) {
        throw new Error(`scene.alternates.show: ${itemId} has no alternate ${JSON.stringify(name)} to draw`)
      }
      alternates.set(projectId, itemId, name)
    },
    on: (itemId, fn) => {
      const mine = projectOf(itemId)
      return part.listen(
        alternates.subscribe((projectId, changed) => {
          if (changed !== itemId || projectId !== mine || store.getState().project?.id !== projectId) return
          try {
            fn(alternates.get(projectId, itemId))
          } catch (e) {
            console.error(e)
          }
        })
      )
    }
  }
}
