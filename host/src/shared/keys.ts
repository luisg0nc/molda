/**
 * The one table of keys. Every key the window listens to is a row here: the handlers ask `pressed` or `which`
 * with the row's id and never name a key themselves, and the buttons and tooltips take their key from `hint`.
 * A new key is added here first.
 *
 * A key is written as it is read: `V`, `?`, `Esc`, `Enter`, `Tab`, `Left`, `F12`, and with what is held
 * before it, `Ctrl+Shift+E`, `Shift+Enter`. `keyName` gives that of a key press.
 *
 * A row that has `Ctrl` says its form on a Mac too (darwin), which is read there in place of `keys`: `Cmd` where
 * that is the Mac's habit, `Ctrl` kept where `Cmd` would take a key of macOS or of the app's menu (`keys.test.ts`
 * has the list). A row that removes with `Delete` takes `Backspace` there too, which is what the key marked delete
 * on a Mac sends. The functions here are told the platform; in the window `renderer/state/keys.ts` tells them.
 */

/**
 * Where a key is listened to. Two rows of one scope would answer the same press.
 * - `global`: everywhere, also while typing. Nobody else may have such a key.
 * - `composer`: in the box a chat prompt is written in. `ask`: on a card of the chat that asks the person.
 * - `tabs`: on a focused room in the bar, or a focused tab. `field`, `menu`, `sheet`: in a field, an open menu, a popover or a question.
 * - `start`: in the box of words of "What are you making?".
 * - `view`: on a page with a view, outside a field, a list, a menu and a dialog (`ui/viewKeys.ts`). A toolkit's scene
 *   tool is given no key of these (`sceneTools.ts`).
 * - `board`: with the focus on the Map's board, or on something on it that is no field.
 * - `builds`: with the focus in the open strip of builds at an item page's foot.
 * - `export`: with the focus on a row of the Export page's table, or in the item under it (`ui/exportKeys.ts`).
 * - `project`: anywhere in a project, but not while something is typed in a field other than that of what the key
 *   brings up (the item picker, the project's panel).
 *   `picker`: in the item picker's field.
 * - `entry`: with the focus on an entry of the brief, or on something on it that is no field and no list.
 *   `brief`: on the Brief page, outside a field, a list, a menu and a dialog. `form`: in the form of a new entry.
 * - `shelf`: in the Shelf room and in the shelf's drawer over a project, outside a menu and a question
 *   (`ui/shelf/keys.ts`, which says on what each is heard). The drawer keeps its Escape to itself.
 *   `rail`: on a place in the room's rail, a list that runs downwards.
 * - `projects`: with the focus on a project's card in the Projects room, outside its menu and its questions.
 */
export type KeyScope = 'global' | 'composer' | 'ask' | 'tabs' | 'start' | 'field' | 'menu' | 'sheet' | 'view' | 'board' | 'builds' | 'export' | 'project' | 'picker' | 'entry' | 'brief' | 'form' | 'shelf' | 'rail' | 'projects'

interface Row<Id extends string> {
  id: Id
  keys: readonly string[]
  /** What the key does. */
  does: string
  scope: KeyScope
  /** The keys on a Mac, where they are others: one in the place of each of `keys`, and any a Mac has more after them. */
  mac?: readonly string[]
}

const row = <Id extends string>(id: Id, keys: readonly string[], does: string, scope: KeyScope, mac?: readonly string[]): Row<Id> => ({ id, keys, does, scope, ...(mac ? { mac } : {}) })

const ROWS = [
  row('project.panel', ['Ctrl+Shift+P'], "In a project: its panel, under its name in the bar; again, put it away", 'project', ['Cmd+Shift+P']),
  row('picker.open', ['Ctrl+P'], 'In a project: go to an item, in the picker; again, put it away', 'project', ['Cmd+P']),
  row('picker.next', ['Down'], 'Item picker, and "Link to…": the next item', 'picker'),
  row('picker.previous', ['Up'], 'Item picker, and "Link to…": the one before', 'picker'),

  row('view.select', ['V'], 'Select: a click takes what is under the pointer', 'view'),
  row('view.pin', ['P'], 'Pin: while it is held, a click on something puts a pin there', 'view'),
  row('view.leave', ['Esc'], 'Back to Select; with Select in hand, back from Show only (while something of a view is dragged, it ends the drag)', 'view'),
  row('view.section', ['S'], 'In 3D: Section, a cut across what is drawn; again, turn it off', 'view'),
  row('view.measure', ['M'], 'In 3D: Measure, while it is held a click on a face takes a size from it', 'view'),
  row('view.explode', ['E'], 'In 3D: Explode, the parts or items moved apart; again, put them back', 'view'),

  row('view.iso', ['1'], 'In 3D: the Iso view of all that is drawn', 'view'),
  row('view.front', ['2'], 'In 3D: the Front view', 'view'),
  row('view.right', ['3'], 'In 3D: the Right view', 'view'),
  row('view.top', ['4'], 'In 3D: the Top view', 'view'),
  row('view.projection', ['O'], 'In 3D: perspective or orthographic', 'view'),
  row('view.fit', ['F'], 'In 3D: fit what is selected in view; again, or with nothing selected, all of it', 'view'),
  row('view.parts', ['L'], 'The tree of parts, or in the Assembly of items: fold it or open it', 'view'),
  row('view.display', ['D'], 'In 3D: open or close the Display card, with the background and the style', 'view'),
  row('view.ground', ['G'], 'In 3D: the next background: floor grid, pattern, plain', 'view'),
  row('view.keys', ['?'], 'This sheet of keys', 'view'),

  row('builds.next', ['Down'], 'Build history: the row below, an older build', 'builds'),
  row('builds.previous', ['Up'], 'Build history: the row above, a newer build', 'builds'),
  row('builds.ends', ['Home', 'End'], 'Build history: the newest or the oldest', 'builds'),
  row('builds.compare', ['C'], 'Build history: compare the row with the good build before it', 'builds'),
  row('builds.back', ['G'], 'Build history: go back to the build of the row, after its question', 'builds'),
  row('builds.fold', ['Esc'], 'Build history: fold it, and back to its line', 'builds'),

  row('chat.send', ['Enter'], 'Chat: send the prompt', 'composer'),
  row('chat.newline', ['Shift+Enter'], 'Chat: a new line in the prompt, not a send', 'composer'),
  // Ctrl on a Mac too: Cmd+C is copy, and Ctrl+C is what stops in a Mac's terminal.
  row('chat.stop', ['Esc', 'Ctrl+C'], 'Chat: stop the turn while Claude Code works (Ctrl+C with nothing selected in the box)', 'composer', ['Esc', 'Ctrl+C']),
  row('chat.allow', ['Enter'], 'Chat: allow what the card in focus asks (in its reason field, Enter denies)', 'ask'),
  row('ask.option', ['1', '2', '3', '4', '5', '6', '7', '8', '9'], 'Ask: the option of that number picks or toggles it on a question Claude Code asks', 'ask'),

  row('start.send', ['Enter'], 'New project: start, from the box of words', 'start'),
  row('start.newline', ['Shift+Enter'], 'New project: a new line in the words, not a start', 'start'),

  row('field.keep', ['Enter'], 'Field: keep what was typed', 'field'),
  row('field.leave', ['Esc'], 'Field: leave it as it was', 'field'),
  row('sheet.close', ['Esc'], 'Popover or question: put it away', 'sheet'),

  row('tabs.previous', ['Left'], 'On a room in the bar, or a tab: the one before', 'tabs'),
  row('tabs.next', ['Right'], 'On a room in the bar, or a tab: the next one', 'tabs'),

  row('menu.next', ['Down', 'Right'], 'Menu: the next item', 'menu'),
  row('menu.previous', ['Up', 'Left'], 'Menu: the one before', 'menu'),
  row('menu.ends', ['Home', 'End'], 'Menu: the first or the last', 'menu'),
  row('menu.close', ['Esc', 'Tab'], 'Menu: close it', 'menu'),

  row('export.next', ['Down'], "Export's table, on a row: the next row", 'export'),
  row('export.previous', ['Up'], "Export's table, on a row: the row before", 'export'),
  row('export.usual', ['M'], "Export's table, on a row: Make usual", 'export'),
  row('export.back', ['Esc'], "Export: from the item under the table, back to its row", 'export'),

  row('board.in', ['+', '='], "Map's board: zoom in", 'board'),
  row('board.out', ['-'], "Map's board: zoom out", 'board'),
  row('board.fit', ['1'], "Map's board: fit all of it", 'board'),
  row('board.full', ['0'], "Map's board: 100 %", 'board'),
  row('board.move', ['Left', 'Right', 'Up', 'Down'], "Map's board: move over it", 'board'),
  row('board.new', ['N'], "Map's board: New item, the ghost card's form", 'board'),
  row('board.link', ['L'], 'Map\'s board, on a card: "Link to…", a link from it to another item', 'board'),
  row('board.rebuild', ['R'], "Map's board, on the card of an item that builds: build it again", 'board'),
  row('board.menu', ['Shift+F10', 'ContextMenu'], "Map's board, on a card or a link's tag: its menu", 'board'),
  row('board.words', ['F2'], "Map's board, on a link's tag: edit its words", 'board'),
  row('board.drop', ['Esc'], "Map's board: let go of a link that is being dragged", 'board'),

  row('brief.next', ['J'], 'Brief page: the next entry', 'brief'),
  row('brief.previous', ['K'], 'Brief page: the entry before', 'brief'),
  row('entry.edit', ['E'], 'On an entry of the brief: edit its words, when they are yours', 'entry'),
  row('entry.remove', ['Delete'], 'On an entry of the brief: remove it, after a yes', 'entry', ['Delete', 'Backspace']),
  row('entry.adopt', ['M'], "On an entry of the brief that is Claude's, but a question: make it yours", 'entry'),
  row('form.add', ['Ctrl+Enter'], 'New entry of the brief: add it', 'form', ['Cmd+Enter']),
  row('form.close', ['Esc'], 'New entry of the brief: close the form', 'form'),

  row('shelf.open', ['Ctrl+Shift+S'], 'In a project: the shelf, in a drawer over the chat; again, put it away', 'project', ['Cmd+Shift+S']),
  row('shelf.filter', ['/'], "Shelf: to the filter, or the library's search", 'shelf'),
  row('shelf.next', ['Down'], 'Shelf: the next entry, from the filter or the list', 'shelf'),
  row('shelf.previous', ['Up'], 'Shelf: the entry before', 'shelf'),
  row('shelf.enter', ['Enter'], "Shelf, in the filter or on an entry: in the room, into the pane; in the drawer, into the entry's leaf", 'shelf'),
  row('shelf.remove', ['Delete'], 'Shelf room, on an entry: remove it, after a yes', 'shelf', ['Delete', 'Backspace']),
  row('shelf.back', ['Esc'], "Shelf: in the drawer, from an entry's leaf back to its row, then clear the filter's words, then put it away; in the room, clear the filter's words, then back to the list", 'shelf'),
  row('shelf.place', ['Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4', 'Ctrl+5', 'Ctrl+6', 'Ctrl+7', 'Ctrl+8', 'Ctrl+9'], 'Shelf: the shelf, or the library of that number', 'shelf', ['Cmd+1', 'Cmd+2', 'Cmd+3', 'Cmd+4', 'Cmd+5', 'Cmd+6', 'Cmd+7', 'Cmd+8', 'Cmd+9']),
  row('rail.next', ['Down'], "Shelf room's rail: the next place", 'rail'),
  row('rail.previous', ['Up'], "Shelf room's rail: the place before", 'rail'),

  row('projects.menu', ['Shift+F10', 'ContextMenu'], "Projects room, on a project's card: its menu", 'projects')
] as const

export type KeyId = (typeof ROWS)[number]['id']
export type KeyRow = Row<KeyId>

/** Every row. */
export const KEYS: readonly KeyRow[] = ROWS

/** The keys of a row on a platform, as Node names one. */
export const keysOn = (r: KeyRow, platform: string): readonly string[] => (platform === 'darwin' ? (r.mac ?? r.keys) : r.keys)

/** Scopes whose keys are heard whatever else is listening: no other row may have one of them. */
const ALONE: readonly KeyScope[] = ['global']

/**
 * The keys two rows would both answer to, as `Z (menu)`: two rows of one scope, or a key heard everywhere that a
 * row of another scope has too, as `? (global, menu)`. Empty when the table is sound.
 */
export function keyClashes(rows: readonly KeyRow[], platform: string): string[] {
  const seen = new Set<string>()
  const clashes = new Set<string>()
  for (const r of rows) {
    for (const key of keysOn(r, platform)) {
      const where = `${key} (${r.scope})`
      if (seen.has(where)) clashes.add(where)
      seen.add(where)
    }
  }
  for (const alone of rows.filter((r) => ALONE.includes(r.scope))) {
    for (const other of rows) {
      if (other.scope === alone.scope) continue
      for (const key of keysOn(alone, platform)) if (keysOn(other, platform).includes(key) && !ALONE.includes(other.scope)) clashes.add(`${key} (${alone.scope}, ${other.scope})`)
    }
  }
  return [...clashes]
}

/** What a handler knows of a key press: a `KeyboardEvent` or React's. */
export interface KeyPress {
  key: string
  code?: string
  ctrlKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
  metaKey?: boolean
}

const WORDS: Record<string, string> = { Escape: 'Esc', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', ' ': 'Space' }

/**
 * A key press as the table writes it. A letter is its capital whatever Shift does. Within a chord the key is
 * named by its place on the keyboard where that is known: with Ctrl held, the character a key gives is no
 * longer its letter. The Command key of a Mac is `Cmd`; the same key anywhere else, `Meta`.
 */
export function keyName(e: KeyPress, platform: string): string {
  const chord = e.ctrlKey === true || e.altKey === true || e.metaKey === true
  const placed = chord && e.code ? (/^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? (e.code === 'Backquote' ? '`' : undefined)) : undefined
  const base = placed ?? WORDS[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key)
  // Shift is part of the name only where it is not already in the character: `?` is not `Shift+/`.
  const shift = e.shiftKey === true && (chord || base.length > 1)
  const meta = platform === 'darwin' ? 'Cmd+' : 'Meta+'
  return `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.metaKey ? meta : ''}${shift ? 'Shift+' : ''}${base}`
}

const BY_ID = new Map<KeyId, KeyRow>(KEYS.map((r) => [r.id, r]))

/**
 * Which key of a row a press is: its place among the row's keys, or -1. Shift held with a key, and nothing
 * else, is that key, unless Shift with it is a row of its own where this one is listened to. A chord is never anything but itself. A row that names a figure with Shift (`Shift+1`) hears
 * that key whatever character the layout gives it (`!`, `1`, `&`): the figure's key is told by its place, in this row
 * only, so that the character itself (`/` is Shift+7 on some layouts) keeps its name everywhere else.
 */
export function which(e: KeyPress, id: KeyId, platform: string): number {
  const r = BY_ID.get(id)!
  const keys = keysOn(r, platform)
  if (e.shiftKey === true && e.ctrlKey !== true && e.altKey !== true && e.metaKey !== true && e.code) {
    const figure = /^Digit(\d)$/.exec(e.code)?.[1]
    const placed = figure === undefined ? -1 : keys.indexOf(`Shift+${figure}`)
    if (placed >= 0) return placed
  }
  const name = keyName(e, platform)
  const at = keys.indexOf(name)
  if (at >= 0 || !name.startsWith('Shift+')) return at
  if (KEYS.some((other) => other.scope === r.scope && keysOn(other, platform).includes(name))) return -1
  return keys.indexOf(name.replace('Shift+', ''))
}

/** Whether a press is a key of the row. */
export function pressed(e: KeyPress, id: KeyId, platform: string): boolean {
  return which(e, id, platform) >= 0
}

/** A key of a row, as a button or a tooltip shows it: the one at a place among the row's. */
export function hint(id: KeyId, at: number, platform: string): string {
  return keysOn(BY_ID.get(id)!, platform)[at]
}

/**
 * Whether a key is the field's own when one has the focus: a character, an
 * editing key, or a control character of the shell (`Ctrl+C`, `Ctrl+R`). Such a key cannot be heard
 * everywhere; a function key and a chord with Ctrl and Shift, or Ctrl and a sign, can.
 */
export function typed(name: string): boolean {
  const parts = name.split('+')
  const base = name.endsWith('+') ? '+' : parts.at(-1)!
  const held = new Set(name.endsWith('+') ? parts.slice(0, -2) : parts.slice(0, -1))
  if (/^F\d{1,2}$/.test(base)) return false
  if (!held.has('Ctrl') && !held.has('Alt') && !held.has('Meta') && !held.has('Cmd')) return true
  return held.has('Ctrl') && held.size === 1 && /^[A-Z]$/.test(base)
}
