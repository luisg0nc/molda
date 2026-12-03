// What is drawn along a wire that is routed already (`ui/map/router.ts`): its path, with round corners and a gap where
// it goes under another, and where a cable's saddle clip and break go. All in px.

export interface Point {
  x: number
  y: number
}

/** A side of a box: a wire stands off the side its port is on. */
export type Side = 'left' | 'right' | 'top' | 'bottom'

/** Of a corner, where its two runs have room for it. */
const RADIUS = 18
/** How far each side of a crossing the one under is not drawn. */
export const GAP = 11

const length = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y)

/** The point this far from `a` on the way to `b`. */
export const toward = (a: Point, b: Point, far: number): Point => {
  const whole = length(a, b)
  return whole === 0 ? a : { x: a.x + ((b.x - a.x) * far) / whole, y: a.y + ((b.y - a.y) * far) / whole }
}

/** Whether a point is on the level or upright run from `a` to `b`. */
const on = (point: Point, a: Point, b: Point): boolean =>
  (a.y === b.y && point.y === a.y && (point.x - a.x) * (point.x - b.x) < 0) || (a.x === b.x && point.x === a.x && (point.y - a.y) * (point.y - b.y) < 0)

/**
 * The SVG path through a run's ends and corners, the corners rounded, with a gap about each point of `gaps` that is on
 * it. A corner is no wider than half a run it shares with another, nor so wide that a gap reaches into it.
 */
export function pathOf(points: readonly Point[], gaps: readonly Point[] = []): string {
  const clearOf = (corner: Point, to: Point): number =>
    Math.min(Infinity, ...gaps.filter((gap) => on(gap, corner, to)).map((gap) => Math.max(0, length(corner, gap) - GAP)))
  const round = points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return 0
    const before = points[i - 1]!
    const after = points[i + 1]!
    return Math.min(RADIUS, length(before, p) / (i === 1 ? 1 : 2), length(p, after) / (i === points.length - 2 ? 1 : 2), clearOf(p, before), clearOf(p, after))
  })
  let at = points[0]!
  const words = [`M ${at.x} ${at.y}`]
  const line = (to: Point): void => {
    if (to.x === at.x && to.y === at.y) return
    words.push(to.y === at.y ? `H ${to.x}` : to.x === at.x ? `V ${to.y}` : `L ${to.x} ${to.y}`)
    at = to
  }
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!]
    const here = gaps.filter((gap) => on(gap, a, b)).sort((p, q) => length(a, p) - length(a, q))
    for (const gap of here) {
      line(toward(gap, a, GAP))
      at = toward(gap, b, GAP)
      words.push(`M ${at.x} ${at.y}`)
    }
    line(i === points.length - 1 ? b : toward(b, a, round[i]!))
    if (i < points.length - 1) {
      at = toward(b, points[i + 1]!, round[i]!)
      words.push(`Q ${b.x} ${b.y} ${at.x} ${at.y}`)
    }
  }
  return words.join(' ')
}

/** Whether any of the points is within `far` of this one. */
const near = (point: Point, others: readonly Point[], far: number): boolean => others.some((one) => length(point, one) < far)

/** Where a clip holds a cable to the board: along its first run, where that is long enough and nothing crosses. */
export function saddleOn(points: readonly Point[], crossed: readonly Point[]): (Point & { upright: boolean }) | null {
  const [first, second] = points as [Point, Point]
  const upright = first.x === second.x
  if ((!upright && first.y !== second.y) || length(first, second) < 96) return null
  const at = toward(first, second, 48)
  return near(at, crossed, 30) ? null : { ...at, upright }
}

/** Where a failing cable is broken: on its longest run, clear of a crossing; `angle` is the run's, in degrees. */
export function breakOn(points: readonly Point[], crossed: readonly Point[]): (Point & { angle: number }) | null {
  const runs = points.slice(1).map((b, i): [Point, Point] => [points[i]!, b])
  const [a, b] = runs.sort((p, q) => length(...q) - length(...p))[0]!
  for (const part of [0.5, 0.35, 0.65, 0.25, 0.75]) {
    const at = toward(a, b, length(a, b) * part)
    if (near(at, crossed, 24)) continue
    return { ...at, angle: ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 180) % 180 }
  }
  return null
}
