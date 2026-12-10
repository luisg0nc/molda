// Compare, as main and the window share it: two builds of an item side by side, with what changed between them.

import type { BuildRecord } from '@molda/sdk'
import { NEWEST_FOLDERS_KEPT } from './builds'
import { ITEM_ID } from './ref'

/** The most characters said of the prompt a build was made for: its first words. */
export const PROMPT_SAID_MOST = 60

/** One build of an item, as the window's build rows have it (`ui/BuildRow.tsx`; `main/builds/summaries.ts` makes it). */
export type BuildSummary = Pick<BuildRecord, 'number' | 'status' | 'verdict' | 'kept'> &
  Partial<Pick<BuildRecord, 'counts' | 'backTo' | 'cause' | 'endedAt' | 'changed' | 'changedShared' | 'changedMore'>> & {
    /** The number of the prompt of the cause's turn (`PromptRow.number`), when the chat's log has it. */
    prompt?: number
    /** That prompt's first words, from the chat's log: no record has them. */
    promptSaid?: string
    /** Of a build made for a change in what its item reads: the items that changed. Absent when its record says of none. */
    readsChanged?: string[]
    /** The version of the item's toolkit that made it, where the record's line says one. */
    toolkitVersion?: string
    /**
     * The first 12 hex of the digest of the image its engines ran in, where the record's line says a container and the
     * item's newest good build did not run in that one.
     */
    container?: string
  }

/** What is asked to be compared; a build left out is `defaultPair`'s. */
export interface CompareAsk {
  item: string
  from?: number
  to?: number
}

/**
 * What Compare answers. Refused, there is nothing to show. Otherwise there are two builds to draw, and the lines of the
 * kind's `diff`, or the words that say why there are none; `data` is the diff's, for the views, and null without one.
 */
export type CompareAnswer = { ok: false; problem: string } | { ok: true; from: number; to: number; lines: string[]; data: unknown }

/**
 * The two builds compared unless they are named, of an item's records newest first: `to` is the newest good one, and
 * `from` the newest good one before `to`. A build whose folder is gone is not among them. What there is none of is
 * undefined.
 */
export function defaultPair(
  builds: ReadonlyArray<Pick<BuildSummary, 'number' | 'status' | 'kept'>>,
  named: { from?: number; to?: number } = {}
): { from: number | undefined; to: number | undefined } {
  const good = builds.filter((one) => one.status === 'ok' && one.kept)
  const to = named.to ?? good[0]?.number
  const from = named.from ?? (to === undefined ? undefined : good.find((one) => one.number < to)?.number)
  return { from, to }
}

export const notKept = (number: number): string => `#${number} is no longer kept: the newest ${NEWEST_FOLDERS_KEPT} and the newest good one are`

/** The name of the view that compares two builds of an item. */
export const compareView = (item: string, from: number, to: number): string => `${item}@${from}..${to}`

/** What such a name asks to compare; null for any other view. */
export function readCompareView(view: string): Required<CompareAsk> | null {
  const [, item, from, to] = /^([^@/]+)@([1-9]\d{0,8})\.\.([1-9]\d{0,8})$/.exec(view) ?? []
  return item !== undefined && ITEM_ID.test(item) ? { item, from: Number(from), to: Number(to) } : null
}
