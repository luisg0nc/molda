// The libraries' part of the bridge. Channel names are those of src/main/ipc/library.ts.

import type { LibraryBridge } from '../shared/bridge/library'
import { invoke, subscribe } from './ipc'

export const libraryBridge: LibraryBridge = {
  library: {
    sections: () => invoke('library:sections'),
    search: (toolkit, library, query) => invoke('library:search', toolkit, library, query),
    describe: (toolkit, library, entry) => invoke('library:describe', toolkit, library, entry),
    preview: (toolkit, library, entry) => invoke('library:preview', toolkit, library, entry),
    previewLeave: (toolkit, library, entry) => invoke('library:previewLeave', toolkit, library, entry),
    onChange: (cb) => subscribe('library:change', cb)
  }
}
