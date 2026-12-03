// `UiHost.scene.controls`: what each item's content is cut, moved or hidden by in this window.

import type { UiHost } from '@molda/sdk/ui'
import { controlsProblem } from '../../../shared/controls'
import { ITEM_ID } from '../../../shared/ref'
import { jsonBody } from '../../../shared/uiBody'
import { sceneControls } from '../../scene/controls'
import { store } from '../../state/store'
import type { UiPartContext } from './part'

export function controlsPart(part: UiPartContext): UiHost['scene']['controls'] {
  /** The open project, for an item a toolkit names. */
  const projectOf = (itemId: string): string => {
    part.check()
    if (typeof itemId !== 'string' || !ITEM_ID.test(itemId)) throw new Error(`${JSON.stringify(itemId)} is not an item id`)
    const project = store.getState().project
    if (!project) throw new Error('No project is open.')
    return project.id
  }

  return {
    get: (itemId) => sceneControls.get(projectOf(itemId), itemId),
    set: (itemId, change) => {
      const projectId = projectOf(itemId)
      // What the toolkit holds is its own: the window keeps a copy, of what JSON carries.
      const problem = controlsProblem(change, itemId)
      if (problem !== null) throw new Error(`scene.controls.set: ${problem}`)
      const read = jsonBody(change)
      if (!read.ok) throw new Error(`scene.controls.set: ${read.problem}`)
      sceneControls.set(projectId, itemId, read.body as Parameters<UiHost['scene']['controls']['set']>[1])
    },
    on: (itemId, fn) => {
      part.check()
      return part.listen(
        sceneControls.subscribe((projectId, changed) => {
          if (changed !== itemId || store.getState().project?.id !== projectId) return
          try {
            fn(sceneControls.get(projectId, itemId))
          } catch (e) {
            console.error(e)
          }
        })
      )
    }
  }
}
