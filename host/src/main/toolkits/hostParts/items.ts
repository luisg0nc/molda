// `host.items`' placing: where a toolkit's own items stand in the project.

import type { MainHost, ProjectRef } from '@molda/sdk'
import { APP_TITLE } from '../../../shared/app'
import type { ProjectInfo } from '../../../shared/project'
import type { PartContext } from './part'

export function itemsPart({ manifest, parts, check }: PartContext): Pick<MainHost['items'], 'place' | 'frame'> {
  const openFor = (project: ProjectRef): ProjectInfo => {
    check()
    const open = parts.project(project?.id as string)
    if (!open) throw new Error(`${APP_TITLE} has no items to give: no project ${JSON.stringify(project?.id)} is open.`)
    return open
  }
  return {
    place: async (project, itemId, frame) => parts.placeItem(openFor(project), itemId, frame, manifest.id),
    frame: (project, itemId) => parts.itemFrame(openFor(project), itemId)
  }
}
