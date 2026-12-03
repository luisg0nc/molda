// Go back's part of the bridge.

import type { GoBackBridge } from '../shared/bridge/goBack'
import { invoke } from './ipc'

export const goBackBridge: GoBackBridge = {
  goBack: {
    plan: (projectId, itemId, number) => invoke('goBack:plan', projectId, itemId, number),
    go: (projectId, itemId, number) => invoke('goBack:go', projectId, itemId, number)
  }
}
