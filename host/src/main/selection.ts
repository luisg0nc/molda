// What is selected in the open project: the host's, one list of refs and where it came from, whoever set it (the
// scene, a toolkit's view, the person or the agent). It is kept in memory only. And the line a prompt says it in.

import type { Ref, Selection } from '@molda/sdk'
import type { SaidRef, SelectionResult, SelectionSaid } from '../shared/bridge'
import { parseRef } from '../shared/ref'
import type { StampDeps } from './carry'
import type { Opened } from './opened'
import { capText } from './mcp/reply'
import { within } from '../shared/within'

export const MOST_SELECTED = 50
/** The most refs a prompt names; the rest are counted. */
export const MOST_IN_PROMPT = 8
/** How long a ref's label is waited for before a prompt says the ref alone. */
export const DESCRIBE_TIMEOUT_MS = 1_000
/** The most characters of a label in a prompt. */
export const LABEL_LIMIT = 80
/** The most characters of the line: what it leaves of the host's part of a prompt is for the host's other lines. */
export const SELECTION_LIMIT = 900

export interface SelectionDeps extends StampDeps {
  /** The ids of the project's items; null for a project that is not the open one. */
  items(projectId: string): string[] | null
}

/** One ref of a selection as it is held. */
interface Selected {
  ref: Ref
  /** The build it was named in, of one that is to be carried to later ones (`carry.ts`). */
  of?: number
  /** Of a build before the one drawn: not selected until it is carried, or let go. */
  away?: boolean
}

interface HeldSelection {
  refs: Selected[]
  from: Selection['from']
}

// It is written into prompts, so it is held to one word.
const FROM = /^(?:scene|agent|person|view:[a-z0-9/_-]{1,200})$/
export const BAD_FROM = 'A selection comes from the scene, a view, the person or the agent.'

/** What was given, as the refusal names it: quoted when it is text, and only its beginning when it is long. */
const named = (given: unknown): string => capText(JSON.stringify(given) ?? String(given), 100).split('\n')[0]

const none = () => ({ refs: [] as never[], from: 'person' as const })

export class SelectionBook {
  /** By project: only those with something selected, or emptied by whoever set it last. */
  private readonly all = new Map<string, HeldSelection>()
  private readonly listeners = new Set<(projectId: string, selection: Selection) => void>()

  constructor(private readonly deps: SelectionDeps) {}

  get(projectId: string): Selection {
    const held = this.all.get(projectId)
    return held ? { refs: held.refs.filter((one) => !one.away).map((one) => one.ref), from: held.from } : none()
  }

  /**
   * Takes the place of the whole selection. One ref that cannot be selected refuses them all, and is named. `drawn` is,
   * by item, the build the window says it drew where these were picked. A ref picked of a build before the newest good
   * one is put away until it has been carried to that one, as `rebuilt` puts one away.
   */
  set(projectId: string, refs: Ref[], from: Selection['from'], drawn?: unknown): SelectionResult {
    const refused = (problem: string): SelectionResult => ({ ok: false, problem })
    const items = this.deps.items(projectId)
    if (!items) return refused('That project is not open.')
    // The window and a toolkit's view say these two: neither is taken at its word.
    if (typeof from !== 'string' || !FROM.test(from)) return refused(BAD_FROM)
    if (!Array.isArray(refs)) return refused('A selection is a list of refs.')
    if (refs.length > MOST_SELECTED) return refused(`At most ${MOST_SELECTED} refs can be selected, and these are ${refs.length}.`)
    for (const ref of refs) {
      const read = typeof ref === 'string' ? parseRef(ref) : null
      if (!read) return refused(`${named(ref)} is no ref: a ref is <item> or <item>/<rest>.`)
      if (items.includes(read.item)) continue
      const there = items.length ? `The items are ${items.join(', ')}.` : 'The project has no items.'
      return refused(`There is no item "${read.item}", so ${named(ref)} cannot be selected. ${there}`)
    }
    // One that is selected already stays of the build it was named in: it is carried from that one.
    const before = this.all.get(projectId)?.refs.filter((one) => !one.away) ?? []
    const buildsDrawn: Record<string, unknown> = typeof drawn === 'object' && drawn !== null ? (drawn as Record<string, unknown>) : {}
    /** The items with a ref picked of a build before their newest good one. */
    const late = new Set<string>()
    const selected = [...new Set(refs)].map((ref): Selected => {
      const kept = before.find((one) => one.ref === ref)?.of
      if (kept !== undefined) return { ref, of: kept }
      const { item } = parseRef(ref)!
      const of = this.deps.builtOf?.(projectId, ref, Object.hasOwn(buildsDrawn, item) ? buildsDrawn[item] : undefined)
      if (of === undefined) return { ref }
      if (of >= (this.deps.latestGood?.(projectId, item) ?? of)) return { ref, of }
      late.add(item)
      return { ref, of, away: true }
    })
    this.hold(projectId, { refs: selected, from })
    for (const item of late) this.deps.overtaken?.(projectId, item)
    return { ok: true }
  }

  /**
   * A new good build of the item is drawn. What a ref names below the item may mean only the build that made it, so
   * those of this item whose rest `lasts` does not keep are let go; with no `lasts`, all of them. The item is kept.
   * With `waits`, as for a kind with `carry`, those whose build is known are put away until `carried` says what they
   * have become.
   */
  rebuilt(projectId: string, itemId: string, lasts: (rest: string) => boolean = () => false, waits = false): void {
    const selection = this.all.get(projectId)
    if (!selection) return
    let changed = false
    const refs = selection.refs.flatMap((one): Selected[] => {
      const { item, rest } = parseRef(one.ref)!
      if (item !== itemId || rest === null || lasts(rest)) return [one]
      const kept = waits && one.of !== undefined
      changed ||= !one.away
      return kept ? [{ ...one, away: true }] : []
    })
    if (changed) this.hold(projectId, { ...selection, refs })
    else if (refs.length < selection.refs.length) this.all.set(projectId, { ...selection, refs })
  }

  /** The refs of the item that are selected, or put away to be carried, each with the build it is of. */
  refsHeld(projectId: string, itemId: string): Array<{ ref: Ref; build: number }> {
    return (this.all.get(projectId)?.refs ?? []).flatMap(({ ref, of }) => (of !== undefined && parseRef(ref)!.item === itemId ? [{ ref, build: of }] : []))
  }

  /**
   * What refs of build `build` have become in build `to`: `like` takes the place of each where it stands, and one with
   * no like is dropped. What is selected no more is left alone.
   */
  carried(projectId: string, moves: ReadonlyArray<{ ref: Ref; build: number; like: Ref | null }>, to: number): void {
    const selection = this.all.get(projectId)
    if (!selection) return
    const refs: Selected[] = []
    for (const one of selection.refs) {
      const move = moves.find(({ ref, build }) => ref === one.ref && build === one.of)
      const now = !move ? one : move.like === null ? null : { ref: move.like, of: to }
      // Two refs may have become one.
      if (now && !refs.some((other) => other.ref === now.ref)) refs.push(now)
    }
    const next = { ...selection, refs }
    const shown = JSON.stringify(this.get(projectId))
    this.all.set(projectId, next)
    if (JSON.stringify(this.get(projectId)) !== shown) this.hold(projectId, next)
  }

  /** The project's items may be others: a selection with one that is gone is cleared. */
  itemsChanged(projectId: string): void {
    const { refs } = this.all.get(projectId) ?? { refs: [] }
    const items = this.deps.items(projectId) ?? []
    if (refs.some(({ ref }) => !items.includes(parseRef(ref)!.item))) this.hold(projectId, none())
  }

  /** The project open now, or none: what was selected in any other is cleared. */
  keepOnly(projectId: string | null): void {
    for (const [id, { refs }] of [...this.all]) {
      if (id === projectId) continue
      if (refs.length) this.hold(id, none())
      this.all.delete(id)
    }
  }

  /** Told of every selection set, and of every one the host clears. */
  onChange(fn: (projectId: string, selection: Selection) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** Holds a selection and tells of it as it is now shown. */
  private hold(projectId: string, selection: HeldSelection): void {
    this.all.set(projectId, selection)
    for (const listener of this.listeners) {
      try {
        listener(projectId, this.get(projectId))
      } catch (e) {
        // The selection is what it is whatever a listener makes of it.
        console.error(e)
      }
    }
  }
}

/** The selection of the open project: cleared when it is left, and when its file loses an item that is selected. */
export function selectionOver(opened: Opened, stamps: StampDeps = {}): SelectionBook {
  const selection = new SelectionBook({
    items: (id) => (opened.project()?.id === id ? (opened.book()?.get().items.map((item) => item.id) ?? null) : null),
    ...stamps
  })
  opened.onChange((project) => {
    selection.keepOnly(project?.id ?? null)
    if (project) opened.book()?.onChange(() => selection.itemsChanged(project.id))
  })
  return selection
}

/** What a ref is, in a toolkit's words; a throw, or nothing, when there is no saying. */
export type Describe = (ref: Ref) => Promise<{ label: string } | null>

/** A ref with its label; the ref alone when the label does not come in time, or is none. */
async function entry(ref: Ref, describe: Describe): Promise<SaidRef> {
  try {
    const done = await within((async () => describe(ref))(), DESCRIBE_TIMEOUT_MS)
    const given: unknown = done?.value?.label
    const label = typeof given === 'string' ? given.replace(/\s+/g, ' ').trim() : ''
    if (!label) return { ref }
    return { ref, label: label.length > LABEL_LIMIT ? `${label.slice(0, LABEL_LIMIT - 1)}…` : label }
  } catch {
    return { ref }
  }
}

const written = ({ ref, label }: SaidRef): string => (label === undefined ? ref : `${ref} (${label})`)

function lineOf(from: Selection['from'], { entries, more }: SelectionSaid): string {
  return `Selected (${from}): ${entries.map(written).join(', ')}${more > 0 ? `, and ${more} more` : ''}`
}

/**
 * What a prompt will say of the selection: the refs it names, each with its label, and how many it only counts. The
 * window's chip and the prompt's line are both made of this, so that they cannot disagree.
 */
export async function selectionSaid({ refs, from }: Selection, describe: Describe): Promise<SelectionSaid> {
  const entries = await Promise.all(refs.slice(0, MOST_IN_PROMPT).map((ref) => entry(ref, describe)))
  const first = (count: number): SelectionSaid => ({ entries: entries.slice(0, count), more: refs.length - count })
  // A ref is never cut in two: those there is no room for are counted with the rest.
  let count = entries.length
  while (count > 1 && lineOf(from, first(count)).length > SELECTION_LIMIT) count--
  return first(count)
}

/** What a prompt is told of the selection: one line, or '' when nothing is selected. */
export async function selectionLine(selection: Selection, describe: Describe): Promise<string> {
  if (!selection.refs.length) return ''
  return lineOf(selection.from, await selectionSaid(selection, describe))
}
