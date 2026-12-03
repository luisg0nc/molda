// Where the Map's wires run, the cables and the lines of what is read, all routed together on the pegboard's dots, with
// no library. A routed wire is level and upright runs from dot to dot. No two share a stretch, two meet only where both
// go straight through (a crossing), and none enters or touches a box: a card, a tag or a caption. A wire with no way on
// the sides it asked for tries the others, and with none on any is a straight line over whatever is between, which says
// so (`Run.straight`).
//
// It has no clock and no chance in it: the same wires and boxes give the same answer. What bounds its time is a budget
// of steps of the search; once that is spent, every wire not yet routed is a straight line.

import type { Side } from '../kit/wirePath'
import { centre, GRID, type Point, type Rect, spread } from './geometry'

export type { Side }

export interface WireEnd {
  box: Rect
  side: Side
  /** Where along the side it would be: a y on a left or right side, an x on a top or bottom one. */
  want: number
}

export interface Wire {
  /** No two alike. */
  key: string
  from: WireEnd
  to: WireEnd
}

export interface Run {
  /** From the port on the first box to the port on the second, with each corner between. */
  points: Point[]
  /** The sides the two ports are on, which may be others than were asked for. */
  from: Side
  to: Side
  /** No way was found: it is a straight line between its ports, over what it crosses. */
  straight: boolean
}

export interface Crossing {
  at: Point
  /** The wires that go level and upright through it. */
  level: string
  upright: string
}

export interface Routed {
  runs: Record<string, Run>
  crossings: Crossing[]
  /** The steps of the search taken, of the budget. */
  spent: number
}

/** The steps of the search one routing may take: at the most of items and links, well within the Map's time. */
export const BUDGET = 450_000
/** The most one search takes, so that one wire with no way does not use up what the others need. */
const ONE_SEARCH = 40_000

/** The four ways, in the order that settles a tie: a side's number is the way out of it. */
const SIDES: readonly Side[] = ['right', 'bottom', 'left', 'top']
const STEP_X = [1, 0, -1, 0]
const STEP_Y = [0, 1, 0, -1]
/** What a step costs, and what a corner and a crossing cost beside it. */
const CORNER = 3
const CROSSING = 9
/**
 * How much the search trusts what is left of a way over what it has cost so far, as it first lays the wires: at 2 it
 * takes a third of the steps, for a way that may be a little dearer. A wire laid again is searched for at 1, the
 * cheapest way there is.
 */
const HASTE = 2
/** How far past all the boxes the search goes, in dots. */
const MARGIN = 6
/** What is taken of a dot, by what passes it: a corner takes both, so that nothing else may pass. */
const LEVEL = 1
const UPRIGHT = 2

const wayOf = (side: Side): number => SIDES.indexOf(side)
const flat = (side: Side): boolean => side === 'left' || side === 'right'

const portOf = ({ box }: WireEnd, side: Side, at: number): Point =>
  side === 'left' ? { x: box.x, y: at } : side === 'right' ? { x: box.x + box.width, y: at } : side === 'top' ? { x: at, y: box.y } : { x: at, y: box.y + box.height }

/** The first and last place for a port along a side, a dot in from each corner. */
const along = ({ box }: WireEnd, side: Side): [number, number] =>
  flat(side) ? [box.y + GRID, box.y + box.height - GRID] : [box.x + GRID, box.x + box.width - GRID]

const portsOf = (end: WireEnd, side: Side): number => {
  const [low, high] = along(end, side)
  return Math.max(0, Math.floor((high - low) / GRID) + 1)
}

const sideKey = ({ box }: WireEnd, side: Side): string => `${box.x} ${box.y} ${box.width} ${box.height} ${side}`

/** One end of a wire with its port: where along which side, or null where the side has no port left for it. */
interface Port {
  side: Side
  at: number | null
}

/** A port for each end that asks for a side, in the order of where they want to be; two dots apart where there is room. */
function givePorts(wires: readonly Wire[]): Map<WireEnd, Port> {
  const bySide = new Map<string, WireEnd[]>()
  for (const wire of wires) {
    for (const end of [wire.from, wire.to]) {
      const key = sideKey(end, end.side)
      const list = bySide.get(key)
      if (list) list.push(end)
      else bySide.set(key, [end])
    }
  }
  const ports = new Map<WireEnd, Port>()
  for (const ends of bySide.values()) {
    const { side } = ends[0]!
    const room = portsOf(ends[0]!, side)
    // Those past what the side holds go without, and look for a way from another side.
    const held = ends.slice(0, room).sort((a, b) => a.want - b.want)
    for (const end of ends.slice(room)) ports.set(end, { side, at: null })
    if (!held.length) continue
    const [low, high] = along(ends[0]!, side)
    const apart = (held.length - 1) * GRID * 2 <= high - low ? GRID * 2 : GRID
    const at = spread(held.map((end) => ({ want: end.want, size: 0 })), apart, low, high)
    held.forEach((end, n) => ports.set(end, { side, at: at[n]! }))
  }
  return ports
}

/** What waits in the search, taken by what a way through it costs at least: whole numbers, so a stack for each. */
class Waiting {
  private stacks: number[][] = []
  private low = 0
  private held = 0
  push(cost: number, state: number, so: number): void {
    ;(this.stacks[cost] ??= []).push(state, so)
    if (!this.held || cost < this.low) this.low = cost
    this.held += 1
  }
  /** The state and what it cost to reach, of the cheapest, with that cheapest. */
  pop(): [state: number, so: number, cost: number] | null {
    if (!this.held) return null
    while (!this.stacks[this.low]?.length) this.low += 1
    const stack = this.stacks[this.low]!
    const so = stack.pop()!
    const state = stack.pop()!
    this.held -= 1
    return [state, so, this.low]
  }
}

interface Found {
  /** The dots passed, from the first stub to the last, as cells. */
  cells: number[]
  from: Port & { at: number }
  to: Port & { at: number }
}

/** The dots of the board, what of each is taken, and the search over them. */
class Pegboard {
  private x0: number
  private y0: number
  private wide: number
  private high: number
  private blocked: Uint8Array
  /** The wire, by its number from 1, whose port the dot is in front of. */
  private reserved: Int32Array
  private taken: Uint8Array
  private cost: Int32Array
  private back: Int32Array
  private seen: Int32Array
  private search = 0
  spent = 0

  constructor(boxes: readonly Rect[], private budget: number) {
    const xs = boxes.flatMap((r) => [r.x, r.x + r.width])
    const ys = boxes.flatMap((r) => [r.y, r.y + r.height])
    this.x0 = Math.floor(Math.min(0, ...xs) / GRID) - MARGIN
    this.y0 = Math.floor(Math.min(0, ...ys) / GRID) - MARGIN
    this.wide = Math.ceil(Math.max(0, ...xs) / GRID) + MARGIN - this.x0 + 1
    this.high = Math.ceil(Math.max(0, ...ys) / GRID) + MARGIN - this.y0 + 1
    const cells = this.wide * this.high
    this.blocked = new Uint8Array(cells)
    this.reserved = new Int32Array(cells)
    this.taken = new Uint8Array(cells)
    this.cost = new Int32Array(cells * 4)
    this.back = new Int32Array(cells * 4)
    this.seen = new Int32Array(cells * 4)
    for (const r of boxes) {
      for (let y = Math.ceil(r.y / GRID); y <= Math.floor((r.y + r.height) / GRID); y++) {
        for (let x = Math.ceil(r.x / GRID); x <= Math.floor((r.x + r.width) / GRID); x++) this.blocked[this.cell(x, y)] = 1
      }
    }
  }

  get left(): number {
    return Math.max(0, this.budget - this.spent)
  }

  private cell(x: number, y: number): number {
    return (y - this.y0) * this.wide + (x - this.x0)
  }

  pointOf(cell: number): Point {
    return { x: ((cell % this.wide) + this.x0) * GRID, y: (Math.floor(cell / this.wide) + this.y0) * GRID }
  }

  /** The dot in front of a port. */
  stub(port: Point, side: Side): number {
    const way = wayOf(side)
    return this.cell(port.x / GRID + STEP_X[way]!, port.y / GRID + STEP_Y[way]!)
  }

  reserve(cell: number, wire: number): void {
    this.reserved[cell] = wire
  }

  /** Whether a wire may begin or end at this dot. */
  free(cell: number, wire: number): boolean {
    return !this.blocked[cell] && !this.taken[cell] && (this.reserved[cell] === 0 || this.reserved[cell] === wire)
  }

  clear(): void {
    this.taken.fill(0)
  }

  /**
   * A way for a wire from one port to another, as the cells passed, the cheapest at a haste of 1; null with none within
   * the steps left.
   */
  find(wire: number, from: Point, out: Side, to: Point, into: Side, haste: number): number[] | null {
    const start = this.stub(from, out)
    const goal = this.stub(to, into)
    if (!this.free(start, wire) || !this.free(goal, wire) || !this.left) return null
    const { wide, high, blocked, reserved, taken, cost, back, seen } = this
    const gx = goal % wide
    const gy = Math.floor(goal / wide)
    const first = wayOf(out)
    const last = (wayOf(into) + 2) % 4
    const search = ++this.search
    const waiting = new Waiting()
    /** No way on from a dot, going `way`, costs less than this; times the haste, in a whole number. */
    const leftFrom = (x: number, y: number, way: number): number => {
      const dx = gx - x
      const dy = gy - y
      const ahead = (dx !== 0 && Math.sign(dx) === STEP_X[way]) || (dy !== 0 && Math.sign(dy) === STEP_Y[way])
      const corner = (dx !== 0 && dy !== 0) || ((dx !== 0 || dy !== 0) && !ahead)
      return haste * (Math.abs(dx) + Math.abs(dy) + (corner ? CORNER : 0))
    }
    const root = start * 4 + first
    seen[root] = search
    cost[root] = 0
    back[root] = -1
    waiting.push(leftFrom(start % wide, Math.floor(start / wide), first), root, 0)
    let done = -1
    let total = Infinity
    let steps = 0
    const most = Math.min(this.left, ONE_SEARCH)
    for (let next = waiting.pop(); next !== null && steps < most; next = waiting.pop()) {
      const [state, so, least] = next
      if (least >= total) break
      if (cost[state]! < so) continue
      steps += 1
      const here = state >> 2
      const way = state & 3
      const crossing = taken[here] !== 0
      // Into the last port: from the stub, turning there only where nothing else passes it.
      if (here === goal && way !== (last + 2) % 4) {
        const price = so + (way === last ? 0 : CORNER)
        if (price < total) {
          total = price
          done = state
        }
      }
      const x = here % wide
      const y = Math.floor(here / wide)
      for (let turn = 0; turn < 4; turn++) {
        // Never back, and straight on over another wire.
        if (turn === (way + 2) % 4 || (crossing && turn !== way)) continue
        const nx = x + STEP_X[turn]!
        const ny = y + STEP_Y[turn]!
        if (nx < 0 || ny < 0 || nx >= wide || ny >= high) continue
        const there = ny * wide + nx
        if (blocked[there]) continue
        if (reserved[there] !== 0 && reserved[there] !== wire) continue
        const held = taken[there]!
        // A stretch another has, and the corner of another, which takes both.
        if (held & (turn % 2 === 0 ? LEVEL : UPRIGHT)) continue
        const price = so + 1 + (turn === way ? 0 : CORNER) + (held ? CROSSING : 0)
        const reached = there * 4 + turn
        if (seen[reached] === search && cost[reached]! <= price) continue
        seen[reached] = search
        cost[reached] = price
        back[reached] = state
        waiting.push(price + leftFrom(nx, ny, turn), reached, price)
      }
    }
    this.spent += steps
    if (done < 0) return null
    const cells: number[] = []
    for (let state = done; state >= 0; state = back[state]!) cells.push(state >> 2)
    return cells.reverse()
  }

  /** What each dot of a wire's way is taken for, by the two stretches it has there: [cell, bits]. */
  private uses({ cells, from, to }: Found): Array<[number, number]> {
    const port = ({ side }: Port): number => (flat(side) ? LEVEL : UPRIGHT)
    /** Of the stretch between two dots side by side. */
    const stretch = (a: number, b: number): number => (Math.abs(a - b) === 1 ? LEVEL : UPRIGHT)
    return cells.map((cell, n) => [cell, (n === 0 ? port(from) : stretch(cells[n - 1]!, cell)) | (n === cells.length - 1 ? port(to) : stretch(cell, cells[n + 1]!))])
  }

  mark(found: Found): void {
    for (const [cell, bits] of this.uses(found)) this.taken[cell] = this.taken[cell]! | bits
  }

  unmark(found: Found): void {
    for (const [cell, bits] of this.uses(found)) this.taken[cell] = this.taken[cell]! & ~bits
  }

  /** The wires that go straight through a dot another goes straight through. */
  crossings(found: ReadonlyArray<[string, Found]>): Crossing[] {
    const through = new Map<number, { level?: string; upright?: string }>()
    for (const [key, one] of found) {
      for (const [cell, bits] of this.uses(one)) {
        if (bits === (LEVEL | UPRIGHT)) continue
        const held = through.get(cell) ?? {}
        held[bits === LEVEL ? 'level' : 'upright'] = key
        through.set(cell, held)
      }
    }
    return [...through].flatMap(([cell, { level, upright }]) => (level !== undefined && upright !== undefined ? [{ at: this.pointOf(cell), level, upright }] : []))
  }
}

/** The ends and corners of a way. */
function corners(points: Point[]): Point[] {
  return points.filter((p, i) => {
    const a = points[i - 1]
    const b = points[i + 1]
    return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y))
  })
}

/** The sides of two boxes that face each other, which a straight line goes between. */
function facing(a: Rect, b: Rect): [Side, Side] {
  const [from, to] = [centre(a), centre(b)]
  if (Math.abs(to.x - from.x) >= (a.width + b.width) / 2) return to.x >= from.x ? ['right', 'left'] : ['left', 'right']
  return to.y >= from.y ? ['bottom', 'top'] : ['top', 'bottom']
}

/** The pairs of sides tried for a wire with no way on its own, the fewest changed first. */
function otherSides(wire: Wire): Array<[Side, Side]> {
  const pairs = SIDES.flatMap((a) => SIDES.map((b): [Side, Side] => [a, b]))
  const changed = ([a, b]: [Side, Side]): number => (a === wire.from.side ? 0 : 1) + (b === wire.to.side ? 0 : 1)
  return pairs.filter((pair) => changed(pair) > 0).sort((a, b) => changed(a) - changed(b))
}

/**
 * Routes them all. `boxes` is all that no wire may enter, each with its sides on the dots. The wires that go least far
 * go first; where some then have no way they are tried again ahead of the rest, then from other sides, and with steps
 * to spare each that crosses another is lifted and laid again with all the others there.
 */
export function routeAll(wires: readonly Wire[], boxes: readonly Rect[], budget = BUDGET): Routed {
  const board = new Pegboard(boxes, budget)
  const ports = givePorts(wires)
  const numbers = new Map(wires.map((wire, n) => [wire, n + 1]))
  for (const wire of wires) {
    for (const end of [wire.from, wire.to]) {
      const { side, at } = ports.get(end)!
      if (at !== null) board.reserve(board.stub(portOf(end, side, at), side), numbers.get(wire)!)
    }
  }

  const search = (wire: Wire, from: Port & { at: number }, to: Port & { at: number }, haste = HASTE): Found | null => {
    const cells = board.find(numbers.get(wire)!, portOf(wire.from, from.side, from.at), from.side, portOf(wire.to, to.side, to.at), to.side, haste)
    return cells && { cells, from, to }
  }
  const asAsked = (wire: Wire): Found | null => {
    const from = ports.get(wire.from)!
    const to = ports.get(wire.to)!
    return from.at === null || to.at === null ? null : search(wire, { side: from.side, at: from.at }, { side: to.side, at: to.at })
  }

  const span = (wire: Wire): number => {
    const a = centre(wire.from.box)
    const b = centre(wire.to.box)
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
  }
  let order = [...wires].sort((a, b) => span(a) - span(b) || (a.key < b.key ? -1 : 1))
  const pass = (): { found: Map<Wire, Found>; failed: Wire[] } => {
    board.clear()
    const found = new Map<Wire, Found>()
    const failed: Wire[] = []
    for (const wire of order) {
      const one = asAsked(wire)
      if (one) {
        found.set(wire, one)
        board.mark(one)
      } else failed.push(wire)
    }
    return { found, failed }
  }
  let kept = pass()
  // Once more with those that failed ahead, where that may help and costs little enough to be tried.
  if (kept.failed.length && board.spent < budget / 4) {
    order = [...kept.failed, ...order.filter((wire) => !kept.failed.includes(wire))]
    const again = pass()
    if (again.failed.length < kept.failed.length) kept = again
  }
  const { found, failed } = kept
  board.clear()
  for (const one of found.values()) board.mark(one)

  // From other sides: a port of the side that no other has, nearest the other box.
  const used = new Set<string>()
  for (const wire of wires) {
    for (const end of [wire.from, wire.to]) {
      const { side, at } = ports.get(end)!
      if (at !== null) used.add(`${sideKey(end, side)} ${at}`)
    }
  }
  const portNear = (wire: Wire, end: WireEnd, other: WireEnd, side: Side): (Port & { at: number }) | null => {
    const own = ports.get(end)!
    if (side === own.side) return own.at === null ? null : { side, at: own.at }
    const [low, high] = along(end, side)
    const want = flat(side) ? centre(other.box).y : centre(other.box).x
    const free: number[] = []
    for (let at = low; at <= high; at += GRID) {
      if (!used.has(`${sideKey(end, side)} ${at}`) && board.free(board.stub(portOf(end, side, at), side), numbers.get(wire)!)) free.push(at)
    }
    const at = free.sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)[0]
    return at === undefined ? null : { side, at }
  }
  for (const wire of failed) {
    for (const [a, b] of otherSides(wire)) {
      if (!board.left) break
      const from = portNear(wire, wire.from, wire.to, a)
      const to = from && portNear(wire, wire.to, wire.from, b)
      if (!from || !to) continue
      const one = search(wire, from, to)
      if (!one) continue
      found.set(wire, one)
      board.mark(one)
      for (const [end, port] of [[wire.from, from], [wire.to, to]] as const) {
        used.add(`${sideKey(end, port.side)} ${port.at}`)
        board.reserve(board.stub(portOf(end, port.side, port.at), port.side), numbers.get(wire)!)
      }
      break
    }
  }

  // Each that crosses another is laid again now that all are there, which takes out crossings the first order made.
  const crossed = new Set(board.crossings([...found].map(([wire, one]) => [wire.key, one])).flatMap((one) => [one.level, one.upright]))
  for (const wire of order) {
    const before = found.get(wire)
    if (!before || !crossed.has(wire.key) || board.spent > budget * 0.6) continue
    board.unmark(before)
    const after = search(wire, before.from, before.to, 1) ?? before
    found.set(wire, after)
    board.mark(after)
  }

  const runs: Record<string, Run> = {}
  for (const wire of wires) {
    const one = found.get(wire)
    if (one) {
      const points = [portOf(wire.from, one.from.side, one.from.at), ...one.cells.map((cell) => board.pointOf(cell)), portOf(wire.to, one.to.side, one.to.at)]
      runs[wire.key] = { points: corners(points), from: one.from.side, to: one.to.side, straight: false }
      continue
    }
    const [a, b] = facing(wire.from.box, wire.to.box)
    const place = (end: WireEnd, side: Side): Point => {
      const own = ports.get(end)!
      const [low, high] = along(end, side)
      const want = side === end.side ? end.want : flat(side) ? centre(end.box).y : centre(end.box).x
      return portOf(end, side, side === own.side && own.at !== null ? own.at : Math.min(high, Math.max(low, want)))
    }
    runs[wire.key] = { points: [place(wire.from, a), place(wire.to, b)], from: a, to: b, straight: true }
  }
  return { runs, crossings: board.crossings([...found].map(([wire, one]) => [wire.key, one])), spent: board.spent }
}
