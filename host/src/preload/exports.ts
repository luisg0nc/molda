// Exports' part of the bridge.

import type { ExportsBridge } from '../shared/bridge/exports'
import { invoke, subscribe } from './ipc'

export const exportsBridge: ExportsBridge = {
  exports: {
    page: (projectId) => invoke('exports:page', projectId),
    item: (projectId, item) => invoke('exports:item', projectId, item),
    usual: (projectId, item) => invoke('exports:usual', projectId, item),
    saved: (projectId) => invoke('exports:saved', projectId),
    make: (projectId, ask) => invoke('exports:make', projectId, ask),
    save: (projectId, ask) => invoke('exports:save', projectId, ask),
    unsave: (projectId, savedId) => invoke('exports:unsave', projectId, savedId),
    keepUpToDate: (projectId, savedId, on) => invoke('exports:keepUpToDate', projectId, savedId, on),
    run: (projectId, item) => invoke('exports:run', projectId, item),
    replace: (projectId, savedId, name, seen) => invoke('exports:replace', projectId, savedId, name, seen),
    replaceAll: (projectId, savedId, files) => invoke('exports:replaceAll', projectId, savedId, files),
    removeFile: (projectId, savedId, name, seen) => invoke('exports:removeFile', projectId, savedId, name, seen),
    keep: (projectId, setId, kept) => invoke('exports:keep', projectId, setId, kept),
    remove: (projectId, setId) => invoke('exports:remove', projectId, setId),
    show: (projectId, what) => invoke('exports:show', projectId, what),
    onChange: (cb) => subscribe('exports:change', cb)
  }
}
