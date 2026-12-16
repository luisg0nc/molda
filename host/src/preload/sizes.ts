// The sizes' part of the bridge.

import type { SizesBridge } from '../shared/bridge/sizes'
import { invoke } from './ipc'

export const sizesBridge: SizesBridge = {
  sizes: {
    surface: (projectId, ref, build) => invoke('sizes:surface', projectId, ref, build),
    carry: (projectId, item, from, refs) => invoke('sizes:carry', projectId, item, from, refs),
    checkedBy: (projectId, size) => invoke('sizes:checkedBy', projectId, size),
    keep: (projectId, size, of, held, words) => invoke('sizes:keep', projectId, size, of, held, words)
  }
}
