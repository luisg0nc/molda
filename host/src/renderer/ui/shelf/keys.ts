// The keys the Shelf room and the shelf over a project share: rows of `shared/keys.ts` in the scope `shelf`. A menu, a
// question and a list of tabs have their own keys, and a field that is not the shelf's filter keeps all it is typed.

import { flushSync } from 'react-dom'
import { pressed, which } from '../../../shared/keys'
import { stepChosen } from './rules'

export interface ShelfKeys {
  places: readonly string[]
  onPlace(place: string): void
  /** The entries listed, in the order drawn, and the chosen one. */
  ids: readonly string[]
  chosen: string | null
  onChoose(id: string): void
  enter(id: string): void
  /** Left out where nothing is removed. */
  remove?(id: string): void
  /** One step back; false where there is none to take. */
  back(): boolean
}

/** Whether a press asks for the shelf's drawer, or puts it away. `modal` is the modal dialog that is up, if one is. */
export function asksForShelf(e: Parameters<typeof pressed>[0] & { repeat?: boolean; defaultPrevented?: boolean }, modal: { matches(selector: string): boolean } | null): boolean {
  if (e.defaultPrevented || e.repeat || !pressed(e, 'shelf.open')) return false
  return modal === null || modal.matches('.shelf-drawer')
}

/** The shelf's filter, or a library's search, and an entry's row. */
export const FILTER = '[data-shelf-filter]'
export const rowIn = (root: ParentNode, id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)

/** Hears a key of the shelf drawn in `root`. True when it was one, and the press is spent. */
export function shelfKey(e: Parameters<typeof pressed>[0] & { target: EventTarget | null }, root: HTMLElement, keys: ShelfKeys): boolean {
  const target = e.target instanceof Element ? e.target : null
  // A place's key too: the place would go from under the question, or the menu.
  if (target?.closest('[role="menu"], [role="alertdialog"]')) return false
  const place = which(e, 'shelf.place')
  if (place >= 0) {
    const to = keys.places[place]
    if (to === undefined) return false
    flushSync(() => keys.onPlace(to))
    root.querySelector<HTMLElement>(FILTER)?.focus()
    return true
  }
  const field = root.querySelector<HTMLElement>(FILTER)
  const inField = target !== null && target === field
  const typing = target?.matches('input, textarea, select') === true
  if (typing && !inField) return false
  const onRow = target?.hasAttribute('data-row') === true
  const nowhere = target === null || target === root || target === document.body

  if (pressed(e, 'shelf.back')) return keys.back()
  if (pressed(e, 'shelf.filter') && !typing) {
    field?.focus()
    return field !== null
  }
  const way = pressed(e, 'shelf.next') ? 1 : pressed(e, 'shelf.previous') ? -1 : 0
  if (way !== 0) {
    if (!inField && !onRow && !nowhere) return false
    const to = stepChosen(keys.ids, keys.chosen, way)
    if (to === null) return false
    flushSync(() => keys.onChoose(to))
    const row = rowIn(root, to)
    if (!inField) row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'nearest' })
    return true
  }
  if (pressed(e, 'shelf.enter') && (inField || onRow)) {
    // On a row the keys are on, it is that row's; in the filter, the chosen one's, else the first's.
    const id = (onRow ? target.getAttribute('data-row') : null) ?? keys.chosen ?? keys.ids[0]
    if (id === undefined) return false
    flushSync(() => keys.onChoose(id))
    keys.enter(id)
    return true
  }
  if (keys.remove && pressed(e, 'shelf.remove') && !typing && (onRow || nowhere) && keys.chosen !== null) {
    keys.remove(keys.chosen)
    return true
  }
  return false
}
