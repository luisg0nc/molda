// The items of a scene and their content: each item has a group at its place, into which its `.glb` is read. Z is up
// and a unit is a millimetre, in an item's frame as in the scene. A file in another space is scaled and turned at the
// content's root (`shared/space.ts`), so all that is picked, framed or laid over an item is in its frame. An item that
// cannot be drawn says why, and costs no other. One that is placed with another is drawn over that one's content, or
// in its place when its own covers it.

import { type Frame, frameMatrix, type Legend, type Vec3 } from '@molda/sdk'
import type * as THREE from 'three'
import { Group } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { AlternateName } from '../../shared/alternates'
import { hiddenWhole } from '../../shared/controls'
import type { RefMap } from '../../shared/refMap'
import { type Space, spaceMatrix } from '../../shared/space'
import { said } from '../../shared/within'
import { COLOUR, NODE, TRIANGLES_BEFORE } from './picking'

/** What is drawn of an item: its `.glb`, on `molda-project://`, with its ref map. A new version has a new address. */
export interface Content {
  glb: string
  refs: RefMap
  version: string
  /** The space the file is in; none said is the item's own. */
  space?: Space
  /** Of an item placed with another: it stands in for that one's content (`SceneContent.covers`). */
  covers?: true
  /** What its colours mean. */
  legend?: Legend
  /** Of a kind that builds, the number of the build it is of. */
  build?: number
  /**
   * It is an alternate of the build (the SDK's `Alternate`), and not the main content: its ref map names nothing, and
   * nothing in it is picked, highlighted or pinned.
   */
  alternate?: AlternateName
}

export interface SceneItem {
  id: string
  toolkit: string
  kind: string
  frame: Frame
  /** The item it is placed with; none for one that stands by itself. */
  placedWith?: string
  /** Null with a `problem` for an item that draws nothing; null without one while what it draws is being asked. */
  content: Content | null
  /** Why it draws nothing, in words that follow "Nothing to draw". */
  problem?: string
  /** It draws nothing because it has nothing built, which is no fault. */
  empty?: true
  /** What is drawn of it is of an older build, in words that follow its id. */
  stale?: string
  /**
   * Drawn faint, as what "Only" took away: it has no layers, pins, legend, parts or place in the status, is never picked
   * or framed, covers nothing and is not covered.
   */
  ghost?: true
}

/**
 * Puts an item's group where its frame says, by the SDK's matrix, which main and the engines use too, and as far from
 * there as `move` says, in the project's frame.
 */
export function placeGroup(group: THREE.Group, frame: Frame, move: Vec3 | null = null): void {
  group.matrixAutoUpdate = false
  group.matrix.fromArray(frameMatrix(frame))
  if (move) {
    const at = group.matrix.elements
    at[12]! += move[0]
    at[13]! += move[1]
    at[14]! += move[2]
  }
  group.matrixWorldNeedsUpdate = true
}

/** Puts what was read of a content into its item's frame. */
function placeContent(root: THREE.Object3D, space: Space | undefined): void {
  root.matrixAutoUpdate = false
  root.matrix.fromArray(spaceMatrix(space))
  root.matrixWorldNeedsUpdate = true
}

interface GltfJson {
  nodes?: Array<{ name?: string }>
  meshes?: Array<{ primitives: Array<{ mode?: number; indices?: number; attributes: { POSITION: number } }> }>
  accessors?: Array<{ count: number }>
}

/** How many triangles a primitive draws: lines and points draw none. */
function trianglesOf(json: GltfJson, { mode = 4, indices, attributes }: NonNullable<GltfJson['meshes']>[number]['primitives'][number]): number {
  const count = json.accessors?.[indices ?? attributes.POSITION]?.count ?? 0
  if (mode === 4) return Math.floor(count / 3)
  return mode === 5 || mode === 6 ? Math.max(count - 2, 0) : 0
}

/** Reads a binary glTF, and tags what comes of it with what the ref map names it by. */
export async function parseGlb(bytes: ArrayBuffer): Promise<THREE.Object3D> {
  const gltf = await new GLTFLoader().parseAsync(bytes, '')
  const json = gltf.parser.json as GltfJson
  gltf.scene.traverse((object) => {
    // Now, before anything draws another material over it.
    const { material } = object as Drawable
    const colour = ((Array.isArray(material) ? material[0] : material) as Partial<THREE.MeshStandardMaterial> | undefined)?.color
    if (colour) object.userData[COLOUR] = `#${colour.getHexString()}`
    const from = gltf.parser.associations.get(object)
    if (from?.nodes !== undefined) object.userData[NODE] = json.nodes?.[from.nodes]?.name ?? ''
    if (from?.meshes === undefined || !from.primitives) return
    const before = json.meshes![from.meshes].primitives.slice(0, from.primitives)
    object.userData[TRIANGLES_BEFORE] = before.reduce((sum, primitive) => sum + trianglesOf(json, primitive), 0)
  })
  return gltf.scene
}

export type LoadContent = (url: string) => Promise<THREE.Object3D>

export const loadGlb: LoadContent = async (url) => {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error('the file is not there')
  return parseGlb(await answer.arrayBuffer())
}

/**
 * Draws a content's surfaces a step towards the camera, or as they are: where a follower's surface lies on that of the
 * item it is placed with, the follower's is then the one seen.
 */
function offsetContent(root: THREE.Object3D, on: boolean): void {
  root.traverse((object) => {
    const { material } = object as Drawable
    for (const one of Array.isArray(material) ? material : material ? [material] : []) {
      one.polygonOffset = on
      one.polygonOffsetFactor = one.polygonOffsetUnits = on ? -1 : 0
    }
  })
}

interface Drawable {
  geometry?: THREE.BufferGeometry
  material?: THREE.Material | THREE.Material[]
}

/** Frees what a loaded content holds: its geometries, materials and textures. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((object) => {
    const { geometry, material } = object as Drawable
    geometry?.dispose()
    for (const one of Array.isArray(material) ? material : material ? [material] : []) {
      for (const value of Object.values(one)) if ((value as THREE.Texture | null)?.isTexture) (value as THREE.Texture).dispose()
      one.dispose()
    }
  })
}

/** One item as the scene has it. */
export interface Drawn {
  item: SceneItem
  /** In the scene's, at the item's frame: its content, and whatever else is drawn in its frame. */
  group: THREE.Group
  /** What was read of its content; null while it draws nothing. */
  root: THREE.Object3D | null
  /** The ref map of what is drawn. */
  refs: RefMap | null
  /** The legend of what is drawn. */
  legend?: Legend
  /** The alternate that is drawn; none while it is the main content. */
  alternate?: AlternateName
  /** The build of what is drawn, which may be older than the item's content while that is being read. */
  build?: number
  /** Of what is drawn: it covers the content of the item it is placed with. */
  covers?: boolean
  /** What was read of it is not drawn, since a follower's content stands in for it (`cover`). */
  covered?: boolean
  /** What was read of it is drawn with the depth offset. */
  offset?: boolean
  /** It is drawn as a ghost (`SceneItem.ghost`). */
  ghost?: boolean
  problem: string | null
  /** The address its content is, or is to be, read from. */
  url: string | null
  loading: boolean
}

export interface SceneStatus {
  /** The ids of the items that draw. */
  drawn: string[]
  /** Those that draw nothing, with why; `empty` for one that has nothing built. */
  problems: Array<{ id: string; problem: string; empty?: true }>
  /** One of them is still being asked for or read. */
  loading: boolean
  /** Those drawn from an older build, with what is said of each; left out when there are none. */
  stale?: Array<{ id: string; words: string }>
}

export interface ItemHooks {
  /** An item draws, where it did not. */
  shown(drawn: Drawn): void
  /** An item that drew draws no more. */
  hidden(id: string): void
  /** Called before any content is taken out of the scene, so that nothing laid over it is left on it. */
  replacing?(): void
  changed(): void
}

export class SceneItems {
  /** In the order of the last list. */
  private entries = new Map<string, Drawn>()
  private waiting: Array<() => void> = []

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly load: LoadContent,
    private readonly hooks: ItemHooks
  ) {}

  /**
   * How far each item's group is drawn from its frame, by item id: the Assembly's Explode. What reads an item's place
   * reads its frame, which stays where the item stands.
   */
  setMoves(byItem: Readonly<Record<string, Vec3>>): void {
    this.moves = byItem
    for (const drawn of this.entries.values()) placeGroup(drawn.group, drawn.item.frame, this.moveOf(drawn.item.id))
  }

  /** How far an item is drawn from its frame; null for not at all. */
  moveOf(id: string): Vec3 | null {
    return Object.hasOwn(this.moves, id) ? this.moves[id]! : null
  }

  private moves: Readonly<Record<string, Vec3>> = {}

  set(items: SceneItem[]): void {
    const wanted = new Map(items.map((item) => [item.id, item]))
    for (const [id, drawn] of this.entries) {
      const next = wanted.get(id)
      if (!next || next.kind !== drawn.item.kind || next.toolkit !== drawn.item.toolkit) this.drop(id, drawn)
    }
    const before = this.entries
    this.entries = new Map()
    for (const item of items) {
      let drawn = before.get(item.id)
      if (!drawn) {
        drawn = { item, group: new Group(), root: null, refs: null, problem: null, url: null, loading: false }
        this.parent.add(drawn.group)
      }
      this.entries.set(item.id, drawn)
      drawn.item = item
      placeGroup(drawn.group, item.frame, this.moveOf(item.id))
      this.take(drawn)
    }
    this.changed()
  }

  /** Makes what one draws what its item says. */
  private take(drawn: Drawn): void {
    const { content, problem, id } = drawn.item
    if (!content) {
      drawn.url = null
      drawn.loading = false
      drawn.problem = problem ?? null
      this.empty(id, drawn)
      return
    }
    if (content.glb === drawn.url) {
      // The same file: nothing is read again.
      if (drawn.root && !drawn.loading) {
        // Another alternate, or a ghost that is one no more or the other way: what is laid over it goes and comes again.
        const other = drawn.alternate?.name !== content.alternate?.name || (drawn.ghost ?? false) !== (drawn.item.ghost ?? false)
        if (other) this.leave(id)
        drawn.ghost = drawn.item.ghost ?? false
        drawn.refs = content.refs
        drawn.legend = content.legend
        drawn.build = content.build
        drawn.covers = content.covers
        drawn.alternate = content.alternate
        placeContent(drawn.root, content.space)
        this.lay(drawn)
        if (other) this.hooks.shown(drawn)
      }
      return
    }
    const url = (drawn.url = content.glb)
    drawn.loading = true
    drawn.problem = null
    /** Whether this read is still the one wanted. */
    const wanted = (): boolean => this.entries.get(id) === drawn && drawn.url === url
    // What was drawn stays until the new content is read.
    void (async () => this.load(url))().then(
      (root) => {
        if (!wanted()) return disposeObject(root)
        const first = drawn.root === null
        // Between the main content and an alternate, or two of those, is a change of what the item is drawn as: what
        // is laid over it goes before the content does, and comes again to the new one.
        const other = !first && (drawn.alternate?.name !== drawn.item.content!.alternate?.name || (drawn.ghost ?? false) !== (drawn.item.ghost ?? false))
        if (other) this.leave(id)
        drawn.ghost = drawn.item.ghost ?? false
        this.takeOut(drawn)
        drawn.root = root
        drawn.refs = drawn.item.content!.refs
        drawn.legend = drawn.item.content!.legend
        drawn.build = drawn.item.content!.build
        drawn.covers = drawn.item.content!.covers
        drawn.alternate = drawn.item.content!.alternate
        placeContent(root, drawn.item.content!.space)
        this.lay(drawn)
        drawn.loading = false
        drawn.group.add(root)
        if (first || other) this.hooks.shown(drawn)
        this.changed()
      },
      (e: unknown) => {
        if (!wanted()) return
        drawn.loading = false
        drawn.problem = `the .glb could not be read: ${said(e)}`
        this.empty(id, drawn)
        this.changed()
      }
    )
  }

  /** Puts the depth offset on what is read of a follower that covers nothing, and takes it off any other. */
  private lay(drawn: Drawn): void {
    const offset = drawn.item.placedWith !== undefined && !drawn.covers
    if (!drawn.root || offset === (drawn.offset ?? false)) return
    // What is laid over the content is a copy of its materials, which are about to change.
    this.hooks.replacing?.()
    offsetContent(drawn.root, offset)
    drawn.offset = offset
  }

  /**
   * Stops drawing the content of each item that a follower's covers, and draws every other again: a follower stands in
   * while what it covers with is read and not hidden whole by `hiddenOf` its item. It does so too while another covers
   * it, which then stands in for both. Only the content: what else is in the item's group is drawn as ever.
   */
  cover(hiddenOf: (id: string) => readonly string[]): void {
    const covered = new Set(
      this.all().flatMap(({ item, root, refs, covers, ghost }) =>
        covers && !ghost && root && refs && item.placedWith !== undefined && !hiddenWhole(item.id, refs, hiddenOf(item.id)) ? [item.placedWith] : []
      )
    )
    for (const drawn of this.entries.values()) {
      drawn.covered = !drawn.ghost && covered.has(drawn.item.id)
      if (drawn.root) drawn.root.visible = !drawn.covered
    }
  }

  private takeOut(drawn: Drawn): void {
    if (!drawn.root) return
    this.hooks.replacing?.()
    drawn.root.removeFromParent()
    disposeObject(drawn.root)
    drawn.root = null
    drawn.refs = null
    delete drawn.legend
    delete drawn.build
    delete drawn.covers
    delete drawn.alternate
    delete drawn.offset
  }

  /** What is laid over an item's content goes, for another content that is drawn in its place. */
  private leave(id: string): void {
    this.hooks.replacing?.()
    this.hooks.hidden(id)
  }

  private empty(id: string, drawn: Drawn): void {
    if (!drawn.root) return
    this.hooks.hidden(id)
    this.takeOut(drawn)
  }

  private drop(id: string, drawn: Drawn): void {
    this.empty(id, drawn)
    drawn.group.removeFromParent()
    this.entries.delete(id)
  }

  get(id: string): Drawn | undefined {
    return this.entries.get(id)
  }

  all(): Drawn[] {
    return [...this.entries.values()]
  }

  /** Of the items that are no ghosts. */
  status(): SceneStatus {
    const all = this.all().filter((one) => !one.item.ghost)
    const stale = all.flatMap((one) => (one.root && one.item.stale ? [{ id: one.item.id, words: one.item.stale }] : []))
    return {
      ...(stale.length > 0 ? { stale } : {}),
      drawn: all.filter((one) => one.root).map((one) => one.item.id),
      problems: all
        .filter((one) => one.problem !== null)
        // `empty` is said of the item's own word alone, not of a fault found in reading what it drew.
        .map((one) => ({ id: one.item.id, problem: one.problem!, ...(one.item.empty && !one.item.content ? { empty: true as const } : {}) })),
      loading: all.some((one) => one.loading || (!one.item.content && one.problem === null))
    }
  }

  /** Answers once each item draws or says why not. */
  settled(): Promise<void> {
    return new Promise((done) => {
      if (this.status().loading) this.waiting.push(done)
      else done()
    })
  }

  private changed(): void {
    this.hooks.changed()
    if (this.waiting.length && !this.status().loading) for (const done of this.waiting.splice(0)) done()
  }

  /** Takes every item out. Whoever waits for them to settle is answered. */
  clear(): void {
    for (const [id, drawn] of this.entries) this.drop(id, drawn)
    for (const done of this.waiting.splice(0)) done()
  }
}
