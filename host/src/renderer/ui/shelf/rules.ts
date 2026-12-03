// What the Shelf room and the shelf over a project list and choose, with no window: the filter, the order, the line that
// says which items hold a copy, the chosen entry and the places.

import type { LibrarySection } from '../../../shared/library'
import { olderWords, type ShelfRow } from '../../../shared/shelf'

export interface Filter {
  words: string
  /** A toolkit's id; null for any. */
  toolkit: string | null
  /** A kind's name, as the window writes it; null for any. */
  kind: string | null
}

export const NO_FILTER: Filter = { words: '', toolkit: null, kind: null }

export const filtering = (filter: Filter): boolean => filter.words !== '' || filter.toolkit !== null || filter.kind !== null

/** Every word is somewhere in what the window says of the entry. */
function matches(entry: ShelfRow, words: string): boolean {
  const said = [entry.id, entry.name, entry.line, entry.toolkit, entry.toolkitName, entry.kindName].join(' ').toLocaleLowerCase()
  return words
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => said.includes(word))
}

const byName = (a: ShelfRow, b: ShelfRow): number => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)

/** The entries a filter leaves, by name; those in `first` before the others. */
export function entriesShown(entries: readonly ShelfRow[], filter: Filter, first: ReadonlySet<string> = new Set()): ShelfRow[] {
  return entries
    .filter(
      (entry) =>
        (filter.toolkit === null || entry.toolkit === filter.toolkit) && (filter.kind === null || entry.kindName === filter.kind) && matches(entry, filter.words)
    )
    .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || byName(a, b))
}

export interface Facet {
  key: string
  name: string
  /** Of the entries the words leave. */
  count: number
}

function facetsBy(entries: readonly ShelfRow[], words: string, keyOf: (entry: ShelfRow) => string, nameOf: (entry: ShelfRow) => string): Facet[] {
  const found = new Map<string, Facet>()
  for (const entry of entries) {
    const key = keyOf(entry)
    const facet = found.get(key) ?? { key, name: nameOf(entry), count: 0 }
    if (matches(entry, words)) facet.count++
    found.set(key, facet)
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** The toolkits and the kinds there are on the shelf. */
export const facets = (entries: readonly ShelfRow[], words: string): { toolkits: Facet[]; kinds: Facet[] } => ({
  toolkits: facetsBy(entries, words, (entry) => entry.toolkit, (entry) => entry.toolkitName),
  kinds: facetsBy(entries, words, (entry) => entry.kindName, (entry) => entry.kindName)
})

/** What a project is offered: the entries that go into an item of it. */
export const offeredIn = (entries: readonly ShelfRow[]): ShelfRow[] => entries.filter((entry) => entry.items.length > 0)

/** The entries an item of the project holds a copy of. */
export const heldIds = (entries: readonly ShelfRow[]): Set<string> => new Set(entries.filter((entry) => entry.items.some((one) => one.has !== null)).map((entry) => entry.id))

/** Which items hold a copy of an entry, in one line; null where none does. `older` where one of them is behind the shelf. */
export function heldLine({ version, items }: ShelfRow): { words: string; older: boolean } | null {
  const held = items.flatMap(({ item, has }) => (has === null ? [] : [{ item, has }]))
  if (held.length === 0) return null
  const older = held.some((one) => one.has < version)
  const words = held.map(({ item, has }) => (has < version ? olderWords(version, item, has) : `${item} has v${has}`)).join('; ')
  return { words, older }
}

/** The chosen one of a list: the one asked for while it is in it, else the first. */
export const chosenOf = (ids: readonly string[], wanted: string | null): string | null => (wanted !== null && ids.includes(wanted) ? wanted : (ids[0] ?? null))

/** The one a step from `current`, stopping at the ends; from none, the end the step comes in by. */
export function stepChosen(ids: readonly string[], current: string | null, way: 1 | -1): string | null {
  const at = current === null ? -1 : ids.indexOf(current)
  if (at < 0) return (way === 1 ? ids[0] : ids.at(-1)) ?? null
  return ids[Math.max(0, Math.min(ids.length - 1, at + way))]!
}

/** A place of the shelf: the shelf itself, or a library by its toolkit and id. No toolkit's id has a `/`. */
export const SHELF_PLACE = 'shelf'

export const placeKey = ({ toolkit, id }: Pick<LibrarySection, 'toolkit' | 'id'>): string => `${toolkit}/${id}`

export const placesOf = (sections: readonly LibrarySection[] | null): string[] => [SHELF_PLACE, ...(sections ?? []).map(placeKey)]

/** The library a place is; null for the shelf, which is also where a place that is gone leads. */
export const placeAt = (sections: readonly LibrarySection[] | null, place: string): LibrarySection | null => sections?.find((one) => placeKey(one) === place) ?? null
