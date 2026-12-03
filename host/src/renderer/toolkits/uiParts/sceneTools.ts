// `UiHost.scene.tools`: the toolkit's tools for the bar on a view, and how each stands.

import type { SceneToolState } from '@molda/sdk/ui'
import type { UiHost } from '@molda/sdk/ui'
import { itemsStore } from '../../state/items'
import { sceneTools, type ToolTarget } from '../../state/sceneTools'
import { store } from '../../state/store'
import type { UiPartContext } from './part'

export function sceneToolsPart(part: UiPartContext): UiHost['scene']['tools'] {
  const { id, items: kinds } = part.toolkit

  /** One of this toolkit's items in the open project. */
  const targetOf = (itemId: string): ToolTarget => {
    part.check()
    const project = store.getState().project
    if (!project) throw new Error('No project is open.')
    const item = itemsStore.getState().list?.find((one) => one.id === itemId && one.toolkit === id)
    if (!item) throw new Error(`${id} has no item ${JSON.stringify(itemId)} in the open project`)
    return { project: { id: project.id, dir: project.dir, name: project.name }, item: { id: item.id, toolkit: id, kind: item.kind } }
  }

  return {
    register: (kind, tool) => {
      part.check()
      if (!kinds.some((one) => one.kind === kind)) throw new Error(`scene.tools.register: toolkit.json does not list the kind "${kind}"`)
      sceneTools.register(id, kind, tool)
    },
    state: (itemId, toolId) => {
      // Asked now, so that what is not there is said where it is asked for. Each call asks again: the project may have
      // closed since.
      sceneTools.get(targetOf(itemId), toolId)
      return {
        get: () => sceneTools.get(targetOf(itemId), toolId),
        set: (change: Partial<SceneToolState>) => sceneTools.set(targetOf(itemId), toolId, change),
        offer: (offer) => {
          part.check()
          if (!store.getState().project) throw new Error('No project is open.')
          // An item that has gone since the state was asked for: there is nothing to say it of.
          if (!itemsStore.getState().list?.some((one) => one.id === itemId && one.toolkit === id)) return
          sceneTools.offer(targetOf(itemId), toolId, offer)
        },
        on: (fn) => part.listen(sceneTools.on(targetOf(itemId), toolId, fn))
      }
    }
  }
}
