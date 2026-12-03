// What the Brief page lists and counts, and how an entry stands, which its card's spine says (`EntryCard.tsx`).

import type { EntryKind, EntryScope } from '@molda/sdk'
import { type Entry, KIND_WORDS } from '../../../shared/brief'
import type { LinkState } from '../../../shared/links'
import { isGone } from './applies'
import { labelOf } from './held'
import { idOfScope, sameScope } from './scopes'

/** A question that waits, a check's verdict (`none`: not checked), or neither. */
export type EntryTone = 'open' | 'pass' | 'fail' | 'none' | 'plain'

export function toneOf({ question, check, verdict }: Entry): EntryTone {
  if (question) return question.state === 'open' ? 'open' : 'plain'
  if (!check) return 'plain'
  const state = verdict?.state ?? 'unchecked'
  return state === 'passing' ? 'pass' : state === 'failing' ? 'fail' : 'none'
}

export type StateFilter = 'any' | 'open' | 'failing' | 'unchecked'

export interface Filters {
  kind: EntryKind | 'any'
  state: StateFilter
}

export const NO_FILTERS: Readonly<Filters> = Object.freeze({ kind: 'any', state: 'any' })

/** The filters the page opens with: all, or the open questions alone where the person came for what waits. */
export const arrivalFilters = (waiting: boolean): Filters => (waiting ? { kind: 'any', state: 'open' } : NO_FILTERS)

const TONE_OF: Record<Exclude<StateFilter, 'any'>, EntryTone> = { open: 'open', failing: 'fail', unchecked: 'none' }

export const matches = (entry: Entry, { kind, state }: Filters): boolean =>
  (kind === 'any' || entry.kind === kind) && (state === 'any' || toneOf(entry) === TONE_OF[state])

/** The filters after a press on one: that one, or all of its row again when it was the one pressed. */
export function pickFilter(filters: Filters, press: Partial<Filters>): Filters {
  const next = { ...filters, ...press }
  if (press.kind !== undefined && press.kind === filters.kind) next.kind = 'any'
  if (press.state !== undefined && press.state === filters.state) next.state = 'any'
  return next
}

export interface BriefCounts {
  all: number
  kinds: Record<EntryKind, number>
  /** Questions that wait. */
  open: number
  failing: number
  unchecked: number
}

export function briefCounts(entries: readonly Entry[]): BriefCounts {
  const kinds = Object.fromEntries(Object.keys(KIND_WORDS).map((kind) => [kind, 0])) as Record<EntryKind, number>
  const counts: BriefCounts = { all: entries.length, kinds, open: 0, failing: 0, unchecked: 0 }
  for (const entry of entries) {
    kinds[entry.kind]++
    const tone = toneOf(entry)
    if (tone === 'open') counts.open++
    else if (tone === 'fail') counts.failing++
    else if (tone === 'none') counts.unchecked++
  }
  return counts
}

const NONE_OF: Record<Exclude<StateFilter, 'any'>, string> = { open: 'an open question', failing: 'failing', unchecked: 'not checked' }

/** What is said where a filter leaves nothing. */
export function noneWords({ kind, state }: Filters): string {
  if (state === 'any') return 'No entry is of this kind.'
  return `No entry ${kind === 'any' ? '' : 'of this kind '}is ${NONE_OF[state]}.`
}

export interface BriefGroup {
  key: string
  scope: EntryScope
  /** What heads it. */
  name: string
  /** The id of the item it is of, when that item is in the project. */
  item?: string
  /** Those the filters leave, in the order given. */
  entries: Entry[]
  /** How many are on its scope, whatever the filters. */
  total: number
}

/**
 * The entries in their groups: the project's, then each item's in the project's order, each link's, and what is on
 * something that has left the project. A group the filters leave nothing of is left out. While the items are not read,
 * the items are those the entries name, and none is said to be gone.
 */
export function groupsOf(entries: readonly Entry[], items: readonly string[] | null, links: LinkState[], filters: Filters): BriefGroup[] {
  const there = items === null ? null : new Set(items)
  const named = items ?? [...new Set(entries.flatMap((entry) => (entry.scope.on === 'item' ? [entry.scope.item] : [])))]
  const scopes: EntryScope[] = [
    { on: 'project' },
    ...named.map((item): EntryScope => ({ on: 'item', item })),
    ...links.map((link): EntryScope => ({ on: 'link', link: link.id }))
  ]
  for (const { scope } of entries) if (isGone(scope, there, links) && !scopes.some((one) => sameScope(one, scope))) scopes.push(scope)
  return scopes.flatMap((scope) => {
    const mine = entries.filter((entry) => sameScope(entry.scope, scope))
    const shown = mine.filter((entry) => matches(entry, filters))
    if (!shown.length) return []
    const name = scope.on === 'project' ? 'The project' : labelOf(scope, links, there)
    const item = scope.on === 'item' && !isGone(scope, there, links) ? scope.item : undefined
    return [{ key: `${scope.on} ${idOfScope(scope)}`, scope, name, item, entries: shown, total: mine.length }]
  })
}

const some = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`

/** What the page says of what it lists. */
export function briefNote(entries: number, items: number, links: number): string {
  const of = [items > 0 ? `its ${some(items, 'item')}` : '', links > 0 ? some(links, 'link') : ''].filter(Boolean)
  const rest = of.length === 2 ? `, ${of[0]} and ${of[1]}` : of.length === 1 ? ` and ${of[0]}` : ''
  return `${some(entries, 'entry', 'entries')} on the project${rest}.`
}
