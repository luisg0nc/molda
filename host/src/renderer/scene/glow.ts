// What the pointer is over, lit faintly: a fifth of the accent laid over its surface, as a mesh over each of its meshes.
// Blended over, not added: added to a light surface, the accent would show as nothing. It touches no material, so it is put on and taken off alone, and neither the highlight
// nor the look of what is drawn (`fade.ts`) is made again for it. And how often a scene looks for what is under the
// pointer, so that a large scene does not stutter for it.

import { BufferAttribute, BufferGeometry, Color, type Material, Mesh, MeshBasicMaterial } from 'three'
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
}

export class Glow {
  private lit: Lit[] = []
  private accent = ''

  /** Lights these parts, and no others. The same parts again make nothing new. */
  set(parts: readonly Part[], accent: string): void {
    const same =
      accent === this.accent &&
      parts.length === this.lit.length &&
      parts.every((part, i) => this.lit[i]!.part.mesh === part.mesh && JSON.stringify(this.lit[i]!.part.spans) === JSON.stringify(part.spans))
    if (same) return
    this.clear()
    this.accent = accent
    for (const part of parts) {
      const { mesh, spans } = part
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
      const over = new Mesh(spans === 'all' ? mesh.geometry : trianglesOf(mesh, spans), material)
      over.userData[OVERLAY] = true
      over.raycast = () => {}
      mesh.add(over)
      this.lit.push({ part, over })
    }
  }

  clear(): void {
    for (const { part, over } of this.lit.splice(0)) {
      over.removeFromParent()
      over.material.dispose()
      if (part.spans !== 'all') over.geometry.dispose()
    }
    this.accent = ''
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
