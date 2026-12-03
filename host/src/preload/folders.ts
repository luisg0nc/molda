// The part of the bridge for folders a toolkit knows. Channel names are those of src/main/ipc/folders.ts.

import type { FoldersBridge } from '../shared/bridge/folders'
import { invoke, subscribe } from './ipc'

export const foldersBridge: FoldersBridge = {
  folders: {
    offers: (projectId) => invoke('folders:offers', projectId),
    take: (projectId, toolkits) => invoke('folders:take', projectId, toolkits),
    leave: (projectId) => invoke('folders:leave', projectId),
    onOffers: (cb) => subscribe('folders:offersChange', cb)
  }
}
