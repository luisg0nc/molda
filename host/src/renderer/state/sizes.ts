// The sizes the person measures in each scene of a project (the Assembly, or an item's own view): at most 100, the first
// face of one that waits for its second, the one chosen in the lane, and the last thing said. It is the window's, for
// the run, written to no file: the brief is how a size is kept. An end is kept in its item's frame with its item, ref,
// build and surface; what a size comes to is worked out by `shared/sizes.ts` from the items' frames as they are, never
// from where Explode draws them.

import { applyFrame, type Frame, type MeasuredSize, type Ref, type SizeMeasure, type Vec3 } from '@molda/sdk'
import { between, placed, round, type SizeFace, type Sized, sizeText, wall } from '../../shared/sizes'
import type { FaceHit } from '../scene/measure'

export const MOST_SIZES = 100

/** One end of a size: a face, in its item's frame. */
export interface SizeEnd extends FaceHit {
  surface: NonNullable<FaceHit['surface']>
  /** The surface is the toolkit's answer for the ref, not the mesh's. */
  exact: boolean
  /** A round face taken by its axis: of a distance or an angle. */
  axis?: true
}

/**
 * What a size is taken as: across a round face, through a wall, or between two faces, which is a distance or an angle
 * as its ends say each time it is worked out (`sizedOf`), never as they said at the press.
 */
export type TakenAs = 'between' | 'diameter' | 'radius' | 'wall'

export interface ViewSize {
  id: number
  measure: TakenAs
  a: SizeEnd
  /** The second face of a distance or an angle, and the far face of a wall. */
  b?: SizeEnd
}

export interface SizesState {
  sizes: readonly ViewSize[]
  /** The first face of a size that waits for its second. */
  first: SizeEnd | null
  /** The size chosen in the lane, whose faces are lit. */
  open: number | null
  /** The last thing said: why a press took nothing, or how many went at a build. */
  note: string | null
}

export const NO_SIZES: SizesState = Object.freeze({ sizes: Object.freeze([]) as readonly ViewSize[], first: null, open: null, note: null })

export const NEITHER = 'This face is neither flat nor round, so it cannot be measured from.'
export const TOO_MANY = `At most ${MOST_SIZES} sizes in a view: remove one to take another.`

/** How many sizes went at a new build, in words. */
export const wentWords = (count: number): string =>
  count === 1 ? '1 size was on a face the new build no longer has' : `${count} sizes were on faces the new build no longer has`

/** An end of a face that was pressed: its surface is the mesh's until its toolkit answers. Null for neither flat nor round. */
export function endOf(face: FaceHit): SizeEnd | null {
  return face.surface ? { ...face, surface: face.surface, exact: false } : null
}

/** The same face of the same mesh. */
const sameFace = (a: FaceHit, b: FaceHit): boolean =>
  a.item === b.item && a.mesh === b.mesh && (a.ref !== null ? a.ref === b.ref : a.triangles[0] === b.triangles[0] && a.triangles.length === b.triangles.length)

/** An end as `shared/sizes.ts` takes it, in the project's frame by its item's frame. */
function faceIn(end: SizeEnd, frame: Frame): SizeFace {
  return { surface: placed(end.surface, frame), point: applyFrame(frame, end.point), exact: end.exact, ...(end.axis ? { axis: true as const } : {}) }
}

/** What a size comes to with its items at these frames; null where an item has none, or its faces cannot give it. */
export function sizedOf(size: ViewSize, frameOf: (item: string) => Frame | null): Sized | null {
  const one = frameOf(size.a.item)
  if (!one) return null
  const a = faceIn(size.a, one)
  if (size.measure === 'diameter' || size.measure === 'radius') return a.surface.type === 'cylinder' ? round(a, size.measure) : null
  const two = size.b && frameOf(size.b.item)
  if (!size.b || !two) return null
  const b = faceIn(size.b, two)
  return size.measure === 'wall' ? wall(a, b) : between(a, b)
}

/** A size's words, as its tag says it: `≈` where any end is the mesh's. */
export const textOf = (sized: Sized): string => sizeText(sized)

/** What a size is of, in words: its items, the first to the second. */
export function whereOf(size: ViewSize): string {
  const items = [...new Set([size.a.item, ...(size.b ? [size.b.item] : [])])]
  return items.join(' to ')
}

/** What a size is, in words. */
export const MEASURE_WORDS: Record<SizeMeasure, string> = { distance: 'Distance', angle: 'Angle', diameter: 'Diameter', radius: 'Radius', wall: 'Wall' }

/** What a size is in words: as it is worked out, and for one that cannot be, as it was taken. */
export const measureWords = (size: ViewSize, sized: Sized | null): string =>
  sized ? MEASURE_WORDS[sized.measure] : size.measure === 'between' ? 'Size' : MEASURE_WORDS[size.measure]

/** What changes of a scene's sizes at a press of a face; null where nothing does. */
export function pressFace(state: SizesState, face: FaceHit | 'cut' | null, id: number): SizesState | null {
  if (face === null || face === 'cut') return null
  const end = endOf(face)
  if (!end) return { ...state, note: NEITHER }
  const { first } = state
  if (first && sameFace(first, face)) return null
  if (state.sizes.length >= MOST_SIZES) return { ...state, first: null, note: TOO_MANY }
  if (!first) {
    if (end.surface.type === 'cylinder') return add(state, { id, measure: 'diameter', a: end })
    return { ...state, first: end, note: null }
  }
  const a = first.surface.type === 'cylinder' ? { ...first, axis: true as const } : first
  const b = end.surface.type === 'cylinder' ? { ...end, axis: true as const } : end
  return add({ ...state, first: null }, { id, measure: 'between', a, b })
}

function add(state: SizesState, size: ViewSize): SizesState {
  return { ...state, sizes: [...state.sizes, size], first: null, open: size.id, note: null }
}

/** A wall from the first face to the face behind it, in place of a second face. */
export function takeWall(state: SizesState, far: FaceHit, id: number): SizesState | null {
  const end = endOf(far)
  if (!state.first || !end || state.sizes.length >= MOST_SIZES) return null
  return add(state, { id, measure: 'wall', a: state.first, b: end })
}

/** The axis of a round size's face becomes the first end of the next: hole to hole, or hole to face. */
export function fromAxis(state: SizesState, id: number): SizesState | null {
  const size = state.sizes.find((one) => one.id === id)
  if (!size || size.a.surface.type !== 'cylinder') return null
  return { ...state, first: { ...size.a, axis: true }, note: null }
}

/** A diameter as its radius, and back. */
export function turnRound(state: SizesState, id: number): SizesState {
  return {
    ...state,
    sizes: state.sizes.map((one) => (one.id !== id ? one : { ...one, measure: one.measure === 'diameter' ? 'radius' : one.measure === 'radius' ? 'diameter' : one.measure }))
  }
}

/** Why a size cannot be kept in the brief; null where it can. */
export function cannotKeep(size: ViewSize): string | null {
  const ends = [size.a, ...(size.b ? [size.b] : [])]
  if (ends.some((end) => end.alternate)) return 'Measured on what is shown for looking at only, so it cannot be kept.'
  // A wall is kept by its first face and the point pressed: the face behind it needs no name.
  const named = size.measure === 'wall' ? [size.a] : ends
  if (named.some((end) => end.ref === null || end.build === undefined)) return 'Measured on a face with no name, so it cannot be kept.'
  return null
}

/** The size as a check or the brief takes it, with the build each ref was measured in; null where it cannot be kept. */
export function measuredOf(size: ViewSize, sized: Sized): { size: MeasuredSize; of: Record<string, number> } | null {
  if (cannotKeep(size) !== null) return null
  const endOfSize = (end: SizeEnd) => ({ ref: end.ref!, ...(end.surface.type === 'cylinder' && size.measure === 'between' ? { axis: true as const } : {}) })
  const of: Record<string, number> = { [size.a.ref!]: size.a.build! }
  if (size.b && size.measure !== 'wall') of[size.b.ref!] = size.b.build!
  const measured: MeasuredSize = {
    measure: sized.measure,
    a: endOfSize(size.a),
    ...(size.b && size.measure !== 'wall' ? { b: endOfSize(size.b) } : {}),
    ...(size.measure === 'wall' ? { at: size.a.point } : {}),
    value: sized.value,
    exact: sized.exact
  }
  return { size: measured, of }
}

/** The words of an entry a size is kept as. */
export function keptWords(size: ViewSize, sized: Sized): string {
  const ends = [size.a.ref, ...(size.b && size.measure !== 'wall' ? [size.b.ref] : [])].filter((ref): ref is Ref => ref !== null)
  const of = ends.length === 2 ? `from ${ends[0]} to ${ends[1]}` : `of ${ends[0]}`
  return `${MEASURE_WORDS[sized.measure]} ${of}: ${textOf(sized)}`
}

/** A size in words for whoever reads a picture: each end by its ref, or for one with no name the item it is a face of. */
export function sizeWords(size: ViewSize, sized: Sized): string {
  const name = (end: SizeEnd): string => end.ref ?? `a face of ${end.item}`
  const of = size.b && size.measure !== 'wall' ? `from ${name(size.a)} to ${name(size.b)}` : `of ${name(size.a)}`
  return `${MEASURE_WORDS[sized.measure]} ${of}: ${textOf(sized)}`
}

/** An end with the toolkit's answer for its ref, where it answered with a face of the type the mesh has: another is passed over. */
export const withSurface = (end: SizeEnd, surface: SizeEnd['surface'] | null): SizeEnd =>
  surface && surface.type === end.surface.type ? { ...end, surface, exact: true } : end

/** Whose face its toolkit is asked about: its item, ref and build; null for an end that is not asked about. */
export const faceKey = (end: SizeEnd): string | null => (end.ref === null || end.build === undefined || end.alternate ? null : `${end.item}\n${end.ref}\n${end.build}`)

/**
 * Each end whose face its toolkit has answered (`answers`, by `faceKey`) made exact by the answer, of the sizes and of a
 * first face that waits. A face is asked about once, so a face pressed again takes the answer from here. The very same
 * state where nothing changes.
 */
export function withAnswers(state: SizesState, answers: ReadonlyMap<string, SizeEnd['surface']>): SizesState {
  let changed = false
  const answered = (end: SizeEnd): SizeEnd => {
    const key = end.exact ? null : faceKey(end)
    const surface = key === null ? undefined : answers.get(key)
    const next = surface ? withSurface(end, surface) : end
    if (next !== end) changed = true
    return next
  }
  const next: SizesState = {
    ...state,
    sizes: state.sizes.map((size) => {
      const [a, b] = [answered(size.a), size.b && answered(size.b)]
      return a === size.a && b === size.b ? size : { ...size, a, ...(b ? { b } : {}) }
    }),
    first: state.first && answered(state.first)
  }
  return changed ? next : state
}

/** What a size's ends are taken again as after a build of an item: each end on it is given, or null where it went. */
export interface Retaken {
  /** The end it has become; null for none. */
  (end: SizeEnd): SizeEnd | null
}

/** A scene's sizes after a new build of an item: each end on it taken again, and the sizes with an end that went dropped. */
export function afterBuild(state: SizesState, item: string, retaken: Retaken): { state: SizesState; went: number } {
  let went = 0
  const again = (end: SizeEnd): SizeEnd | null => (end.item === item ? retaken(end) : end)
  const sizes = state.sizes.flatMap((size) => {
    const a = again(size.a)
    const b = size.b ? again(size.b) : undefined
    if (!a || b === null) {
      went++
      return []
    }
    return [{ ...size, a, ...(b ? { b } : {}) }]
  })
  const first = state.first && (state.first.item === item ? retaken(state.first) : state.first)
  const open = sizes.some((one) => one.id === state.open) ? state.open : null
  return { state: { sizes, first, open, note: went > 0 ? wentWords(went) : state.note }, went }
}

/** A scene's sizes with an item gone from it: its sizes and a first face of it go with it, and nothing is said. */
export function withoutItem(state: SizesState, item: string): SizesState {
  const sizes = state.sizes.filter((size) => size.a.item !== item && size.b?.item !== item)
  const first = state.first?.item === item ? null : state.first
  if (sizes.length === state.sizes.length && first === state.first) return state
  return { ...state, sizes, first, open: sizes.some((one) => one.id === state.open) ? state.open : null }
}

// ---- The store: by project and scene ----

const kept = new Map<string, Map<string, SizesState>>()
const listeners = new Set<() => void>()
let next = 1

export const sizes = {
  of: (projectId: string, scene: string): SizesState => kept.get(projectId)?.get(scene) ?? NO_SIZES,

  /** A number of its own for a new size. */
  nextId: (): number => next++,

  put(projectId: string, scene: string, state: SizesState): void {
    if (state === sizes.of(projectId, scene)) return
    let ofProject = kept.get(projectId)
    if (!ofProject) kept.set(projectId, (ofProject = new Map()))
    ofProject.set(scene, state)
    for (const listener of [...listeners]) listener()
  },

  change(projectId: string, scene: string, change: (state: SizesState) => SizesState | null): void {
    const now = change(sizes.of(projectId, scene))
    if (now) sizes.put(projectId, scene, now)
  },

  /** Takes a size out. */
  remove(projectId: string, scene: string, id: number): void {
    sizes.change(projectId, scene, (state) => ({ ...state, sizes: state.sizes.filter((one) => one.id !== id), open: state.open === id ? null : state.open }))
  },

  /** What is half done is let go: a first face. Says whether there was one. */
  letGoFirst(projectId: string, scene: string): boolean {
    if (!sizes.of(projectId, scene).first) return false
    sizes.change(projectId, scene, (state) => ({ ...state, first: null }))
    return true
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },

  forget(projectId: string): void {
    if (kept.delete(projectId)) for (const listener of [...listeners]) listener()
  },

  /** As the window began: for tests. */
  reset(): void {
    kept.clear()
    listeners.clear()
    next = 1
  }
}

/** Where a size's line is drawn from and to, in the project's frame as the items stand. */
export const pointsOf = (sized: Sized): [Vec3, Vec3] => sized.points
