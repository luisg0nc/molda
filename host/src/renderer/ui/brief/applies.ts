// What of the brief applies where: to an item, in the groups and the order "Applies here" shows them, and whether an
// item or a link has left the project.

import type { EntryKind, EntryScope } from '@molda/sdk'
import { type Entry, idNumber } from '../../../shared/brief'
import { entriesOfItem, type LinkState } from '../../../shared/links'

/** The most of a group that is shown. The rest are counted. */
export const MOST_OF_A_GROUP = 50

const ORDER: readonly EntryKind[] = ['question', 'requirement', 'decision', 'words', 'reference']

export interface AppliesGroup {
  kind: EntryKind
  entries: Entry[]
  /** How many of the group are not among its entries. */
  more: number
}

/** What of a group comes before the rest: a question that waits, a requirement that fails. */
const first = ({ kind, question, verdict }: Entry): number => (question?.state === 'open' || (kind === 'requirement' && verdict?.state === 'failing') ? 0 : 1)

/**
 * The entries of an item and of its links, in groups: questions, the open ones first; requirements, the failing ones
 * first; decisions, your words, references. Within that the newest come first, and what is cut off a long group is its
 * oldest, never what waits or fails while there is room for it. `count` counts them all.
 */
export function appliesOf(itemId: string, entries: Entry[], links: LinkState[]): { groups: AppliesGroup[]; count: number } {
  const mine = entriesOfItem(entries, links, itemId)
  const groups = ORDER.flatMap((kind) => {
    const all = mine.filter((entry) => entry.kind === kind).sort((a, b) => first(a) - first(b) || idNumber(b.id) - idNumber(a.id))
    return all.length ? [{ kind, entries: all.slice(0, MOST_OF_A_GROUP), more: Math.max(0, all.length - MOST_OF_A_GROUP) }] : []
  })
  return { groups, count: mine.length }
}

/** How many open questions apply to an item: its own and its links'. */
export const questionsOn = (itemId: string, entries: Entry[], links: LinkState[]): number =>
  entriesOfItem(entries, links, itemId).filter((entry) => entry.question?.state === 'open').length

/** Whether this is an item or a link that is not in the project. Nothing is while the items are not read. */
export function isGone(scope: EntryScope, items: ReadonlySet<string> | null, links: ReadonlyArray<Pick<LinkState, 'id'>>): boolean {
  if (!items) return false
  return scope.on === 'item' ? !items.has(scope.item) : scope.on === 'link' && !links.some((link) => link.id === scope.link)
}
