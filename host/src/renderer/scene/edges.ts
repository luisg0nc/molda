// The lines of what is drawn: where two faces meet at EDGE_ANGLE or more, and where a surface ends. They are the
// segments three's EdgesGeometry gives, worked out a few thousand triangles at a time over the frames, so that one large
// mesh never holds the window. Each mesh's lines are laid under it, as overlay, so that whatever moves, hides or cuts
// the mesh does the same to them.

import {
  BufferAttribute, BufferGeometry, Color, type InstancedMesh, type InterleavedBufferAttribute, LineBasicMaterial, LineSegments,
  type Material, MathUtils, type Mesh, type Object3D
} from 'three'
import { OVERLAY, triangleCount } from './picking'

/** Degrees between two faces at which they have a line between them. */
export const EDGE_ANGLE = 25
/** Triangles of all that is drawn past which no lines are: the scene is drawn without them. */
export const MOST_EDGE_TRIANGLES = 2_000_000
/** How opaque a line is, of its ink. */
export const EDGE_OPACITY = 0.55
/** How opaque the line of a ghost is. */
export const FAINT_OPACITY = 0.16
/** The share of a frame the lines may take. */
const FRAME_MS = 6
/** Points looked at, and triangles, between two steps of the work: about a millisecond each. */
const POINTS_A_STEP = 8192
const TRIANGLES_A_STEP = 4096
/** As three's EdgesGeometry, two points are one when they are the same to the fourth decimal. */
const PRECISION = 1e4

type Points = BufferAttribute | InterleavedBufferAttribute

/** Two rounded coordinates are one as three's hashes have them, whose words are the same for NaN and for -0 and 0. */
const same = (a: number, b: number): boolean => a === b || (a !== a && b !== b)

function hashOf(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  return h ^ (h >>> 13)
}

/**
 * The same segments three's EdgesGeometry gives for this geometry, in another order, worked out in steps. It takes no
 * map of JavaScript's, whose growth past a million entries holds a frame for a tenth of a second: what it keeps is in
 * typed arrays made at their size before it begins.
 */
export function* edgesOf(geometry: BufferGeometry, angle = EDGE_ANGLE): Generator<void, Float32Array> {
  const position = geometry.getAttribute('position') as Points | undefined
  if (!position) return new Float32Array(0)
  const index = geometry.getIndex()
  const corner = index ? (i: number) => index.getX(i) : (i: number) => i
  const triangles = Math.floor((index ? index.count : position.count) / 3)
  const least = Math.cos(MathUtils.DEG2RAD * angle)

  // The points, each one numbered by where it is, so that two at one place are one: a hash table of open addressing.
  const count = position.count
  const rounded = (i: number, axis: 0 | 1 | 2): number =>
    Math.round((axis === 0 ? position.getX(i) : axis === 1 ? position.getY(i) : position.getZ(i)) * PRECISION)
  let size = 1
  while (size < count * 2) size *= 2
  const table = new Int32Array(size) // a point that has the place, plus one; 0 is none
  const ids = new Int32Array(count)
  let unique = 0
  for (let i = 0; i < count; i++) {
    const x = rounded(i, 0)
    const y = rounded(i, 1)
    const z = rounded(i, 2)
    for (let h = hashOf(x, y, z) & (size - 1); ; h = (h + 1) & (size - 1)) {
      const held = table[h]! - 1
      if (held < 0) {
        table[h] = i + 1
        ids[i] = unique++
        break
      }
      if (same(x, rounded(held, 0)) && same(y, rounded(held, 1)) && same(z, rounded(held, 2))) {
        ids[i] = ids[held]!
        break
      }
    }
    if (i % POINTS_A_STEP === POINTS_A_STEP - 1) yield
  }

  // Each side of a triangle is one edge, numbered 3 times the triangle and its side. An edge is kept, in a list of those
  // that leave its first point, until another triangle's side goes back along it: there the two are matched, and drawn
  // where their faces meet at the angle or more. An edge that is never matched ends a surface, and is drawn.
  const edges = triangles * 3
  const first = new Int32Array(unique) // the first edge kept that leaves a point, plus one
  const after = new Int32Array(edges) // the edge kept after this one from its point, plus one
  const end = new Int32Array(edges) // the point an edge goes to
  const KEPT = 1
  const DRAWN = 2
  const state = new Uint8Array(edges)
  const normal = [0, 0, 0]
  const normalOf = (t: number, out: number[]): void => {
    const a = corner(t * 3)
    const b = corner(t * 3 + 1)
    const c = corner(t * 3 + 2)
    const bx = position.getX(b)
    const by = position.getY(b)
    const bz = position.getZ(b)
    // As three's Triangle.getNormal: (c - b) by (a - b), made one long.
    const ux = position.getX(c) - bx
    const uy = position.getY(c) - by
    const uz = position.getZ(c) - bz
    const vx = position.getX(a) - bx
    const vy = position.getY(a) - by
    const vz = position.getZ(a) - bz
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const squared = nx * nx + ny * ny + nz * nz
    if (squared > 0) {
      const k = 1 / Math.sqrt(squared)
      nx *= k
      ny *= k
      nz *= k
    } else nx = ny = nz = 0
    out[0] = nx
    out[1] = ny
    out[2] = nz
  }
  const other = [0, 0, 0]
  const keptFrom = (from: number, to: number): number => {
    for (let e = first[from]! - 1; e >= 0; e = after[e]! - 1) if (end[e] === to) return e
    return -1
  }
  let drawn = 0
  const at = [0, 0, 0]
  for (let t = 0; t < triangles; t++) {
    at[0] = ids[corner(t * 3)]!
    at[1] = ids[corner(t * 3 + 1)]!
    at[2] = ids[corner(t * 3 + 2)]!
    if (at[0] !== at[1] && at[1] !== at[2] && at[2] !== at[0]) {
      normalOf(t, normal)
      for (let side = 0; side < 3; side++) {
        const from = at[side]!
        const to = at[(side + 1) % 3]!
        const back = keptFrom(to, from)
        if (back >= 0 && state[back] === KEPT) {
          normalOf(Math.floor(back / 3), other)
          if (normal[0]! * other[0]! + normal[1]! * other[1]! + normal[2]! * other[2]! <= least) {
            state[t * 3 + side] = DRAWN
            drawn++
          }
          // Matched: it stays in its list, so that a third side along it is neither kept nor matched.
          state[back] = 0
          drawn--
        } else if (keptFrom(from, to) < 0) {
          const e = t * 3 + side
          end[e] = to
          after[e] = first[from]!
          first[from] = e + 1
          state[e] = KEPT
          drawn++
        }
      }
    }
    if (t % TRIANGLES_A_STEP === TRIANGLES_A_STEP - 1) yield
  }

  const out = new Float32Array(drawn * 6)
  let o = 0
  for (let e = 0; e < edges; e++) {
    if (state[e]) {
      const t = Math.floor(e / 3)
      const side = e % 3
      for (const point of [corner(t * 3 + side), corner(t * 3 + ((side + 1) % 3))]) {
        out[o++] = position.getX(point)
        out[o++] = position.getY(point)
        out[o++] = position.getZ(point)
      }
    }
    if (e % (TRIANGLES_A_STEP * 3) === TRIANGLES_A_STEP * 3 - 1) yield
  }
  return out
}

/** Whether a content brings lines of its own, which ours would draw a second time. */
export function ownLines(root: Object3D): boolean {
  let found = false
  root.traverse((object) => {
    if ((object as LineSegments).isLine && !object.userData[OVERLAY]) found = true
  })
  return found
}

export interface Clock {
  frame(fn: () => void): void
  now(): number
}

const windowClock: Clock = {
  frame: (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => fn()) : setTimeout(fn, 16)),
  now: () => performance.now()
}

interface Laid {
  line: LineSegments<BufferGeometry, LineBasicMaterial>
  /** The mesh's geometry the lines are of: one that changed has them made again. */
  of: BufferGeometry
}

/** The lines of the meshes a scene draws, kept for each geometry for as long as it is, so that they come back at once. */
export class Edges {
  private readonly made = new WeakMap<BufferGeometry, BufferGeometry>()
  private readonly laid = new Map<Mesh, Laid>()
  /** How many meshes each line geometry is laid under: it leaves the GPU when the last goes. */
  private readonly users = new Map<BufferGeometry, number>()
  /** The ink each wanted mesh's lines are laid in, chosen when they were asked for. */
  private inks = new Map<Mesh, Color>()
  private wanted = new Set<Mesh>()
  private readonly work = new Map<BufferGeometry, Generator<void, Float32Array>>()
  private faint: ReadonlySet<Mesh> = new Set()
  private asked = false
  private gone = false

  /** `ready` is told when lines were laid, for the scene to be drawn again. */
  constructor(private readonly ready: () => void, private readonly clock: Clock = windowClock) {}

  /**
   * Lines under these meshes, in this ink or each in its own, and under no other: those there are at once, the rest as
   * they are worked out. Each one's ink is asked for here, so a material put on the mesh later changes nothing of it.
   * Where these have too many triangles there are none, and nothing is worked on.
   */
  want(meshes: readonly Mesh[], ink: string | ((mesh: Mesh) => string), faint: ReadonlySet<Mesh> = new Set()): { tooMany: boolean } {
    if (this.gone) return { tooMany: false }
    let triangles = 0
    for (const mesh of meshes) triangles += triangleCount(mesh)
    if (triangles > MOST_EDGE_TRIANGLES) {
      this.drop()
      return { tooMany: true }
    }
    this.faint = faint
    // Lines of the many copies of an instanced mesh would be of one, and the highlight's own meshes are no content.
    this.wanted = new Set(meshes.filter((mesh) => !(mesh as InstancedMesh).isInstancedMesh && !mesh.userData[OVERLAY]))
    const colours = new Map<string, Color>()
    const colour = (name: string): Color => colours.get(name) ?? colours.set(name, new Color(name)).get(name)!
    this.inks = new Map([...this.wanted].map((mesh) => [mesh, colour(typeof ink === 'string' ? ink : ink(mesh))]))
    for (const [mesh, { line, of }] of this.laid) {
      if (!this.wanted.has(mesh) || of !== mesh.geometry) this.unlay(mesh)
      else {
        line.material.color.copy(this.inks.get(mesh)!)
        line.material.opacity = this.opacityOf(mesh)
      }
    }
    const needed = new Set<BufferGeometry>()
    for (const mesh of this.wanted) {
      if (this.laid.has(mesh)) continue
      const lines = this.made.get(mesh.geometry)
      if (lines) this.lay(mesh, lines)
      else {
        needed.add(mesh.geometry)
        if (!this.work.has(mesh.geometry)) this.work.set(mesh.geometry, edgesOf(mesh.geometry))
      }
    }
    for (const geometry of this.work.keys()) if (!needed.has(geometry)) this.work.delete(geometry)
    this.ask()
    return { tooMany: false }
  }

  /** Takes every line away and stops the work. What was worked out is kept. */
  drop(): void {
    for (const mesh of [...this.laid.keys()]) this.unlay(mesh)
    this.wanted = new Set()
    this.inks = new Map()
    this.work.clear()
  }

  dispose(): void {
    this.drop()
    this.gone = true
  }

  private lay(mesh: Mesh, lines: BufferGeometry): void {
    const material = new LineBasicMaterial({ color: this.inks.get(mesh), transparent: true, opacity: this.opacityOf(mesh) })
    // A cut is on each material of a content (`controls.ts`); one laid after it has to have it too.
    material.clippingPlanes = ([] as Material[]).concat(mesh.material)[0]?.clippingPlanes ?? null
    const line = new LineSegments(lines, material)
    line.userData[OVERLAY] = true
    line.raycast = () => {}
    mesh.add(line)
    this.laid.set(mesh, { line, of: mesh.geometry })
    this.users.set(lines, (this.users.get(lines) ?? 0) + 1)
  }

  private opacityOf(mesh: Mesh): number {
    return this.faint.has(mesh) ? FAINT_OPACITY : EDGE_OPACITY
  }

  private unlay(mesh: Mesh): void {
    const laid = this.laid.get(mesh)
    if (!laid) return
    this.laid.delete(mesh)
    laid.line.removeFromParent()
    laid.line.material.dispose()
    // What is on the GPU goes once no mesh draws it; the points stay, and go up again if it comes back.
    const { geometry } = laid.line
    const left = (this.users.get(geometry) ?? 1) - 1
    if (left > 0) this.users.set(geometry, left)
    else {
      this.users.delete(geometry)
      geometry.dispose()
    }
  }

  private ask(): void {
    if (this.asked || this.gone || this.work.size === 0) return
    this.asked = true
    this.clock.frame(() => {
      this.asked = false
      this.step()
    })
  }

  private step(): void {
    if (this.gone) return
    const begun = this.clock.now()
    let laid = false
    for (const [geometry, work] of this.work) {
      let done: Float32Array | null = null
      while (!done) {
        let next: IteratorResult<void, Float32Array>
        try {
          next = work.next()
        } catch {
          // A geometry that cannot be read has no lines.
          next = { done: true, value: new Float32Array(0) }
        }
        if (next.done) done = next.value
        else if (this.clock.now() - begun >= FRAME_MS) break
      }
      if (!done) break
      this.work.delete(geometry)
      const lines = new BufferGeometry().setAttribute('position', new BufferAttribute(done, 3))
      this.made.set(geometry, lines)
      for (const mesh of this.wanted) {
        if (mesh.geometry === geometry && !this.laid.has(mesh)) {
          this.lay(mesh, lines)
          laid = true
        }
      }
      if (this.clock.now() - begun >= FRAME_MS) break
    }
    if (laid) this.ready()
    this.ask()
  }
}
