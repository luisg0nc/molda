// A mesh cut by a plane: the loops where its triangles cross it, their fill by even and odd, and their outline. Loops are
// said in the plane's own frame (`planeFrame`), and so are the geometries made of them, which lie in its z = 0.

import { BufferAttribute, BufferGeometry, Matrix4, type Plane, ShapeUtils, Vector2, Vector3 } from 'three'
import { reachOf, readMesh } from './meshRead'

export interface CutLoops {
  closed: Vector2[][]
  /** Runs that do not come round: the mesh is open there. */
  open: Vector2[][]
}

/** A mesh, where it is drawn, and which of its triangles `[from, to)`, or all of them. */
export interface CutPiece {
  geometry: BufferGeometry
  matrix: Matrix4
  span?: [number, number]
}

/** A corner this near the plane, as a share of the largest number of the mesh, is on it: a few floats. */
const ON_PLANE = 2 ** -22

/** Takes the plane's own frame into the plane's space: Z is its normal, and X and Y lie in it. */
export function planeFrame(plane: Plane): Matrix4 {
  const long = plane.normal.length()
  const z = plane.normal.clone().divideScalar(long)
  const sizes = [Math.abs(z.x), Math.abs(z.y), Math.abs(z.z)]
  // The axis the normal leans least towards, laid into the plane, is its X: for a plane across Z, the scene's own X.
  const x = new Vector3().setComponent(sizes.indexOf(Math.min(...sizes)), 1)
  x.addScaledVector(z, -x.dot(z)).normalize()
  const y = new Vector3().crossVectors(z, x)
  return new Matrix4().makeBasis(x, y, z).setPosition(z.clone().multiplyScalar(-plane.constant / long))
}

/**
 * Points of the plane, numbered by place: two within `near` of one another are one. A hash table of open addressing, by
 * the cell each point is in, in arrays that grow by doubling: a cut may have a hundred thousand of them.
 */
class Places {
  xy = new Float64Array(2048)
  count = 0
  private table = new Int32Array(4096) // a place, plus one; 0 is none
  private readonly cell: number

  constructor(private readonly near: number) {
    this.cell = near * 4
  }

  private slot(cx: number, cy: number): number {
    let h = Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)
    h ^= h >>> 16
    h = Math.imul(h, 0x85ebca6b)
    return (h ^ (h >>> 13)) & (this.table.length - 1)
  }

  private held(cx: number, cy: number, x: number, y: number): number {
    const { table, xy, near } = this
    for (let h = this.slot(cx, cy); table[h] !== 0; h = (h + 1) & (table.length - 1)) {
      const place = table[h] - 1
      if (Math.abs(xy[place * 2] - x) <= near && Math.abs(xy[place * 2 + 1] - y) <= near) return place
    }
    return -1
  }

  private put(place: number): void {
    let h = this.slot(Math.floor(this.xy[place * 2] / this.cell), Math.floor(this.xy[place * 2 + 1] / this.cell))
    while (this.table[h] !== 0) h = (h + 1) & (this.table.length - 1)
    this.table[h] = place + 1
  }

  at(x: number, y: number): number {
    const atX = x / this.cell
    const atY = y / this.cell
    const cx = Math.floor(atX)
    const cy = Math.floor(atY)
    // A point by the border of its cell may have its like in the cell beside it.
    const ox = atX - cx < 0.25 ? cx - 1 : atX - cx > 0.75 ? cx + 1 : cx
    const oy = atY - cy < 0.25 ? cy - 1 : atY - cy > 0.75 ? cy + 1 : cy
    let found = this.held(cx, cy, x, y)
    if (found < 0 && ox !== cx) found = this.held(ox, cy, x, y)
    if (found < 0 && oy !== cy) found = this.held(cx, oy, x, y)
    if (found < 0 && ox !== cx && oy !== cy) found = this.held(ox, oy, x, y)
    if (found >= 0) return found
    const place = this.count++
    if (this.count * 2 > this.xy.length) {
      const grown = new Float64Array(this.xy.length * 2)
      grown.set(this.xy)
      this.xy = grown
    }
    this.xy[place * 2] = x
    this.xy[place * 2 + 1] = y
    if (this.count * 2 > this.table.length) {
      this.table = new Int32Array(this.table.length * 2)
      for (let held = 0; held < place; held++) this.put(held)
    }
    this.put(place)
    return place
  }
}

/** Kept from cut to cut, so that a drag makes no new arrays of a million numbers. */
let scratch = new Float64Array(0)

/** The segments where one piece crosses the plane, as pairs of places in `frame`'s X and Y. */
function crossings({ geometry, matrix, span }: CutPiece, plane: Plane, frame: Matrix4, places: Places, near: number, into: number[]): void {
  const mesh = readMesh(geometry)
  const { xyz, stride, offset, index } = mesh
  const e = matrix.elements
  const long = plane.normal.length()
  const nx = plane.normal.x / long
  const ny = plane.normal.y / long
  const nz = plane.normal.z / long
  // How far over the plane a corner of the mesh is, without moving it first.
  const a = nx * e[0] + ny * e[1] + nz * e[2]
  const b = nx * e[4] + ny * e[5] + nz * e[6]
  const c = nx * e[8] + ny * e[9] + nz * e[10]
  const w = nx * e[12] + ny * e[13] + nz * e[14] + plane.constant / long
  const over = (corner: number): number => {
    const at = offset + corner * stride
    const d = a * xyz[at] + b * xyz[at + 1] + c * xyz[at + 2] + w
    // On the plane counts as just over it.
    return d > -near && d < near ? 0 : d
  }
  const from = Math.max(span?.[0] ?? 0, 0)
  const to = Math.min(span?.[1] ?? mesh.triangles, mesh.triangles)
  // For the whole mesh each corner is worked once, for a span only those it has.
  let heights: Float64Array | null = null
  if (!span) {
    if (scratch.length < mesh.corners) scratch = new Float64Array(mesh.corners)
    heights = scratch
    for (let i = 0; i < mesh.corners; i++) heights[i] = over(i)
  }

  const f = frame.elements
  const corners = [0, 0, 0]
  const d = [0, 0, 0]
  const world = new Float64Array(9)
  /** Where the edge from a corner over the plane to one under it meets it, as a place. Always worked that way round. */
  const meets = (high: number, low: number): number => {
    const t = d[high] / (d[high] - d[low])
    const x = world[high * 3] + (world[low * 3] - world[high * 3]) * t - f[12]
    const y = world[high * 3 + 1] + (world[low * 3 + 1] - world[high * 3 + 1]) * t - f[13]
    const z = world[high * 3 + 2] + (world[low * 3 + 2] - world[high * 3 + 2]) * t - f[14]
    return places.at(x * f[0] + y * f[1] + z * f[2], x * f[4] + y * f[5] + z * f[6])
  }

  for (let t = from; t < to; t++) {
    const i = index ? index[t * 3] : t * 3
    const j = index ? index[t * 3 + 1] : t * 3 + 1
    const k = index ? index[t * 3 + 2] : t * 3 + 2
    const di = heights ? heights[i] : over(i)
    const dj = heights ? heights[j] : over(j)
    const dk = heights ? heights[k] : over(k)
    const above = (di >= 0 ? 1 : 0) + (dj >= 0 ? 1 : 0) + (dk >= 0 ? 1 : 0)
    if (above === 0 || above === 3) continue
    corners[0] = i
    corners[1] = j
    corners[2] = k
    d[0] = di
    d[1] = dj
    d[2] = dk
    for (let n = 0; n < 3; n++) {
      const at = offset + corners[n] * stride
      const x = xyz[at]
      const y = xyz[at + 1]
      const z = xyz[at + 2]
      world[n * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]
      world[n * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
      world[n * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
    }
    // A triangle with no area crosses nowhere of its own.
    const ux = world[3] - world[0]
    const uy = world[4] - world[1]
    const uz = world[5] - world[2]
    const vx = world[6] - world[0]
    const vy = world[7] - world[1]
    const vz = world[8] - world[2]
    const twice = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
    const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(vx - ux, vy - uy, vz - uz))
    if (!(twice > near * longest)) continue
    // The corner that is alone on its side of the plane.
    const lone = di >= 0 === (above === 1) ? 0 : dj >= 0 === (above === 1) ? 1 : 2
    const next = (lone + 1) % 3
    const last = (lone + 2) % 3
    const p = above === 1 ? meets(lone, next) : meets(next, lone)
    const q = above === 1 ? meets(lone, last) : meets(last, lone)
    if (p !== q) into.push(p, q)
  }
}

/** Joins segments end to end. Where a run comes back to a place it has been, what it went round is a loop of its own. */
function joined({ xy, count }: Places, ends: number[], near: number): CutLoops {
  // The segments at each place.
  const first = new Int32Array(count + 1)
  for (const place of ends) first[place + 1]++
  for (let i = 0; i < count; i++) first[i + 1] += first[i]
  const cursor = first.slice(0, count)
  const at = new Int32Array(ends.length)
  for (let i = 0; i < ends.length; i++) at[cursor[ends[i]]++] = i >> 1
  cursor.set(first.subarray(0, count))
  const other = (segment: number, place: number): number => (ends[segment * 2] === place ? ends[segment * 2 + 1] : ends[segment * 2])

  // A segment that is there twice is of two faces that only touch the plane: they take each other out.
  const used = new Uint8Array(ends.length / 2)
  const left = new Int32Array(count)
  for (let i = 0; i < count; i++) left[i] = first[i + 1] - first[i]
  for (let segment = 0; segment < used.length; segment++) {
    if (used[segment]) continue
    const low = Math.min(ends[segment * 2], ends[segment * 2 + 1])
    const high = other(segment, low)
    for (let n = first[low]; n < first[low + 1]; n++) {
      const like = at[n]
      if (like <= segment || used[like] || other(like, low) !== high) continue
      used[segment] = used[like] = 1
      left[low] -= 2
      left[high] -= 2
      break
    }
  }
  /** Where an unused segment from `place` leads, which is then used; -1 where there is none. */
  const next = (place: number): number => {
    while (cursor[place] < first[place + 1]) {
      const segment = at[cursor[place]++]
      if (used[segment]) continue
      used[segment] = 1
      const to = other(segment, place)
      left[place]--
      left[to]--
      return to
    }
    return -1
  }

  const loops: CutLoops = { closed: [], open: [] }
  const pointsOf = (run: number[]): Vector2[] => run.map((place) => new Vector2(xy[place * 2], xy[place * 2 + 1]))
  const closed = (run: number[]): void => {
    if (run.length < 3) return
    const loop = pointsOf(run)
    let round = 0
    for (let i = 0; i < loop.length; i++) round += loop[i].distanceTo(loop[(i + 1) % loop.length])
    // A loop that shuts in nothing is a line gone over and back.
    if (Math.abs(ShapeUtils.area(loop)) > near * round) loops.closed.push(loop)
  }
  /** By place, where it is in the run being walked, plus one. */
  const where = new Int32Array(count)
  const walk = (start: number): void => {
    const run = [start]
    where[start] = 1
    for (let place = next(start); place >= 0; place = next(run[run.length - 1])) {
      const seen = where[place]
      if (!seen) {
        where[place] = run.push(place)
        continue
      }
      closed(run.slice(seen - 1))
      for (let i = seen; i < run.length; i++) where[run[i]] = 0
      run.length = seen
    }
    for (const place of run) where[place] = 0
    if (run.length > 1) loops.open.push(pointsOf(run))
  }
  // Runs that have ends are walked from them; what is left then comes round.
  for (let place = 0; place < count; place++) if (left[place] % 2 === 1) walk(place)
  for (let place = 0; place < count; place++) while (left[place] > 0) walk(place)
  return loops
}

/** Several meshes of one solid cut as one, such as the primitives of a node that has two materials. */
export function cutOfAll(pieces: CutPiece[], plane: Plane): CutLoops {
  const drawn = pieces.filter((piece) => piece.geometry.getAttribute('position'))
  // A corner is as far off as the floats that hold it, in the mesh's own space. Where the mesh is drawn adds nothing to
  // that: its matrix is worked in doubles.
  const reach = drawn.reduce((most, { geometry, matrix }) => Math.max(most, reachOf(geometry) * matrix.getMaxScaleOnAxis()), 0)
  const near = Math.max(reach * ON_PLANE, 1e-9)
  const places = new Places(near * 4)
  const frame = planeFrame(plane)
  const segments: number[] = []
  for (const piece of drawn) crossings(piece, plane, frame, places, near, segments)
  return joined(places, segments, near)
}

/** Where a mesh, or a span of its triangles, crosses a plane, with the mesh where `matrix` puts it. */
export function cutOf(geometry: BufferGeometry, matrix: Matrix4, plane: Plane, span?: [number, number]): CutLoops {
  return cutOfAll([{ geometry, matrix, span }], plane)
}

/** Whether a point is inside a loop, by how often a ray from it crosses the loop's sides. */
function inside(point: Vector2, loop: Vector2[]): boolean {
  let is = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [a, b] = [loop[i], loop[j]]
    if (a.y > point.y !== b.y > point.y && point.x < a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x)) is = !is
  }
  return is
}

/** The loops as a face: a loop within one is a hole, a loop within a hole is solid again. Null where nothing is filled. */
export function fillOf({ closed, open }: CutLoops): BufferGeometry | null {
  // A mesh that is open somewhere says nothing sure of what is inside it.
  if (open.length || !closed.length) return null
  const loops = closed.map((loop) => {
    let longest = 0
    let from = loop[0]
    let to = loop[1]
    let round = 0
    const min = loop[0].clone()
    const max = loop[0].clone()
    for (let i = 0; i < loop.length; i++) {
      const [a, b] = [loop[i], loop[(i + 1) % loop.length]]
      min.min(a)
      max.max(a)
      const side = a.distanceTo(b)
      round += side
      if (side > longest) [longest, from, to] = [side, a, b]
    }
    const signed = ShapeUtils.area(loop)
    const area = Math.abs(signed)
    // A point just inside the loop, off the middle of its longest side: one on a side may lie on another loop too,
    // where two solids touch.
    const inwards = (signed > 0 ? 1 : -1) * Math.min(longest * 1e-4, (area / round) * 1e-2)
    const probe = new Vector2(
      (from.x + to.x) / 2 - ((to.y - from.y) / longest) * inwards,
      (from.y + to.y) / 2 + ((to.x - from.x) / longest) * inwards
    )
    return { loop, probe, min, max, area, depth: 0, parent: -1 }
  })
  for (const one of loops) {
    for (let i = 0; i < loops.length; i++) {
      const other = loops[i]
      if (other === one || other.area <= one.area) continue
      const { x, y } = one.probe
      if (x < other.min.x || x > other.max.x || y < other.min.y || y > other.max.y || !inside(one.probe, other.loop)) continue
      one.depth++
      if (one.parent < 0 || other.area < loops[one.parent].area) one.parent = i
    }
  }
  const holes: Vector2[][][] = loops.map(() => [])
  for (const one of loops) if (one.depth % 2 === 1) holes[one.parent].push(one.loop)

  const position: number[] = []
  const index: number[] = []
  loops.forEach((one, i) => {
    if (one.depth % 2 === 1) return
    // Copies: the triangulation takes a last point that is the first one out of what it is handed.
    const contour = [...one.loop]
    const within = holes[i].map((hole) => [...hole])
    const faces = ShapeUtils.triangulateShape(contour, within)
    const points = contour.concat(...within)
    const first = position.length / 3
    for (const point of points) position.push(point.x, point.y, 0)
    for (const [a, b, c] of faces) {
      const turn = (points[b].x - points[a].x) * (points[c].y - points[a].y) - (points[b].y - points[a].y) * (points[c].x - points[a].x)
      index.push(first + a, first + (turn < 0 ? c : b), first + (turn < 0 ? b : c))
    }
  })
  const fill = new BufferGeometry()
  fill.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  fill.setIndex(index)
  return fill
}

/** The sides of the loops, as pairs of points for line segments. Null where there are none. */
export function outlineOf({ closed, open }: CutLoops): BufferGeometry | null {
  const position: number[] = []
  const side = (a: Vector2, b: Vector2): void => void position.push(a.x, a.y, 0, b.x, b.y, 0)
  for (const loop of closed) loop.forEach((point, i) => side(point, loop[(i + 1) % loop.length]))
  for (const run of open) for (let i = 0; i + 1 < run.length; i++) side(run[i], run[i + 1])
  if (!position.length) return null
  const outline = new BufferGeometry()
  outline.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  return outline
}
