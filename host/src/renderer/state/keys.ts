// The table of keys (`shared/keys.ts`) as the window asks it: told the platform it runs on, so that a Mac hears and
// shows its own forms. Nothing else of the renderer asks the table which key a press is, or what a row's keys are.

import * as table from '../../shared/keys'
import { platform } from './platform'

export type { KeyId, KeyPress } from '../../shared/keys'

export const keyName = (e: table.KeyPress): string => table.keyName(e, platform())
export const which = (e: table.KeyPress, id: table.KeyId): number => table.which(e, id, platform())
export const pressed = (e: table.KeyPress, id: table.KeyId): boolean => table.pressed(e, id, platform())
export const hint = (id: table.KeyId, at = 0): string => table.hint(id, at, platform())
