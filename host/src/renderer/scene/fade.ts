// Content drawn otherwise than it was read: seen through, as a wireframe, in grey, or a depth step back for its lines.
// Each mesh asked for is drawn in a copy of its material, since a file's meshes may share one; a wireframe in an unlit
// one, since a line has no surface for light to fall on, and with no normals in the file every line would be black. The copies come off again
// by `drop`, which leaves the content as it was read. It goes under the highlight (`highlight.ts`): the highlight is
// taken off before this changes and put on after, over what this left.

import { Color, type Line, type Material, type Mesh, MeshBasicMaterial } from 'three'

/** What is drawn in a material of its own: a mesh, or a content's own line. */
export type Drawable = Mesh | Line

/** How a mesh is drawn, over its own material. */
export interface Look {
  /** A share of its own opacity, 0 to 1. */
  opacity: number
  wireframe?: true
  /** Of a wireframe: the ink its own colour is mixed half way to, so that it reads on the ground; alone where it has no one colour. */
  ink?: string
  /** Drawn in this colour in place of its own. */
  grey?: string
  /** One depth step farther than its own, so that lines on it are drawn over it. */
  behind?: true
  /** In a copy of its own even as it was read: it is cut by a plane of its own (`section.ts`), which a shared material cannot be. */
  own?: true
}

/** Whether a look draws a mesh as it was read. */
export const asRead = (look: Look): boolean => look.opacity >= 1 && !look.wireframe && look.grey === undefined && !look.behind && !look.own

interface Held {
  original: Material | Material[]
  looked: Material | Material[]
  /** Its copies are unlit ones, a wireframe's. */
  unlit: boolean
}

type Coloured = Material & { color?: Color; wireframe?: boolean; map?: unknown; vertexColors?: boolean }

const each = (material: Material | Material[]): Material[] => (Array.isArray(material) ? material : [material])

/** Makes a copy of a material what a look says, from its own. */
function dress(copy: Coloured, own: Coloured, look: Look): void {
  const seen = look.opacity < 1 || own.transparent
  const wire = look.wireframe ?? own.wireframe ?? false
  const offset = own.polygonOffset || look.behind === true
  // What the renderer makes a program of: changed only where it differs, so that a drag of a slider builds none.
  if (copy.transparent !== seen || (copy.wireframe ?? false) !== wire || copy.polygonOffset !== offset) copy.needsUpdate = true
  copy.transparent = seen
  copy.opacity = own.opacity * look.opacity
  copy.depthWrite = look.opacity < 1 ? false : own.depthWrite
  if (copy.wireframe !== undefined) copy.wireframe = wire
  const step = look.behind ? 1 : 0
  copy.polygonOffset = offset
  copy.polygonOffsetFactor = (own.polygonOffset ? own.polygonOffsetFactor : 0) + step
  copy.polygonOffsetUnits = (own.polygonOffset ? own.polygonOffsetUnits : 0) + step
  if (copy.color && own.color) copy.color.copy(look.grey === undefined ? own.color : new Color(look.grey))
  // A texture and the colours of the points are the mesh's own colour: a grey one has neither.
  if ('map' in own) {
    const map = look.grey === undefined ? own.map : null
    if ((copy.map ?? null) !== (map ?? null)) copy.needsUpdate = true
    copy.map = map
  }
  if (own.vertexColors !== undefined) {
    const colours = look.grey === undefined && own.vertexColors
    if (copy.vertexColors !== colours) copy.needsUpdate = true
    copy.vertexColors = colours
  }
}

/** An unlit wireframe of a material, as a look says. */
function dressUnlit(copy: MeshBasicMaterial, own: Coloured, look: Look): void {
  const seen = look.opacity < 1 || own.transparent
  if (copy.transparent !== seen) copy.needsUpdate = true
  copy.transparent = seen
  copy.opacity = own.opacity * look.opacity
  copy.depthWrite = look.opacity < 1 ? false : own.depthWrite
  copy.side = own.side
  copy.clippingPlanes = own.clippingPlanes
  const offset = own.polygonOffset || look.behind === true
  const step = look.behind ? 1 : 0
  copy.polygonOffset = offset
  copy.polygonOffsetFactor = (own.polygonOffset ? own.polygonOffsetFactor : 0) + step
  copy.polygonOffsetUnits = (own.polygonOffset ? own.polygonOffsetUnits : 0) + step
  const ink = new Color(look.ink ?? '#808080')
  // A texture and the colours of the points are no one colour: the ink alone.
  if (own.color && !own.map && !own.vertexColors) copy.color.copy(own.color).lerp(ink, 0.5)
  else copy.color.copy(ink)
}

const unlitCopy = (): MeshBasicMaterial => new MeshBasicMaterial({ wireframe: true })

export class Fader {
  private held = new Map<Drawable, Held>()

  /**
   * Draws these meshes as their looks say, and every other as it was read. A copy is kept for as long as its mesh is
   * looked at otherwise, so that dragging a slider makes no new one at each step.
   */
  apply(wanted: ReadonlyMap<Drawable, Look>): void {
    for (const [mesh, { original, looked, unlit }] of this.held) {
      mesh.material = original
      const look = wanted.get(mesh)
      // Kept while it is looked at otherwise in the same kind of copy.
      if (look && !asRead(look) && (look.wireframe === true) === unlit) continue
      for (const one of each(looked)) one.dispose()
      this.held.delete(mesh)
    }
    for (const [mesh, look] of wanted) {
      if (asRead(look)) continue
      let held = this.held.get(mesh)
      if (!held) {
        const original = mesh.material
        const unlit = look.wireframe === true
        const copy = (one: Material): Material => (unlit ? unlitCopy() : one.clone())
        this.held.set(mesh, (held = { original, looked: Array.isArray(original) ? original.map(copy) : copy(original), unlit }))
      }
      const own = each(held.original) as Coloured[]
      each(held.looked).forEach((one, i) => (held.unlit ? dressUnlit(one as MeshBasicMaterial, own[i]!, look) : dress(one as Coloured, own[i]!, look)))
      mesh.material = held.looked
    }
  }

  drop(): void {
    this.apply(new Map())
  }
}
