// What a scene draws of the person's Section: a cut across the axis of the project, a plane for each part moved as the
// part is drawn, and the faces where it goes through each part, filled in the part's colour with a hatch of an ink that
// stands out on it (dark on a light part, light on a dark one, in either theme: `ink.ts`), or their outline alone where the part's mesh is not closed. The faces are worked out on the CPU from the meshes
// (`cutFaces.ts`), all the meshes of a part together. They are drawn over the content and are no part of it: never in a
// box, a part or the floor. With no cut there is nothing of this at all.

import type { Ref } from '@molda/sdk'
import {
  Box3, type BufferGeometry, Color, DoubleSide, Group, LineBasicMaterial, LineSegments, Matrix4, type Mesh, Mesh as MeshObject, type Object3D, Plane,
  type Ray, ShaderMaterial, Vector3
} from 'three'
import type { RefMap } from '../../shared/refMap'
import { cutOfAll, fillOf, outlineOf, planeFrame } from './cutFaces'
import { INKS, type Inks, isLightColour } from './ink'
import { readMesh } from './meshRead'
import { COLOUR, contentMeshes, NODE, OVERLAY, triangleCount } from './picking'

export type Axis = 'x' | 'y' | 'z'
export const AXIS_INDEX: Readonly<Record<Axis, 0 | 1 | 2>> = { x: 0, y: 1, z: 2 }

/** A cut across the project's axis, at a place along it in mm. `whole`: the item ids or part refs left whole. */
export interface SectionCut {
  axis: Axis
  at: number
  /** Not flipped, what lies past `at` along the axis is cut away; flipped, what lies short of it. */
  flip: boolean
  whole: readonly Ref[]
}

/** Where an item, or a part, begins and ends along an axis, as the parts stand together. */
export interface SectionBar {
  /** An item's id, a top part's ref, or of an alternate its item's id. */
  ref: Ref
  name: string
  colour: string
  from: number
  to: number
}

/**
 * The most triangles of the parts a cut crosses that are cut again as the cut moves: past it, the cut moves with the drag
 * and the faces are filled once it has stood for `SETTLE_MS`. Measured in the app's hidden window under test (a closed
 * mesh cut through its middle, its fill and outline made and drawn): the cut and the upload of its faces held 12 ms up
 * to 200,000 triangles (11.3 ms), and took 26.5 ms at 750,000.
 */
export const MOST_LIVE_TRIANGLES = 200_000
export const SETTLE_MS = 120
/** The pitch of the hatch, in pixels of the screen, and how much of it is a line. */
const HATCH_PX = 7
const HATCH_LINE = 0.32
/** How much of the ink is in a line of the hatch. */
const HATCH_INK = 0.62
/** For a part with no colour of its own. */
const NO_COLOUR = '#8A949A'

/** The plane of a cut, in the project's frame: three.js keeps what is on its side of the normal. */
export function cutPlane({ axis, at, flip }: Pick<SectionCut, 'axis' | 'at' | 'flip'>): Plane {
  const normal = new Vector3().setComponent(AXIS_INDEX[axis], flip ? 1 : -1)
  return new Plane(normal, flip ? -at : at)
}

/** The same plane, moved by a step. */
export const movedPlane = (plane: Plane, by: Vector3): Plane => plane.clone().translate(by)

/** Whether a point is cut away by a plane, as the GPU does: a point on the plane is kept. */
export const cutAway = (plane: Plane, point: Vector3): boolean => plane.distanceToPoint(point) < -1e-6

/**
 * The meshes of a content that are cut together: those of each top part (the outermost node its ref map names), and those
 * within none, which are the item's. An alternate names none, so it is one.
 */
export interface CutPart {
  item: string
  /** The top part's ref; null for what is within none. */
  ref: Ref | null
  name: string
  /** The node a pick of its face answers for. */
  node: Object3D
  meshes: Mesh[]
}

/** The ref of the outermost node above a mesh that the map names, and that node; null for none. */
function topOf(mesh: Object3D, root: Object3D, map: RefMap): { rest: string; node: Object3D } | null {
  let found: { rest: string; node: Object3D } | null = null
  for (let at: Object3D | null = mesh; at && at !== root; at = at.parent) {
    const name = at.userData[NODE] as string | undefined
    if (name !== undefined && Object.hasOwn(map.nodes, name)) found = { rest: map.nodes[name]!, node: at }
  }
  return found
}

/** The parts of a content as they are cut, in the order of their meshes. */
export function cutPartsOf(item: string, root: Object3D, map: RefMap | null, label?: string): CutPart[] {
  const parts = new Map<string, CutPart>()
  for (const mesh of contentMeshes(root)) {
    const top = map ? topOf(mesh, root, map) : null
    const key = top ? top.rest : ''
    let part = parts.get(key)
    if (!part) parts.set(key, (part = top ? { item, ref: `${item}/${top.rest}`, name: top.rest, node: top.node, meshes: [] } : { item, ref: null, name: label ?? item, node: root, meshes: [] }))
    part.meshes.push(mesh)
  }
  return [...parts.values()]
}

/** Whether a mesh is left whole: its item or a part it is within is named. */
export function isWhole(whole: ReadonlySet<Ref>, item: string, mesh: Object3D, root: Object3D, map: RefMap | null): boolean {
  if (whole.has(item)) return true
  if (!map || whole.size === 0) return false
  for (let at: Object3D | null = mesh; at && at !== root; at = at.parent) {
    const name = at.userData[NODE] as string | undefined
    if (name !== undefined && Object.hasOwn(map.nodes, name) && whole.has(`${item}/${map.nodes[name]}`)) return true
  }
  return false
}

/** The colour of the mesh of a part with the most triangles. */
export function colourOf(meshes: readonly Mesh[]): string {
  let most = -1
  let colour = NO_COLOUR
  for (const mesh of meshes) {
    const own = mesh.userData[COLOUR] as string | undefined
    const count = triangleCount(mesh)
    if (own !== undefined && count > most) [most, colour] = [count, own]
  }
  return colour
}

/** A matrix rounded, as a key: what a drag moves by float noise is the same. */
const keyOfMatrix = (m: Matrix4): string => m.elements.map((n) => Math.round(n * 1e6) / 1e6).join(',')

/** Of each mesh, its box where it stands together (as drawn, its step taken off), worked from its corners. */
const boxes = new WeakMap<Mesh, { key: string; box: Box3 }>()

/** A mesh's box as it stands together, in the project's frame: from every corner, so that a turned one is not loose. */
export function boxTogether(mesh: Mesh, shift: Vector3): Box3 {
  mesh.updateWorldMatrix(true, false)
  const together = new Matrix4().makeTranslation(-shift.x, -shift.y, -shift.z).multiply(mesh.matrixWorld)
  const key = `${mesh.geometry.uuid}|${keyOfMatrix(together)}`
  const held = boxes.get(mesh)
  if (held?.key === key) return held.box
  const { xyz, stride, offset, corners } = readMesh(mesh.geometry)
  const e = together.elements
  const box = new Box3()
  const at = new Vector3()
  for (let i = 0; i < corners; i++) {
    const k = offset + i * stride
    const [x, y, z] = [xyz[k]!, xyz[k + 1]!, xyz[k + 2]!]
    at.set(e[0]! * x + e[4]! * y + e[8]! * z + e[12]!, e[1]! * x + e[5]! * y + e[9]! * z + e[13]!, e[2]! * x + e[6]! * y + e[10]! * z + e[14]!)
    box.expandByPoint(at)
  }
  boxes.set(mesh, { key, box })
  return box
}

/** The material of a cut face: the part's colour with a hatch of the ink at 45 degrees, the same size wherever it is. */
function hatchMaterial(colour: string, ink: string): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { colour: { value: new Color(colour) }, ink: { value: new Color(ink) }, pitch: { value: HATCH_PX } },
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 colour;
uniform vec3 ink;
uniform float pitch;
void main() {
  float along = mod(gl_FragCoord.x + gl_FragCoord.y, pitch);
  float line = 1.0 - step(pitch * ${HATCH_LINE.toFixed(2)}, along);
  gl_FragColor = vec4(mix(colour, ink, line * ${HATCH_INK.toFixed(2)}), 1.0);
  #include <colorspace_fragment>
}`,
    side: DoubleSide
  })
}

/** One part's faces as a cut goes through it, where the part stands. */
interface Face {
  key: string
  part: CutPart
  colour: string
  /** Null where its mesh is not closed: the outline alone. */
  fill: MeshObject | null
  outline: LineSegments | null
}

/** What the faces are drawn with: both themes' inks, each face taking the one that stands out on its part's colour. */
export interface SectionInks {
  inks: Inks
  pixelRatio: number
}

/** One part, or the meshes of one that stand at one step, to be cut. */
export interface ToCut {
  part: CutPart
  meshes: Mesh[]
  /** How far they are drawn from where they stand together, in the project's frame. */
  shift: Vector3
  colour: string
}

/** The faces of a cut, kept by what they were worked from, so that what the cut did not move is not worked again. */
export class SectionFaces {
  readonly group = new Group()
  private faces = new Map<string, Face>()
  private waiting: ReturnType<typeof setTimeout> | null = null
  private inks: Inks = INKS

  constructor(private readonly drawn: () => void) {
    this.group.userData[OVERLAY] = true
  }

  /**
   * Draws the faces of these where a plane, in the project's frame as the parts stand together, goes through them. What
   * is worked again past `MOST_LIVE_TRIANGLES` is left out until the plane has stood for `SETTLE_MS`.
   */
  set(cuts: readonly ToCut[], plane: Plane, { inks, pixelRatio }: SectionInks, live = true): void {
    this.stopWaiting()
    if (inks.onLight !== this.inks.onLight || inks.onDark !== this.inks.onDark) {
      this.inks = inks
      this.clear()
    }
    const axis = plane.normal
    const wanted = new Map<string, { cut: ToCut; together: Matrix4[] }>()
    for (const cut of cuts) {
      // Of a part the plane does not cross, there is no face: not worked out.
      const box = new Box3()
      for (const mesh of cut.meshes) box.union(boxTogether(mesh, cut.shift))
      const lo = plane.distanceToPoint(box.min)
      const hi = plane.distanceToPoint(box.max)
      if (box.isEmpty() || Math.min(lo, hi) > 0 || Math.max(lo, hi) < 0) continue
      const together = cut.meshes.map((mesh) => new Matrix4().makeTranslation(-cut.shift.x, -cut.shift.y, -cut.shift.z).multiply(mesh.matrixWorld))
      const key = [axis.toArray().join(','), plane.constant, cut.colour, keyOfMatrix(new Matrix4().makeTranslation(cut.shift)), ...cut.meshes.map((mesh, i) => `${mesh.geometry.uuid}@${keyOfMatrix(together[i]!)}`)].join('|')
      wanted.set(key, { cut, together })
    }
    for (const [key, face] of this.faces) if (!wanted.has(key)) this.drop(key, face)
    let toWork = 0
    for (const [key, { cut }] of wanted) if (!this.faces.has(key)) toWork += cut.meshes.reduce((sum, mesh) => sum + triangleCount(mesh), 0)
    const work = (): void => {
      for (const [key, { cut, together }] of wanted) if (!this.faces.has(key)) this.make(key, cut, together, plane)
      this.pitch(pixelRatio)
    }
    if (live && toWork <= MOST_LIVE_TRIANGLES) return this.done(work)
    this.pitch(pixelRatio)
    this.waiting = setTimeout(() => {
      this.waiting = null
      this.done(work)
      this.drawn()
    }, SETTLE_MS)
  }

  /** Whether faces are still to be worked out once the cut stands. */
  get pending(): boolean {
    return this.waiting !== null
  }

  /** Who waits for the faces to be worked out: a picture. */
  private waiters: Array<() => void> = []

  /** Once no face waits to be worked out: at once where none does. */
  whenDrawn(): Promise<void> {
    if (this.waiting === null) return Promise.resolve()
    return new Promise((done) => this.waiters.push(done))
  }

  private done(work: () => void): void {
    work()
    for (const one of this.waiters.splice(0)) one()
  }

  /** The hatch is as many pixels of the screen at any pixel ratio. */
  pitch(pixelRatio: number): void {
    for (const { fill } of this.faces.values()) if (fill) (fill.material as ShaderMaterial).uniforms.pitch!.value = HATCH_PX * pixelRatio
  }

  private make(key: string, cut: ToCut, together: Matrix4[], plane: Plane): void {
    const loops = cutOfAll(cut.meshes.map((mesh, i) => ({ geometry: mesh.geometry, matrix: together[i]! })), plane)
    const place = new Matrix4().makeTranslation(cut.shift).multiply(planeFrame(plane))
    const filled = fillOf(loops)
    const lines = outlineOf(loops)
    const face: Face = { key, part: cut.part, colour: cut.colour, fill: null, outline: null }
    const ink = isLightColour(cut.colour) ? this.inks.onLight : this.inks.onDark
    if (filled) {
      const fill = (face.fill = new MeshObject(filled, hatchMaterial(cut.colour, ink)))
      this.lay(fill, place)
    }
    if (lines) {
      const outline = (face.outline = new LineSegments(lines, new LineBasicMaterial({ color: ink })))
      outline.raycast = () => {}
      this.lay(outline, place)
    }
    this.faces.set(key, face)
  }

  private lay(object: Object3D, place: Matrix4): void {
    object.matrixAutoUpdate = false
    object.matrix.copy(place)
    object.userData[OVERLAY] = true
    this.group.add(object)
    object.updateMatrixWorld(true)
  }

  private drop(key: string, { fill, outline }: Face): void {
    for (const one of [fill, outline]) {
      if (!one) continue
      one.removeFromParent()
      one.geometry.dispose()
      ;(one.material as { dispose(): void }).dispose()
    }
    this.faces.delete(key)
  }

  /** The nearest face a ray meets, with its part and where. */
  hit(ray: Ray): { part: CutPart; point: Vector3; distance: number } | null {
    let found: { part: CutPart; point: Vector3; distance: number } | null = null
    const at = new Vector3()
    for (const { fill, part } of this.faces.values()) {
      if (!fill) continue
      const toLocal = fill.matrixWorld.clone().invert()
      const local = ray.clone().applyMatrix4(toLocal)
      // The face lies in its z = 0: where the ray meets that plane, and whether it is inside one of its triangles.
      if (Math.abs(local.direction.z) < 1e-12) continue
      const t = -local.origin.z / local.direction.z
      if (t < 0) continue
      local.at(t, at)
      if (!inFill(fill.geometry, at.x, at.y)) continue
      const point = at.clone().applyMatrix4(fill.matrixWorld)
      const distance = point.distanceTo(ray.origin)
      if (!found || distance < found.distance) found = { part, point, distance }
    }
    return found
  }

  /** The parts that have faces now, each with whether they are filled: for tests. */
  drawnFaces(): Array<{ ref: Ref | null; item: string; filled: boolean }> {
    return [...this.faces.values()].map(({ part, fill }) => ({ ref: part.ref, item: part.item, filled: fill !== null }))
  }

  /** Each face's part's colour and the ink of its hatch and its outline: for tests. */
  faceInks(): Array<{ colour: string; fill: string | null; outline: string | null }> {
    return [...this.faces.values()].map(({ colour, fill, outline }) => ({
      colour,
      fill: fill ? `#${((fill.material as ShaderMaterial).uniforms.ink!.value as Color).getHexString()}` : null,
      outline: outline ? `#${(outline.material as LineBasicMaterial).color.getHexString()}` : null
    }))
  }

  /** The middle of each face as it is drawn, in the project, by its part's ref (its item's id for none): for the specs. */
  faceMiddles(): Record<string, [number, number, number]> {
    const middles: Record<string, [number, number, number]> = {}
    for (const { part, fill, outline } of this.faces.values()) {
      const one = fill ?? outline
      if (!one) continue
      one.geometry.computeBoundingBox()
      const middle = one.geometry.boundingBox!.getCenter(new Vector3()).applyMatrix4(one.matrixWorld)
      middles[part.ref ?? part.item] = [middle.x, middle.y, middle.z]
    }
    return middles
  }

  private stopWaiting(): void {
    if (this.waiting === null) return
    clearTimeout(this.waiting)
    this.waiting = null
  }

  clear(): void {
    this.stopWaiting()
    for (const [key, face] of [...this.faces]) this.drop(key, face)
    for (const one of this.waiters.splice(0)) one()
  }
}

/** Whether a point of a fill's z = 0 is inside one of its triangles. */
function inFill(geometry: BufferGeometry, x: number, y: number): boolean {
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const count = index ? index.count : position.count
  for (let i = 0; i + 2 < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k))
    const [ax, ay, bx, by, cx, cy] = [position.getX(a!), position.getY(a!), position.getX(b!), position.getY(b!), position.getX(c!), position.getY(c!)]
    const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by)
    const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy)
    const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay)
    if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) return true
  }
  return false
}
