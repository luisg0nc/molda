// `host.items`' placing, where a toolkit's own items stand in the project, and what an item needs.

import type { MainHost, ProjectRef } from '@molda/sdk'
import { APP_TITLE } from '../../../shared/app'
import type { ProjectInfo } from '../../../shared/project'
import type { PartContext } from './part'

export function itemsPart({ manifest, parts, check, read, notOpen }: PartContext): Pick<MainHost['items'], 'place' | 'frame' | 'needs'> {
  const openFor = (project: ProjectRef): ProjectInfo => {
    check()
    const open = parts.project(project?.id as string)
    if (!open) throw new Error(`${APP_TITLE} has no items to give: ${notOpen(project)}.`)
    return open
  }
  return {
    place: async (project, itemId, frame) => parts.placeItem(openFor(project), itemId, frame, manifest.id),
    // A read: of a project whose long build goes on too, from within that build's run.
    frame: (project, itemId) => {
      check()
      const reading = read(project)
      if (!reading) throw new Error(`${APP_TITLE} has no items to give: ${notOpen(project)}.`)
      return reading.frame(itemId)
    },
    needs: async (project, itemId, build) => {
      const open = openFor(project)
      if (!parts.needs) throw new Error(`${APP_TITLE} answers no needs yet.`)
      return parts.needs.ask(open, itemId, build)
    }
  }
}
