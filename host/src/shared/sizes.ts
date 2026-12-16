// The sizes a person takes from faces: between two, across a round one, and through a wall, and the words for each.
// A face is a plane or a cylinder, whoever worked it out, and all that is handed in together is said in one frame,
// which `placed` takes a face of an item into. Lengths are millimetres, angles degrees. Pure: no disk, no scene.

import { applyFrame, type Frame, frameMatrix, type Vec3 } from '@molda/sdk'

/** What face a ref is. `normal` points out of the material. */
export type Surface =
  | { type: 'plane'; at: Vec3; normal: Vec3 }
  | { type: 'cylinder'; at: Vec3; direction: Vec3; radius: number }

export type SizeMeasure = 'distance' | 'angle' | 'diameter' | 'radius' | 'wall'

/** One end of a size. */
export interface SizeFace {
  surface: Surface
  /** Where it was pressed. */
  point: Vec3
  /** The surface is a toolkit's answer, not worked out from the mesh. */
  exact: boolean
  /** The end is the axis of a round face, not the face. */
  axis?: true
}

export interface Sized {
  measure: SizeMeasure
  value: number
  /** Where its line is drawn from and to. */
  points: [Vec3, Vec3]
  exact: boolean
}

/** How far from parallel two ends may be, in degrees, and still be: where both are exact, and where either is the mesh's. */
const EXACT_PARALLEL_DEG = 0.01
const MESH_PARALLEL_DEG = 0.1
/** A pressed point this close to an axis, mm, is on it. */
const ON_AXIS = 1e-9
/** What the sums of turned frames are off by: no measure, in mm. */
const NOISE = 1e-9

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: Vec3, b: Vec3, times = 1): Vec3 => [a[0] + b[0] * times, a[1] + b[1] * times, a[2] + b[2] * times]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
const unit = (a: Vec3): Vec3 => {
  const long = length(a)
  return [a[0] / long, a[1] / long, a[2] / long]
}
const degrees = (radians: number): number => (radians * 180) / Math.PI
const radians = (of: number): number => (of * Math.PI) / 180
const clean = (value: number): number => (Math.abs(value) < NOISE ? 0 : value)

/** A face of an item that stands at `frame`, in the frame the item stands in. */
export function placed(surface: Surface, frame: Frame): Surface {
  const m = frameMatrix(frame)
  const turned = ([x, y, z]: Vec3): Vec3 => [
    m[0] * x + m[4] * y + m[8] * z,
    m[1] * x + m[5] * y + m[9] * z,
    m[2] * x + m[6] * y + m[10] * z
  ]
  const at = applyFrame(frame, surface.at)
  return surface.type === 'plane'
    ? { type: 'plane', at, normal: turned(surface.normal) }
    : { type: 'cylinder', at, direction: turned(surface.direction), radius: surface.radius }
}

/** What an end is measured as: a plane or a line, with a way of length 1, and `on` the pressed point brought onto it. */
interface End {
  flat: boolean
  at: Vec3
  /** The plane's normal, or the line's direction. */
  way: Vec3
  on: Vec3
}

/** The point of a line that is level with `point`. */
const onLine = (at: Vec3, way: Vec3, point: Vec3): Vec3 => add(at, way, dot(sub(point, at), way))
const onPlane = (at: Vec3, normal: Vec3, point: Vec3): Vec3 => add(point, normal, dot(sub(at, point), normal))

/** A round face is taken by its axis. */
function endOf({ surface, point }: SizeFace): End {
  if (surface.type === 'plane') {
    const way = unit(surface.normal)
    return { flat: true, at: surface.at, way, on: onPlane(surface.at, way, point) }
  }
  const way = unit(surface.direction)
  return { flat: false, at: surface.at, way, on: onLine(surface.at, way, point) }
}

/** The angle between two ways, 0 to 180 degrees; good near 0 and 180, where an arc cosine is not. */
const between180 = (a: Vec3, b: Vec3): number => degrees(Math.atan2(length(cross(a, b)), dot(a, b)))
/** The angle between two lines, 0 to 90 degrees. */
const between90 = (a: Vec3, b: Vec3): number => degrees(Math.atan2(length(cross(a, b)), Math.abs(dot(a, b))))
/** The angle between a line and a plane of this normal, 0 to 90 degrees. */
const toPlane = (line: Vec3, normal: Vec3): number => degrees(Math.atan2(Math.abs(dot(line, normal)), length(cross(line, normal))))

const tolerance = (a: SizeFace, b: SizeFace): number => (a.exact && b.exact ? EXACT_PARALLEL_DEG : MESH_PARALLEL_DEG)

/** Whether two planes are parallel, whichever way each looks. */
const planesParallel = (a: End, b: End, within: number): boolean => Math.abs(dot(a.way, b.way)) >= Math.cos(radians(within))

/** From `a`'s pressed point to the plane of `b`, along `a`'s normal. The two are parallel, or nearly. */
function planeToPlane(a: End, b: End): { value: number; points: [Vec3, Vec3] } {
  const along = clean(dot(sub(b.at, a.on), b.way) / dot(a.way, b.way))
  return { value: Math.abs(along), points: [a.on, add(a.on, a.way, along)] }
}

/** The distance between two faces where they are parallel, else the angle between them. */
export function between(a: SizeFace, b: SizeFace): Sized {
  const [one, two] = [endOf(a), endOf(b)]
  const within = tolerance(a, b)
  const exact = a.exact && b.exact
  const angle = (value: number): Sized => ({ measure: 'angle', value, points: [one.on, two.on], exact })
  const distance = (value: number, points: [Vec3, Vec3]): Sized => ({ measure: 'distance', value: clean(value), points, exact })

  if (one.flat && two.flat) {
    if (!planesParallel(one, two, within)) return angle(between180(one.way, two.way))
    const { value, points } = planeToPlane(one, two)
    return distance(value, points)
  }
  if (!one.flat && !two.flat) {
    const apart = between90(one.way, two.way)
    if (apart > within) return angle(apart)
    const foot = onLine(two.at, two.way, one.on)
    return distance(length(sub(foot, one.on)), [one.on, foot])
  }
  const [flat, line] = one.flat ? [one, two] : [two, one]
  const apart = toPlane(line.way, flat.way)
  if (apart > within) return angle(apart)
  // One end on the axis, level with the first face's pressed point, and one straight from it on the plane.
  const onAxis = onLine(line.at, line.way, one.on)
  const onFace = onPlane(flat.at, flat.way, onAxis)
  return distance(length(sub(onAxis, onFace)), one.flat ? [onFace, onAxis] : [onAxis, onFace])
}

/** A direction square to a unit one, any one of them. */
function square(way: Vec3): Vec3 {
  const least = way.map(Math.abs).indexOf(Math.min(...way.map(Math.abs)))
  const axis: Vec3 = [0, 0, 0]
  axis[least] = 1
  return unit(add(axis, way, -way[least]))
}

/** Across a round face, or from its axis to it, on the side that was pressed. */
export function round(face: SizeFace, as: 'diameter' | 'radius'): Sized {
  const { surface, point, exact } = face
  if (surface.type !== 'cylinder') throw new Error('not a round face')
  const way = unit(surface.direction)
  const centre = onLine(surface.at, way, point)
  const out = sub(point, centre)
  const towards = length(out) > ON_AXIS ? unit(out) : square(way)
  const rim = add(centre, towards, surface.radius)
  return as === 'diameter'
    ? { measure: as, value: 2 * surface.radius, points: [add(centre, towards, -surface.radius), rim], exact }
    : { measure: as, value: surface.radius, points: [centre, rim], exact }
}

/** Through the material from a flat face to a flat face parallel to it; null for any other two. */
export function wall(face: SizeFace, far: SizeFace): Sized | null {
  const [one, two] = [endOf(face), endOf(far)]
  if (!one.flat || !two.flat || !planesParallel(one, two, tolerance(face, far))) return null
  const { value, points } = planeToPlane(one, two)
  return { measure: 'wall', value, points, exact: face.exact && far.exact }
}

/** A size in words. One from the mesh has a place fewer, after `≈`. */
export function sizeText({ measure, value, exact }: Pick<Sized, 'measure' | 'value' | 'exact'>): string {
  const places = (measure === 'angle' ? 1 : 2) - (exact ? 0 : 1)
  const figure = value.toFixed(places)
  const said =
    measure === 'angle' ? `${figure}°`
    : measure === 'diameter' ? `⌀ ${figure} mm`
    : measure === 'radius' ? `R ${figure} mm`
    : `${figure} mm`
  return exact ? said : `≈ ${said}`
}
