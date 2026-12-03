// The keys of the Export page, which are heard where the focus is: on a row of its table, or in the item under it. The
// rows of `shared/keys.ts` in the scope `export`.

import { pressed } from '../../shared/keys'

/** What a press on a row of the table asks for; null for nothing. */
export function rowKey(e: KeyboardEvent): 'next' | 'previous' | 'usual' | null {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return null
  if (pressed(e, 'export.next')) return 'next'
  if (pressed(e, 'export.previous')) return 'previous'
  // Held down, it makes nothing again.
  return !e.repeat && pressed(e, 'export.usual') ? 'usual' : null
}

/** Whether a press in the item under the table asks to go back to its row. What took the key first has it. */
export const leavesItem = (e: KeyboardEvent): boolean => !e.defaultPrevented && pressed(e, 'export.back')
