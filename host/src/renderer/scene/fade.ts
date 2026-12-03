// Content drawn to be seen through: each mesh asked for in a copy of its material, since a file's meshes may share one.
// The copies come off again by `drop`, which leaves the content as it was read. It goes under the highlight
// (`highlight.ts`): the highlight is taken off before this changes and put on after, over what this left.

import type { Material, Mesh } from 'three'

interface Held {
  original: Material | Material[]
  faded: Material | Material[]
}

const each = (material: Material | Material[]): Material[] => (Array.isArray(material) ? material : [material])

export class Fader {
  private held = new Map<Mesh, Held>()

  /**
   * Draws these meshes at these opacities, as a share of their own, and every other as it was read. A copy is kept for as
   * long as its mesh is faded, so that dragging a slider makes no new one at each step.
   */
  apply(wanted: ReadonlyMap<Mesh, number>): void {
    for (const [mesh, { original, faded }] of this.held) {
      mesh.material = original
      if (wanted.has(mesh)) continue
      for (const one of each(faded)) one.dispose()
      this.held.delete(mesh)
    }
    for (const [mesh, opacity] of wanted) {
      let held = this.held.get(mesh)
      if (!held) {
        const original = mesh.material
        const copy = (one: Material): Material => Object.assign(one.clone(), { transparent: true, depthWrite: false })
        this.held.set(mesh, (held = { original, faded: Array.isArray(original) ? original.map(copy) : copy(original) }))
      }
      const own = each(held.original)
      each(held.faded).forEach((one, i) => (one.opacity = own[i]!.opacity * opacity))
      mesh.material = held.faded
    }
  }

  drop(): void {
    this.apply(new Map())
  }
}
