// The layers the toolkits draw over their items: the registry of those their UI modules registered, and, for each
// scene, what is attached to the items it draws. A toolkit is trusted code, but its faults are its own: a layer that
// throws is logged and costs only itself.

import { NO_CONTROLS, type ProjectRef, type Ref, type SceneControls } from '@molda/sdk'
import type { Layer, LayerContext, LayerPointer, LayerRay, UiHost } from '@molda/sdk/ui'
import { Group, type Object3D, type Raycaster } from 'three'
import { said } from '../../shared/within'

export type Attach = Parameters<UiHost['scene']['layers']['register']>[1]['attach']

export interface LayerKind {
  toolkit: string
  attach: Attach
}

let registered: Array<LayerKind & { kind: string }> = []
const listeners = new Set<() => void>()

function told(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch (e) {
      console.error(e)
    }
  }
}

export const uiLayers = {
  add(toolkit: string, kind: string, attach: Attach): void {
    registered.push({ toolkit, kind, attach })
    told()
  },
  /** Takes away the layers a toolkit registered. */
  remove(toolkit: string): void {
    const before = registered.length
    registered = registered.filter((one) => one.toolkit !== toolkit)
    if (registered.length !== before) told()
  },
  /** By kind, for `Scene.setLayerKinds`. */
  byKind(): Map<string, LayerKind[]> {
    const byKind = new Map<string, LayerKind[]>()
    for (const { toolkit, kind, attach } of registered) {
      if (!byKind.has(kind)) byKind.set(kind, [])
      byKind.get(kind)!.push({ toolkit, attach })
    }
    return byKind
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    registered = []
    listeners.clear()
  }
}

/** `alternate`, the name of the alternate the scene draws the item as; none for its main content. */
type LayerItem = { id: string; toolkit: string; kind: string; alternate?: string }

/** The builds a scene's layers are told to draw (`LayerContext.build`). */
export interface LayerBuilds {
  /** The number of the build of an item to draw; undefined for none. */
  of(itemId: string): number | undefined
  /**
   * Calls `fn` when any of them may be another. Returns what stops it. With none, each layer keeps the build it was
   * attached with, as in a picture's scene.
   */
  subscribe?(fn: () => void): () => void
}

/** What a scene says of the pointer over an item. */
export interface PointerAt {
  type: 'down' | 'move' | 'up'
  ref: Ref | null
  point: LayerPointer['point']
  /** No target is looked for: of a press that takes hold of nothing, and of the pointer going from an item. */
  noTargets?: true
}

/**
 * Hands one listener its event, with a ray of its own, since a listener may write on what it is handed. A press comes
 * with `capture`, which `take` answers while the listener is being handed it and at no other time.
 */
function tell(fn: (e: LayerPointer) => void, e: Pick<PointerAt, 'ref' | 'point'> & { type: LayerPointer['type'] }, target: Object3D | null, ray: LayerRay, take?: () => void): void {
  let handing = true
  const capture =
    e.type === 'down'
      ? {
          capture: () => {
            if (!handing) throw new Error('capture() is for the listener that is handed the press, as it is handed it')
            // A press on the item's content, or on nothing, is not a layer's to take from the camera.
            if (!target) throw new Error("capture() is for a press on one of the layer's targets, and this one is on none")
            take?.()
          }
        }
      : {}
  try {
    fn({ type: e.type, ref: e.ref, point: e.point, target, ray: structuredClone(ray), ...capture } as LayerPointer)
  } catch (error) {
    console.error(error)
  } finally {
    handing = false
  }
}

/** The pointer's line, which a caster gives in the project's frame, in the frame of the item drawn in `group`. */
function rayIn(group: Group, { ray }: Raycaster): LayerRay {
  group.updateWorldMatrix(true, false)
  const back = group.matrixWorld.clone().invert()
  return { origin: ray.origin.clone().applyMatrix4(back).toArray(), direction: ray.direction.clone().transformDirection(back).toArray() }
}

/**
 * The nearest of a layer's targets that the pointer's line meets, and how far along it; null for none. A target is met
 * whole, with what is in it. It counts only where it is drawn: under the layer's own group, with nothing from there down
 * to what is met switched off. What else is in the way does not.
 */
function targetUnder({ group, targets }: Attached, caster: Raycaster): { object: Object3D; distance: number } | null {
  if (targets.size === 0) return null
  group.updateWorldMatrix(true, true)
  let nearest: { object: Object3D; distance: number } | null = null
  for (const target of targets) {
    try {
      for (const hit of caster.intersectObject(target, true)) {
        if (nearest && hit.distance >= nearest.distance) break
        let object: Object3D | null = null
        let at: Object3D | null = hit.object
        for (; at && at.visible; at = at.parent) {
          if (!object && targets.has(at)) object = at
          if (at === group) break
        }
        if (object && at === group && group.visible) nearest = { object, distance: hit.distance }
      }
    } catch (e) {
      // An object of a toolkit's that cannot be looked for costs only itself.
      console.error(e)
    }
  }
  return nearest
}

/**
 * The nearest target under the pointer of all these layers of one item, with the layer it is of; null for none. The
 * target of a layer that does not hear the pointer is not looked for.
 */
function nearestTarget(layers: Iterable<Attached | null>, caster: Raycaster): { layer: Attached; object: Object3D; distance: number } | null {
  let nearest: { layer: Attached; object: Object3D; distance: number } | null = null
  for (const layer of layers) {
    const hit = layer?.listeners.size ? targetUnder(layer, caster) : null
    if (hit && (!nearest || hit.distance < nearest.distance)) nearest = { layer: layer!, ...hit }
  }
  return nearest
}

const NO_BUILDS: LayerBuilds = { of: () => undefined }

const asBuild = (number: number | undefined): LayerContext['build'] => (number === undefined ? null : { number })

/** One layer on one item. */
interface Attached {
  group: Group
  listeners: Set<(e: LayerPointer) => void>
  /** The objects of `group` that the pointer can hit. */
  targets: Set<Object3D>
  /** What it hears of its item's controls with. */
  controlled: Set<(controls: SceneControls) => void>
  /** What stops each thing it hears of its item's builds with. */
  hearing: Set<() => void>
  live: boolean
  detach?: () => void
}

interface Shown {
  item: LayerItem
  group: Group
  /** By what attached it; null for one whose `attach` threw, which is not tried again on this item. */
  layers: Map<Attach, Attached | null>
}

export class SceneLayers {
  private kinds: ReadonlyMap<string, LayerKind[]> = new Map()
  private readonly shown = new Map<string, Shown>()
  /** The controls of this scene's items, by item id: one it does not name has none. */
  private controls: Readonly<Record<string, SceneControls>> = {}
  /** The layer that holds the pointer, of which item, and the line it last had of it. */
  private held: { item: string; layer: Attached; ray: LayerRay } | null = null

  constructor(
    private readonly project: ProjectRef,
    private readonly redraw: () => void,
    private readonly builds: LayerBuilds = NO_BUILDS
  ) {}

  /** The build part of a layer's context (`LayerContext.build` and `onBuild`). */
  private buildOf(itemId: string, attached: Attached): Pick<LayerContext, 'build' | 'onBuild'> {
    const { builds } = this
    /** The one it was attached with: what `onBuild` is told a change from, and all there is where none is heard of. */
    const first = builds.of(itemId)
    const now = (): number | undefined => (builds.subscribe ? builds.of(itemId) : first)
    return {
      get build() {
        return asBuild(now())
      },
      onBuild: (fn) => {
        if (!attached.live || !builds.subscribe) return () => {}
        let last = first
        const look = (): void => {
          const next = now()
          if (next === last) return
          last = next
          try {
            fn(asBuild(next))
          } catch (e) {
            console.error(e)
          }
        }
        const unsubscribe = builds.subscribe(look)
        const stop = (): void => {
          if (attached.hearing.delete(stop)) unsubscribe()
        }
        attached.hearing.add(stop)
        return stop
      }
    }
  }

  setKinds(byKind: ReadonlyMap<string, LayerKind[]>): void {
    this.kinds = byKind
    for (const one of this.shown.values()) this.match(one)
  }

  /** An item's controls here, whole, as a copy of whoever asks. */
  private controlsOf(id: string): SceneControls {
    return structuredClone(Object.hasOwn(this.controls, id) ? this.controls[id]! : (NO_CONTROLS as SceneControls))
  }

  /** The controls of this scene's items from now on. The layers of an item whose own have changed are told. */
  setControls(byItem: Readonly<Record<string, SceneControls>>): void {
    const ids = [...this.shown.keys()]
    const before = ids.map((id) => JSON.stringify(this.controlsOf(id)))
    this.controls = structuredClone(byItem)
    ids.forEach((id, i) => {
      if (JSON.stringify(this.controlsOf(id)) === before[i]) return
      for (const layer of this.shown.get(id)?.layers.values() ?? []) {
        for (const fn of [...(layer?.controlled ?? [])]) {
          try {
            fn(this.controlsOf(id))
          } catch (e) {
            console.error(e)
          }
        }
      }
    })
  }

  /** An item is drawn, in this group. */
  show({ id, toolkit, kind, alternate }: LayerItem, group: Group): void {
    if (this.shown.get(id)?.group === group) return
    this.hide(id)
    const one: Shown = { item: { id, toolkit, kind, ...(alternate === undefined ? {} : { alternate }) }, group, layers: new Map() }
    this.shown.set(id, one)
    this.match(one)
  }

  /** An item is drawn no more. */
  hide(id: string): void {
    const one = this.shown.get(id)
    if (!one) return
    this.shown.delete(id)
    for (const layer of one.layers.values()) if (layer) this.end(one.item, layer)
    one.layers.clear()
  }

  /**
   * Attaches and detaches so that an item has the layers there are for it. A toolkit's layer is of its own items:
   * a kind is its toolkit's, and another may name one alike.
   */
  private match(one: Shown): void {
    const wanted = (this.kinds.get(one.item.kind) ?? []).filter((layer) => layer.toolkit === one.item.toolkit).map((layer) => layer.attach)
    for (const [attach, layer] of one.layers) {
      if (wanted.includes(attach)) continue
      one.layers.delete(attach)
      if (layer) this.end(one.item, layer)
    }
    for (const attach of wanted) if (!one.layers.has(attach)) one.layers.set(attach, this.start(one, attach))
  }

  private start({ item, group }: Shown, attach: Attach): Attached | null {
    const attached: Attached = { group: new Group(), listeners: new Set(), targets: new Set(), controlled: new Set(), hearing: new Set(), live: true }
    const controls: LayerContext['controls'] = {
      get: () => this.controlsOf(item.id),
      on: (fn) => {
        if (attached.live) attached.controlled.add(fn)
        return () => void attached.controlled.delete(fn)
      }
    }
    const layer: Layer = {
      group: attached.group,
      onPointer: (fn) => {
        if (attached.live) attached.listeners.add(fn)
        return () => void attached.listeners.delete(fn)
      },
      targets: {
        add: (object) => {
          if (attached.live) attached.targets.add(object)
        },
        remove: (object) => void attached.targets.delete(object)
      },
      redraw: () => {
        if (attached.live) this.redraw()
      }
    }
    group.add(attached.group)
    try {
      const { alternate = null, ...of } = item
      const context = Object.defineProperties({ project: { ...this.project }, item: of, controls, alternate },Object.getOwnPropertyDescriptors(this.buildOf(item.id, attached))) as LayerContext
      const answer: unknown = attach(layer, context)
      if (typeof answer === 'function') attached.detach = answer as () => void
    } catch (e) {
      console.error(`${item.toolkit}: its layer of "${item.kind}" was left out: ${said(e)}`)
      for (const stop of [...attached.hearing]) stop()
      attached.live = false
      attached.group.removeFromParent()
      return null
    }
    this.redraw()
    return attached
  }

  private end(item: LayerItem, layer: Attached): void {
    // While it still hears: it may have something to put back.
    if (this.held?.layer === layer) this.cancel()
    layer.live = false
    layer.listeners.clear()
    layer.controlled.clear()
    layer.targets.clear()
    for (const stop of [...layer.hearing]) stop()
    try {
      layer.detach?.()
    } catch (e) {
      console.error(`${item.toolkit}: its layer of "${item.kind}" did not detach: ${said(e)}`)
    }
    layer.group.removeFromParent()
    this.redraw()
  }

  /** Whether any layer here hears the pointer: with none, it is not looked for. */
  listening(): boolean {
    return [...this.shown.values()].some((one) => [...one.layers.values()].some((layer) => layer?.listeners.size))
  }

  /** The item with a target under the pointer, the nearest of all; null for none. */
  over(caster: Raycaster): string | null {
    let nearest: { item: string; distance: number } | null = null
    for (const [item, one] of this.shown) {
      const hit = nearestTarget(one.layers.values(), caster)
      if (hit && (!nearest || hit.distance < nearest.distance)) nearest = { item, distance: hit.distance }
    }
    return nearest?.item ?? null
  }

  /** The item whose layer holds the pointer; null while none does. */
  get holds(): string | null {
    return this.held?.item ?? null
  }

  /** Ends a capture that no up ends, and tells its layer. Says whether there was one. */
  cancel(): boolean {
    const held = this.held
    if (!held) return false
    this.held = null
    for (const fn of [...held.layer.listeners]) tell(fn, { type: 'cancel', ref: null, point: null }, null, held.ray)
    return true
  }

  /**
   * Tells the layers of one item of the pointer, whose line `caster` has in the project's frame. While a layer holds
   * the pointer it alone is told, of its own item alone, and the up ends that.
   */
  pointer(id: string, e: PointerAt, caster: Raycaster): void {
    const one = this.shown.get(id)
    const held = this.held
    if (!one || (held && held.item !== id)) return
    const ray = rayIn(one.group, caster)
    if (held) {
      held.ray = ray
      // Before it is told: the capture is over as the up comes.
      if (e.type === 'up') this.held = null
    }
    const hearing = (): Iterable<Attached | null> => (held ? [held.layer] : one.layers.values())
    // One target for all of the item's layers, found before any of them is told and may change what there is.
    const nearest = e.noTargets ? null : nearestTarget(hearing(), caster)
    for (const layer of hearing()) {
      if (!layer?.listeners.size) continue
      const target = nearest?.layer === layer ? nearest.object : null
      /** Only the layer whose target the press is on can come to this: `capture()` throws for the others. */
      const take = (): void => {
        if (layer.live) this.held = { item: id, layer, ray }
      }
      for (const fn of [...layer.listeners]) tell(fn, e, target, ray, take)
    }
  }

  /** How many layers are attached to an item. */
  count(id: string): number {
    return [...(this.shown.get(id)?.layers.values() ?? [])].filter(Boolean).length
  }

  dispose(): void {
    for (const id of [...this.shown.keys()]) this.hide(id)
  }
}
