// The channels of folders a toolkit knows: folders:offers, folders:take, folders:leave, and to the window
// folders:offersChange. The window's yes is the person's.

import type { Folders } from '../folders'
import type { IpcSeam } from './seam'

export type FoldersDesk = Pick<Folders, 'offers' | 'take' | 'leave' | 'onChange'>

export function registerFoldersIpc({ handle, broadcast, openProject, mustBeOpen }: IpcSeam, folders: FoldersDesk): void {
  handle('folders:offers', (id: unknown) => folders.offers(openProject(id)?.id ?? ''))
  handle('folders:take', (id: unknown, toolkits: unknown) => folders.take(mustBeOpen(id).id, Array.isArray(toolkits) ? toolkits.map(String) : []))
  handle('folders:leave', (id: unknown) => folders.leave(mustBeOpen(id).id))
  folders.onChange((projectId, offers) => broadcast('folders:offersChange', { projectId, offers }))
}
