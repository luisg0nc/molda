// The Explode of an item's own view: its top parts moved apart along a way, by an amount. It is the window's, for the run,
// by project and item, and written to no file. It moves the parts through the item's `SceneControls.offsets`, so that
// what a toolkit draws over a part follows it, and every view of the item, the Assembly's too, has them apart.
//
// It knows its own offsets, by their words: offsets anyone else sets meanwhile (Claude's, a toolkit's) turn it off and
// stay as they are. At a project's close its own are taken off; another's stay, as a toolkit's always have.

import type { Ref, Vec3 } from '@molda/sdk'
import { sceneControls } from '../scene/controls'

/** Out from the middle, or along one axis only. */
export type ExplodeWay = 'middle' | 'x' | 'y' | 'z'

export const EXPLODE_WAYS: readonly ExplodeWay[] = ['middle', 'x', 'y', 'z']

export interface PartsExplode {
  on: boolean
  way: ExplodeWay
  /** From 0 to 1. */
  amount: number
}

export const PARTS_EXPLODE_AT_FIRST: PartsExplode = Object.freeze({ on: false, way: 'middle', amount: 0.5 })

/** How long the parts take to go apart or back together; no time at all with reduced motion. */
export const EXPLODE_MS = 220

export const ONE_PART = 'One part: nothing to move apart'
/** Of an alternate, which has no parts to move though it may show several. */
export const NOTHING_HERE = 'Nothing here moves apart'
export const SHARED_MIDDLE = 'These parts share a middle: choose an axis'

/** A top part of an item, its box in the item's frame as it stands, with no offsets. */
export interface PartBox {
  ref: Ref
  min: Vec3
  max: Vec3
}

/** Two centres nearer than this along a way are one place. */
const SAME_MM = 0.01
const AXIS = { x: 0, y: 1, z: 2 } as const

const middleOf = (box: PartBox): Vec3 => [0, 1, 2].map((i) => (box.min[i]! + box.max[i]!) / 2) as Vec3

/**
 * Where each part is moved to, in the item's frame: none that do not move. From the middle, each part goes away from the
 * middle of them all along the line through its own middle; along an axis, the parts are put in order along it and
 * spread evenly, about the middle one (from the lowest for Z, which stays). The one that goes furthest goes the parts'
 * reach (half the diagonal of their box) times the amount.
 */
export function partsOffsets(parts: readonly PartBox[], { way, amount }: Pick<PartsExplode, 'way' | 'amount'>): Record<Ref, Vec3> {
  const offsets: Record<Ref, Vec3> = {}
  if (amount <= 0 || parts.length < 2) return offsets
  const lo = [0, 1, 2].map((i) => Math.min(...parts.map((part) => part.min[i]!)))
  const hi = [0, 1, 2].map((i) => Math.max(...parts.map((part) => part.max[i]!)))
  const reach = Math.max(Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) / 2, 0.5)
  const middles = parts.map(middleOf)
  if (way === 'middle') {
    const centre = [0, 1, 2].map((i) => (lo[i]! + hi[i]!) / 2)
    const away = middles.map((at) => at.map((n, i) => n - centre[i]!))
    const furthest = Math.max(...away.map((d) => Math.hypot(...d)))
    if (furthest <= SAME_MM) return offsets
    parts.forEach((part, n) => {
      const by = away[n]!.map((d) => (d / furthest) * reach * amount + 0) as Vec3
      if (Math.hypot(...by) > 1e-9) offsets[part.ref] = by
    })
    return offsets
  }
  const i = AXIS[way]
  // In order along the axis, and those at one place by the order they were given in.
  const order = parts.map((_, n) => n).sort((a, b) => middles[a]![i]! - middles[b]![i]! || a - b)
  for (let from = 0; from < order.length; ) {
    let to = from + 1
    while (to < order.length && middles[order[to]!]![i]! - middles[order[to - 1]!]![i]! <= SAME_MM) to++
    order.splice(from, to - from, ...order.slice(from, to).sort((a, b) => a - b))
    from = to
  }
  const first = way === 'z' ? 0 : (order.length - 1) / 2
  const span = Math.max(...order.map((_, rank) => Math.abs(rank - first)))
  order.forEach((n, rank) => {
    const by: Vec3 = [0, 0, 0]
    by[i] = ((rank - first) / span) * reach * amount + 0
    if (by[i] !== 0) offsets[parts[n]!.ref] = by
  })
  return offsets
}

/** Why nothing moves apart with this way, in words; null where something does. */
export function nothingApart(parts: readonly PartBox[], way: ExplodeWay): string | null {
  if (parts.length < 2) return ONE_PART
  return Object.keys(partsOffsets(parts, { way, amount: 1 })).length === 0 ? SHARED_MIDDLE : null
}

/** Offsets in words, the same for the same moves whatever their order. */
export const offsetWords = (offsets: Readonly<Record<Ref, Vec3>>): string =>
  JSON.stringify(
    Object.keys(offsets)
      .filter((ref) => offsets[ref]!.some((n) => n !== 0))
      .sort()
      .map((ref) => [ref, offsets[ref]])
  )

const NONE = offsetWords({})

const kept = new Map<string, Map<string, PartsExplode>>()
/** By project, then item: the words of the offsets it set last, while they are its own. */
const own = new Map<string, Map<string, string>>()
const listeners = new Set<() => void>()
const tell = (): void => {
  for (const listener of [...listeners]) listener()
}

const ownAs = (projectId: string, item: string, words: string): void => {
  let items = own.get(projectId)
  if (!items) own.set(projectId, (items = new Map()))
  items.set(item, words)
}

/** What it hears of the scene controls, wherever they are changed: the item page need not be open. */
let unheard: (() => void) | null = null

/** A change of an item's controls while its Explode is on: a cut, or offsets not its own, turn it off. */
function heard(projectId: string, item: string): void {
  if (!partsExplode.of(projectId, item).on) return
  if (sceneControls.get(projectId, item).clip) {
    // A cut puts the parts back together: its own offsets go with the switch; another's stay.
    const apart = partsExplode.apart(projectId, item)
    store(projectId, item, { ...partsExplode.of(projectId, item), on: false })
    if (apart) partsExplode.move(projectId, item, {})
  } else if (!partsExplode.owns(projectId, item)) store(projectId, item, { ...partsExplode.of(projectId, item), on: false })
}

function store(projectId: string, item: string, next: PartsExplode): void {
  let items = kept.get(projectId)
  if (!items) kept.set(projectId, (items = new Map()))
  items.set(item, next)
  tell()
}

export const partsExplode = {
  of: (projectId: string, item: string): PartsExplode => kept.get(projectId)?.get(item) ?? PARTS_EXPLODE_AT_FIRST,

  /**
   * Turned on, the item's cut goes, as Section takes it, and whatever offsets it has are the Explode's from then on: the
   * person's press takes them over.
   */
  set(projectId: string, item: string, change: Partial<PartsExplode>): void {
    const was = partsExplode.of(projectId, item)
    const amount = change.amount === undefined || Number.isNaN(change.amount) ? was.amount : Math.min(1, Math.max(0, change.amount))
    const way = change.way !== undefined && EXPLODE_WAYS.includes(change.way) ? change.way : was.way
    const next: PartsExplode = { on: change.on ?? was.on, way, amount }
    if (next.on === was.on && next.way === was.way && next.amount === was.amount) return
    if (next.on && !was.on) {
      unheard?.()
      unheard = sceneControls.subscribe(heard)
      if (sceneControls.get(projectId, item).clip) sceneControls.set(projectId, item, { clip: null })
      ownAs(projectId, item, offsetWords(sceneControls.get(projectId, item).offsets))
    }
    store(projectId, item, next)
  },

  /** Sets the item's offsets as its own. */
  move(projectId: string, item: string, offsets: Readonly<Record<Ref, Vec3>>): void {
    ownAs(projectId, item, offsetWords(offsets))
    sceneControls.set(projectId, item, { offsets: { ...offsets } })
  },

  /** Whether the item's offsets now are its own: the last it set, or none where it has set none. */
  owns(projectId: string, item: string): boolean {
    return offsetWords(sceneControls.get(projectId, item).offsets) === (own.get(projectId)?.get(item) ?? NONE)
  },

  /** Whether the item is drawn apart by its own offsets: no chip says so on the item's own page. */
  apart(projectId: string, item: string): boolean {
    const now = offsetWords(sceneControls.get(projectId, item).offsets)
    return now !== NONE && now === own.get(projectId)?.get(item)
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },

  /** The project was closed: its own offsets are taken off, another's stay, and nothing of it is kept. */
  forget(projectId: string): void {
    for (const item of own.get(projectId)?.keys() ?? []) if (partsExplode.apart(projectId, item)) sceneControls.set(projectId, item, { offsets: {} })
    own.delete(projectId)
    if (kept.delete(projectId)) tell()
  },

  /** As the window began: for tests. */
  reset(): void {
    kept.clear()
    own.clear()
    listeners.clear()
    unheard?.()
    unheard = null
  }
}
