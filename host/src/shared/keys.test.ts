import { expect, it } from 'vitest'
import { hint, KEYS, keyClashes, keyName, keysOn, pressed, typed, which, type KeyPress, type KeyRow } from './keys'

it('has no two rows on one key in one scope, on Linux or on a Mac', () => {
  expect(keyClashes(KEYS, 'linux')).toEqual([])
  expect(keyClashes(KEYS, 'darwin')).toEqual([])
  expect(new Set(KEYS.map((row) => row.id)).size).toBe(KEYS.length)
})

it("has the menu of a project's card in the Projects room on the keys of the Map card's, in a scope of its own", () => {
  const board = KEYS.find((r) => r.id === 'board.menu')!
  const card = KEYS.find((r) => r.id === 'projects.menu')!
  expect(card.scope).toBe('projects')
  expect(card.keys).toEqual(board.keys)
  expect(which({ key: 'F10', shiftKey: true, code: 'F10' }, 'projects.menu', 'linux')).toBe(0)
  expect(pressed({ key: 'ContextMenu' }, 'projects.menu', 'linux')).toBe(true)
  expect(pressed({ key: 'F10' }, 'projects.menu', 'linux')).toBe(false)
})

it('says what each row does in sentence case', () => {
  for (const row of KEYS) expect([row.id, /^[A-Z]/.test(row.does), row.keys.length > 0]).toEqual([row.id, true, true])
})

const extra = (keys: string[], scope: KeyRow['scope'], mac?: string[]): KeyRow => ({ id: 'menu.close', keys, does: 'Something else', scope, ...(mac ? { mac } : {}) })

it('finds a key given twice in one scope, and one heard everywhere that something else has too', () => {
  expect(keyClashes([extra(['Z'], 'menu'), extra(['Z'], 'menu')], 'linux')).toEqual(['Z (menu)'])
  // A key of two scopes that are never live together is each one's own.
  expect(keyClashes([extra(['Z'], 'menu'), extra(['Z'], 'field')], 'linux')).toEqual([])
  expect(keyClashes([extra(['?'], 'global'), extra(['?'], 'menu')], 'linux')).toEqual(['? (global, menu)'])
  // On a Mac it is the Mac's forms that may not meet.
  const rows = [extra(['Ctrl+J'], 'menu', ['Cmd+J']), extra(['Ctrl+K'], 'menu', ['Cmd+J'])]
  expect(keyClashes(rows, 'linux')).toEqual([])
  expect(keyClashes(rows, 'darwin')).toEqual(['Cmd+J (menu)'])
})

it('names a key press as the table does', () => {
  for (const platform of ['linux', 'darwin']) {
    expect(keyName({ key: 'v' }, platform)).toBe('V')
    expect(keyName({ key: '?', shiftKey: true }, platform)).toBe('?')
    expect(keyName({ key: 'Escape' }, platform)).toBe('Esc')
    expect(keyName({ key: 'ArrowLeft', shiftKey: true }, platform)).toBe('Shift+Left')
    expect(keyName({ key: 'Enter', shiftKey: true }, platform)).toBe('Shift+Enter')
    // A chord is named by the key's place, whatever character the layout and the modifiers make of it.
    expect(keyName({ key: 'E', code: 'KeyE', ctrlKey: true, shiftKey: true }, platform)).toBe('Ctrl+Shift+E')
  }
})

it("names the Command key Cmd on a Mac, and as before elsewhere", () => {
  const press = { key: 's', code: 'KeyS', metaKey: true, shiftKey: true }
  expect(keyName(press, 'darwin')).toBe('Cmd+Shift+S')
  expect(keyName(press, 'linux')).toBe('Meta+Shift+S')
})

it("has the chat's keys where the chat listens: the box, a card that asks, a field and a popover", () => {
  expect(KEYS.filter((r) => r.scope === 'composer').map((r) => r.id)).toEqual(['chat.send', 'chat.newline', 'chat.stop'])
  expect(pressed({ key: 'Enter' }, 'chat.send', 'linux')).toBe(true)
  expect(pressed({ key: 'Enter', shiftKey: true }, 'chat.send', 'linux')).toBe(false)
  expect(pressed({ key: 'Enter', shiftKey: true }, 'chat.newline', 'linux')).toBe(true)
  expect(pressed({ key: 'c', code: 'KeyC', ctrlKey: true }, 'chat.stop', 'linux')).toBe(true)
  expect(pressed({ key: 'Escape' }, 'chat.stop', 'linux')).toBe(true)
  expect(pressed({ key: 'Enter' }, 'chat.allow', 'linux')).toBe(true)
  expect(which({ key: '3' }, 'ask.option', 'linux')).toBe(2)
  expect([pressed({ key: 'Enter' }, 'field.keep', 'linux'), pressed({ key: 'Escape' }, 'field.leave', 'linux'), pressed({ key: 'Escape' }, 'sheet.close', 'linux')]).toEqual([true, true, true])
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
  expect(which({ key: '2', code: 'Digit2', ctrlKey: true }, 'shelf.place', 'linux')).toBe(1)
  expect(pressed({ key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true }, 'shelf.open', 'linux')).toBe(true)
  expect(KEYS.find((r) => r.id === 'shelf.open')!.scope).toBe('project')
  // Not a field's own key, so it is heard from the chat's box too.
  expect(typed('Ctrl+Shift+S')).toBe(false)
  expect(typed('Cmd+Shift+S')).toBe(false)
})

it("opens the project's panel by a chord that is no field's own, on Linux and on a Mac", () => {
  expect(KEYS.find((r) => r.id === 'project.panel')!.scope).toBe('project')
  expect(pressed({ key: 'P', code: 'KeyP', ctrlKey: true, shiftKey: true }, 'project.panel', 'linux')).toBe(true)
  expect(pressed({ key: 'p', code: 'KeyP', metaKey: true, shiftKey: true }, 'project.panel', 'darwin')).toBe(true)
  // Without Shift it is the picker's.
  expect(pressed({ key: 'p', code: 'KeyP', ctrlKey: true }, 'project.panel', 'linux')).toBe(false)
  expect([typed('Ctrl+Shift+P'), typed('Cmd+Shift+P')]).toEqual([false, false])
})

it('says which key of a row was pressed', () => {
  expect(which({ key: 'ArrowRight' }, 'menu.next', 'linux')).toBe(1)
  expect(which({ key: 'x' }, 'menu.next', 'linux')).toBe(-1)
  expect(which({ key: 'End' }, 'menu.ends', 'linux')).toBe(1)
  // Shift with a key is that key where Shift with it has no row of its own; a chord is never anything but itself.
  expect(pressed({ key: 'Tab', shiftKey: true }, 'menu.close', 'linux')).toBe(true)
  expect(pressed({ key: 'Escape', ctrlKey: true }, 'menu.close', 'linux')).toBe(false)
  expect(hint('menu.close', 0, 'linux')).toBe('Esc')
})

it('knows what typing would take', () => {
  for (const key of ['V', '?', 'Esc', 'Enter', 'Shift+Enter', 'Left', 'Ctrl+C', 'Ctrl+R']) expect([key, typed(key)]).toEqual([key, true])
  for (const key of ['Ctrl+Shift+E', 'F6', 'Ctrl+`', 'F12', 'Cmd+P', 'Cmd+Enter']) expect([key, typed(key)]).toEqual([key, false])
})

it('on linux every row reads as before', () => {
  expect(KEYS.map((r) => `${r.id} [${r.scope}]: ${r.keys.map((_, i) => hint(r.id, i, 'linux')).join(' ')}`)).toEqual([
    'project.panel [project]: Ctrl+Shift+P',
    'picker.open [project]: Ctrl+P',
    'picker.next [picker]: Down',
    'picker.previous [picker]: Up',
    'view.select [view]: V',
    'view.pin [view]: P',
    'view.leave [view]: Esc',
    'view.section [view]: S',
    'view.measure [view]: M',
    'view.explode [view]: E',
    'view.iso [view]: 1',
    'view.front [view]: 2',
    'view.right [view]: 3',
    'view.top [view]: 4',
    'view.projection [view]: O',
    'view.fit [view]: F',
    'view.parts [view]: L',
    'view.display [view]: D',
    'view.ground [view]: G',
    'view.keys [view]: ?',
    'builds.next [builds]: Down',
    'builds.previous [builds]: Up',
    'builds.ends [builds]: Home End',
    'builds.compare [builds]: C',
    'builds.back [builds]: G',
    'builds.fold [builds]: Esc',
    'chat.send [composer]: Enter',
    'chat.newline [composer]: Shift+Enter',
    'chat.stop [composer]: Esc Ctrl+C',
    'chat.allow [ask]: Enter',
    'ask.option [ask]: 1 2 3 4 5 6 7 8 9',
    'start.send [start]: Enter',
    'start.newline [start]: Shift+Enter',
    'field.keep [field]: Enter',
    'field.leave [field]: Esc',
    'sheet.close [sheet]: Esc',
    'tabs.previous [tabs]: Left',
    'tabs.next [tabs]: Right',
    'menu.next [menu]: Down Right',
    'menu.previous [menu]: Up Left',
    'menu.ends [menu]: Home End',
    'menu.close [menu]: Esc Tab',
    'export.next [export]: Down',
    'export.previous [export]: Up',
    'export.usual [export]: M',
    'export.back [export]: Esc',
    'board.in [board]: + =',
    'board.out [board]: -',
    'board.fit [board]: 1',
    'board.full [board]: 0',
    'board.move [board]: Left Right Up Down',
    'board.new [board]: N',
    'board.link [board]: L',
    'board.rebuild [board]: R',
    'board.menu [board]: Shift+F10 ContextMenu',
    'board.words [board]: F2',
    'board.drop [board]: Esc',
    'brief.next [brief]: J',
    'brief.previous [brief]: K',
    'entry.edit [entry]: E',
    'entry.remove [entry]: Delete',
    'entry.adopt [entry]: M',
    'form.add [form]: Ctrl+Enter',
    'form.close [form]: Esc',
    'shelf.open [project]: Ctrl+Shift+S',
    'shelf.filter [shelf]: /',
    'shelf.next [shelf]: Down',
    'shelf.previous [shelf]: Up',
    'shelf.enter [shelf]: Enter',
    'shelf.remove [shelf]: Delete',
    'shelf.back [shelf]: Esc',
    'shelf.place [shelf]: Ctrl+1 Ctrl+2 Ctrl+3 Ctrl+4 Ctrl+5 Ctrl+6 Ctrl+7 Ctrl+8 Ctrl+9',
    'rail.next [rail]: Down',
    'rail.previous [rail]: Up',
    'projects.menu [projects]: Shift+F10 ContextMenu'
  ])
})

it('on darwin Ctrl+P is Cmd+P', () => {
  expect(hint('picker.open', 0, 'darwin')).toBe('Cmd+P')
  expect(pressed({ key: 'p', code: 'KeyP', metaKey: true }, 'picker.open', 'darwin')).toBe(true)
  // Ctrl+P is the field's own there: the line above.
  expect(pressed({ key: 'p', code: 'KeyP', ctrlKey: true }, 'picker.open', 'darwin')).toBe(false)
  expect(pressed({ key: 'p', code: 'KeyP', metaKey: true }, 'picker.open', 'linux')).toBe(false)
})

it('on darwin each row that has Ctrl on Linux says its own form', () => {
  const held = KEYS.filter((r) => r.keys.some((key) => key.includes('Ctrl+')))
  expect(held.map((r) => [r.id, keysOn(r, 'darwin').join(' ')])).toEqual([
    ['project.panel', 'Cmd+Shift+P'],
    ['picker.open', 'Cmd+P'],
    // Cmd+C is copy.
    ['chat.stop', 'Esc Ctrl+C'],
    ['form.add', 'Cmd+Enter'],
    ['shelf.open', 'Cmd+Shift+S'],
    ['shelf.place', 'Cmd+1 Cmd+2 Cmd+3 Cmd+4 Cmd+5 Cmd+6 Cmd+7 Cmd+8 Cmd+9']
  ])
  expect(held.filter((r) => r.mac === undefined).map((r) => r.id)).toEqual([])
  // A handler goes by a key's place in its row, so each place has its key on a Mac too, and more only after them.
  for (const r of held) expect([r.id, keysOn(r, 'darwin').length]).toEqual([r.id, r.keys.length])
})

it('on darwin what removes with Delete removes with Backspace too, which is what the delete key of a Mac sends', () => {
  const others = KEYS.filter((r) => r.mac !== undefined && !r.keys.some((key) => key.includes('Ctrl+')))
  expect(others.map((r) => [r.id, r.keys.join(' '), keysOn(r, 'darwin').join(' ')])).toEqual([
    ['entry.remove', 'Delete', 'Delete Backspace'],
    ['shelf.remove', 'Delete', 'Delete Backspace']
  ])
  for (const id of ['entry.remove', 'shelf.remove'] as const) {
    expect([pressed({ key: 'Delete' }, id, 'darwin'), pressed({ key: 'Backspace' }, id, 'darwin'), pressed({ key: 'Backspace' }, id, 'linux')]).toEqual([true, true, false])
    expect(pressed({ key: 'Backspace', metaKey: true }, id, 'darwin')).toBe(false)
  }
})

it('on darwin a chord is heard as it is shown', () => {
  expect(pressed({ key: 'Enter', metaKey: true }, 'form.add', 'darwin')).toBe(true)
  expect(pressed({ key: 's', code: 'KeyS', metaKey: true, shiftKey: true }, 'shelf.open', 'darwin')).toBe(true)
  expect(which({ key: '2', code: 'Digit2', metaKey: true }, 'shelf.place', 'darwin')).toBe(1)
  expect(which({ key: 'c', code: 'KeyC', ctrlKey: true }, 'chat.stop', 'darwin')).toBe(1)
})

/** What macOS or the app's menu owns, as a press and as the table would write it. */
const OWNED: ReadonlyArray<readonly [string, KeyPress]> = (
  [
    ['Q', 'q', 'KeyQ'],
    ['W', 'w', 'KeyW'],
    ['H', 'h', 'KeyH'],
    ['M', 'm', 'KeyM'],
    ['C', 'c', 'KeyC'],
    ['V', 'v', 'KeyV'],
    ['X', 'x', 'KeyX'],
    ['A', 'a', 'KeyA'],
    ['Z', 'z', 'KeyZ'],
    ['Shift+Z', 'Z', 'KeyZ'],
    [',', ',', 'Comma'],
    ['Space', ' ', 'Space'],
    ['Tab', 'Tab', 'Tab'],
    ['`', '`', 'Backquote']
  ] as const
).map(([name, key, code]) => [`Cmd+${name}`, { key, code, metaKey: true, shiftKey: name.startsWith('Shift+') }])

it('no darwin row takes a key macOS or the menu owns', () => {
  for (const [name, press] of OWNED) {
    // The press is the one the list means.
    expect(keyName(press, 'darwin')).toBe(name)
    expect([name, KEYS.filter((r) => keysOn(r, 'darwin').includes(name) || pressed(press, r.id, 'darwin')).map((r) => r.id)]).toEqual([name, []])
  }
})
