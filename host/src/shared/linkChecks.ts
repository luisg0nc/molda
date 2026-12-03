// The host's checks of a link: whether a ref of one item lines up with a ref of the other, fits inside it or keeps
// clear of it, from the features their kinds say and the items' frames. Pure: no disk, no toolkit.
//
// A box is square to its own item's axes, and is never made square to anything else: a test against a box of b is
// worked in b's frame, with a's features moved into it, and a box of a is moved whole, as its corners and faces.

import { applyFrame, type CheckResult, type Feature, type Frame, frameMatrix, type Ref, type Vec3 } from '@molda/sdk'

/** The features of one ref, and where its item stands. */
export type Placed = { ref: Ref; features: Feature[]; frame: Frame }

export const ANGLE_TOLERANCE_DEG = 1
export const DEFAULT_LINES_UP_MM = 0.3
/** The most features a kind says of one ref. */
const MOST_FEATURES = 16
const MOST_POINTS = 2000
/** No number of a feature is further from 0 than this, in mm. */
const MOST_MM = 1e9
const FLAT_MM = 0.01
/** What the sums of turned frames are off by: no measure, in mm. */
const NOISE = 1e-6

type Of<T extends Feature['type']> = Extract<Feature, { type: T }>
type Move = (point: Vec3) => Vec3

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: Vec3, b: Vec3, times = 1): Vec3 => [a[0] + b[0] * times, a[1] + b[1] * times, a[2] + b[2] * times]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
const unit = (a: Vec3): Vec3 => {
  const long = length(a)
  return [a[0] / long, a[1] / long, a[2] / long]
}
/** The part of `way` that lies in the plane of a unit normal, or across a line of that unit direction. */
const across = (way: Vec3, along: Vec3): Vec3 => add(way, along, -dot(way, along))

/** A point of the project's frame in this frame's own (the inverse of `applyFrame`). */
export function intoFrame(frame: Frame, point: Vec3): Vec3 {
  const m = frameMatrix(frame)
  const from = sub(point, frame.position)
  // The turn's inverse is its transpose: along each of the frame's axes, which are the matrix's columns.
  return [0, 4, 8].map((column) => m[column] * from[0] + m[column + 1] * from[1] + m[column + 2] * from[2]) as Vec3
}

const isVec = (value: unknown): value is Vec3 =>
  Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= MOST_MM)

const vecProblem = (at: string): string => `${at} is not three numbers within 1e9 mm`

/** The area of a flat polygon about a unit normal, with its sign, and the centroid of that area. */
function areaOf(points: Vec3[], normal: Vec3): { area: number; centre: Vec3 } {
  const [first] = points
  let area = 0
  let centre: Vec3 = [0, 0, 0]
  // A fan of triangles from the first point: those outside a notch count against those over them.
  for (let i = 1; i + 1 < points.length; i++) {
    const one = sub(points[i], first)
    const two = sub(points[i + 1], first)
    const part = dot(cross(one, two), normal) / 2
    area += part
    centre = add(centre, add(one, two), part / 3)
  }
  return { area, centre: area === 0 ? first : add(first, centre, 1 / area) }
}

function featureProblem(feature: unknown, at: string): string | null {
  const one = (typeof feature === 'object' && feature !== null ? feature : {}) as Record<string, unknown>
  if (one.type === 'point') return isVec(one.at) ? null : vecProblem(`${at}.at`)
  if (one.type === 'axis') {
    if (!isVec(one.at)) return vecProblem(`${at}.at`)
    if (!isVec(one.direction)) return vecProblem(`${at}.direction`)
    return length(one.direction) > 0 ? null : `${at}.direction has no length`
  }
  if (one.type === 'box') {
    const { min, max } = one
    if (!isVec(min)) return vecProblem(`${at}.min`)
    if (!isVec(max)) return vecProblem(`${at}.max`)
    return min.every((n, axis) => n <= max[axis]) ? null : `${at} has a min above its max`
  }
  if (one.type !== 'outline') return `${at} is not a point, an axis, an outline or a box`
  const { points, normal } = one
  if (!Array.isArray(points) || points.length < 3 || points.length > MOST_POINTS) return `${at}.points is not 3 to ${MOST_POINTS} points`
  const wrong = points.findIndex((point) => !isVec(point))
  if (wrong !== -1) return vecProblem(`${at}.points[${wrong}]`)
  if (!isVec(normal)) return vecProblem(`${at}.normal`)
  if (!(length(normal) > 0)) return `${at}.normal has no length`
  const n = unit(normal)
  const heights = (points as Vec3[]).map((point) => dot(sub(point, points[0] as Vec3), n))
  // About the middle of them, so that no one point is taken to be on the plane.
  if (Math.max(...heights) - Math.min(...heights) > 2 * FLAT_MM) return `${at} is not flat within ${FLAT_MM} mm of its normal`
  return Math.abs(areaOf(points as Vec3[], n).area) > NOISE * NOISE ? null : `${at} is an outline with no area`
}

/** A feature list the host can use, or why not: finite numbers within 1e9 mm, an outline flat within 0.01 mm, min <= max, no zero direction. */
export function featuresProblem(value: unknown): string | null {
  if (!Array.isArray(value)) return 'it is not a list of features'
  if (value.length > MOST_FEATURES) return `it has ${value.length} features, and ${MOST_FEATURES} is the most`
  for (const [i, feature] of value.entries()) {
    const problem = featureProblem(feature, `features[${i}]`)
    if (problem !== null) return problem
  }
  return null
}

const first = <T extends Feature['type']>({ features }: Placed, type: T): Of<T> | undefined =>
  features.find((one): one is Of<T> => one.type === type)

/** A value with no noise of the sums in it, and no negative zero. */
const measure = (value: number): number => Number(value.toFixed(6)) + 0
const two = (value: number): string => value.toFixed(2)

const unchecked = (words: string): CheckResult => ({ state: 'unchecked', words })
const NOTHING = 'outline, axis, point or box'
const lacks = ({ ref, features }: Placed, what: string): CheckResult => unchecked(`Not checked: ${ref} has no ${features.length ? what : NOTHING}`)

/** The degrees between two lines, or two planes by their normals, whichever way each points. */
const degreesBetween = (a: Vec3, b: Vec3): number => (Math.atan2(length(cross(a, b)), Math.abs(dot(a, b))) * 180) / Math.PI

interface Flat {
  centre: Vec3
  /** Of length 1. */
  normal: Vec3
}
interface Line {
  at: Vec3
  /** Of length 1. */
  direction: Vec3
}

/** What of a ref lines up with something, in the project's frame: the first of each type. */
function liners(placed: Placed): { outline?: Flat; axis?: Line; point?: Vec3 } {
  const move: Move = (point) => applyFrame(placed.frame, point)
  const turn: Move = (way) => unit(sub(move(way), move([0, 0, 0])))
  const outline = first(placed, 'outline')
  const axis = first(placed, 'axis')
  const point = first(placed, 'point')
  return {
    ...(outline ? { outline: { centre: move(areaOf(outline.points, unit(outline.normal)).centre), normal: turn(outline.normal) } } : {}),
    ...(axis ? { axis: { at: move(axis.at), direction: turn(axis.direction) } } : {}),
    ...(point ? { point: move(point.at) } : {})
  }
}

function off(value: number, mm: number): CheckResult {
  const measured = measure(value)
  return value <= mm + NOISE
    ? { state: 'passing', words: `Passing, ${two(measured)} mm`, value: measured }
    : { state: 'failing', words: `Failing, ${two(measured)} mm off (${two(mm)} allowed)`, value: measured }
}

const outOfLine = (degrees: number): CheckResult => ({ state: 'failing', words: `Failing, ${degrees.toFixed(1)}° out of line` })

/**
 * The first pair both refs have: two outlines (the distance between their area centroids within b's plane), two axes
 * (the distance between the lines, taken where a's is said), an outline or an axis of b with a point, an axis or an
 * outline centre of a (within b's plane, or across b's axis), or two points. Passing when that is at most `mm`.
 */
export function linesUp(a: Placed, b: Placed, mm: number): CheckResult {
  const from = liners(a)
  const to = liners(b)
  if (from.outline && to.outline) {
    const degrees = degreesBetween(from.outline.normal, to.outline.normal)
    if (degrees > ANGLE_TOLERANCE_DEG + NOISE) return outOfLine(degrees)
    return off(length(across(sub(from.outline.centre, to.outline.centre), to.outline.normal)), mm)
  }
  if (from.axis && to.axis) {
    const degrees = degreesBetween(from.axis.direction, to.axis.direction)
    if (degrees > ANGLE_TOLERANCE_DEG + NOISE) return outOfLine(degrees)
    return off(length(across(sub(from.axis.at, to.axis.at), to.axis.direction)), mm)
  }
  const spot = from.point ?? from.axis?.at ?? from.outline?.centre
  if (spot && to.outline) return off(length(across(sub(spot, to.outline.centre), to.outline.normal)), mm)
  if (spot && to.axis) return off(length(across(sub(spot, to.axis.at), to.axis.direction)), mm)
  if (from.point && to.point) return off(length(sub(from.point, to.point)), mm)
  if (!spot) return lacks(a, 'outline, axis or point')
  return lacks(b, to.point ? 'outline or axis' : 'outline, axis or point')
}

const cornersOf = ({ min, max }: Of<'box'>): Vec3[] =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [0, 1, 2].map((axis) => ((n >> axis) & 1 ? max : min)[axis]) as Vec3)

/** The six faces of a box, each by the numbers of its corners as `cornersOf` has them, in order about the face. */
const BOX_FACES = [
  [0, 2, 6, 4],
  [1, 3, 7, 5],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [0, 1, 3, 2],
  [4, 5, 7, 6]
]

/** What moves a point of a's frame into b's. */
const between = (a: Frame, b: Frame): Move => (point) => intoFrame(b, applyFrame(a, point))

/** Every point a feature is said by: an outline's, a box's corners, a point, where an axis is said. */
const pointsOf = (feature: Feature): Vec3[] =>
  feature.type === 'outline' ? feature.points : feature.type === 'box' ? cornersOf(feature) : [feature.at]

/** A flat polygon, with what is needed to look at it from within its plane. */
interface Face {
  points: Vec3[]
  normal: Vec3
  u: Vec3
  v: Vec3
  /** The points within the plane, from the first. */
  flat: Array<[number, number]>
}

function faceOf(points: Vec3[], normal: Vec3): Face {
  const n = unit(normal)
  const u = unit(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
  const v = cross(n, u)
  const flat = points.map((point): [number, number] => {
    const from = sub(point, points[0])
    return [dot(from, u), dot(from, v)]
  })
  return { points, normal: n, u, v, flat }
}

/** Whether what is over or under this point of the plane is within the polygon: the crossings of a ray from it. */
function covers({ points, u, v, flat }: Face, point: Vec3): boolean {
  const from = sub(point, points[0])
  const x = dot(from, u)
  const y = dot(from, v)
  let inside = false
  for (let i = 0, j = flat.length - 1; i < flat.length; j = i++) {
    const [x1, y1] = flat[i]
    const [x2, y2] = flat[j]
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside
  }
  return inside
}

/** The distance from a point of the plane to the polygon's edges, within the plane. */
function toEdges({ points, u, v, flat }: Face, point: Vec3): number {
  const from = sub(point, points[0])
  const x = dot(from, u)
  const y = dot(from, v)
  let least = Infinity
  for (let i = 0, j = flat.length - 1; i < flat.length; j = i++) {
    const [x1, y1] = flat[j]
    const dx = flat[i][0] - x1
    const dy = flat[i][1] - y1
    const long = dx * dx + dy * dy
    const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((x - x1) * dx + (y - y1) * dy) / long))
    least = Math.min(least, Math.hypot(x - x1 - t * dx, y - y1 - t * dy))
  }
  return least
}

/** How far a point is inside a box of the same frame: the least to a face, or below zero by how far outside it is. */
function withinBox({ min, max }: Of<'box'>, point: Vec3): number {
  const outside = Math.hypot(...point.map((n, axis) => Math.max(min[axis] - n, 0, n - max[axis])))
  return outside > 0 ? -outside : Math.min(...point.map((n, axis) => Math.min(n - min[axis], max[axis] - n)))
}

/** `of` names the outline in the words, for a b whose box was passed over for it. */
function spare(value: number, mm: number, of?: Ref): CheckResult {
  const measured = measure(value)
  const within = of === undefined ? '' : ` within the outline of ${of}`
  if (measured < 0) {
    const outside = of === undefined ? 'outside' : `outside the outline of ${of}`
    return { state: 'failing', words: `Failing, ${two(-measured)} mm ${outside}`, value: measured }
  }
  return value >= mm - NOISE
    ? { state: 'passing', words: `Passing, ${two(measured)} mm to spare${within}`, value: measured }
    : { state: 'failing', words: `Failing, ${two(measured)} mm to spare${within} (${two(mm)} asked)`, value: measured }
}

/**
 * a inside b: the least distance from a point of a to the edge of b's outline, with a's points taken onto its plane,
 * so that how high they stand over it counts for nothing; or for a b with no outline, to the faces of its box. Below
 * zero when a point is outside. Passing when it is at least `mm`.
 */
export function fitsInside(a: Placed, b: Placed, mm: number): CheckResult {
  const points = a.features.flatMap(pointsOf).map(between(a.frame, b.frame))
  if (!points.length) return lacks(a, NOTHING)
  const outline = first(b, 'outline')
  const box = first(b, 'box')
  if (outline) {
    const face = faceOf(outline.points, outline.normal)
    // The words say what was measured where b has a box too, whose height was not.
    return spare(Math.min(...points.map((point) => (covers(face, point) ? 1 : -1) * toEdges(face, point) + 0)), mm, box ? b.ref : undefined)
  }
  if (!box) return lacks(b, 'box or outline')
  return spare(Math.min(...points.map((point) => withinBox(box, point))), mm)
}

/** What of a ref has a clearance, in one frame: faces, points of its own, and its boxes as solids. */
interface Shape {
  faces: Face[]
  /** The corners of the faces, and the points. */
  corners: Vec3[]
  /** The points that are no corner of a face. */
  loose: Vec3[]
  /** Whether a point of the shared frame is inside one of the boxes. */
  holds(point: Vec3): boolean
}

/** `move` takes a point of the ref's frame into the shared one, and `back` the other way. */
function shapeOf({ features }: Placed, move: Move, back: Move): Shape {
  const faces: Face[] = []
  const corners: Vec3[] = []
  const loose: Vec3[] = []
  const boxes: Array<Of<'box'>> = []
  const turn: Move = (way) => sub(move(way), move([0, 0, 0]))
  for (const feature of features) {
    if (feature.type === 'axis') continue
    const moved = pointsOf(feature).map(move)
    corners.push(...moved)
    if (feature.type === 'point') loose.push(...moved)
    if (feature.type === 'outline') faces.push(faceOf(moved, turn(feature.normal)))
    if (feature.type !== 'box') continue
    boxes.push(feature)
    for (const [face, numbers] of BOX_FACES.entries()) {
      // The faces go in pairs, across X, then Y, then Z.
      const normal: Vec3 = [0, 0, 0]
      normal[face >> 1] = 1
      faces.push(faceOf(numbers.map((n) => moved[n]), turn(normal)))
    }
  }
  return { faces, corners, loose, holds: (point) => boxes.some((box) => withinBox(box, back(point)) >= -NOISE) }
}

interface Edge {
  from: Vec3
  to: Vec3
  min: Vec3
  max: Vec3
}

const edge = (from: Vec3, to: Vec3): Edge => ({
  from,
  to,
  min: [0, 1, 2].map((axis) => Math.min(from[axis], to[axis])) as Vec3,
  max: [0, 1, 2].map((axis) => Math.max(from[axis], to[axis])) as Vec3
})

/** The edges of a shape's faces, and each loose point as an edge of no length, so that it is held to edges too. */
const edgesOf = ({ faces, loose }: Shape): Edge[] => [
  ...faces.flatMap(({ points }) => points.map((from, i) => edge(from, points[(i + 1) % points.length]))),
  ...loose.map((point) => edge(point, point))
]

const clamp = (n: number): number => Math.min(1, Math.max(0, n))

/** The distance between two segments: the nearest points of their lines, held to the segments. */
function betweenEdges(one: Edge, other: Edge): number {
  const d1 = sub(one.to, one.from)
  const d2 = sub(other.to, other.from)
  const r = sub(one.from, other.from)
  const a = dot(d1, d1)
  const e = dot(d2, d2)
  const f = dot(d2, r)
  let s = 0
  let t = 0
  if (a === 0) t = e === 0 ? 0 : clamp(f / e)
  else {
    const c = dot(d1, r)
    if (e === 0) s = clamp(-c / a)
    else {
      const b = dot(d1, d2)
      const denominator = a * e - b * b
      s = denominator === 0 ? 0 : clamp((b * f - c * e) / denominator)
      t = (b * s + f) / e
      if (t < 0 || t > 1) {
        t = clamp(t)
        s = clamp((b * t - c) / a)
      }
    }
  }
  return length(sub(add(one.from, d1, s), add(other.from, d2, t)))
}

/** Whether an edge goes through a face, from one side of its plane to the other. */
function pierces({ from, to }: Edge, face: Face): boolean {
  const start = dot(sub(from, face.points[0]), face.normal)
  const end = dot(sub(to, face.points[0]), face.normal)
  return start * end < 0 && covers(face, add(from, sub(to, from), start / (start - end)))
}

/**
 * The least distance between two shapes; 0 where they meet or one holds a point of the other. Two flat polygons that do
 * not meet are nearest at two edges, or at a corner of one over the face of the other.
 */
function distance(a: Shape, b: Shape): number {
  if (a.corners.some((point) => b.holds(point)) || b.corners.some((point) => a.holds(point))) return 0
  let least = Infinity
  for (const p of a.corners) for (const q of b.corners) least = Math.min(least, length(sub(p, q)))
  const sides = [
    [a, b],
    [b, a]
  ]
  for (const [one, other] of sides) {
    for (const point of one.corners) {
      for (const face of other.faces) {
        const height = Math.abs(dot(sub(point, face.points[0]), face.normal))
        // The height first: it costs little, and most faces are further than what is found.
        if (height < least && covers(face, point)) least = height
      }
    }
  }
  const mine = edgesOf(a)
  const theirs = edgesOf(b)
  for (const one of mine) {
    for (const other of theirs) {
      // No nearer than the boxes about them are.
      let apart = 0
      for (let axis = 0; axis < 3; axis++) apart += Math.max(0, one.min[axis] - other.max[axis], other.min[axis] - one.max[axis]) ** 2
      if (apart < least * least) least = Math.min(least, betweenEdges(one, other))
    }
  }
  if (least <= NOISE) return 0
  const through = (edges: Edge[], faces: Face[]): boolean => edges.some((edge) => faces.some((face) => pierces(edge, face)))
  return through(mine, b.faces) || through(theirs, a.faces) ? 0 : least
}

/**
 * The least distance between a's and b's shapes: outlines and boxes, by their edges and faces, and points; a point
 * inside a box or on an outline is 0 from it. An axis has no clearance. Passing when the distance is at least `mm`.
 */
export function clearance(a: Placed, b: Placed, mm: number): CheckResult {
  for (const one of [a, b]) {
    if (!one.features.length) return lacks(one, NOTHING)
    if (one.features.every((feature) => feature.type === 'axis')) return unchecked('An axis has no clearance')
  }
  // In b's frame, so that b's boxes stay square and a's are moved whole.
  const mine = shapeOf(a, between(a.frame, b.frame), between(b.frame, a.frame))
  const theirs = shapeOf(
    b,
    (point) => point,
    (point) => point
  )
  const value = measure(distance(mine, theirs))
  if (value >= mm - NOISE) return { state: 'passing', words: `Passing, ${two(value)} mm clear (${two(mm)} asked)`, value }
  return { state: 'failing', words: value === 0 ? 'Failing, they touch' : `Failing, ${two(value)} mm clear (${two(mm)} asked)`, value }
}
