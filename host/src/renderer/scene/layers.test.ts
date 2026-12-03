import type { SceneControls } from '@molda/sdk'
import type { Layer, LayerContext, LayerPointer } from '@molda/sdk/ui'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Attach, type LayerBuilds, SceneLayers, uiLayers } from './layers'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const note = { id: 'todo', toolkit: 'kit', kind: 'note' }

/** A layer that writes down what is asked of it. */
function recorded() {
  const attached: Array<{ layer: Layer; item: string }> = []
  const detached: string[] = []
  const attach: Attach = (layer, ctx) => {
    attached.push({ layer, item: ctx.item.id })
    return () => void detached.push(ctx.item.id)
  }
  return { attach, attached, detached }
}

const kinds = (...entries: Array<[kind: string, attach: Attach, toolkit?: string]>) => {
  const byKind = new Map<string, Array<{ toolkit: string; attach: Attach }>>()
  for (const [kind, attach, toolkit = 'kit'] of entries) byKind.set(kind, [...(byKind.get(kind) ?? []), { toolkit, attach }])
  return byKind
}

/** A ray from above the point, straight down. */
const downTheZ = (x: number, y: number): THREE.Raycaster => new THREE.Raycaster(new THREE.Vector3(x, y, 100), new THREE.Vector3(0, 0, -1))
const ball = (x: number, y: number, z: number): THREE.Mesh => {
  const made = new THREE.Mesh(new THREE.SphereGeometry(5), new THREE.MeshBasicMaterial())
  made.position.set(x, y, z)
  return made
}
const rounded = (n: number): number => Math.round(n * 1e6) / 1e6 + 0

/** One layer on the note, and all it hears. */
function listening(layers: SceneLayers, group = new THREE.Group()) {
  const heard: LayerPointer[] = []
  let layer!: Layer
  layers.setKinds(kinds(['note', (given) => ((layer = given), given.onPointer((e) => void heard.push(e)), () => {})]))
  layers.show(note, group)
  group.updateMatrixWorld(true)
  return { heard, layer }
}

let redraw: ReturnType<typeof vi.fn<() => void>>
let logged: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  uiLayers.reset()
  redraw = vi.fn()
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => logged.mockRestore())

describe('the layers of one scene', () => {
  test('attach is called once for each item of the kind, with its group in the item’s, and its answer when the item leaves', () => {
    const layers = new SceneLayers(project, redraw)
    const { attach, attached, detached } = recorded()
    layers.setKinds(kinds(['note', attach]))
    const group = new THREE.Group()
    layers.show(note, group)
    layers.show(note, group)
    layers.setKinds(kinds(['note', attach]))
    expect(attached.map((one) => one.item)).toEqual(['todo'])
    expect(group.children).toEqual([attached[0].layer.group])
    layers.show({ id: 'box', toolkit: 'kit', kind: 'card' }, new THREE.Group())
    expect(attached).toHaveLength(1)
    layers.hide('todo')
    layers.hide('todo')
    expect(detached).toEqual(['todo'])
    expect(group.children).toEqual([])
  })

  test('is told the project and the item, and each scene attaches its own', () => {
    const seen: unknown[] = []
    const attach: Attach = (_layer, ctx) => (seen.push(ctx), () => {})
    for (const layers of [new SceneLayers(project, redraw), new SceneLayers(project, redraw)]) {
      layers.setKinds(kinds(['note', attach]))
      layers.show(note, new THREE.Group())
    }
    const controls = { get: expect.any(Function), on: expect.any(Function) }
    const told = { project, item: note, controls, alternate: null, build: null, onBuild: expect.any(Function) }
    expect(seen).toEqual([told, told])
  })

  test("is told the alternate the scene draws the item as, which is no part of what it is told of the item", () => {
    const seen: Array<Parameters<Attach>[1]> = []
    const layers = new SceneLayers(project, redraw)
    layers.setKinds(kinds(['note', (_layer, ctx) => (seen.push(ctx), () => {})]))
    layers.show({ ...note, alternate: 'flat' }, new THREE.Group())
    expect(seen[0]).toMatchObject({ alternate: 'flat' })
    expect(seen[0]!.item).toStrictEqual(note)
  })

  describe("the build a layer's context has", () => {
    /** A scene's builds, which the test changes; with `fixed`, ones that say of no change. */
    function builds(first: Record<string, number>, fixed = false) {
      let now = first
      const listening = new Set<() => void>()
      const source: LayerBuilds = {
        of: (item) => now[item],
        ...(fixed ? {} : { subscribe: (fn: () => void) => (listening.add(fn), () => void listening.delete(fn)) })
      }
      return {
        source,
        listening,
        set(next: Record<string, number>): void {
          now = next
          for (const fn of [...listening]) fn()
        }
      }
    }

    function attachedWith(source: LayerBuilds) {
      let handed!: LayerContext
      const layers = new SceneLayers(project, redraw, source)
      layers.setKinds(kinds(['note', (_layer, ctx) => ((handed = ctx), () => {})]))
      layers.show(note, new THREE.Group())
      return { layers, ctx: handed }
    }

    test('is its item’s, and onBuild is called when that changes and at no other change', () => {
      const { source, set } = builds({ todo: 1 })
      const { ctx } = attachedWith(source)
      expect(ctx.build).toEqual({ number: 1 })
      const heard: LayerContext['build'][] = []
      ctx.onBuild((build) => heard.push(build))
      set({ todo: 1, box: 4 })
      set({ todo: 2 })
      set({})
      expect(heard).toEqual([{ number: 2 }, null])
      expect(ctx.build).toBeNull()
    })

    test('tells of a build that came between the attaching and the listening', () => {
      const { source, set } = builds({ todo: 1 })
      const { ctx } = attachedWith(source)
      set({ todo: 2 })
      const heard: LayerContext['build'][] = []
      ctx.onBuild((build) => heard.push(build))
      set({ todo: 2, box: 1 })
      expect(heard).toEqual([{ number: 2 }])
    })

    test('is told no more once stopped or once the layer has left its item, and a listener that throws costs no other', () => {
      const { source, set, listening } = builds({ todo: 1 })
      const { layers, ctx } = attachedWith(source)
      const heard = vi.fn()
      const stopped = vi.fn()
      ctx.onBuild(() => {
        throw new Error('mine')
      })
      ctx.onBuild(heard)
      ctx.onBuild(stopped)()
      set({ todo: 2 })
      expect(heard).toHaveBeenCalledTimes(1)
      expect(stopped).not.toHaveBeenCalled()
      expect(logged).toHaveBeenCalled()
      layers.hide('todo')
      expect(listening.size).toBe(0)
      ctx.onBuild(heard)
      set({ todo: 3 })
      expect(heard).toHaveBeenCalledTimes(1)
      expect(listening.size).toBe(0)
    })

    test('is the one it was attached with in a scene whose builds say of no change, as a picture’s', () => {
      const { source, set } = builds({ todo: 3 }, true)
      const { ctx } = attachedWith(source)
      const heard = vi.fn()
      ctx.onBuild(heard)
      set({ todo: 4 })
      expect(ctx.build).toEqual({ number: 3 })
      expect(heard).not.toHaveBeenCalled()
    })
  })

  describe("the controls a layer's context has", () => {
    const NONE = { clip: null, offsets: {}, hidden: [] }
    const CUT = { ...NONE, clip: { at: [0, 0, 5] as [number, number, number], normal: [0, 0, 1] as [number, number, number] } }
    const HID = { ...NONE, hidden: ['todo/title'] }

    /** The context a layer of the note is attached with, in a scene of its own. */
    function attachedIn(layers: SceneLayers): LayerContext {
      let handed!: LayerContext
      layers.setKinds(kinds(['note', (_layer, ctx) => ((handed = ctx), () => {})]))
      layers.show(note, new THREE.Group())
      return handed
    }

    test("are its item's in that scene, whole, and none where the scene has none", () => {
      const one = new SceneLayers(project, redraw)
      const other = new SceneLayers(project, redraw)
      other.setControls({ todo: CUT, box: HID })
      expect(attachedIn(one).controls.get()).toEqual(NONE)
      expect(attachedIn(other).controls.get()).toEqual(CUT)
    })

    test('are told to who listens each time they change, and not for a change of another item', () => {
      const layers = new SceneLayers(project, redraw)
      const { controls } = attachedIn(layers)
      const heard: SceneControls[] = []
      const off = controls.on((next) => void heard.push(next))
      layers.setControls({ box: HID })
      layers.setControls({ box: HID })
      expect(heard).toEqual([])
      layers.setControls({ todo: CUT })
      layers.setControls({ todo: CUT, box: HID })
      layers.setControls({ box: HID })
      expect(heard).toEqual([CUT, NONE])
      off()
      layers.setControls({ todo: HID })
      expect(heard).toHaveLength(2)
      expect(controls.get()).toEqual(HID)
    })

    test('are copies: a layer that writes on one changes nothing', () => {
      const layers = new SceneLayers(project, redraw)
      layers.setControls({ todo: HID })
      const { controls } = attachedIn(layers)
      controls.get().hidden.push('todo/mine')
      const heard: SceneControls[] = []
      controls.on((next) => next.hidden.push('todo/more'))
      controls.on((next) => void heard.push(next))
      layers.setControls({ todo: CUT })
      expect(heard).toEqual([CUT])
      expect(controls.get()).toEqual(CUT)
    })

    test('are told no more once the layer has left its item, and a listener that throws costs no other', () => {
      const layers = new SceneLayers(project, redraw)
      const { controls } = attachedIn(layers)
      const heard = vi.fn()
      controls.on(() => {
        throw new Error('mine')
      })
      controls.on(heard)
      layers.setControls({ todo: CUT })
      expect(heard).toHaveBeenCalledTimes(1)
      expect(logged).toHaveBeenCalled()
      layers.hide('todo')
      layers.setControls({ todo: HID })
      controls.on(heard)
      layers.setControls({})
      expect(heard).toHaveBeenCalledTimes(1)
    })
  })

  test('a layer is of the items of its own toolkit, whatever another calls its kinds', () => {
    const layers = new SceneLayers(project, redraw)
    const { attach, attached } = recorded()
    layers.setKinds(kinds(['note', attach, 'other']))
    layers.show(note, new THREE.Group())
    expect(attached).toEqual([])
  })

  test('a layer registered after the item is shown is attached to it, and one taken away is detached', () => {
    const layers = new SceneLayers(project, redraw)
    const group = new THREE.Group()
    layers.show(note, group)
    const { attach, attached, detached } = recorded()
    layers.setKinds(kinds(['note', attach]))
    expect(attached).toHaveLength(1)
    layers.setKinds(new Map())
    expect(detached).toEqual(['todo'])
    expect(group.children).toEqual([])
  })

  test('disposed, every answer is called once', () => {
    const layers = new SceneLayers(project, redraw)
    const { attach, detached } = recorded()
    layers.setKinds(kinds(['note', attach]))
    layers.show(note, new THREE.Group())
    layers.show({ ...note, id: 'ideas' }, new THREE.Group())
    layers.dispose()
    layers.dispose()
    expect(detached).toEqual(['todo', 'ideas'])
  })

  test('an attach that throws is logged and that layer left out; the others are attached', () => {
    const layers = new SceneLayers(project, redraw)
    const { attach, attached } = recorded()
    const bad: Attach = (layer) => {
      layer.group.add(new THREE.Object3D())
      throw new Error('no paint')
    }
    layers.setKinds(kinds(['note', bad], ['note', attach]))
    const group = new THREE.Group()
    layers.show(note, group)
    expect(group.children).toEqual([attached[0].layer.group])
    expect(logged.mock.calls[0].join(' ')).toContain('kit: its layer of "note" was left out: no paint')
    expect(layers.count('todo')).toBe(1)
    // Not tried again on the same item.
    layers.setKinds(kinds(['note', bad], ['note', attach]))
    expect(logged).toHaveBeenCalledTimes(1)
  })

  test('an answer that throws, or is no function, costs nothing more', () => {
    const layers = new SceneLayers(project, redraw)
    const bad: Attach = () => () => {
      throw new Error('stuck')
    }
    layers.setKinds(kinds(['note', bad], ['note', (() => undefined) as unknown as Attach]))
    const group = new THREE.Group()
    layers.show(note, group)
    expect(() => layers.hide('todo')).not.toThrow()
    expect(group.children).toEqual([])
    expect(logged).toHaveBeenCalled()
  })

  test('pointer events reach the layers of that item, until they stop listening or the layer goes', () => {
    const layers = new SceneLayers(project, redraw)
    const heard: Array<[string, LayerPointer]> = []
    let off!: () => void
    const kept: Layer[] = []
    layers.setKinds(
      kinds(['note', (layer, ctx) => ((off = layer.onPointer((e) => void heard.push([ctx.item.id, e]))), kept.push(layer), () => {})])
    )
    expect(layers.listening()).toBe(false)
    layers.show(note, new THREE.Group())
    expect(layers.listening()).toBe(true)
    const down = { type: 'down' as const, ref: 'todo/title', point: [1, 2, 3] as [number, number, number] }
    layers.pointer('todo', down, downTheZ(0, 0))
    layers.pointer('ideas', down, downTheZ(0, 0))
    expect(heard).toEqual([['todo', { ...down, target: null, ray: { origin: [0, 0, 100], direction: [0, 0, -1] }, capture: expect.any(Function) }]])
    off()
    layers.pointer('todo', down, downTheZ(0, 0))
    expect(heard).toHaveLength(1)
    expect(layers.listening()).toBe(false)
    layers.hide('todo')
    kept[0].onPointer((e) => void heard.push(['late', e]))
    layers.pointer('todo', down, downTheZ(0, 0))
    expect(heard).toHaveLength(1)
  })

  test("every event has the ray in the item's frame, each listener its own copy", () => {
    const layers = new SceneLayers(project, redraw)
    const group = new THREE.Group()
    group.position.set(60, 0, 0)
    group.rotation.z = Math.PI / 2
    const { heard, layer } = listening(layers, group)
    layer.onPointer((e) => void heard.push(e))
    layers.pointer('todo', { type: 'move', ref: null, point: null }, new THREE.Raycaster(new THREE.Vector3(60, 0, 5), new THREE.Vector3(1, 0, 0)))
    const [first, second] = heard as [LayerPointer, LayerPointer]
    // Turned a quarter about Z: what runs along the project's X runs along the item's -Y.
    expect(first.ray.origin.map(rounded)).toEqual([0, 0, 5])
    expect(first.ray.direction.map(rounded)).toEqual([0, -1, 0])
    first.ray.origin[0] = 99
    expect(second.ray.origin.map(rounded)).toEqual([0, 0, 5])
  })

  test("target is the object of the layer's targets that the ray meets, the nearest, whole with what is in it", () => {
    const layers = new SceneLayers(project, redraw)
    const { heard, layer } = listening(layers)
    const told = (x: number, y: number): THREE.Object3D | null => {
      layers.pointer('todo', { type: 'move', ref: null, point: null }, downTheZ(x, y))
      return heard.at(-1)!.target
    }
    const handle = ball(0, 0, 0)
    const behind = ball(0, 0, -20)
    const stem = new THREE.Group()
    stem.add(ball(30, 0, 0))
    const bare = ball(60, 0, 0)
    layer.group.add(handle, behind, stem, bare)
    // Nothing is a target until it is made one.
    expect(told(0, 0)).toBeNull()
    for (const one of [behind, handle, stem]) layer.targets.add(one)
    expect(told(0, 0)).toBe(handle)
    expect(told(30, 0)).toBe(stem)
    expect(told(60, 0)).toBeNull()
    layer.targets.remove(handle)
    expect(told(0, 0)).toBe(behind)
    layer.targets.remove(handle)
  })

  test('a target that is not drawn, or is not in the layer’s group, is not hit', () => {
    const layers = new SceneLayers(project, redraw)
    const { heard, layer } = listening(layers)
    const told = (x: number): THREE.Object3D | null => {
      layers.pointer('todo', { type: 'move', ref: null, point: null }, downTheZ(x, 0))
      return heard.at(-1)!.target
    }
    const holder = new THREE.Group()
    const handle = ball(0, 0, 0)
    holder.add(handle)
    const elsewhere = ball(30, 0, 0)
    layer.targets.add(handle)
    layer.targets.add(elsewhere)
    expect(told(0)).toBeNull()
    layer.group.add(holder)
    expect(told(0)).toBe(handle)
    holder.visible = false
    expect(told(0)).toBeNull()
    holder.visible = true
    layer.group.remove(holder)
    expect(told(0)).toBeNull()
    new THREE.Group().add(elsewhere)
    expect(told(30)).toBeNull()
    // A wider part that is not seen, but can be taken hold of, is one whose material is not drawn.
    const wide = ball(60, 0, 0)
    ;(wide.material as THREE.Material).visible = false
    layer.group.add(wide)
    layer.targets.add(wide)
    expect(told(60)).toBe(wide)
  })

  test('each layer is told of its own targets alone, and a target that cannot be looked for is logged', () => {
    const layers = new SceneLayers(project, redraw)
    const kept: Layer[] = []
    const heard: Array<Array<THREE.Object3D | null>> = [[], []]
    const attach = (n: number): Attach => (layer) => (kept.push(layer), layer.onPointer((e) => void heard[n]!.push(e.target)), () => {})
    layers.setKinds(kinds(['note', attach(0)], ['note', attach(1)]))
    layers.show(note, new THREE.Group())
    const mine = ball(0, 0, 0)
    kept[0]!.group.add(mine)
    kept[0]!.targets.add(mine)
    const broken = new THREE.Object3D()
    broken.raycast = () => {
      throw new Error('no')
    }
    kept[1]!.group.add(broken)
    kept[1]!.targets.add(broken)
    layers.pointer('todo', { type: 'move', ref: null, point: null }, downTheZ(0, 0))
    expect(heard).toEqual([[mine], [null]])
    expect(logged).toHaveBeenCalled()
  })

  test('says which item has a target under the ray: the nearest of all', () => {
    const layers = new SceneLayers(project, redraw)
    const kept = new Map<string, Layer>()
    layers.setKinds(kinds(['note', (layer, ctx) => (kept.set(ctx.item.id, layer), layer.onPointer(() => {}), () => {})]))
    const [low, high] = [new THREE.Group(), new THREE.Group()]
    high.position.set(0, 0, 30)
    layers.show(note, low)
    layers.show({ ...note, id: 'ideas' }, high)
    expect(layers.over(downTheZ(0, 0))).toBeNull()
    for (const layer of kept.values()) {
      const handle = ball(0, 0, 0)
      layer.group.add(handle)
      layer.targets.add(handle)
    }
    expect(layers.over(downTheZ(0, 0))).toBe('ideas')
    expect(layers.over(downTheZ(50, 0))).toBeNull()
    layers.hide('ideas')
    expect(layers.over(downTheZ(0, 0))).toBe('todo')
  })

  const event = (type: 'down' | 'move' | 'up') => ({ type, ref: null, point: null })

  /**
   * Layers by name, each of which writes down what it hears and takes hold of a press when it is told to. Each has a
   * ball at the item's origin for a target, which `balls` has by name.
   */
  function grabbers(layers: SceneLayers, ...names: string[]) {
    const heard: string[] = []
    const balls = new Map<string, THREE.Mesh>()
    const events: LayerPointer[] = []
    const grabbing = new Set<string>()
    const off = new Map<string, () => void>()
    layers.setKinds(
      kinds(
        ...names.map((name): [string, Attach] => [
          'note',
          (layer, ctx) => {
            const handle = ball(0, 0, 0)
            layer.group.add(handle)
            layer.targets.add(handle)
            balls.set(name, handle)
            off.set(
              name,
              layer.onPointer((e) => {
                heard.push(`${name} ${ctx.item.id} ${e.type}`)
                events.push(e)
                if (e.type === 'down' && grabbing.has(name)) e.capture()
              })
            )
            return () => void heard.push(`${name} ${ctx.item.id} detached`)
          }
        ])
      )
    )
    return { heard, events, grabbing, off, balls }
  }

  test('a layer that captures a press is the only one to hear the pointer until the up', () => {
    const layers = new SceneLayers(project, redraw)
    const { heard, grabbing } = grabbers(layers, 'a', 'b')
    layers.show(note, new THREE.Group())
    layers.show({ ...note, id: 'ideas' }, new THREE.Group())
    expect(layers.holds).toBeNull()
    grabbing.add('a')
    layers.pointer('todo', event('down'), downTheZ(0, 0))
    // The press itself has reached all of them.
    expect(heard.splice(0)).toEqual(['a todo down', 'b todo down'])
    expect(layers.holds).toBe('todo')
    layers.pointer('ideas', event('move'), downTheZ(0, 0))
    layers.pointer('todo', event('move'), downTheZ(0, 0))
    layers.pointer('todo', event('up'), downTheZ(0, 0))
    expect(heard.splice(0)).toEqual(['a todo move', 'a todo up'])
    expect(layers.holds).toBeNull()
    layers.pointer('todo', event('move'), downTheZ(0, 0))
    expect(heard).toEqual(['a todo move', 'b todo move'])
  })

  test.each([
    ['the first', 'a'],
    ['the second', 'b']
  ])('of two layers whose targets overlap, only the nearer has a target, and only it can capture: %s', (_which, near) => {
    const layers = new SceneLayers(project, redraw)
    const { heard, events, grabbing, balls } = grabbers(layers, 'a', 'b')
    layers.show(note, new THREE.Group())
    balls.get(near)!.position.z = 3
    const told = () => events.splice(0).map((e) => e.target)
    const expected = ['a', 'b'].map((name) => (name === near ? balls.get(name)! : null))
    layers.pointer('todo', event('move'), downTheZ(0, 0))
    expect(told()).toEqual(expected)
    // Both try. The one with no target is refused, as its listener's fault, and the other holds the press.
    grabbing.add('a').add('b')
    layers.pointer('todo', event('down'), downTheZ(0, 0))
    expect(told()).toEqual(expected)
    expect(logged.mock.calls.map((call: unknown[]) => (call[0] as Error).message)).toEqual(["capture() is for a press on one of the layer's targets, and this one is on none"])
    heard.length = 0
    layers.pointer('todo', event('move'), downTheZ(0, 0))
    expect(heard).toEqual([`${near} todo move`])
  })

  test('the target of a layer that does not listen takes nothing from one that does', () => {
    const layers = new SceneLayers(project, redraw)
    const { events, balls, off } = grabbers(layers, 'a', 'b')
    layers.show(note, new THREE.Group())
    balls.get('b')!.position.z = 3
    off.get('b')!()
    layers.pointer('todo', event('move'), downTheZ(0, 0))
    expect(events.map((e) => e.target)).toEqual([balls.get('a')])
  })

  test('capture is for the listener that is handed the press, as it is handed it', () => {
    const layers = new SceneLayers(project, redraw)
    const { events } = grabbers(layers, 'a')
    layers.show(note, new THREE.Group())
    layers.pointer('todo', event('down'), downTheZ(0, 0))
    layers.pointer('todo', event('move'), downTheZ(0, 0))
    const [down, move] = events as [LayerPointer, LayerPointer]
    expect(move).not.toHaveProperty('capture')
    expect(() => down.type === 'down' && down.capture()).toThrow('capture() is for the listener that is handed the press, as it is handed it')
    expect(layers.holds).toBeNull()
  })

  test('capture() throws for a press that is on none of the layer’s targets, and nothing is held', () => {
    const layers = new SceneLayers(project, redraw)
    const said: string[] = []
    layers.setKinds(
      kinds([
        'note',
        (layer) => {
          layer.onPointer((e) => {
            if (e.type !== 'down') return
            expect(e.target).toBeNull()
            try {
              e.capture()
            } catch (error) {
              said.push((error as Error).message)
            }
          })
          return () => {}
        }
      ])
    )
    layers.show(note, new THREE.Group())
    layers.pointer('todo', event('down'), downTheZ(0, 0))
    expect(said).toEqual(["capture() is for a press on one of the layer's targets, and this one is on none"])
    expect(layers.holds).toBeNull()
  })

  test('a capture that is cancelled ends with a cancel, with nothing under the pointer and the line it last had', () => {
    const layers = new SceneLayers(project, redraw)
    const { heard, events, grabbing, balls } = grabbers(layers, 'a', 'b')
    layers.show(note, new THREE.Group())
    expect(layers.cancel()).toBe(false)
    grabbing.add('b')
    balls.get('b')!.position.z = 3
    layers.pointer('todo', event('down'), downTheZ(0, 0))
    layers.pointer('todo', { type: 'move', ref: 'todo/title', point: [1, 2, 3] }, downTheZ(7, 8))
    heard.length = 0
    expect(layers.cancel()).toBe(true)
    expect(layers.cancel()).toBe(false)
    expect(heard).toEqual(['b todo cancel'])
    expect(events.at(-1)).toEqual({ type: 'cancel', ref: null, point: null, target: null, ray: { origin: [7, 8, 100], direction: [0, 0, -1] } })
    expect(layers.holds).toBeNull()
  })

  test('a layer that goes while it holds the pointer is told cancel before it is detached', () => {
    const layers = new SceneLayers(project, redraw)
    const { heard, grabbing } = grabbers(layers, 'a')
    layers.show(note, new THREE.Group())
    grabbing.add('a')
    layers.pointer('todo', event('down'), downTheZ(0, 0))
    heard.length = 0
    layers.hide('todo')
    expect(heard).toEqual(['a todo cancel', 'a todo detached'])
    expect(layers.holds).toBeNull()
  })

  test('a capture whose listener stops listening still ends at the up', () => {
    const layers = new SceneLayers(project, redraw)
    const { grabbing, off } = grabbers(layers, 'a')
    layers.show(note, new THREE.Group())
    grabbing.add('a')
    layers.pointer('todo', event('down'), downTheZ(0, 0))
    off.get('a')!()
    layers.pointer('todo', event('up'), downTheZ(0, 0))
    expect(layers.holds).toBeNull()
  })

  test('a listener that throws is logged', () => {
    const layers = new SceneLayers(project, redraw)
    layers.setKinds(
      kinds(['note', (layer) => (layer.onPointer(() => {
        throw new Error('no')
      }), () => {})])
    )
    layers.show(note, new THREE.Group())
    expect(() => layers.pointer('todo', { type: 'up', ref: null, point: null }, downTheZ(0, 0))).not.toThrow()
    expect(logged).toHaveBeenCalled()
  })

  test('redraw asks the scene to draw, while the layer is there', () => {
    const layers = new SceneLayers(project, redraw)
    let layer!: Layer
    layers.setKinds(kinds(['note', (given) => ((layer = given), () => {})]))
    layers.show(note, new THREE.Group())
    redraw.mockClear()
    layer.redraw()
    expect(redraw).toHaveBeenCalledTimes(1)
    layers.hide('todo')
    redraw.mockClear()
    layer.redraw()
    expect(redraw).not.toHaveBeenCalled()
  })
})

describe('the layers the toolkits registered', () => {
  test('are listed by kind, each with its toolkit, and a toolkit that is released takes its own away', () => {
    const heard = vi.fn()
    uiLayers.subscribe(heard)
    const one = recorded()
    const two = recorded()
    uiLayers.add('kit', 'note', one.attach)
    uiLayers.add('other', 'note', two.attach)
    expect(uiLayers.byKind()).toEqual(new Map([['note', [{ toolkit: 'kit', attach: one.attach }, { toolkit: 'other', attach: two.attach }]]]))
    uiLayers.remove('kit')
    expect(uiLayers.byKind()).toEqual(new Map([['note', [{ toolkit: 'other', attach: two.attach }]]]))
    expect(heard).toHaveBeenCalledTimes(3)
  })

  test('a layer removed on release is detached from the scenes that drew it', () => {
    const layers = new SceneLayers(project, redraw)
    const { attach, detached } = recorded()
    uiLayers.add('kit', 'note', attach)
    const off = uiLayers.subscribe(() => layers.setKinds(uiLayers.byKind()))
    layers.setKinds(uiLayers.byKind())
    layers.show(note, new THREE.Group())
    uiLayers.remove('kit')
    off()
    expect(detached).toEqual(['todo'])
    expect(layers.count('todo')).toBe(0)
  })
})
