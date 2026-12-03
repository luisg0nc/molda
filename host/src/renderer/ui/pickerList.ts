// What the item picker lists, and when its key is heard (`ItemPicker.tsx`).

import { pressed } from '../../shared/keys'
import type { ItemState } from '../../shared/items'
import { isTextField } from '../state/nav'

export interface PickerGroup<Row> {
  /** With nothing typed and items behind the row's button: whether these are behind it or in the row. Else null. */
  part: 'behind' | 'row' | null
  toolkit: string
  /** The toolkit's name. */
  name: string
  rows: Row[]
}

function byToolkit<Row extends { item: ItemState }>(rows: readonly Row[], part: PickerGroup<Row>['part']): PickerGroup<Row>[] {
  const groups = new Map<string, PickerGroup<Row>>()
  for (const row of rows) {
    const { toolkit, owner } = row.item
    const group = groups.get(toolkit) ?? { part, toolkit, name: owner?.name ?? toolkit, rows: [] }
    group.rows.push(row)
    groups.set(toolkit, group)
  }
  return [...groups.values()]
}

/** Whether every word typed is in the item's id or its kind. */
export function found({ id, kind, kindName }: ItemState, words: readonly string[]): boolean {
  const said = [id, kind, kindName].map((one) => one.toLocaleLowerCase())
  return words.every((word) => said.some((one) => one.includes(word)))
}

/**
 * The picker's list: the items what is typed finds, in groups by toolkit, items and groups in the project's order.
 * With nothing typed, those behind the row's button come first.
 */
export function pickerGroups<Row extends { item: ItemState }>(all: readonly Row[], behind: ReadonlySet<string>, typed: string): PickerGroup<Row>[] {
  const words = typed.toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (words.length > 0) return byToolkit(all.filter((row) => found(row.item, words)), null)
  if (behind.size === 0) return byToolkit(all, null)
  return [
    ...byToolkit(all.filter((row) => behind.has(row.item.id)), 'behind'),
    ...byToolkit(all.filter((row) => !behind.has(row.item.id)), 'row')
  ]
}

/** The row one step from this one, round the ends. */
export const stepPick = (at: number, count: number, by: 1 | -1): number => (count === 0 ? 0 : (at + by + count) % count)

/** The picker's own element, by its class. */
export const PICKER = '.item-picker'

/**
 * Whether a key press asks for the picker, or puts it away: not while something is typed or chosen from a list, but
 * in the picker's own field.
 */
export function asksForPicker(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.repeat || !pressed(e, 'picker.open')) return false
  const target = e.target as (Element & { closest?: Element['closest'] }) | null
  if (target?.closest?.(PICKER)) return true
  return !isTextField(target) && target?.tagName !== 'SELECT'
}
