// Which ref is under a hit, and which parts of an item's content a ref is: the ref map's rules over three.js's objects.
// A ref map names the nodes of the file by their own names. The loader renames objects, so each is tagged with its
// node's name as it is read (`content.ts`), and `object.name` is never looked at.

import type { Ref } from '@molda/sdk'
import type * as THREE from 'three'
import { APP } from '../../shared/app'
import { pickedAt, pickedRest, refAt, type RefMap, restAt, stretchesOf, wantedRests } from '../../shared/refMap'

/** On the object that is a node of the file: the node's name, empty for one with none. */
export const NODE = `${APP.name}Node`
/** On a mesh that is one primitive of several: how many triangles of its node's mesh come before its own. */
export const TRIANGLES_BEFORE = `${APP.name}TrianglesBefore`
/** On a mesh as it is read: the colour of its material in the file, as `#rrggbb`. */
export const COLOUR = `${APP.name}Colour`
/** On what the scene lays over the content, which is no part of it. */
export const OVERLAY = `${APP.name}Overlay`

/** The meshes of an item's content. Lines, such as edges, are not picked and are not part of this. */
export function contentMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = []
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && !object.userData[OVERLAY]) meshes.push(object as THREE.Mesh)
  })
  return meshes
}

export const triangleCount = (mesh: THREE.Mesh): number => Math.floor((mesh.geometry.index ?? mesh.geometry.getAttribute('position')).count / 3)

/** The names of the nodes a mesh is in, its own first. */
function nodesOf(object: THREE.Object3D): string[] {
  const names: string[] = []
  for (let at: THREE.Object3D | null = object; at; at = at.parent) {
    const name = at.userData[NODE] as string | undefined
    if (name !== undefined) names.push(name)
  }
  return names
}

const trianglesBefore = (object: THREE.Object3D): number => (object.userData[TRIANGLES_BEFORE] as number | undefined) ?? 0

/** The ref where an item's content is hit, or null where its map says nothing. */
export function refOfHit(item: string, map: RefMap, hit: { object: THREE.Object3D; faceIndex?: number | null }): Ref | null {
  const triangle = typeof hit.faceIndex === 'number' ? trianglesBefore(hit.object) + hit.faceIndex : null
  const rest = pickedAt(map, nodesOf(hit.object), triangle)
  return rest === null ? null : `${item}/${rest}`
}

/**
 * The range of the ref map a hit is in, with the mesh's own triangles `[from, to)` it holds there: a face the map names.
 * Null where the hit is on no range, only on a node.
 */
export function rangeOfHit(item: string, map: RefMap, hit: { object: THREE.Object3D; faceIndex?: number | null }): { ref: Ref; span: [number, number] } | null {
  const own = nodesOf(hit.object)[0]
  if (typeof hit.faceIndex !== 'number' || own === undefined) return null
  const before = trianglesBefore(hit.object)
  const rest = refAt(map, own, before + hit.faceIndex)
  if (rest === null || rest === refAt(map, own, null)) return null
  const stretches = stretchesOf(map, own, before, triangleCount(hit.object as THREE.Mesh))
  const at = stretches.findIndex(([from, to]) => hit.faceIndex! >= from && hit.faceIndex! < to)
  if (at < 0) return null
  let [from, to] = stretches[at]!
  const same = (i: number): boolean => refAt(map, own, before + stretches[i]![0]) === rest
  for (let i = at - 1; i >= 0 && same(i); i--) from = stretches[i]![0]
  for (let i = at + 1; i < stretches.length && same(i); i++) to = stretches[i]![1]
  return { ref: `${item}/${pickedRest(map, rest)}`, span: [from, to] }
}

/**
 * The ref of the nearest node of a hit's object that its item's map names: what the list of parts has a row for, never a
 * face or a range of one. Null where the map names none.
 */
export function nodeRefOfHit(item: string, map: RefMap, object: THREE.Object3D): Ref | null {
  for (let at: THREE.Object3D | null = object; at; at = at.parent) {
    const name = at.userData[NODE] as string | undefined
    if (name !== undefined && Object.hasOwn(map.nodes, name)) return `${item}/${map.nodes[name]}`
  }
  return null
}

export interface Part {
  mesh: THREE.Mesh
  /** The mesh's own triangles `[from, to)` that are of the ref, or all of it. */
  spans: Array<[number, number]> | 'all'
}

/**
 * The parts of an item's content that are of a ref, by its rest; null is the item. A node the map names by the ref is
 * all of it, with all under it, as the scene's controls take it (`controls.ts`), though a hit there may answer a ref of
 * its own, such as a face's. Else they are those a hit would answer it for.
 */
export function partsOfRef(root: THREE.Object3D, map: RefMap, rest: string | null): Part[] {
  const meshes = contentMeshes(root)
  if (rest === null) return meshes.map((mesh) => ({ mesh, spans: 'all' }))
  const parts: Part[] = []
  // An alias is all that it leads to.
  const wanted = wantedRests(map, rest)
  for (const mesh of meshes) {
    const nodes = nodesOf(mesh)
    if (nodes.some((node) => Object.hasOwn(map.nodes, node) && wanted.has(map.nodes[node]))) {
      parts.push({ mesh, spans: 'all' })
      continue
    }
    const before = trianglesBefore(mesh)
    const count = triangleCount(mesh)
    const spans: Array<[number, number]> = []
    for (const [from, to] of stretchesOf(map, nodes[0], before, count)) {
      const held = restAt(map, nodes, before + from)
      if (held === null || !wanted.has(held)) continue
      const last = spans.at(-1)
      if (last && last[1] === from) last[1] = to
      else spans.push([from, to])
    }
    if (spans.length) parts.push({ mesh, spans: spans.length === 1 && spans[0][0] === 0 && spans[0][1] === count ? 'all' : spans })
  }
  return parts
}
