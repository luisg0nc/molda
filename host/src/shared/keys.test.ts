import { expect, it } from 'vitest'
import { hint, KEYS, keyClashes, keyName, pressed, typed, which, type KeyRow } from './keys'

it('has no two rows on one key in one scope', () => {
  expect(keyClashes()).toEqual([])
  expect(new Set(KEYS.map((row) => row.id)).size).toBe(KEYS.length)
})

it('says what each row does in sentence case', () => {
  for (const row of KEYS) expect([row.id, /^[A-Z]/.test(row.does), row.keys.length > 0]).toEqual([row.id, true, true])
})

const extra = (keys: string[], scope: KeyRow['scope']): KeyRow => ({ id: 'menu.close', keys, does: 'Something else', scope })

it('finds a key given twice in one scope, and one heard everywhere that something else has too', () => {
  expect(keyClashes([extra(['Z'], 'menu'), extra(['Z'], 'menu')])).toEqual(['Z (menu)'])
  // A key of two scopes that are never live together is each one's own.
  expect(keyClashes([extra(['Z'], 'menu'), extra(['Z'], 'field')])).toEqual([])
  expect(keyClashes([extra(['?'], 'global'), extra(['?'], 'menu')])).toEqual(['? (global, menu)'])
})

it('names a key press as the table does', () => {
  expect(keyName({ key: 'v' })).toBe('V')
  expect(keyName({ key: '?', shiftKey: true })).toBe('?')
  expect(keyName({ key: 'Escape' })).toBe('Esc')
  expect(keyName({ key: 'ArrowLeft', shiftKey: true })).toBe('Shift+Left')
  expect(keyName({ key: 'Enter', shiftKey: true })).toBe('Shift+Enter')
  // A chord is named by the key's place, whatever character the layout and the modifiers make of it.
  expect(keyName({ key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+E')
})

it("has the chat's keys where the chat listens: the box, a card that asks, a field and a popover", () => {
  expect(KEYS.filter((r) => r.scope === 'composer').map((r) => r.id)).toEqual(['chat.send', 'chat.newline', 'chat.stop'])
  expect(pressed({ key: 'Enter' }, 'chat.send')).toBe(true)
  expect(pressed({ key: 'Enter', shiftKey: true }, 'chat.send')).toBe(false)
  expect(pressed({ key: 'Enter', shiftKey: true }, 'chat.newline')).toBe(true)
  expect(pressed({ key: 'c', code: 'KeyC', ctrlKey: true }, 'chat.stop')).toBe(true)
  expect(pressed({ key: 'Escape' }, 'chat.stop')).toBe(true)
  expect(pressed({ key: 'Enter' }, 'chat.allow')).toBe(true)
  expect(which({ key: '3' }, 'ask.option')).toBe(2)
  expect([pressed({ key: 'Enter' }, 'field.keep'), pressed({ key: 'Escape' }, 'field.leave'), pressed({ key: 'Escape' }, 'sheet.close')]).toEqual([true, true, true])
})

it("has the shelf's keys, in the room and in the drawer, with the rail's own and the one that opens the drawer", () => {
  expect(KEYS.filter((r) => r.scope === 'shelf').map((r) => [r.id, r.keys.join(' ')])).toEqual([
    ['shelf.filter', '/'],
    ['shelf.next', 'Down'],
    ['shelf.previous', 'Up'],
    ['shelf.enter', 'Enter'],
    ['shelf.remove', 'Delete'],
    ['shelf.back', 'Esc'],
    ['shelf.place', 'Ctrl+1 Ctrl+2 Ctrl+3 Ctrl+4 Ctrl+5 Ctrl+6 Ctrl+7 Ctrl+8 Ctrl+9']
  ])
  expect(KEYS.filter((r) => r.scope === 'rail').map((r) => [r.id, r.keys.join(' ')])).toEqual([['rail.next', 'Down'], ['rail.previous', 'Up']])
  expect(which({ key: '2', code: 'Digit2', ctrlKey: true }, 'shelf.place')).toBe(1)
  expect(pressed({ key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true }, 'shelf.open')).toBe(true)
  expect(KEYS.find((r) => r.id === 'shelf.open')!.scope).toBe('project')
  // Not a field's own key, so it is heard from the chat's box too.
  expect(typed('Ctrl+Shift+S')).toBe(false)
})

it('says which key of a row was pressed', () => {
  expect(which({ key: 'ArrowRight' }, 'menu.next')).toBe(1)
  expect(which({ key: 'x' }, 'menu.next')).toBe(-1)
  expect(which({ key: 'End' }, 'menu.ends')).toBe(1)
  // Shift with a key is that key where Shift with it has no row of its own; a chord is never anything but itself.
  expect(pressed({ key: 'Tab', shiftKey: true }, 'menu.close')).toBe(true)
  expect(pressed({ key: 'Escape', ctrlKey: true }, 'menu.close')).toBe(false)
  expect(hint('menu.close')).toBe('Esc')
})

it('knows what typing would take', () => {
  for (const key of ['V', '?', 'Esc', 'Enter', 'Shift+Enter', 'Left', 'Ctrl+C', 'Ctrl+R']) expect([key, typed(key)]).toEqual([key, true])
  for (const key of ['Ctrl+Shift+E', 'F6', 'Ctrl+`', 'F12']) expect([key, typed(key)]).toEqual([key, false])
})
