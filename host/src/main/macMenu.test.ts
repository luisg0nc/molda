import type { MenuItemConstructorOptions } from 'electron'
import { describe, expect, it } from 'vitest'
import { macMenuTemplate } from './macMenu'

const menus = macMenuTemplate()
/** The roles of a menu's rows, its separators left out. */
const roles = (label: string): string[] =>
  (menus.find((menu) => menu.label === label)?.submenu as MenuItemConstructorOptions[]).flatMap((row) => (row.role ? [row.role] : []))

describe("the Mac's menu", () => {
  it('is three: the app, Edit and Window', () => {
    expect(menus.map((menu) => menu.label)).toEqual(['MOLDA', 'Edit', 'Window'])
  })

  it('has the app menu named MOLDA, with about, hide, hide others, show all and quit', () => {
    expect(roles('MOLDA')).toEqual(['about', 'hide', 'hideOthers', 'unhide', 'quit'])
  })

  it('has the Edit roles undo, redo, cut, copy, paste and selectAll, without which no field would copy or paste', () => {
    expect(roles('Edit')).toEqual(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'])
  })

  it('has minimize and close under Window', () => {
    expect(roles('Window')).toEqual(['minimize', 'close'])
  })

  it('has nothing in it but roles and separators: macOS does each one itself', () => {
    const rows = menus.flatMap((menu) => menu.submenu as MenuItemConstructorOptions[])
    expect(rows.filter((row) => !row.role && row.type !== 'separator')).toEqual([])
  })
})
