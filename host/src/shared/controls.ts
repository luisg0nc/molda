// The rules of scene controls (`SceneControls`), which main and the window both hold what a toolkit gives them to: a
// clipping plane, nodes drawn moved, and nodes not drawn, for one item.

import { applyFrame, type Frame, NO_CONTROLS, type Plane, type SceneControls, type Vec3 } from '@molda/sdk'
import { parseRef } from './ref'
import type { RefMap } from './refMap'

/** The most offsets, and the most hidden refs, of one item. */
export const MOST_CONTROLLED = 500
/** The furthest a number of them may be from nothing, in mm. */
const FURTHEST = 1e9

const FIELDS = ['clip', 'offsets', 'hidden']
const SHAPE = 'controls are an object with clip, offsets and hidden'

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export const isVec3 = (value: unknown): value is Vec3 =>
  Array.isArray(value) && value.length === 3 && [0, 1, 2].every((i) => Number.isFinite(value[i]) && Math.abs(value[i] as number) <= FURTHEST)

export const numbers = (what: string): string => `${what} is three finite numbers, none past 1e9 mm`

/**
 * Why `value` is not controls of the item, or a change to them, in words; null when it is. A field that is left out, or
 * undefined, says nothing.
 */
export function controlsProblem(value: unknown, item: string): string | null {
  if (!isObject(value)) return SHAPE
  const other = Object.keys(value).find((key) => !FIELDS.includes(key))
  if (other !== undefined) return `${JSON.stringify(other)} is no control: they are clip, offsets and hidden`
  const { clip, offsets, hidden } = value
  const ofItem = (ref: unknown): boolean => typeof ref === 'string' && parseRef(ref)?.item === item
  if (clip !== undefined && clip !== null) {
    if (!isObject(clip)) return 'clip is null, or a plane { at, normal }'
    if (!isVec3(clip.at)) return numbers('clip.at')
    if (!isVec3(clip.normal)) return numbers('clip.normal')
    if (Math.hypot(...clip.normal) === 0) return 'clip.normal is zero, so it points to no side'
  }
  if (offsets !== undefined) {
    if (!isObject(offsets)) return 'offsets is an object of refs, each with how far it is moved'
    const entries = Object.entries(offsets)
    if (entries.length > MOST_CONTROLLED) return `offsets names ${entries.length} refs: ${MOST_CONTROLLED} at most`
    for (const [ref, by] of entries) {
      if (!ofItem(ref)) return `offsets[${JSON.stringify(ref)}] is not a ref of ${item}`
      if (!isVec3(by)) return numbers(`offsets[${JSON.stringify(ref)}]`)
    }
  }
  if (hidden !== undefined) {
    if (!Array.isArray(hidden)) return 'hidden is a list of refs'
    if (hidden.length > MOST_CONTROLLED) return `hidden names ${hidden.length} refs: ${MOST_CONTROLLED} at most`
    // By its places, so that a hole in the list is looked at too.
    for (let i = 0; i < hidden.length; i++) if (!ofItem(hidden[i])) return `hidden[${i}] is not a ref of ${item}`
  }
  return null
}

/** `now` with each field the change gives in the place of its own: a copy that shares nothing with either. */
export function mergeControls(now: Readonly<SceneControls>, change: Partial<SceneControls>): SceneControls {
  return structuredClone({
    clip: change.clip === undefined ? now.clip : change.clip,
    offsets: change.offsets ?? now.offsets,
    hidden: change.hidden ?? now.hidden
  })
}

/** The controls of each item a picture or a show names: the fields given for it, and none of the others. */
export const controlsAlone = (byItem: Record<string, Partial<SceneControls>>): Record<string, SceneControls> =>
  Object.fromEntries(Object.entries(byItem).map(([id, change]) => [id, mergeControls(NO_CONTROLS, change)]))

/** Whether an item's content is hidden whole: `hidden` names every node its ref map names. */
export function hiddenWhole(itemId: string, { nodes }: RefMap, hidden: readonly string[]): boolean {
  const rests = Object.values(nodes)
  const named = new Set(hidden)
  return rests.length > 0 && rests.every((rest) => named.has(`${itemId}/${rest}`))
}

/** What controls do to an item's content,in the words the person reads; none for controls that do nothing. */
export function controlWords({ clip, offsets, hidden }: Readonly<SceneControls>): string[] {
  const moved = Object.values(offsets).some((by) => by.some((n) => n !== 0))
  return [...(clip ? ['Cut'] : []), ...(moved ? ['Moved apart'] : []), ...(hidden.length > 0 ? ['Hidden'] : [])]
}

/**
 * An item's clip in the project's frame, as three.js's `Plane` takes it: a point `p` is drawn where `normal·p +
 * constant` is zero or more, so the normal is the clip's turned about.
 */
export function clipOf({ at, normal }: Plane, frame: Frame): { normal: Vec3; constant: number } {
  const length = Math.hypot(...normal)
  const turned = applyFrame({ position: [0, 0, 0], rotation: frame.rotation }, normal)
  // `0 - n` has no negative zero, which `-n` has.
  const kept = turned.map((n) => 0 - n / length) as Vec3
  const on = applyFrame(frame, at)
  return { normal: kept, constant: 0 - (kept[0] * on[0] + kept[1] * on[1] + kept[2] * on[2]) }
}
