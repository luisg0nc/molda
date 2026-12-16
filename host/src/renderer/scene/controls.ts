// Scene controls in the window: what is kept of each item's, and what they do to the content a scene draws of it. They
// are put on the content alone. The layers and the marks are drawn beside it in the item's group, and are left as they
// are.

import { applyFrame, type Frame, NO_CONTROLS, type SceneControls, type Vec3 } from '@molda/sdk'
import { Matrix3, Matrix4, type Material, type Object3D, Plane, Vector3 } from 'three'
import { mergeControls } from '../../shared/controls'
import { parseRef } from '../../shared/ref'
import type { RefMap } from '../../shared/refMap'
import { NODE } from './picking'

// ---- What is kept: for each window and item, for the run. ----

/** By project, then item: those of the items that have any. */
const kept = new Map<string, Map<string, SceneControls>>()
const listeners = new Set<(projectId: string, itemId: string) => void>()

export const sceneControls = {
  /** A copy of an item's. */
  get(projectId: string, itemId: string): SceneControls {
    return structuredClone(kept.get(projectId)?.get(itemId) ?? (NO_CONTROLS as SceneControls))
  },
  /** A copy of those of every item of a project that has any, by item id. */
  of(projectId: string): Record<string, SceneControls> {
    return structuredClone(Object.fromEntries(kept.get(projectId) ?? []))
  },
  /** Changes the fields that are given and keeps the others. Whoever listens hears of a change, and of nothing else. */
  set(projectId: string, itemId: string, change: Partial<SceneControls>): void {
    const before = kept.get(projectId)?.get(itemId) ?? (NO_CONTROLS as SceneControls)
    const next = mergeControls(before, change)
    if (JSON.stringify(next) === JSON.stringify(before)) return
    let items = kept.get(projectId)
    if (!items) kept.set(projectId, (items = new Map()))
    if (!next.clip && Object.keys(next.offsets).length === 0 && next.hidden.length === 0) items.delete(itemId)
    else items.set(itemId, next)
    for (const listener of [...listeners]) {
      try {
        listener(projectId, itemId)
      } catch (e) {
        console.error(e)
      }
    }
  },
  subscribe(fn: (projectId: string, itemId: string) => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    kept.clear()
    listeners.clear()
  }
}

// ---- What they do to content. ----

/** On a node that is drawn moved: where it was built, and by how much it is moved in the item's frame. */
const MOVED = 'controlsMoved'
/** On a node that is hidden: whether it was drawn as built. */
const HIDDEN = 'controlsHidden'
/** On a node that is hidden and drawn as a ghost of itself: it is seen, and counts as not drawn (`isDrawn`). */
export const GHOST = 'controlsGhost'

interface Moved {
  built: [number, number, number]
  by: Vec3
}

/** The node's own matrix up to the content's root, its own left out: what takes a step beside it into the item's frame. */
function aboveOf(node: Object3D, root: Object3D): Matrix4 {
  const above = new Matrix4()
  for (let at = node.parent; at; at = at.parent) {
    if (at.matrixAutoUpdate) at.updateMatrix()
    above.premultiply(at.matrix)
    if (at === root) break
  }
  return above
}

/** Puts every node back as it was built. */
function asBuilt(root: Object3D): void {
  root.traverse((object) => {
    const moved = object.userData[MOVED] as Moved | undefined
    if (moved) {
      object.position.fromArray(moved.built)
      delete object.userData[MOVED]
      object.updateMatrix()
      object.matrixWorldNeedsUpdate = true
    }
    if (HIDDEN in object.userData) {
      object.visible = object.userData[HIDDEN] as boolean
      delete object.userData[HIDDEN]
    }
    delete object.userData[GHOST]
  })
}

/** The nodes of the content that the map names by each of these refs. A ref it names no node by has none. */
function nodesNamed(root: Object3D, map: RefMap, refs: Iterable<string>): Map<string, Object3D[]> {
  const byRest = new Map<string, string>()
  for (const ref of refs) {
    const rest = parseRef(ref)?.rest
    if (rest != null) byRest.set(rest, ref)
  }
  const found = new Map<string, Object3D[]>()
  if (byRest.size === 0) return found
  root.traverse((object) => {
    const name = object.userData[NODE] as string | undefined
    if (name === undefined || object === root || !Object.hasOwn(map.nodes, name)) return
    const ref = byRest.get(map.nodes[name]!)
    if (ref === undefined) return
    if (!found.has(ref)) found.set(ref, [])
    found.get(ref)!.push(object)
  })
  return found
}

/**
 * Makes an item's content what its controls say, from however it was left before: its nodes moved and hidden, and each
 * of its materials cut. It is made again whenever the content, the item's place, the controls or what lies over the
 * content (`highlight.ts`) change.
 */
export function applyControls(root: Object3D, map: RefMap, clip: Plane | null, controls: Readonly<SceneControls> = NO_CONTROLS, ghosts: readonly string[] = []): void {
  asBuilt(root)
  for (const [ref, nodes] of nodesNamed(root, map, Object.keys(controls.offsets))) {
    const by = controls.offsets[ref]!
    for (const node of nodes) {
      // The step as the node's parent has it, whatever turns and scales are above it, such as a file's own space.
      const step = new Vector3(...by).applyMatrix3(new Matrix3().setFromMatrix4(aboveOf(node, root)).invert())
      node.userData[MOVED] = { built: node.position.toArray(), by } satisfies Moved
      node.position.add(step)
      node.updateMatrix()
      node.matrixWorldNeedsUpdate = true
    }
  }
  for (const nodes of nodesNamed(root, map, controls.hidden).values()) {
    for (const node of nodes) {
      if (!(HIDDEN in node.userData)) node.userData[HIDDEN] = node.visible
      node.visible = false
    }
  }
  // Of what is hidden, what is drawn as a ghost: seen again, and tagged as not drawn.
  for (const nodes of nodesNamed(root, map, ghosts).values()) {
    for (const node of nodes) {
      if (!(HIDDEN in node.userData)) continue
      node.visible = true
      node.userData[GHOST] = true
    }
  }
  const planes = clip ? [clip] : null
  root.traverse((object) => {
    const { material } = object as Object3D & { material?: Material | Material[] }
    for (const one of Array.isArray(material) ? material : material ? [material] : []) one.clippingPlanes = planes
  })
}

/** Whether something of a content is drawn: it and all above it, up to the content's root. A ghost is not. */
export function isDrawn(object: Object3D, root: Object3D): boolean {
  for (let at: Object3D | null = object; at && at !== root; at = at.parent) if (!at.visible || at.userData[GHOST]) return false
  return true
}

/** How far something of a content is drawn from where it was built, in the project's frame. */
export function offsetInProject(object: Object3D, frame: Frame): Vector3 {
  const sum: Vec3 = [0, 0, 0]
  for (let at: Object3D | null = object; at; at = at.parent) {
    const moved = at.userData[MOVED] as Moved | undefined
    if (moved) for (const i of [0, 1, 2] as const) sum[i] += moved.by[i]
  }
  return new Vector3(...applyFrame({ position: [0, 0, 0], rotation: frame.rotation }, sum))
}

/** Whether a clip cuts a point of the project away, as the GPU does: a point on the plane is kept. */
export const isCutAway = (clip: Plane | null, point: Vector3): boolean => clip !== null && clip.distanceToPoint(point) < -1e-6
