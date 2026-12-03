// Where the middle of a ref is in what the scene draws of an item, in the item's frame (`shared/space.ts`): for a pin main puts there, with
// no window to ask. It reads the glTF the scene reads (`sceneContent.ts` has checked it), by the ref map's rules. The
// box of a whole mesh is that of its accessor; only some of a mesh's triangles are read corner by corner.

import type { Vec3 } from '@molda/sdk'
import { Box3, Matrix4, Quaternion, Vector3 } from 'three'
import type { Box } from '../shared/place'
import { type RefMap, restAt, restsOf, stretchesOf, wantedRests } from '../shared/refMap'
import { type Space, spaceMatrix } from '../shared/space'

interface Accessor {
  bufferView?: number
  byteOffset?: number
  componentType: number
  count: number
  type: string
  min?: number[]
  max?: number[]
}

interface Primitive {
  mode?: number
  indices?: number
  attributes?: { POSITION?: number }
}

interface Gltf {
  scene?: number
  scenes?: Array<{ nodes?: number[] }>
  nodes?: Array<{ name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }>
  meshes?: Array<{ primitives?: Primitive[] }>
  accessors?: Accessor[]
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteStride?: number }>
}

/** How many nodes deep a file is followed. */
const DEEPEST = 64
// The file is a toolkit's word, and main does nothing else while it is read.
/** The most nodes and primitives walked, together: many nodes may draw one mesh. */
const MOST_WALKED = 200_000
/** The most corners read one by one for one ref. */
const MOST_CORNERS = 5_000_000
/** The most stretches looked up for one ref: each node of a name is cut by all the ranges of that name. */
const MOST_STRETCHES = 1_000_000

/** Thrown where a file asks for more work than it is given; its message is the problem. */
class TooMuch extends Error {}
const FLOAT = 5126
/** The bytes of one index of each type an index may have. */
const INDEX_BYTES: Record<number, number> = { 5121: 1, 5123: 2, 5125: 4 }

/** The JSON chunk of a `.glb`, and the binary one after it. */
function chunks(glb: Buffer): { gltf: Gltf; bin: Buffer | null } {
  const length = glb.readUInt32LE(12)
  const gltf = JSON.parse(glb.toString('utf8', 20, 20 + length)) as Gltf
  const at = 20 + length
  const bin = glb.length >= at + 8 && glb.toString('latin1', at + 4, at + 7) === 'BIN' ? glb.subarray(at + 8, at + 8 + glb.readUInt32LE(at)) : null
  return { gltf, bin }
}

function localMatrix({ matrix, translation, rotation, scale }: NonNullable<Gltf['nodes']>[number]): Matrix4 {
  if (matrix) return new Matrix4().fromArray(matrix)
  return new Matrix4().compose(
    new Vector3().fromArray(translation ?? [0, 0, 0]),
    new Quaternion().fromArray(rotation ?? [0, 0, 0, 1]),
    new Vector3().fromArray(scale ?? [1, 1, 1])
  )
}

/** How many triangles a primitive draws, as the scene counts them: lines and points draw none. */
function trianglesOf(gltf: Gltf, { mode = 4, indices, attributes }: Primitive): number {
  const count = gltf.accessors?.[indices ?? attributes?.POSITION ?? -1]?.count ?? 0
  if (mode === 4) return Math.floor(count / 3)
  return mode === 5 || mode === 6 ? Math.max(count - 2, 0) : 0
}

/** The box of a primitive's points, by what its accessor says of them. */
function wholeBox(gltf: Gltf, primitive: Primitive): Box3 | null {
  const { min, max } = gltf.accessors?.[primitive.attributes?.POSITION ?? -1] ?? {}
  return min && max ? new Box3(new Vector3().fromArray(min), new Vector3().fromArray(max)) : null
}

/** The points of these triangles `[from, to)` of a primitive; null where they are not there to be read. */
function cornersOf(gltf: Gltf, bin: Buffer | null, primitive: Primitive, spans: Array<[number, number]>): Vector3[] | null {
  const read = (index: number | undefined) => {
    const accessor = gltf.accessors?.[index ?? -1]
    const view = gltf.bufferViews?.[accessor?.bufferView ?? -1]
    return accessor && view && view.buffer === 0 ? { accessor, view, start: (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) } : null
  }
  const points = read(primitive.attributes?.POSITION)
  if (!bin || !points || points.accessor.componentType !== FLOAT) return null
  const indices = primitive.indices === undefined ? undefined : read(primitive.indices)
  if (indices === null) return null
  const bytes = indices ? INDEX_BYTES[indices.accessor.componentType] : 0
  if (bytes === undefined) return null
  const stride = points.view.byteStride ?? 12
  const mode = primitive.mode ?? 4
  const corners: Vector3[] = []
  for (const [from, to] of spans) {
    for (let triangle = from; triangle < to; triangle++) {
      // A list, a strip or a fan.
      const at = mode === 4 ? [3 * triangle, 3 * triangle + 1, 3 * triangle + 2] : [mode === 6 ? 0 : triangle, triangle + 1, triangle + 2]
      for (const corner of at) {
        const point = indices ? bin.readUIntLE(indices.start + corner * bytes, bytes) : corner
        const offset = points.start + point * stride
        if (offset + 12 > bin.length) return null
        corners.push(new Vector3(bin.readFloatLE(offset), bin.readFloatLE(offset + 4), bin.readFloatLE(offset + 8)))
      }
    }
  }
  return corners
}

/** The box of what `rest` names in a file, or of all of it for null, with `root` over the file's own nodes. */
function boxOf(gltf: Gltf, bin: Buffer | null, map: RefMap, rest: string | null, root: Matrix4): Box3 {
  const box = new Box3()
  const wanted = rest === null ? new Set<string>() : wantedRests(map, rest)
  // A node of a glTF has one parent at most, so one named again is skipped: it would be walked once for each way to it.
  const walked = new Set<number>()
  let steps = 0
  let cornersLeft = MOST_CORNERS
  let stretchesLeft = MOST_STRETCHES
  /**
   * The triangles of a primitive that are of `wanted` (what the ref is in the map's own rests: all an alias leads to),
   * by their places in it; `before` those of its mesh come first. A node the map names by one is all of it, with all
   * under it, as `partsOfRef` has it in the window, though its triangles have refs of their own. `nodes` are the names
   * from the primitive's node up.
   */
  const spansOf = (nodes: string[], before: number, count: number): Array<[number, number]> => {
    if (nodes.some((node) => Object.hasOwn(map.nodes, node) && wanted.has(map.nodes[node]))) return count ? [[0, count]] : []
    const stretches = stretchesOf(map, nodes[0], before, count)
    stretchesLeft -= stretches.length
    if (stretchesLeft < 0) throw new TooMuch(`its ref map cuts what it draws into over ${MOST_STRETCHES} stretches`)
    return stretches.filter(([from]) => {
      const held = restAt(map, nodes, before + from)
      return held !== null && wanted.has(held)
    })
  }
  const step = (): void => {
    if (++steps > MOST_WALKED) throw new TooMuch(`its 3D file has over ${MOST_WALKED} nodes and primitives to walk`)
  }
  const walk = (index: number, above: Matrix4, names: string[], depth: number): void => {
    const node = gltf.nodes?.[index]
    if (!node || depth > DEEPEST || walked.has(index)) return
    walked.add(index)
    step()
    const placed = above.clone().multiply(localMatrix(node))
    const nodes = [node.name ?? '', ...names]
    let before = 0
    for (const primitive of gltf.meshes?.[node.mesh ?? -1]?.primitives ?? []) {
      step()
      const count = trianglesOf(gltf, primitive)
      const spans: Array<[number, number]> = rest === null ? (count ? [[0, count]] : []) : spansOf(nodes, before, count)
      before += count
      if (!spans.length) continue
      const all = spans.length === 1 && spans[0][0] === 0 && spans[0][1] === count
      // Before any is read: how many there are is the file's own count.
      if (!all) cornersLeft -= spans.reduce((sum, [from, to]) => sum + 3 * (to - from), 0)
      if (cornersLeft < 0) throw new TooMuch(`what it names is over ${MOST_CORNERS} corners to read one by one`)
      // Points that cannot be read one by one leave the primitive's own box.
      const corners = all ? null : cornersOf(gltf, bin, primitive, spans)
      if (corners) for (const corner of corners) box.expandByPoint(corner.applyMatrix4(placed))
      else {
        const whole = wholeBox(gltf, primitive)
        if (whole) box.union(whole.applyMatrix4(placed))
      }
    }
    for (const child of node.children ?? []) walk(child, placed, nodes, depth + 1)
  }
  for (const node of gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? []) walk(node, root, [], 0)
  return box
}

/** The box of all a file draws, in the item's frame; null for nothing drawn, or a file that is too much to walk. */
export function drawnBox(glb: Buffer, map: RefMap, space?: Space): Box | null {
  try {
    const { gltf, bin } = chunks(glb)
    const box = boxOf(gltf, bin, map, null, new Matrix4().fromArray(spaceMatrix(space)))
    return box.isEmpty() ? null : { min: box.min.toArray(), max: box.max.toArray() }
  } catch (e) {
    if (!(e instanceof TooMuch)) console.error(e)
    return null
  }
}

export type RefCentre ={ ok: true; point: Vec3 } | { ok: false; rests: string[] } | { ok: false; problem: string }

/**
 * The middle of the box of what `rest` names, or of all of it for null. Where nothing drawn is of it, the rests the
 * map has, which are what there is. A file that asks for too much work is a problem, in words.
 */
export function refCentre(glb: Buffer, map: RefMap, rest: string | null, space?: Space): RefCentre {
  const { gltf, bin } = chunks(glb)
  let box: Box3
  try {
    box = boxOf(gltf, bin, map, rest, new Matrix4().fromArray(spaceMatrix(space)))
  } catch (e) {
    if (e instanceof TooMuch) return { ok: false, problem: e.message }
    throw e
  }
  if (box.isEmpty()) return { ok: false, rests: restsOf(map) }
  // A thousandth of a micron is nothing: no pin is at 2.9999999999.
  return { ok: true, point: box.getCenter(new Vector3()).toArray().map((n) => Math.round(n * 1e6) / 1e6 + 0) as Vec3 }
}
