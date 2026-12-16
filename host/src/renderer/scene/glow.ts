// What the pointer is over, lit faintly: a fifth of the accent laid over its surface, as a mesh over each of its meshes.
// Blended over, not added: added to a light surface, the accent would show as nothing. It touches no material, so it is put on and taken off alone, and neither the highlight
// nor the look of what is drawn (`fade.ts`) is made again for it. And how often a scene looks for what is under the
// pointer, so that a large scene does not stutter for it.

import { BufferAttribute, BufferGeometry, Color, type Material, Mesh, MeshBasicMaterial, type Plane } from 'three'
import { OVERLAY, type Part, triangleCount } from './picking'

/** How much of the accent is laid over what is pointed at. */
export const GLOW = 0.2
/** A look for what is under the pointer that took longer than this, in ms, waits for the pointer to rest. */
const SLOW_MS = 12
/** How long the pointer rests before a slow scene looks. */
const REST_MS = 120

const first = (material: Material | Material[]): Material | undefined => ([] as Material[]).concat(material)[0]

/** The triangles `spans` of a mesh, sharing its points. */
function trianglesOf(mesh: Mesh, spans: Array<[number, number]>): BufferGeometry {
  const geometry = new BufferGeometry()
  for (const name of ['position', 'normal']) {
    const attribute = mesh.geometry.getAttribute(name)
    if (attribute) geometry.setAttribute(name, attribute)
  }
  const { index } = mesh.geometry
  const corners: number[] = []
  const count = triangleCount(mesh)
  for (const [from, to] of spans) for (let i = from * 3; i < Math.min(to, count) * 3; i++) corners.push(index ? index.getX(i) : i)
  geometry.setIndex(new BufferAttribute(new Uint32Array(corners), 1))
  return geometry
}

interface Lit {
  part: Part
  over: Mesh<BufferGeometry, MeshBasicMaterial>
  /** What its material is of: the accent and what it copies of the material under it. */
  key: string
}

const planeIds = new WeakMap<Plane, number>()
let planesMade = 0
const planeId = (plane: Plane): number => planeIds.get(plane) ?? (planeIds.set(plane, ++planesMade), planesMade)

/** What a glow copies of the material it lies on: its side, its cut, its depth offset and whether it is a wireframe. */
function keyOf(mesh: Mesh, accent: string): string {
  const under = first(mesh.material) as (Material & { wireframe?: boolean }) | undefined
  const offset = under?.polygonOffset ? under.polygonOffsetFactor : 0
  const planes = (under?.clippingPlanes ?? []).map(planeId).join(',')
  return [accent, under?.side ?? 0, under?.wireframe === true, offset, planes].join('|')
}

const sameSpans = (a: Part['spans'], b: Part['spans']): boolean => a === b || (a !== 'all' && b !== 'all' && JSON.stringify(a) === JSON.stringify(b))

export class Glow {
  private lit = new Map<Mesh, Lit>()
  /** One material for all that copy the same of what they lie on. */
  private materials = new Map<string, MeshBasicMaterial>()

  /**
   * Lights these parts, and no others. A part lit already whose material under it is as it was keeps its glow, so a
   * drawing that changes nothing of it makes nothing new.
   */
  set(parts: readonly Part[], accent: string): void {
    const next = new Map<Mesh, Lit>()
    for (const part of parts) {
      const key = keyOf(part.mesh, accent)
      const was = this.lit.get(part.mesh)
      if (was && was.key === key && sameSpans(was.part.spans, part.spans)) {
        this.lit.delete(part.mesh)
        next.set(part.mesh, was)
        continue
      }
      const over = new Mesh(part.spans === 'all' ? part.mesh.geometry : trianglesOf(part.mesh, part.spans), this.materialOf(key, part.mesh, accent))
      over.userData[OVERLAY] = true
      over.raycast = () => {}
      part.mesh.add(over)
      next.set(part.mesh, { part, over, key })
    }
    // What was lit and is no longer, or is lit anew.
    for (const one of this.lit.values()) this.takeOff(one)
    this.lit = next
    const used = new Set([...next.values()].map(({ key }) => key))
    for (const [key, material] of this.materials) {
      if (used.has(key)) continue
      material.dispose()
      this.materials.delete(key)
    }
  }

  clear(): void {
    this.set([], '')
  }

  private materialOf(key: string, mesh: Mesh, accent: string): MeshBasicMaterial {
    const made = this.materials.get(key)
    if (made) return made
    const under = first(mesh.material) as (Material & { wireframe?: boolean }) | undefined
    // A step in front of the surface it lies on, whatever depth offset that has (`content.ts`, `fade.ts`).
    const offset = (under?.polygonOffset ? under.polygonOffsetFactor : 0) - 1
    const material = new MeshBasicMaterial({
      color: new Color(accent),
      transparent: true,
      opacity: GLOW,
      depthWrite: false,
      side: under?.side,
      wireframe: under?.wireframe ?? false,
      polygonOffset: true,
      polygonOffsetFactor: offset,
      polygonOffsetUnits: offset
    })
    material.clippingPlanes = under?.clippingPlanes ?? null
    this.materials.set(key, material)
    return material
  }

  private takeOff({ part, over }: Lit): void {
    over.removeFromParent()
    if (part.spans !== 'all') over.geometry.dispose()
  }
}

export interface PaceClock {
  now(): number
  frame(fn: () => void): void
  after(ms: number, fn: () => void): number
  cancel(id: number): void
}

const windowClock: PaceClock = {
  now: () => performance.now(),
  frame: (fn) => void requestAnimationFrame(() => fn()),
  after: (ms, fn) => window.setTimeout(fn, ms),
  cancel: (id) => window.clearTimeout(id)
}

/**
 * Looks for what is under the pointer at most once a frame, at the last place it was asked. Where the last look took
 * over 12 ms, the next waits until the pointer has rested 120 ms.
 */
export class Pacer {
  private at: [number, number] | null = null
  private framed = false
  private timer = 0
  private slow = false
  private stopped = false

  constructor(
    private readonly look: (x: number, y: number) => void,
    private readonly clock: PaceClock = windowClock
  ) {}

  ask(x: number, y: number): void {
    this.at = [x, y]
    this.stopped = false
    if (this.slow) {
      if (this.timer) this.clock.cancel(this.timer)
      this.timer = this.clock.after(REST_MS, () => this.run())
    } else if (!this.framed) {
      this.framed = true
      this.clock.frame(() => {
        this.framed = false
        this.run()
      })
    }
  }

  /** What was asked and not yet looked at is not looked at. */
  stop(): void {
    this.stopped = true
    this.at = null
    if (this.timer) this.clock.cancel(this.timer)
    this.timer = 0
  }

  private run(): void {
    this.timer = 0
    const at = this.at
    if (this.stopped || !at) return
    this.at = null
    const begun = this.clock.now()
    this.look(...at)
    this.slow = this.clock.now() - begun > SLOW_MS
  }
}
