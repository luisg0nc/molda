// The links of a project, as the file, main and the window all hold them: what a link's id and words may be, and how
// each link stands. The list itself is `molda.json`'s (`projectFile.ts`).

import type { BriefEntry, EntryCheck, EntryScope } from '@molda/sdk'
import type { LinkEntry } from './projectFile'
import { ITEM_ID, keptId, parseRef, RESERVED_IDS } from './ref'

/** A link as it stands. */
export interface LinkState {
  id: string
  a: string
  b: string
  says: string
  /** `item-missing`: `a` or `b` is not in the project; `problem` names which. */
  state: 'ok' | 'item-missing'
  problem?: string
  /** Of the requirements on it with a check. */
  checks: { passing: number; failing: number; unchecked: number }
  /** What the cable shows: failing if one fails, else passing if one passes, else unchecked. */
  cable: 'passing' | 'failing' | 'unchecked'
}

/** The most links a project is given. A file with more is read as it is. */
export const MOST_LINKS = 100
const MAX_SAYS = 40

/** Why `id` cannot be a new link's, beside the ids of the links and of the items; null when it can. */
export function linkIdProblem(id: string, links: readonly string[], items: readonly string[]): string | null {
  if (!ITEM_ID.test(id)) return "A link's id is 1 to 40 small letters, digits and hyphens, a letter first."
  if (RESERVED_IDS.includes(id)) return keptId(id)
  if (links.includes(id)) return `The id "${id}" is taken.`
  if (items.includes(id)) return `"${id}" is the id of an item.`
  return null
}

/** Why `says` cannot be what a link says; null when it can. */
export function saysProblem(says: unknown): string | null {
  // No control character, and neither of the two other characters that end a line.
  const fits = typeof says === 'string' && says.trim() !== '' && says.length <= MAX_SAYS && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(says)
  return fits ? null : `A link says what one item does to the other in 1 to ${MAX_SAYS} characters on one line.`
}

/**
 * Why a check of an entry on `scope` is not one of its link's, whose refs are one of each of its two items; null when
 * it is, and for what is no link's check, which the brief holds to its own rules.
 */
export function linkCheckProblem(check: EntryCheck | undefined, scope: EntryScope, links: ReadonlyArray<Pick<LinkEntry, 'id' | 'a' | 'b'>>): string | null {
  if (!check || check.test === 'toolkit' || scope.on !== 'link') return null
  const link = links.find((one) => one.id === scope.link)
  if (!link) return null
  const named = [check.a, check.b].map((ref) => (typeof ref === 'string' ? parseRef(ref)?.item : undefined))
  const both = named.includes(link.a) && named.includes(link.b)
  return both ? null : `A check on the link ${link.id} names a ref of ${link.a} and a ref of ${link.b}.`
}

/** The entries that apply to an item: its own, and those of the links it is an end of, in the order they are given. */
export function entriesOfItem<T extends Pick<BriefEntry, 'scope'>>(entries: T[], links: ReadonlyArray<Pick<LinkEntry, 'id' | 'a' | 'b'>>, item: string): T[] {
  const mine = new Set(links.filter((link) => link.a === item || link.b === item).map((link) => link.id))
  return entries.filter(({ scope }) => (scope.on === 'item' && scope.item === item) || (scope.on === 'link' && mine.has(scope.link)))
}

/** Each link as it stands, with the items that are in the project and the brief's entries. */
export function linkStates(links: LinkEntry[], items: ReadonlySet<string>, entries: BriefEntry[]): LinkState[] {
  return links.map(({ id, a, b, says }) => {
    const missing = [a, b].filter((item) => !items.has(item))
    const checks = { passing: 0, failing: 0, unchecked: 0 }
    for (const { kind, scope, check, verdict } of entries) {
      if (kind !== 'requirement' || !check || scope.on !== 'link' || scope.link !== id) continue
      // A verdict held from when both were there says nothing of the link now.
      checks[missing.length ? 'unchecked' : (verdict?.state ?? 'unchecked')]++
    }
    const cable = checks.failing ? 'failing' : checks.passing ? 'passing' : 'unchecked'
    if (!missing.length) return { id, a, b, says, state: 'ok', checks, cable }
    const problem = `${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not in this project`
    return { id, a, b, says, state: 'item-missing', problem, checks, cable }
  })
}
