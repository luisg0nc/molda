// When a key is a view's. The view's keys are single characters heard from the whole window, so they are heard only
// where one cannot be meant as anything else.

import { type KeyId, pressed } from '../state/keys'
import type { StandardView } from '../scene/Scene'
import { isTextField } from '../state/nav'
import type { Tool } from '../state/marks'

/** Where keys are of what is there: a dialog and a menu have their own. */
const THEIRS = '[role="dialog"], [role="menu"], [role="listbox"]'

/**
 * Whether a key press is heard by a view: not in a chord or held down, not once something else took it, never while
 * something is typed or chosen from a list, as in the composer, and not in a menu or a dialog, nor while one that
 * takes the whole window is up.
 */
export function viewHears(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false
  const target = e.target as (Element & { closest?: Element['closest'] }) | null
  if (isTextField(target) || target?.tagName === 'SELECT' || target?.closest?.(THEIRS)) return false
  // An entry of the brief with the focus keeps its own letters, even where its key does nothing there.
  if (target?.closest?.(ENTRY) && ENTRY_KEYS.some((id) => pressed(e, id))) return false
  return typeof document === 'undefined' || document.querySelector('[aria-modal="true"]') === null
}

/** An entry's card (`ui/brief/EntryCard.tsx`). */
const ENTRY = '[data-entry]'

/** The keys of an entry's card. */
const ENTRY_KEYS: readonly KeyId[] = ['entry.edit', 'entry.remove', 'entry.adopt']

/** What a key press asks of the view's Section and Explode, which are switches; null for neither. */
export function switchOfKey(e: KeyboardEvent): 'section' | 'explode' | null {
  if (!viewHears(e)) return null
  if (pressed(e, 'view.section')) return 'section'
  return pressed(e, 'view.explode') ? 'explode' : null
}

const VIEWS = [
  ['view.iso', 'iso'],
  ['view.front', 'front'],
  ['view.right', 'right'],
  ['view.top', 'top']
] as const

/** What a key press asks of a scene's camera; null where it asks for nothing. */
export function cameraOfKey(e: KeyboardEvent): { view: StandardView } | 'fit' | 'projection' | null {
  if (!viewHears(e)) return null
  const view = VIEWS.find(([id]) => pressed(e, id))
  if (view) return { view: view[1] }
  if (pressed(e, 'view.fit')) return 'fit'
  return pressed(e, 'view.projection') ? 'projection' : null
}

/** What a key press asks of how a view draws: the Display card, or the next background; null where it asks for neither. */
export function displayOfKey(e: KeyboardEvent): 'card' | 'ground' | null {
  if (!viewHears(e)) return null
  if (pressed(e, 'view.display')) return 'card'
  return pressed(e, 'view.ground') ? 'ground' : null
}

/** Whether a key press asks for the tree of parts to be folded or opened. */
export const foldsParts = (e: KeyboardEvent): boolean => viewHears(e) && pressed(e, 'view.parts')

/** The tool a key press asks for, with this one in hand; null where it asks for none. */
export function toolOfKey(e: KeyboardEvent, held: Tool): Tool | null {
  if (!viewHears(e)) return null
  if (pressed(e, 'view.select')) return 'none'
  if (pressed(e, 'view.pin')) return 'pin'
  // Pressed again, Measure is put down for Select, as its button does.
  if (pressed(e, 'view.measure')) return held === 'measure' ? 'none' : 'measure'
  // With Select in hand there is no tool to put down, and Escape is whoever else's.
  return pressed(e, 'view.leave') && held !== 'none' ? 'none' : null
}

/**
 * Whether a key press goes back from what is shown alone: Escape, with Select in hand and no toolkit's tool held, since a
 * held tool and the pin are put down by it first. So is a card that is up, which hears it from outside itself too
 * (`dismiss.ts`). In the composer it is the chat's stop, which a view never hears.
 */
export const backOfKey = (e: KeyboardEvent, held: Tool, toolkitHeld: boolean): boolean =>
  viewHears(e) && pressed(e, 'view.leave') && held === 'none' && !toolkitHeld && (typeof document === 'undefined' || document.querySelector('.popover') === null)
