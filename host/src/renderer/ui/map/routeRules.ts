// For the tests alone: the router's rules, checked again from what would be drawn, dot by dot, by code that shares
// nothing with the router. A straight line, which is what a wire with no way is, is held to none of them.

import { GRID, type Point, type Rect } from './geometry'
import type { Run } from './router'

function dots(points: readonly Point[]): Point[] {
  const all = [points[0]!]
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!]
    const steps = (Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) / GRID
    for (let s = 1; s <= steps; s++) all.push({ x: a.x + Math.sign(b.x - a.x) * GRID * s, y: a.y + Math.sign(b.y - a.y) * GRID * s })
  }
  return all
}

/** Each rule broken, in words: empty when no routed wire shares a stretch, meets another but straight across, or enters a box. */
export function brokenRules(runs: Record<string, Run>, boxes: readonly Rect[]): string[] {
  const broken: string[] = []
  const stretches = new Map<string, string>()
  const passed = new Map<string, Array<{ key: string; straight: boolean; level: boolean }>>()
  for (const [key, run] of Object.entries(runs)) {
    if (run.straight) continue
    if (run.points.some((p, i) => i > 0 && p.x !== run.points[i - 1]!.x && p.y !== run.points[i - 1]!.y)) broken.push(`${key} runs askew`)
    const walk = dots(run.points)
    for (let i = 1; i < walk.length; i++) {
      const [a, b] = [walk[i - 1]!, walk[i]!]
      const name = [`${a.x},${a.y}`, `${b.x},${b.y}`].sort().join(' ')
      if (stretches.has(name)) broken.push(`${key} shares a stretch with ${stretches.get(name)} at ${name}`)
      stretches.set(name, key)
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      if (boxes.some((r) => middle.x > r.x && middle.x < r.x + r.width && middle.y > r.y && middle.y < r.y + r.height)) broken.push(`${key} runs through a box at ${name}`)
    }
    for (let i = 1; i < walk.length - 1; i++) {
      const [a, p, b] = [walk[i - 1]!, walk[i]!, walk[i + 1]!]
      if (boxes.some((r) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height)) broken.push(`${key} touches a box at ${p.x},${p.y}`)
      const name = `${p.x},${p.y}`
      passed.set(name, [...(passed.get(name) ?? []), { key, straight: a.x === b.x || a.y === b.y, level: a.y === b.y }])
    }
  }
  for (const [at, list] of passed) {
    if (list.length < 2) continue
    const crossing = list.length === 2 && list[0]!.straight && list[1]!.straight && list[0]!.level !== list[1]!.level
    if (!crossing) broken.push(`${list.map((one) => one.key).join(' and ')} meet at ${at}`)
  }
  return broken
}
