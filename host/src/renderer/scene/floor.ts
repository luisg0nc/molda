// The floor grid: lines on the lowest point of what a view draws, at a step its size gives, every fifth one stronger.
// It is laid over the scene and is no part of it: never picked, framed or counted in the size of what is drawn.

import type { Vec3 } from '@molda/sdk'
import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments } from 'three'
import { OVERLAY } from './picking'

export interface Floor {
  /** Where it lies: the lowest point of what it stands under. */
  z: number
  /** Millimetres between two lines: 1, 2 or 5 times a power of ten. */
  step: number
  /** How far it reaches from its centre each way: a whole number of fives of steps. */
  half: number
  /** Its middle, on a strong line each way. */
  centre: [number, number]
}

/** Lines to the side of the larger size of a box, at the least. */
const LINES_ACROSS = 20
/** How much farther than what it stands under the floor reaches. */
const REACH = 1.25
/** Every how many lines one is stronger. */
const STRONG_EVERY = 5
const FINE_OPACITY = 0.09
const STRONG_OPACITY = 0.24

/** `q` times ten to the `n`, with no float's error where `n` is below zero: 2 and -1 are 0.2, not 0.20000000000000004. */
const scaled = (q: number, n: number): number => (n >= 0 ? q * 10 ** n : q / 10 ** -n)

/** The least of 1, 2 or 5 times a power of ten that is `at least` or more, as that number and its power. */
function stepOf(atLeast: number): { m: number; n: number } {
  const power = Math.floor(Math.log10(atLeast))
  for (let n = power - 1; ; n++) {
    for (const m of [1, 2, 5]) if (scaled(m, n) >= atLeast * (1 - 1e-12)) return { m, n }
  }
}

/** The floor under a box of the project, or none where nothing is drawn. */
export function floorOf(box: { min: Vec3; max: Vec3 } | null): Floor | null {
  if (!box || ![...box.min, ...box.max].every(Number.isFinite)) return null
  const [dx, dy, dz] = [0, 1, 2].map((i) => Math.max(0, box.max[i]! - box.min[i]!)) as Vec3
  // A box with no width either way, a stick or a point, still has a floor about as large as it is, or of 1 mm.
  const size = Math.max(dx, dy) || dz || LINES_ACROSS
  const { m, n } = stepOf(size / LINES_ACROSS)
  const step = scaled(m, n)
  const strong = STRONG_EVERY * m
  const fives = Math.max(1, Math.ceil((REACH * size) / scaled(strong, n) - 1e-9))
  const middle = (i: 0 | 1): number => scaled(Math.round((box.min[i] + box.max[i]) / 2 / scaled(strong, n)) * strong, n)
  return { z: box.min[2], step, half: scaled(fives * strong, n), centre: [middle(0), middle(1)] }
}

/** What the view says of the floor's step, as "grid 10 mm". */
export const stepWords = (floor: Floor): string => `grid ${Number(floor.step.toPrecision(6))} mm`

const lineMaterial = (opacity: number): LineBasicMaterial => new LineBasicMaterial({ transparent: true, opacity, depthWrite: false })

function overlay<T extends { userData: Record<string, unknown> }>(object: T): T {
  object.userData[OVERLAY] = true
  return object
}

/** The lines of a floor, made again only when the floor changes. */
export class FloorGrid {
  readonly object = overlay(new Group())
  private readonly fine = overlay(new LineSegments(new BufferGeometry(), lineMaterial(FINE_OPACITY)))
  private readonly strong = overlay(new LineSegments(new BufferGeometry(), lineMaterial(STRONG_OPACITY)))
  private made: Floor | null = null

  constructor() {
    for (const line of [this.fine, this.strong]) {
      // Never hit: what is under the pointer is what is drawn above the floor.
      line.raycast = () => {}
      this.object.add(line)
    }
    this.object.visible = false
  }

  /** Lays the lines of this floor in this ink, or takes them away for none. */
  set(floor: Floor | null, ink: string): void {
    for (const line of [this.fine, this.strong]) line.material.color.set(ink)
    this.object.visible = floor !== null
    if (!floor || sameFloor(floor, this.made)) return
    this.made = { ...floor, centre: [...floor.centre] }
    const fine: number[] = []
    const strong: number[] = []
    const reach = Math.round(floor.half / floor.step)
    const [cx, cy] = floor.centre
    const { z, step, half } = floor
    for (let i = -reach; i <= reach; i++) {
      const to = i % STRONG_EVERY === 0 ? strong : fine
      const x = cx + i * step
      const y = cy + i * step
      to.push(x, cy - half, z, x, cy + half, z, cx - half, y, z, cx + half, y, z)
    }
    for (const [line, points] of [[this.fine, fine], [this.strong, strong]] as const) {
      line.geometry.dispose()
      line.geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3))
    }
  }

  dispose(): void {
    for (const line of [this.fine, this.strong]) {
      line.geometry.dispose()
      line.material.dispose()
    }
    this.object.removeFromParent()
  }
}

const sameFloor = (a: Floor, b: Floor | null): boolean =>
  b !== null && a.z === b.z && a.step === b.step && a.half === b.half && a.centre[0] === b.centre[0] && a.centre[1] === b.centre[1]
