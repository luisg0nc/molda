// The person's Section in each scene: whether it is on, across which axis of the project, where, which way it opens and
// what it leaves whole. It is the window's, for the run, by project and scene (`assembly`, or an item's id), and is
// written to no file. Off, it keeps all of that for the next on. It is no scene control: a toolkit's clip of an item
// (`SceneControls.clip`) is the toolkit's, and there is one cut at a time: turning the Section on empties the clip of
// each item that scene draws, and a clip set while it is on turns it off in each scene that draws the item.

import type { Ref, Vec3 } from '@molda/sdk'
import { sceneControls } from '../scene/controls'
import { type Axis, AXIS_INDEX, type SectionBar, type SectionCut } from '../scene/section'

export interface SectionState {
  on: boolean
  axis: Axis
  /** Where the cut has been along each axis, in mm: it is there again when that axis is chosen. */
  at: Readonly<Partial<Record<Axis, number>>>
  flip: boolean
  whole: readonly Ref[]
}

export const SECTION_OFF: SectionState = Object.freeze({ on: false, axis: 'z', at: Object.freeze({}), flip: false, whole: Object.freeze([]) as readonly Ref[] })

/** Where all the bars reach along their axis; null with none. */
export function reachOf(bars: readonly SectionBar[]): [number, number] | null {
  if (bars.length === 0) return null
  return [Math.min(...bars.map((bar) => bar.from)), Math.max(...bars.map((bar) => bar.to))]
}

/** A place held within what is drawn. */
export function heldIn(at: number, bars: readonly SectionBar[]): number {
  const reach = reachOf(bars)
  if (!reach || !Number.isFinite(at)) return reach ? (reach[0] + reach[1]) / 2 : 0
  return Math.min(reach[1], Math.max(reach[0], at))
}

/**
 * Where a first cut goes, from where the camera looks (`look`, from the camera to what it looks at) and where things are
 * along each axis: across the axis it looks most along, through the middle, open towards the viewer. Where the middle of
 * the whole lies in no bar (two items with a gap between them), through the middle of the bar nearest to it, the first
 * of those as near, so that the first cut meets something.
 */
export function firstCut(look: Vec3, barsOf: (axis: Axis) => readonly SectionBar[]): Pick<SectionState, 'axis' | 'at' | 'flip'> {
  const most = look.map(Math.abs)
  const axis = (['x', 'y', 'z'] as const)[most.indexOf(Math.max(...most))]!
  const bars = barsOf(axis)
  const reach = reachOf(bars)
  let at = reach ? (reach[0] + reach[1]) / 2 : 0
  if (reach && !bars.some(({ from, to }) => from <= at && at <= to)) {
    const away = ({ from, to }: SectionBar): number => Math.max(from - at, at - to)
    const nearest = bars.reduce((best, one) => (away(one) < away(best) ? one : best))
    at = (nearest.from + nearest.to) / 2
  }
  // The viewer stands on the far side of where it looks: that side is cut away. Not flipped, what lies past the place is.
  return { axis, at: { [axis]: at }, flip: look[AXIS_INDEX[axis]]! > 0 }
}

/** The cut a state draws, with the place held within what is drawn; null while it is off. */
export function cutOf(state: SectionState, bars: readonly SectionBar[]): SectionCut | null {
  if (!state.on) return null
  return { axis: state.axis, at: heldIn(state.at[state.axis] ?? Number.NaN, bars), flip: state.flip, whole: state.whole }
}

/** What a scene on show tells of itself for a first cut. */
export interface SceneShown {
  /** From the camera to what it looks at. */
  look(): Vec3
  barsOf(axis: Axis): readonly SectionBar[]
}

const kept = new Map<string, Map<string, SectionState>>()
/** By project and scene, joined by a line break. */
const scenes = new Map<string, SceneShown>()
/** By project and scene, the items each scene drew when last told. */
const drawing = new Map<string, Map<string, readonly string[]>>()
const listeners = new Set<() => void>()
/** The clip of each item as last heard, by project, so that a new one is told from one put back. */
const clips = new Map<string, Map<string, string>>()

const tell = (): void => {
  for (const listener of [...listeners]) listener()
}

/** Each item a scene draws that has a clip: it is emptied. */
function clearClips(projectId: string, scene: string): void {
  for (const item of drawing.get(projectId)?.get(scene) ?? []) {
    if (sceneControls.get(projectId, item).clip) sceneControls.set(projectId, item, { clip: null })
  }
}

export const section = {
  of: (projectId: string, scene: string): SectionState => kept.get(projectId)?.get(scene) ?? SECTION_OFF,

  /** Changes what is given and keeps the rest. Turned on, the clips of what the scene draws are emptied. */
  set(projectId: string, scene: string, change: Partial<SectionState>): void {
    const was = section.of(projectId, scene)
    const next: SectionState = { ...was, ...change, at: { ...was.at, ...change.at }, whole: [...(change.whole ?? was.whole)] }
    if (JSON.stringify(next) === JSON.stringify(was)) return
    let ofProject = kept.get(projectId)
    if (!ofProject) kept.set(projectId, (ofProject = new Map()))
    ofProject.set(scene, next)
    if (next.on && !was.on) clearClips(projectId, scene)
    tell()
  },

  /**
   * Turns it on: where it was, or the first time where `firstCut` says from the camera's look and the bars of each axis.
   */
  turnOn(projectId: string, scene: string, look: Vec3, barsOf: (axis: Axis) => readonly SectionBar[]): void {
    const was = section.of(projectId, scene)
    if (was.on) return
    const placed = Object.keys(was.at).length > 0
    const first = placed ? null : firstCut(look, barsOf)
    // With nothing read yet there is nowhere to cut: on, with its place worked out once there are bars (`placeFirst`).
    section.set(projectId, scene, { on: true, ...(first && barsOf(first.axis).length > 0 ? first : {}) })
  },

  /** A Section that is on with no place yet takes its first cut, where the scene on show has bars now. */
  placeFirst(projectId: string, scene: string): void {
    const was = section.of(projectId, scene)
    if (!was.on || Object.keys(was.at).length > 0) return
    const shown = scenes.get(`${projectId}\n${scene}`)
    if (!shown) return
    const first = firstCut(shown.look(), (axis) => shown.barsOf(axis))
    if (shown.barsOf(first.axis).length > 0) section.set(projectId, scene, first)
  },

  /** Off where it is on; else on, the first time across what the scene on show looks at (`provide`). */
  toggle(projectId: string, scene: string): void {
    if (section.of(projectId, scene).on) return section.set(projectId, scene, { on: false })
    const shown = scenes.get(`${projectId}\n${scene}`)
    section.turnOn(projectId, scene, shown?.look() ?? [0, 0, -1], (axis) => shown?.barsOf(axis) ?? [])
  },

  /** The scene on show of a project's view tells where its camera looks and where its things are. Returns what stops it. */
  provide(projectId: string, scene: string, shown: SceneShown): () => void {
    const key = `${projectId}\n${scene}`
    scenes.set(key, shown)
    return () => {
      if (scenes.get(key) === shown) scenes.delete(key)
    }
  },

  /** Leaves a ref whole, or cuts it again. */
  toggleWhole(projectId: string, scene: string, ref: Ref): void {
    const { whole } = section.of(projectId, scene)
    section.set(projectId, scene, { whole: whole.includes(ref) ? whole.filter((one) => one !== ref) : [...whole, ref] })
  },

  /** What a scene draws now: those its Section turned on empties the clip of, and whose new clip turns it off. */
  draws(projectId: string, scene: string, items: readonly string[]): void {
    hearClips()
    let ofProject = drawing.get(projectId)
    if (!ofProject) drawing.set(projectId, (ofProject = new Map()))
    ofProject.set(scene, [...items])
    for (const item of items) {
      const clip = sceneControls.get(projectId, item).clip
      if (!clips.has(projectId)) clips.set(projectId, new Map())
      if (clip) clips.get(projectId)!.set(item, JSON.stringify(clip))
    }
    // What comes into a scene whose Section is on is cut by it alone.
    if (section.of(projectId, scene).on) clearClips(projectId, scene)
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },

  /** Of a project that is closed or left: nothing is kept. */
  forget(projectId: string): void {
    const had = kept.delete(projectId)
    drawing.delete(projectId)
    clips.delete(projectId)
    if (had) tell()
  },

  /** As the window began: for tests. */
  reset(): void {
    kept.clear()
    drawing.clear()
    clips.clear()
    listeners.clear()
  }
}

/** A clip set by anyone, a toolkit or Claude, turns the Section off in each scene that draws the item: one cut at a time. */
function clipHeard(projectId: string, item: string): void {
  const clip = sceneControls.get(projectId, item).clip
  let items = clips.get(projectId)
  if (!items) clips.set(projectId, (items = new Map()))
  const now = clip ? JSON.stringify(clip) : ''
  const before = items.get(item) ?? ''
  if (now) items.set(item, now)
  else items.delete(item)
  if (!now || now === before) return
  for (const [scene, drawn] of drawing.get(projectId) ?? []) {
    if (drawn.includes(item) && section.of(projectId, scene).on) section.set(projectId, scene, { on: false })
  }
}

let unheard: (() => void) | null = null
/** Listens to the scene controls, again each time: one who reset them for a test took every listener away. */
function hearClips(): void {
  unheard?.()
  unheard = sceneControls.subscribe(clipHeard)
}
