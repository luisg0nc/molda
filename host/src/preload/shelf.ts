// The shelf's part of the bridge. Channel names are those of src/main/ipc/shelf.ts.

import type { ShelfBridge } from '../shared/bridge/shelf'
import { invoke, subscribe } from './ipc'

export const shelfBridge: ShelfBridge = {
  shelf: {
    list: (projectId) => invoke('shelf:list', projectId),
    uses: () => invoke('shelf:uses'),
    use: (projectId, entry, item, replace) => invoke('shelf:use', projectId, entry, item, replace),
    remove: (entry) => invoke('shelf:remove', entry),
    changeFolder: () => invoke('shelf:changeFolder'),
    preview: (entry) => invoke('shelf:preview', entry),
    previewLeave: (entry) => invoke('shelf:previewLeave', entry),
    onChange: (cb) => subscribe('shelf:change', cb),
    onPreviewsAgain: (cb) => subscribe('shelf:previewsAgain', cb)
  }
}
