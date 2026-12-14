// The rules of a stage (`Stage`, SDK 1.4): which items of the project a staged scene draws, and how. Main holds what a
// toolkit gives (`stage`, `camera`, `size`) to them before it asks the window, and the window works the stage into what
// it draws (`stagedScene`), so one rule has the words, the limits and the arithmetic.

import { frameMatrix, type Frame, type Ref, type SceneControls, type Stage, type StageLabel, type Vec3 } from '@molda/sdk'
import { isObject, isVec3, numbers } from './controls'
import type { ItemState } from './items'
import { MAX_SIZE, MIN_SIZE, type NotDrawn } from './look'
import { parseRef } from './ref'

/** The most items one stage names. */
export const MOST_STAGED_ITEMS = 200
/** The most refs of each of a stage's `hidden`, `moves` and `emphasis`. */
export const MOST_STAGED_REFS = 500
/** The most labels of a stage. */
export const MOST_LABELS = 50
/** The longest text of a label, in characters. */
export const MAX_LABEL = 60
/** The most staged views of one toolkit that are alive at once. */
export const MOST_STAGED_VIEWS = 4

const FIELDS = ['items', 'hidden', 'moves', 'emphasis', 'labels']
const CONTROL_CHARACTER = /[\p{Cc}\p{Zl}\p{Zp}]/u

/** Whether `ref` is an item of `items`, or a ref below one; with `rest`, only a ref below one. */
function within(ref: unknown, items: ReadonlySet<string>, rest = false): boolean {
  const parsed = typeof ref === 'string' ? parseRef(ref) : null
  return parsed !== null && items.has(parsed.item) && (!rest || parsed.rest !== null)
}

/** Why `value` is not the fields of a camera or a size, in words, when it has one that is none; else null. */
function otherField(value: Record<string, unknown>, fields: string[], what: string): string | null {
  const other = Object.keys(value).find((key) => !fields.includes(key))
  return other === undefined ? null : `${JSON.stringify(other)} is no field of ${what}: they are ${fields.slice(0, -1).join(', ')} and ${fields[fields.length - 1]}`
}

/**
 * Why `value` is not a stage of a project whose items are `items`, in words that name the place; null when it is. It
 * says only whether the stage may be drawn: an item that is not placed or built is a thing to say in a picture, not a
 * fault of the stage.
 */
export function stageProblem(value: unknown, items: ReadonlyArray<{ id: string }>): string | null {
  if (!isObject(value)) return 'a stage is an object with items, and hidden, moves, emphasis and labels if it has them'
  const other = otherField(value, FIELDS, 'a stage')
  if (other !== null) return other
  const { items: named, hidden, moves, emphasis, labels } = value
  if (!Array.isArray(named)) return 'stage.items is a list of the ids of items'
  if (named.length > MOST_STAGED_ITEMS) return `stage.items names ${named.length} items: ${MOST_STAGED_ITEMS} at most`
  const ids = new Set(items.map((one) => one.id))
  const seen = new Set<string>()
  // By its places, so that a hole in a list is looked at too.
  for (let i = 0; i < named.length; i++) {
    const id: unknown = named[i]
    if (typeof id !== 'string' || !ids.has(id)) return `stage.items[${i}] is no item of the project`
    if (seen.has(id)) return `stage.items[${i}] repeats ${JSON.stringify(id)}`
    seen.add(id)
  }
  if (hidden !== undefined) {
    if (!Array.isArray(hidden)) return 'stage.hidden is a list of refs'
    if (hidden.length > MOST_STAGED_REFS) return `stage.hidden names ${hidden.length} refs: ${MOST_STAGED_REFS} at most`
    for (let i = 0; i < hidden.length; i++) if (!within(hidden[i], seen, true)) return `stage.hidden[${i}] is not a ref within an item of stage.items`
  }
  if (moves !== undefined) {
    if (!isObject(moves)) return 'stage.moves is an object of refs, each with how far it is moved'
    const entries = Object.entries(moves)
    if (entries.length > MOST_STAGED_REFS) return `stage.moves names ${entries.length} refs: ${MOST_STAGED_REFS} at most`
    for (const [ref, by] of entries) {
      if (!within(ref, seen)) return `stage.moves[${JSON.stringify(ref)}] is no item and no ref of an item of stage.items`
      if (!isVec3(by)) return numbers(`stage.moves[${JSON.stringify(ref)}]`)
    }
  }
  if (emphasis !== undefined) {
    if (!Array.isArray(emphasis)) return 'stage.emphasis is a list of items and refs'
    if (emphasis.length > MOST_STAGED_REFS) return `stage.emphasis names ${emphasis.length} refs: ${MOST_STAGED_REFS} at most`
    for (let i = 0; i < emphasis.length; i++) if (!within(emphasis[i], seen)) return `stage.emphasis[${i}] is no item and no ref of an item of stage.items`
  }
  if (labels !== undefined) {
    if (!Array.isArray(labels)) return 'stage.labels is a list of { ref, text }'
    if (labels.length > MOST_LABELS) return `stage.labels names ${labels.length} labels: ${MOST_LABELS} at most`
    for (let i = 0; i < labels.length; i++) {
      const label: unknown = labels[i]
      if (!isObject(label) || Object.keys(label).some((key) => key !== 'ref' && key !== 'text')) return `stage.labels[${i}] is { ref, text }`
      if (!within(label.ref, seen)) return `stage.labels[${i}].ref is no item and no ref of an item of stage.items`
      const { text } = label
      if (typeof text !== 'string' || text.length === 0 || [...text].length > MAX_LABEL || CONTROL_CHARACTER.test(text)) return `stage.labels[${i}].text is 1 to ${MAX_LABEL} characters on one line`
    }
  }
  return null
}

/** Why `value` is not where a staged scene is looked at from, in words; null when it is. */
export function cameraProblem(value: unknown): string | null {
  if (!isObject(value)) return 'a camera is an object with position and target'
  const other = otherField(value, ['position', 'target'], 'a camera')
  if (other !== null) return other
  const { position, target } = value
  if (!isVec3(position)) return numbers('camera.position')
  if (!isVec3(target)) return numbers('camera.target')
  if (position.every((n, i) => n === target[i])) return 'camera.position and camera.target are one point, so it looks at nothing'
  return null
}

/** Why `value` is not the size of a picture of a staged scene, in words; null when it is. */
export function sizeProblem(value: unknown): string | null {
  if (!isObject(value)) return 'a size is an object with width and height'
  const other = otherField(value, ['width', 'height'], 'a size')
  if (other !== null) return other
  for (const side of ['width', 'height'] as const) {
    const n = value[side]
    if (typeof n !== 'number' || !Number.isInteger(n) || n < MIN_SIZE || n > MAX_SIZE) return `size.${side} is a whole number from ${MIN_SIZE} to ${MAX_SIZE}`
  }
  return null
}

/** What a stage comes to for the items of a project. */
export interface Staged {
  /** The items drawn, in the order of `stage.items`, each at the frame the stage puts it at. */
  drawn: ItemState[]
  /** The items named that are not drawn, and why, in the order named. */
  notDrawn: NotDrawn[]
  /** The controls of each item drawn: the stage's hidden refs and moved refs, and no cut. */
  controls: Record<string, SceneControls>
  /** The stage's emphasis, of the items drawn. */
  emphasis: Ref[]
  /** The stage's labels, of the items drawn. */
  labels: StageLabel[]
}

/** Why an item named cannot be drawn, in the order the host looks; null when it can. */
function notDrawnWhy(item: ItemState | undefined): string | null {
  if (!item) return 'gone'
  if (item.state !== 'ready') return item.problem ?? 'not ready'
  if (item.drawsNothing) return 'its kind draws nothing'
  if (!item.views.some((view) => view.id === 'scene')) return 'has no 3D view'
  if (!item.frame) return 'not placed'
  return null
}

/** A move in the project's frame, as the item's frame has it: turned back by the frame's rotation. */
function inFrameOf(frame: Frame, by: Vec3): Vec3 {
  const m = frameMatrix({ position: [0, 0, 0], rotation: frame.rotation })
  // The transpose of the rotation, which is its inverse; `+ 0` has no negative zero.
  return [0, 1, 2].map((row) => m[row * 4]! * by[0] + m[row * 4 + 1]! * by[1] + m[row * 4 + 2]! * by[2] + 0) as Vec3
}

/**
 * The items a stage draws, from the items of the project as the window has them (`stage` as `stageProblem` passes it).
 * An item is moved by its own move and by those of the items it is placed with, all the way down, drawn or not, as
 * Explode moves what stands on an item. Nothing it is given is changed.
 */
export function stagedScene(items: ItemState[], stage: Stage): Staged {
  const byId = new Map(items.map((item) => [item.id, item]))
  const moves = Object.entries(stage.moves ?? {})
  const moveOf = (id: string): Vec3 => (stage.moves && Object.hasOwn(stage.moves, id) ? stage.moves[id]! : [0, 0, 0])
  /** What an item is moved by: the sum along the items it is placed with; a circle is cut where it comes round. */
  const movedBy = (item: ItemState): Vec3 => {
    const sum: Vec3 = [0, 0, 0]
    const seen = new Set<string>()
    for (let at: ItemState | undefined = item; at && !seen.has(at.id); at = at.placedWith ? byId.get(at.placedWith) : undefined) {
      seen.add(at.id)
      const by = moveOf(at.id)
      for (let axis = 0; axis < 3; axis++) sum[axis]! += by[axis]!
    }
    return sum
  }

  const drawn: ItemState[] = []
  const notDrawn: NotDrawn[] = []
  for (const id of stage.items) {
    const item = byId.get(id)
    const problem = notDrawnWhy(item)
    if (problem !== null || !item?.frame) {
      notDrawn.push({ id, problem: problem ?? 'not placed' })
      continue
    }
    const [dx, dy, dz] = movedBy(item)
    const { position, rotation } = item.frame
    drawn.push({ ...item, frame: { position: [position[0] + dx!, position[1] + dy!, position[2] + dz!], rotation: [...rotation] } })
  }

  const controls: Record<string, SceneControls> = {}
  for (const item of drawn) {
    const offsets: Record<Ref, Vec3> = {}
    for (const [ref, by] of moves) {
      const parsed = parseRef(ref)
      if (parsed?.item === item.id && parsed.rest !== null) offsets[ref] = inFrameOf(item.frame!, by)
    }
    const hidden = (stage.hidden ?? []).filter((ref) => parseRef(ref)?.item === item.id)
    controls[item.id] = { clip: null, offsets, hidden }
  }

  const isDrawn = (ref: Ref): boolean => {
    const parsed = parseRef(ref)
    return parsed !== null && controls[parsed.item] !== undefined
  }
  return { drawn, notDrawn, controls, emphasis: (stage.emphasis ?? []).filter(isDrawn), labels: (stage.labels ?? []).filter((label) => isDrawn(label.ref)).map(({ ref, text }) => ({ ref, text })) }
}
