import type { MenuItemConstructorOptions } from 'electron'
import { APP_TITLE } from '../shared/app'

/**
 * The menu a Mac is given, which no other platform has. It has to be there: Cmd+C, V, X and A reach a field only
 * through the Edit menu's roles, and Cmd+Q and Cmd+W through the other two. Closing the window quits.
 */
export function macMenuTemplate(): MenuItemConstructorOptions[] {
  return [
    {
      label: APP_TITLE,
      submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }]
    },
    {
      label: 'Edit',
      submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }]
    },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] }
  ]
}
