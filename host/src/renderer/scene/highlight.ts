// What is selected, drawn in the accent colour: a whole mesh in a copy of its material, and some of its triangles in a
// mesh of their own laid over them. Both are taken off again by `clear`, which leaves the content as it was read.

import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial, type Material } from 'three'
import { OVERLAY, type Part, triangleCount } from './picking'

type Tinted = Material & Partial<Pick<MeshStandardMaterial, 'color' | 'emissive' | 'map' | 'vertexColors' | 'metalness'>>

function accented(material: Material, accent: Color): Material {
  const copy = material.clone() as Tinted
  copy.color?.copy(accent)
  copy.emissive?.copy(accent).multiplyScalar(0.35)
  if (copy.map) copy.map = null
  copy.vertexColors = false
  if (copy.metalness !== undefined) copy.metalness = 0
  return copy
}

/** A mesh of these triangles of another, over it. It shares the other's points. */
function overlayOf(mesh: Mesh, spans: Array<[number, number]>, accent: Color): Mesh {
  const geometry = new BufferGeometry()
  for (const name of ['position', 'normal']) {
    const attribute = mesh.geometry.getAttribute(name)
    if (attribute) geometry.setAttribute(name, attribute)
  }
  const { index } = mesh.geometry
  const corners: number[] = []
  const count = triangleCount(mesh)
  for (const [from, to] of spans) {
    for (let i = from * 3; i < Math.min(to, count) * 3; i++) corners.push(index ? index.getX(i) : i)
  }
  geometry.setIndex(new BufferAttribute(new Uint32Array(corners), 1))
  // A follower's surfaces have a depth offset of their own (`content.ts`): this one goes a step past it.
  const under = ([] as Material[]).concat(mesh.material)[0]
  const offset = (under?.polygonOffset ? under.polygonOffsetFactor : 0) - 1
  const material = new MeshStandardMaterial({
    color: accent,
    emissive: accent.clone().multiplyScalar(0.35),
    side: DoubleSide,
    flatShading: !geometry.getAttribute('normal'),
    // Drawn in front of the triangles it lies on.
    polygonOffset: true,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: offset
  })
  const overlay = new Mesh(geometry, material)
  overlay.userData[OVERLAY] = true
  return overlay
}

export class Highlight {
  private undo: Array<() => void> = []
  /** What is drawn in the accent colour, as the parts it was asked for with. */
  private drawn: Part[] = []

  add(part: Part, accent: string): void {
    const { mesh, spans } = part
    const colour = new Color(accent)
    if (spans === 'all') {
      if (this.drawn.some((one) => one.mesh === mesh && one.spans === 'all')) return
      const before = mesh.material
      const after = Array.isArray(before) ? before.map((one) => accented(one, colour)) : accented(before, colour)
      mesh.material = after
      this.undo.push(() => {
        mesh.material = before
        for (const one of Array.isArray(after) ? after : [after]) one.dispose()
      })
    } else {
      const overlay = overlayOf(mesh, spans, colour)
      mesh.add(overlay)
      this.undo.push(() => {
        overlay.removeFromParent()
        overlay.geometry.dispose()
        ;(overlay.material as Material).dispose()
      })
    }
    this.drawn.push(part)
  }

  parts(): readonly Part[] {
    return this.drawn
  }

  clear(): void {
    for (const undo of this.undo.splice(0).reverse()) undo()
    this.drawn = []
  }
}
