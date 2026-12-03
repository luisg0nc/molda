// `host.scene`'s views: a picture of one, and taking the person to one, with scene controls.

import type { MainHost, ProjectRef } from '@molda/sdk'
import { APP_TITLE } from '../../../shared/app'
import type { ProjectInfo } from '../../../shared/project'
import type { SceneViews } from '../../sceneViews'
import { notBuilt, type PartContext } from './part'

export function scenePart(part: PartContext): Pick<MainHost['scene'], 'look' | 'show'> {
  const { id } = part.manifest

  /** What the app does it with, or the refusal of a host that has not got it. */
  const viewing = (what: string): SceneViews => part.parts.viewing ?? notBuilt(part, what)

  const openFor = (project: ProjectRef): ProjectInfo => {
    const open = part.parts.project(project?.id as string)
    if (!open) throw new Error(`${APP_TITLE} has no view to give: no project ${JSON.stringify(project?.id)} is open.`)
    return open
  }

  /**
   * A show says that Claude is showing, so it is taken from a call of the session's alone: one of the toolkit's tools
   * has to be running.
   */
  const inCall = (projectId: string): void => {
    part.check()
    if (!part.parts.calls.running(id, projectId)) throw new Error(`scene.show is for a tool call of the session: ${id} has none running.`)
  }

  return {
    look: async (project, spec) => {
      part.check()
      return viewing('scene.look').look(openFor(project), spec)
    },
    show: async (project, spec) => {
      const projectId = project?.id as string
      inCall(projectId)
      // Looked at again before the window is asked: the call may have ended while the app looked at what was asked.
      await viewing('scene.show').show(openFor(project), spec, () => inCall(projectId))
    }
  }
}
