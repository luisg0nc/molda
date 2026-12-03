// The two columns of an item's page: its panels, whose width is the person's to drag and whose panels each fold, and
// "Applies here", which is a rail where the page has little room until the person says otherwise. What the person chose
// is this computer's (config.json), and a width is held to what there is room for each time it is drawn, as the chat's
// is (`chatWidth.ts`). In pixels.

import { NARROW_AT } from './chatWidth'

export const defaultPanelsWidth = (windowWidth: number): number => (windowWidth <= NARROW_AT ? 208 : 236)

export const PANELS_LEAST = 180
export const PANELS_MOST = 480
/** What the panels leave the item's view. */
export const VIEW_LEAST = 360

/** "Applies here" as a rail, and as a column. `styles/item.css` has the same. */
export const APPLIES_RAIL = 56
export const appliesWidth = (windowWidth: number, folded: boolean): number => (folded ? APPLIES_RAIL : windowWidth <= NARROW_AT ? 248 : 276)

/**
 * The widest the panels may be, where the open page has `room`. Never under the default, which is drawn as it is.
 * `folded` is how "Applies here" stands, and null on a page that has none, as the Assembly.
 */
export const greatestPanelsWidth = (room: number, windowWidth: number, folded: boolean | null): number => {
  const applies = folded === null ? 0 : appliesWidth(windowWidth, folded)
  return Math.max(defaultPanelsWidth(windowWidth), Math.min(PANELS_MOST, room - applies - VIEW_LEAST))
}

/** What is drawn: the person's width within the least and the greatest, or the default (null). */
export function panelsWidthShown(chosen: number | null, room: number, windowWidth: number, folded: boolean | null): number {
  if (chosen === null) return defaultPanelsWidth(windowWidth)
  return Math.min(greatestPanelsWidth(room, windowWidth, folded), Math.max(PANELS_LEAST, Math.round(chosen)))
}

/** A width as it may be kept. */
export const isPanelsWidth = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= PANELS_LEAST && (value as number) <= PANELS_MOST

/** The most folded panels that are kept: the newest. */
export const MOST_FOLDED_PANELS = 200

/** What names a panel as folded: it is folded for every item of its kind. */
export const panelKey = (item: { toolkit: string; kind: string }, panelId: string): string => `${item.toolkit}/${item.kind}/${panelId}`

export const isPanelKey = (value: unknown): value is string => typeof value === 'string' && value.length <= 200 && /^[^/]+\/[^/]+\/[^/]+$/.test(value)

/**
 * The host's own panel, the tree of parts, is folded as a toolkit's is: for every item of a kind, and for the Assembly.
 * Its keys start with the app's id, which no toolkit can have, so that none is a toolkit's panel's.
 */
export const partsFoldKey = (item: { toolkit: string; kind: string }): string => `molda/${item.toolkit}.${item.kind}/parts`

export const ITEMS_FOLD_KEY = 'molda/assembly/items'

/** Where the open page has this much room beside the chat or less, "Applies here" is a rail unless the person chose. */
export const FOLD_ROOM = 960

export type AppliesChoice = 'folded' | 'open'

export const isAppliesChoice = (value: unknown): value is AppliesChoice => value === 'folded' || value === 'open'

export const appliesFolded = (room: number, chosen: AppliesChoice | null): boolean => (chosen === null ? room <= FOLD_ROOM : chosen === 'folded')

/** What to keep of a press that folds it or opens it: nothing where the room would do the same, so the room decides again. */
export const appliesChoice = (room: number, folded: boolean): AppliesChoice | null =>
  folded === appliesFolded(room, null) ? null : folded ? 'folded' : 'open'

/**
 * The strip of builds at an item page's foot is folded to its one line until the person opens it. What is kept is where
 * it is open, as a folded panel is: for every item of the kind. The most such kinds that are kept: the newest.
 */
export const MOST_OPEN_STRIPS = 200

export const stripKey = (item: { toolkit: string; kind: string }): string => `${item.toolkit}/${item.kind}`

export const isStripKey = (value: unknown): value is string => typeof value === 'string' && value.length <= 200 && /^[^/]+\/[^/]+$/.test(value)

/** What the person chose of an item's page, its columns and its strip, each absent or empty while it is as the app has
 * it. */
export interface Columns {
  panelsWidth: number | null
  /** `panelKey`s, the newest last. */
  foldedPanels: string[]
  applies: AppliesChoice | null
  /** `stripKey`s, the newest last. */
  openStrips: string[]
}

export const AS_THE_APP: Columns = { panelsWidth: null, foldedPanels: [], applies: null, openStrips: [] }
