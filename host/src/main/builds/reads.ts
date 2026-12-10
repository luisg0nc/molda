// What each item's build reads of other items (`KindDef.reads`), as its kind last answered, and what stands in the way
// of building it: a fault of the item's own, which its build records as failed, or a cause outside it, which clears by
// itself.

import type { BuildState, Reads } from '@molda/sdk'
import { APP_TITLE } from '../../shared/app'
import type { ProjectInfo } from '../../shared/project'
import { said, within } from '../../shared/within'
import type { Items } from '../items'

/** How long a kind's `reads` is given. */
export const READS_TIMEOUT_MS = 4000
/** The most items one item reads. */
export const MOST_READS = 16
/** The most items a circle is named by. */
const MOST_NAMED = 6

type WithKind = ReturnType<Items['withKinds']>[number]

/** How an item stands for one that reads it: `Items.standingOf`. */
export type ReadStanding = 'gone' | 'builds' | 'no-build' | 'off' | 'not-loaded'

export interface ReadsDeps {
  standing(projectId: string, itemId: string): ReadStanding
  /** Whether the item has a good build whose folder is there. */
  good(projectId: string, itemId: string): boolean
  /** The name of the item's toolkit. */
  toolkitName(toolkit: string): string
  /** A new answer places an item with another than the one before did. */
  placedChanged?(): void
  /** A new answer names other items as read than the one before did. */
  readsChanged?(): void
}

type Answer = { items: string[]; placedWith: string | null; waits: boolean } | { failed: string }

interface Held {
  /** What was last answered; undefined while the first ask is under way. */
  answer?: Answer
  /** The ask under way, and what ends its wait. */
  asking?: { done: Promise<void>; stop: AbortController }
}

const NOTHING = (): Answer => ({ items: [], placedWith: null, waits: false })
const fault = (words: string): string => `Not built: ${words}`
const placedBy = (answer: Answer | undefined): string | null => (answer && 'items' in answer ? answer.placedWith : null)
const readBy = (answer: Answer | undefined): string[] => (answer && 'items' in answer ? answer.items : [])

export class ReadsGraph {
  /** By project, then by item. */
  private readonly held = new Map<string, Map<string, Held>>()

  constructor(private readonly deps: ReadsDeps) {}

  /** Asks the kind, and holds the answer; a throw or a timeout is held as the words of a failed build. */
  ask(project: ProjectInfo, { item, kind }: WithKind): Promise<void> {
    const items = this.of_(project.id)
    let held = items.get(item.id)
    if (!held) items.set(item.id, (held = {}))
    held.asking?.stop.abort()
    const stop = new AbortController()
    const one = held
    const done: Promise<void> = this.answerOf(project, { item, kind }, stop).then((answer) => {
      // A later ask holds: whoever waits for this one waits for that one.
      if (one.asking?.stop !== stop) return one.asking?.done
      one.asking = undefined
      const before = placedBy(one.answer)
      const read = readBy(one.answer)
      one.answer = answer
      if (placedBy(answer) !== before) this.deps.placedChanged?.()
      if (readBy(answer).join() !== read.join()) this.deps.readsChanged?.()
    })
    one.asking = { done, stop }
    return done
  }

  /** Whether the item's kind has answered. */
  answered(projectId: string, itemId: string): boolean {
    return this.held.get(projectId)?.get(itemId)?.answer !== undefined
  }

  /** Resolves once the ask of the item that is under way has been answered, and at once when none is. */
  asked(projectId: string, itemId: string): Promise<void> {
    return this.held.get(projectId)?.get(itemId)?.asking?.done ?? Promise.resolve()
  }

  /** The item this one stands with, as last answered;null for none, and for an answer that failed. */
  placedWith(projectId: string, itemId: string): string | null {
    return placedBy(this.of(projectId, itemId))
  }

  /** What the item reads, as last answered. */
  of(projectId: string, itemId: string): Answer {
    return this.held.get(projectId)?.get(itemId)?.answer ?? NOTHING()
  }

  /** Whether the item's kind last answered `onChange: 'wait'`: a new good build of what it reads builds it not. */
  waits(projectId: string, itemId: string): boolean {
    const answer = this.of(projectId, itemId)
    return 'items' in answer && answer.waits
  }

  /** The items this one reads, as last answered; none for an answer that failed. */
  reads(projectId: string, itemId: string): string[] {
    return [...readBy(this.of(projectId, itemId))]
  }

  /** The items that read this one, directly. */
  readersOf(projectId: string, itemId: string): string[] {
    return [...(this.held.get(projectId) ?? [])].flatMap(([id]) => (this.itemsOf(projectId, id).includes(itemId) ? [id] : []))
  }

  /**
   * The item's own fault, a failed record's words, or null: `reads` threw or timed out, an item not in the project, a
   * kind that does not build, a circle.
   */
  failed(projectId: string, itemId: string): string | null {
    const answer = this.of(projectId, itemId)
    if ('failed' in answer) return answer.failed
    for (const read of answer.items) {
      const standing = this.deps.standing(projectId, read)
      if (standing === 'gone') return fault(`it reads ${read}, which is not in the project`)
      if (standing === 'no-build') return fault(`it reads ${read}, which is of a kind that does not build`)
    }
    const circle = this.circleOf(projectId, itemId)
    if (!circle) return null
    const named = circle.length > MOST_NAMED ? [...circle.slice(0, MOST_NAMED), '…'] : circle
    return fault(`it reads itself, through ${named.join(', ')}`)
  }

  /**
   * A cause outside the item, the words of `BuildState.blocked`, or null: an item read with no good build and none on
   * its way, or whose toolkit is not loaded or is off.
   */
  blocked(projectId: string, itemId: string, state: (id: string) => BuildState): string | null {
    for (const read of this.itemsOf(projectId, itemId)) {
      const standing = this.deps.standing(projectId, read)
      if (standing === 'off') return fault(`${read}'s toolkit is off in this project`)
      if (standing === 'not-loaded') return fault(`${read}'s toolkit is not loaded`)
      if (this.deps.good(projectId, read)) continue
      const { status } = state(read)
      if (status !== 'pending' && status !== 'building') return fault(`${read} has no good build yet`)
    }
    return null
  }

  forget(projectId: string, itemId: string): void {
    const items = this.held.get(projectId)
    items?.get(itemId)?.asking?.stop.abort()
    items?.delete(itemId)
  }

  private itemsOf(projectId: string, itemId: string): string[] {
    const answer = this.of(projectId, itemId)
    return 'failed' in answer ? [] : answer.items
  }

  private of_(projectId: string): Map<string, Held> {
    let items = this.held.get(projectId)
    if (!items) this.held.set(projectId, (items = new Map()))
    return items
  }

  /** The way from the item back to itself, by depth, as the ids along it with the item at both ends; null for none. */
  private circleOf(projectId: string, from: string): string[] | null {
    const seen = new Set<string>()
    const walk = (id: string): string[] | null => {
      for (const read of this.itemsOf(projectId, id)) {
        if (read === from) return [id, from]
        if (seen.has(read)) continue
        seen.add(read)
        const way = walk(read)
        if (way) return [id, ...way]
      }
      return null
    }
    return walk(from)
  }

  /** It does not reject. */
  private async answerOf(project: ProjectInfo, { item, kind }: WithKind, stop: AbortController): Promise<Answer> {
    if (!kind.reads) return NOTHING()
    const name = this.deps.toolkitName(item.toolkit)
    try {
      const asked = Promise.resolve(kind.reads({ ...item }, { project: { ...project }, signal: stop.signal }))
      const done = await within(asked, READS_TIMEOUT_MS)
      if (done) return read(done.value, name)
      stop.abort()
      return { failed: fault(`${name} did not say what it reads in ${READS_TIMEOUT_MS / 1000} s`) }
    } catch (e) {
      return { failed: fault(said(e).replace(/\s+/g, ' ').trim()) }
    }
  }
}

/** What a kind answered, held to the contract. */
function read(value: Reads, name: string): Answer {
  const unread = { failed: fault(`${name} gave no answer ${APP_TITLE} could read of what it reads`) }
  const listed: unknown = (value as Reads | null)?.items
  if (!Array.isArray(listed) || !listed.every((id) => typeof id === 'string')) return unread
  const items = [...new Set(listed as string[])]
  const { placedWith, onChange } = value
  if (placedWith !== undefined && !items.includes(placedWith)) return unread
  if (onChange !== undefined && onChange !== 'build' && onChange !== 'wait') return { failed: fault(`${name} answered an onChange that is neither 'build' nor 'wait'`) }
  if (items.length > MOST_READS) return { failed: fault(`it reads ${items.length} items, and an item reads at most ${MOST_READS}`) }
  return { items, placedWith: placedWith ?? null, waits: onChange === 'wait' }
}
