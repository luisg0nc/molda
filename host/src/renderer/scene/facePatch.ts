// Which triangles of a mesh are one face, and whether that face is flat or round. A ref map that names faces says which
// they are; else the face is grown from the pressed triangle over its neighbours for as long as the surface turns
// gently. All is in the mesh's own space, and "out of the material" is the side its triangles are wound to face: under a
// matrix that mirrors, that is the other side. A face may be hundreds of thousands of triangles, so what is worked for
// each is kept in typed arrays.

import type { Surface, Vec3 } from '@molda/sdk'
import type { BufferGeometry } from 'three'
import { type MeshRead, reachOf, readMesh } from './meshRead'

export interface Patch {
  triangles: number[]
  surface: Surface | null
}

/** The most triangles a face is grown to. */
const MOST_TRIANGLES = 200_000
/** Two neighbours are of one face while their normals are closer than this, in degrees. */
const SMOOTH_DEG = 20
/** How far from one plane, in mm, a flat face's corners may be: this, or this share of its size where that is more. */
const FLAT_MM = 1e-3
const FLAT_OF_SIZE = 1e-5
/** How far a normal of a round face may lean from square to its axis, as a sine. */
const SQUARE = 0.02
/** How far from the radius a corner of a round face may be, as a share of it. */
const OF_RADIUS = 0.02
/** How far a round face's normals turn at least, in degrees. */
const TURNS_DEG = 15
/** A round face has no step between its normals wider than this, in degrees, but where it ends: more is a corner. */
const STEP_DEG = 50
/** Normals nearer than this, in radians, are one direction. A circle goes through any three points, so two are no round face. */
const ONE_WAY = 1e-3
const LEAST_WAYS = 3
/** A flat face beside another is of a size with it where it is more than one part in this of it. */
const OF_A_SIZE = 4
/** Two corners this near, as a share of the mesh's reach, are one: a few floats apart. */
const ONE_PLACE = 2 ** -20

const radians = (degrees: number): number => (degrees * Math.PI) / 180
const add = (a: Vec3, b: Vec3, times = 1): Vec3 => [a[0] + b[0] * times, a[1] + b[1] * times, a[2] + b[2] * times]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
const scaled = (a: Vec3, times: number): Vec3 => [a[0] * times, a[1] * times, a[2] * times]

const cornerOf = ({ index }: MeshRead, triangle: number, k: number): number => (index ? index[triangle * 3 + k] : triangle * 3 + k)

/**
 * A triangle's area, with its normal of length 1 put into `out` at `at`; 0, and nothing put, where it is too thin for
 * its corners to say which way it faces.
 */
function facing(mesh: MeshRead, triangle: number, near: number, out: Float64Array, at: number): number {
  const { xyz, stride, offset } = mesh
  const a = offset + cornerOf(mesh, triangle, 0) * stride
  const b = offset + cornerOf(mesh, triangle, 1) * stride
  const c = offset + cornerOf(mesh, triangle, 2) * stride
  const ux = xyz[b] - xyz[a]
  const uy = xyz[b + 1] - xyz[a + 1]
  const uz = xyz[b + 2] - xyz[a + 2]
  const vx = xyz[c] - xyz[a]
  const vy = xyz[c + 1] - xyz[a + 1]
  const vz = xyz[c + 2] - xyz[a + 2]
  const x = uy * vz - uz * vy
  const y = uz * vx - ux * vz
  const z = ux * vy - uy * vx
  const twice = Math.sqrt(x * x + y * y + z * z)
  const longest = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (vx - ux) ** 2 + (vy - uy) ** 2 + (vz - uz) ** 2))
  if (!(twice > 4 * near * longest) || !(twice > 0)) return 0
  out[at] = x / twice
  out[at + 1] = y / twice
  out[at + 2] = z / twice
  return twice / 2
}

/** The mesh with its corners welded by place, and the triangles at each. */
interface Welded {
  /** By corner, which place it is at. */
  ids: Int32Array
  /** The triangles at place `i` are `at[first[i]]` to `at[first[i + 1] - 1]`. */
  first: Int32Array
  at: Int32Array
}

const welds = new WeakMap<BufferGeometry, Welded>()

const hashOf = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  return h ^ (h >>> 13)
}

/** By corner, the number of its place: corners within `near` of one another have one. A hash table of open addressing. */
function placesOf(mesh: MeshRead, near: number): { ids: Int32Array; places: number } {
  const { xyz, stride, offset, corners } = mesh
  const cell = near * 4
  let size = 1
  while (size < corners * 2) size *= 2
  const table = new Int32Array(size) // a corner that has its place, plus one; 0 is none
  const ids = new Int32Array(corners)
  let places = 0
  for (let i = 0; i < corners; i++) {
    const at = offset + i * stride
    const x = xyz[at]
    const y = xyz[at + 1]
    const z = xyz[at + 2]
    // A corner that is no number is at no place: it is like no other, and is not looked for.
    if (!Number.isFinite(x + y + z)) {
      ids[i] = places++
      continue
    }
    const atX = x / cell
    const atY = y / cell
    const atZ = z / cell
    const cx = Math.floor(atX)
    const cy = Math.floor(atY)
    const cz = Math.floor(atZ)
    // A corner by the border of its cell may have its like in the cell beside it.
    const ox = atX - cx < 0.25 ? cx - 1 : atX - cx > 0.75 ? cx + 1 : cx
    const oy = atY - cy < 0.25 ? cy - 1 : atY - cy > 0.75 ? cy + 1 : cy
    const oz = atZ - cz < 0.25 ? cz - 1 : atZ - cz > 0.75 ? cz + 1 : cz
    let found = -1
    for (let n = 0; n < 8 && found < 0; n++) {
      if ((n & 1 && ox === cx) || (n & 2 && oy === cy) || (n & 4 && oz === cz)) continue
      for (let h = hashOf(n & 1 ? ox : cx, n & 2 ? oy : cy, n & 4 ? oz : cz) & (size - 1); table[h] !== 0; h = (h + 1) & (size - 1)) {
        const held = table[h] - 1
        const from = offset + held * stride
        if (Math.abs(xyz[from] - x) <= near && Math.abs(xyz[from + 1] - y) <= near && Math.abs(xyz[from + 2] - z) <= near) {
          found = held
          break
        }
      }
    }
    if (found >= 0) {
      ids[i] = ids[found]
      continue
    }
    let h = hashOf(cx, cy, cz) & (size - 1)
    while (table[h] !== 0) h = (h + 1) & (size - 1)
    table[h] = i + 1
    ids[i] = places++
  }
  return { ids, places }
}

function weldOf(geometry: BufferGeometry, mesh: MeshRead, near: number): Welded {
  const kept = welds.get(geometry)
  if (kept) return kept
  const { ids, places } = placesOf(mesh, near)
  // Each triangle once at each of its places.
  const first = new Int32Array(places + 1)
  for (let t = 0; t < mesh.triangles; t++) {
    const a = ids[cornerOf(mesh, t, 0)]
    const b = ids[cornerOf(mesh, t, 1)]
    const c = ids[cornerOf(mesh, t, 2)]
    first[a + 1]++
    if (b !== a) first[b + 1]++
    if (c !== a && c !== b) first[c + 1]++
  }
  for (let i = 0; i < places; i++) first[i + 1] += first[i]
  const next = first.slice(0, places)
  const at = new Int32Array(first[places])
  for (let t = 0; t < mesh.triangles; t++) {
    const a = ids[cornerOf(mesh, t, 0)]
    const b = ids[cornerOf(mesh, t, 1)]
    const c = ids[cornerOf(mesh, t, 2)]
    at[next[a]++] = t
    if (b !== a) at[next[b]++] = t
    if (c !== a && c !== b) at[next[c]++] = t
  }
  const made = { ids, first, at }
  welds.set(geometry, made)
  return made
}

/**
 * Walks a mesh from `start` over shared edges, and answers the triangles taken. `takes` is asked of each neighbour that
 * faces a way, with its way and area and the way of the triangle it is reached from. One with no area faces no way: it
 * joins its sides, and is not listed. `owner` marks what is taken with `own`, and what it already marks is left alone.
 */
function walk(
  mesh: MeshRead,
  { ids, first, at }: Welded,
  start: number,
  near: number,
  owner: Int32Array,
  own: number,
  takes: (triangle: number, way: Float64Array, area: number, from: number[], i: number) => boolean
): number[] {
  const way = new Float64Array(3)
  facing(mesh, start, near, way, 0)
  owner[start] = own
  const queue = [start]
  /** Three numbers for each in the queue: the normal its neighbours are held to. */
  const ways = [way[0], way[1], way[2]]
  const listed = [start]
  for (let i = 0; i < queue.length && listed.length < MOST_TRIANGLES; i++) {
    const t = queue[i]
    for (let k = 0; k < 3 && listed.length < MOST_TRIANGLES; k++) {
      const a = ids[cornerOf(mesh, t, k)]
      const b = ids[cornerOf(mesh, t, (k + 1) % 3)]
      if (a === b) continue
      for (let j = first[a]; j < first[a + 1] && listed.length < MOST_TRIANGLES; j++) {
        const u = at[j]
        if (owner[u] === own) continue
        if (ids[cornerOf(mesh, u, 0)] !== b && ids[cornerOf(mesh, u, 1)] !== b && ids[cornerOf(mesh, u, 2)] !== b) continue
        const area = facing(mesh, u, near, way, 0)
        if (area ? !takes(u, way, area, ways, i) : owner[u] !== 0) continue
        owner[u] = own
        queue.push(u)
        if (area) {
          ways.push(way[0], way[1], way[2])
          listed.push(u)
        } else {
          ways.push(ways[i * 3], ways[i * 3 + 1], ways[i * 3 + 2])
        }
      }
    }
  }
  return listed
}

/** The cosine two neighbours of one face have more than. */
const SMOOTH = Math.cos(radians(SMOOTH_DEG))

const turnsGently = (way: Float64Array, ways: number[], i: number): boolean =>
  way[0] * ways[i * 3] + way[1] * ways[i * 3 + 1] + way[2] * ways[i * 3 + 2] > SMOOTH

/** The triangles of the face at `start`, grown over its neighbours while the surface turns gently. */
function grown(mesh: MeshRead, welded: Welded, start: number, near: number): number[] {
  return walk(mesh, welded, start, near, new Int32Array(mesh.triangles), 1, (_, way, _area, ways, i) => turnsGently(way, ways, i))
}

/** The diagonal of the box about these triangles. */
function sizeOf(mesh: MeshRead, triangles: number[]): number {
  const low = [Infinity, Infinity, Infinity]
  const high = [-Infinity, -Infinity, -Infinity]
  for (const triangle of triangles) {
    for (let k = 0; k < 3; k++) {
      const at = mesh.offset + cornerOf(mesh, triangle, k) * mesh.stride
      for (let n = 0; n < 3; n++) {
        low[n] = Math.min(low[n], mesh.xyz[at + n])
        high[n] = Math.max(high[n], mesh.xyz[at + n])
      }
    }
  }
  return Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2])
}

/** How far from its plane a flat face of this size may have a corner, in the mesh's unit. */
const flatWithin = (size: number, unit: number): number => Math.max(FLAT_MM / unit, FLAT_OF_SIZE * size)

/**
 * The triangles in one plane with `start`, over shared edges, and their area. The plane is that of those taken so far,
 * so that the floats of a small first triangle do not tilt it over a large face. `beside` is told of each neighbour that
 * turns gently from the face and is not of it, or not yet.
 */
function flatFrom(
  mesh: MeshRead,
  welded: Welded,
  start: number,
  near: number,
  within: number,
  owner: Int32Array,
  own: number,
  beside: (triangle: number) => void
): { triangles: number[]; area: number } {
  const { xyz, stride, offset } = mesh
  /** The sums, by area, of the normals and of the middles. */
  const sum = [0, 0, 0]
  const middle = [0, 0, 0]
  let total = 0
  const add = (triangle: number, way: Float64Array, area: number): void => {
    total += area
    for (let n = 0; n < 3; n++) {
      sum[n] += way[n] * area
      for (let k = 0; k < 3; k++) middle[n] += (xyz[offset + cornerOf(mesh, triangle, k) * stride + n] * area) / 3
    }
  }
  const lies = (triangle: number, way: Float64Array): boolean => {
    const long = Math.hypot(sum[0], sum[1], sum[2])
    if (!(way[0] * sum[0] + way[1] * sum[1] + way[2] * sum[2] > 0)) return false
    for (let k = 0; k < 3; k++) {
      const at = offset + cornerOf(mesh, triangle, k) * stride
      let off = 0
      for (let n = 0; n < 3; n++) off += (xyz[at + n] - middle[n] / total) * (sum[n] / long)
      if (Math.abs(off) > within) return false
    }
    return true
  }
  const way = new Float64Array(3)
  add(start, way, facing(mesh, start, near, way, 0))
  const triangles = walk(mesh, welded, start, near, owner, own, (triangle, its, area, ways, i) => {
    if (!turnsGently(its, ways, i)) return false
    if (owner[triangle] === 0 && lies(triangle, its)) {
      add(triangle, its, area)
      return true
    }
    beside(triangle)
    return false
  })
  return { triangles, area: total }
}

/**
 * The flat face at `start` where what grows from it is neither flat nor round, as a flat side that runs smoothly into a
 * curve: its neighbours in one plane with it. Null where that is no face of its own but a facet of the curve: a lone
 * triangle, or a face with one beside it of a size with it that turns gently on into a third. A flat face is much wider
 * than the facets of the curve it runs into, and two flat faces that meet at a slight crease carry on into nothing.
 */
function flatPart(mesh: MeshRead, welded: Welded, start: number, near: number, within: number): number[] | null {
  /** By triangle, the flat face it is of: 1 the pressed one, then those beside it. */
  const owner = new Int32Array(mesh.triangles)
  const around: number[] = []
  const face = flatFrom(mesh, welded, start, near, within, owner, 1, (triangle) => around.push(triangle))
  if (face.triangles.length < 2) return null
  let own = 1
  for (const first of around) {
    if (owner[first] !== 0) continue
    const past: number[] = []
    const next = flatFrom(mesh, welded, first, near, within, owner, ++own, (triangle) => past.push(triangle))
    if (next.area * OF_A_SIZE > face.area && past.some((triangle) => owner[triangle] !== own && owner[triangle] !== 1)) return null
  }
  return face.triangles
}

/** The direction in which this symmetric matrix is smallest: Jacobi's turns until it is all but diagonal. */
function smallestOf(m: number[][]): Vec3 {
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 30; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(m[p][q]) < 1e-300) continue
      const theta = (m[q][q] - m[p][p]) / (2 * m[p][q])
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const c = 1 / Math.sqrt(t * t + 1)
      const s = t * c
      for (const row of [...m, ...v]) {
        const [rp, rq] = [row[p], row[q]]
        row[p] = c * rp - s * rq
        row[q] = s * rp + c * rq
      }
      for (let k = 0; k < 3; k++) {
        const [pk, qk] = [m[p][k], m[q][k]]
        m[p][k] = c * pk - s * qk
        m[q][k] = s * pk + c * qk
      }
    }
  }
  const least = [0, 1, 2].reduce((best, i) => (m[i][i] < m[best][best] ? i : best), 0)
  return [v[0][least], v[1][least], v[2][least]]
}

/** The triangles of a face that face a way: each one's corners, its normal and its area, side by side. */
interface Facets {
  mesh: MeshRead
  count: number
  corners: Int32Array
  normals: Float64Array
  areas: Float64Array
}

function flatOf({ mesh, count, corners, normals, areas }: Facets, middle: Vec3, within: number): Surface | null {
  const { xyz, stride, offset } = mesh
  let [x, y, z] = [0, 0, 0]
  for (let i = 0; i < count; i++) {
    x += normals[i * 3] * areas[i]
    y += normals[i * 3 + 1] * areas[i]
    z += normals[i * 3 + 2] * areas[i]
  }
  const long = Math.hypot(x, y, z)
  if (!(long > 0)) return null
  const normal: Vec3 = [x / long, y / long, z / long]
  for (let i = 0; i < count; i++) {
    if (!(normals[i * 3] * normal[0] + normals[i * 3 + 1] * normal[1] + normals[i * 3 + 2] * normal[2] > 0)) return null
    for (let k = 0; k < 3; k++) {
      const at = offset + corners[i * 3 + k] * stride
      const off = (xyz[at] - middle[0]) * normal[0] + (xyz[at + 1] - middle[1]) * normal[1] + (xyz[at + 2] - middle[2]) * normal[2]
      if (Math.abs(off) > within) return null
    }
  }
  return { type: 'plane', at: middle, normal }
}

/** Whether the normals turn about the axis as a round face's do: far enough, and with no corner on the way. */
function turnsAsRound({ count, normals }: Facets, e1: Vec3, e2: Vec3): boolean {
  const angles = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]]
    angles[i] = Math.atan2(x * e2[0] + y * e2[1] + z * e2[2], x * e1[0] + y * e1[1] + z * e1[2])
  }
  angles.sort()
  let widest = 0
  let next = 0
  /** As many as there are steps from one direction to another, all the way round. */
  let directions = 0
  for (let i = 0; i < count; i++) {
    const step = i + 1 < count ? angles[i + 1] - angles[i] : angles[0] + 2 * Math.PI - angles[i]
    if (step > ONE_WAY) directions++
    if (step > widest) {
      next = widest
      widest = step
    } else if (step > next) next = step
  }
  return directions >= LEAST_WAYS && 2 * Math.PI - widest >= radians(TURNS_DEG) && next <= radians(STEP_DEG)
}

function roundOf(facets: Facets, middle: Vec3): Surface | null {
  const { mesh, count, corners, normals, areas } = facets
  const { xyz, stride, offset } = mesh
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  for (let n = 0; n < count; n++) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += areas[n] * normals[n * 3 + i] * normals[n * 3 + j]
  }
  const axis = smallestOf(m)
  for (let i = 0; i < count; i++) {
    if (Math.abs(normals[i * 3] * axis[0] + normals[i * 3 + 1] * axis[1] + normals[i * 3 + 2] * axis[2]) > SQUARE) return null
  }
  const aside: Vec3 = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const first = add(aside, axis, -dot(aside, axis))
  const e1 = scaled(first, 1 / length(first))
  const e2 = cross(axis, e1)
  if (!turnsAsRound(facets, e1, e2)) return null

  // A circle through the corners as they lie square to the axis, by least squares (Kåsa's sums, about their mean).
  const points = count * 3
  const flat = new Float64Array(points * 2)
  let [low, high, meanU, meanV] = [Infinity, -Infinity, 0, 0]
  for (let i = 0; i < points; i++) {
    const at = offset + corners[i] * stride
    const from: Vec3 = [xyz[at] - middle[0], xyz[at + 1] - middle[1], xyz[at + 2] - middle[2]]
    const u = dot(from, e1)
    const v = dot(from, e2)
    const along = dot(from, axis)
    flat[i * 2] = u
    flat[i * 2 + 1] = v
    meanU += u
    meanV += v
    low = Math.min(low, along)
    high = Math.max(high, along)
  }
  meanU /= points
  meanV /= points
  let [uu, uv, vv, uuu, vvv, uvv, vuu] = [0, 0, 0, 0, 0, 0, 0]
  for (let i = 0; i < points; i++) {
    const u = flat[i * 2] - meanU
    const v = flat[i * 2 + 1] - meanV
    uu += u * u
    uv += u * v
    vv += v * v
    uuu += u * u * u
    vvv += v * v * v
    uvv += u * v * v
    vuu += v * u * u
  }
  const det = uu * vv - uv * uv
  if (!(Math.abs(det) > 1e-12 * (uu + vv) ** 2)) return null
  const right = (uuu + uvv) / 2
  const left = (vvv + vuu) / 2
  const cu = (right * vv - left * uv) / det
  const cv = (left * uu - right * uv) / det
  const radius = Math.sqrt(cu * cu + cv * cv + (uu + vv) / points)
  if (!Number.isFinite(radius) || !(radius > 0)) return null
  for (let i = 0; i < points; i++) {
    if (Math.abs(Math.hypot(flat[i * 2] - meanU - cu, flat[i * 2 + 1] - meanV - cv) - radius) > OF_RADIUS * radius) return null
  }
  const at = add(add(add(middle, e1, meanU + cu), e2, meanV + cv), axis, (low + high) / 2)
  return { type: 'cylinder', at, direction: axis, radius }
}

function surfaceOf(mesh: MeshRead, triangles: number[], near: number, unit: number): Surface | null {
  const { xyz, stride, offset } = mesh
  const facets: Facets = {
    mesh,
    count: 0,
    corners: new Int32Array(triangles.length * 3),
    normals: new Float64Array(triangles.length * 3),
    areas: new Float64Array(triangles.length)
  }
  const low = [Infinity, Infinity, Infinity]
  const high = [-Infinity, -Infinity, -Infinity]
  const sum = [0, 0, 0]
  let total = 0
  for (const triangle of triangles) {
    const i = facets.count
    const area = facing(mesh, triangle, near, facets.normals, i * 3)
    if (!area) continue
    facets.count++
    facets.areas[i] = area
    total += area
    for (let k = 0; k < 3; k++) {
      const corner = cornerOf(mesh, triangle, k)
      facets.corners[i * 3 + k] = corner
      const at = offset + corner * stride
      for (let n = 0; n < 3; n++) {
        const value = xyz[at + n]
        sum[n] += (value * area) / 3
        if (value < low[n]) low[n] = value
        if (value > high[n]) high[n] = value
      }
    }
  }
  if (!facets.count) return null
  const middle: Vec3 = [sum[0] / total, sum[1] / total, sum[2] / total]
  const within = flatWithin(Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]), unit)
  return flatOf(facets, middle, within) ?? roundOf(facets, middle)
}

/**
 * The face at a triangle of a mesh, and what it is. `span` is the ref map's range of it, `[from, to)` in the mesh's own
 * triangles; without one it is grown from the triangle. `unit` is how many millimetres one unit of the mesh is, for the
 * one tolerance that is said in millimetres: 1 where the file is in the item's frame.
 */
export function patchAt(geometry: BufferGeometry, triangle: number, span?: [number, number], unit = 1): Patch {
  const mesh = readMesh(geometry)
  const near = Math.max(reachOf(geometry) * ONE_PLACE, 1e-12)
  if (span) {
    const named: number[] = []
    for (let t = Math.max(span[0], 0); t < Math.min(span[1], mesh.triangles); t++) named.push(t)
    return { triangles: named, surface: surfaceOf(mesh, named, near, unit) }
  }
  if (!(triangle >= 0 && triangle < mesh.triangles)) return { triangles: [], surface: null }
  // A pressed triangle with no area faces no way, so nothing is grown from it.
  if (!facing(mesh, triangle, near, new Float64Array(3), 0)) return { triangles: [triangle], surface: null }
  const welded = weldOf(geometry, mesh, near)
  const triangles = grown(mesh, welded, triangle, near)
  const surface = surfaceOf(mesh, triangles, near, unit)
  if (surface) return { triangles, surface }
  const flat = flatPart(mesh, welded, triangle, near, flatWithin(sizeOf(mesh, triangles), unit))
  return flat ? { triangles: flat, surface: surfaceOf(mesh, flat, near, unit) } : { triangles, surface: null }
}
