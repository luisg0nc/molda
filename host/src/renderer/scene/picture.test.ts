// A picture of a 3D view, with no WebGL, as in a test: what the scene off the screen draws and from where. The reading
// of its pixels, which needs WebGL, is left to the e2e spec.

import { type Legend, type Mark, ORIGIN, type Stage } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ContentAnswer } from '../../shared/bridge'
import type { ItemState } from '../../shared/items'
import { LEGEND_BOX } from '../../shared/legend'
import type { LookRequest } from '../../shared/look'
import type { RefMap } from '../../shared/refMap'
import { square, testGlb } from '../../test/glb'
import { alternates } from '../state/alternates'
import { pngOf } from '../../test/png'
import { buildActions, buildsStore } from '../state/builds'
import { markActions, marksStore } from '../state/marks'
import { selectionActions, selectionStore } from '../state/selection'
import { actions } from '../state/store'
import { uiViews } from '../toolkits/views'
import { parseGlb } from './content'
import { sceneControls } from './controls'
import { assemblyExplode } from '../state/assemblyExplode'
import { assemblySwitches } from '../state/assemblySwitches'
import { uiLayers } from './layers'
import type { Mesh } from 'three'
import { partsExplode } from '../state/partsExplode'
import { section } from '../state/section'
import { NO_SIZES, pressFace, sizes } from '../state/sizes'
import type { FaceHit } from './measure'
import { drawLabels, drawLegends, type Pen, type PictureDeps, scenePicture } from './picture'
import { FOV, type Scene } from './Scene'

const refs: RefMap = { format: 1, nodes: { body: 'body', title: 'title' }, ranges: [] }
const glb = () => testGlb([{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }], [[square(40, 0)], [square(10, 4, 0, 10)]])

const item = (id: string, x = 0, over: Partial<ItemState> = {}): ItemState => ({
  id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: { ...ORIGIN, position: [x, 0, 0] }, placedWith: null, state: 'ready', views: [{ id: 'scene', name: '3D' }], ...over
})
const items = [item('todo'), item('ideas', 60), item('gone', 0, { state: 'folder-missing', problem: 'The folder gone is not there.' })]

const request = (over: Partial<LookRequest> = {}): LookRequest => ({
  projectId: 'p1', view: 'assembly', ref: null, camera: null, size: { width: 1000, height: 625 }, options: {}, timeoutMs: 15_000, ...over
})

let content: (itemId: string) => Promise<ContentAnswer>
/** What each layer did, in order. */
let happened: string[]

beforeEach(() => {
  uiViews.reset()
  uiLayers.reset()
  assemblySwitches.reset()
  assemblyExplode.reset()
  actions.reset()
  actions.openProject({ id: 'p1', dir: '/projects/lamp', name: 'lamp' })
  selectionStore.setState({ selection: { refs: [], from: 'person' } })
  markActions.reset()
  happened = []
  content = async (id) => ({ ok: true, glb: id, refs, version: '1' })
  vi.stubGlobal('window', { molda: { scene: { content: (_project: string, id: string) => content(id), onChanged: () => () => {} } } })
  uiViews.stand('example', { state: 'loaded' })
  uiLayers.add('example', 'note', (_layer, { item }) => (happened.push(`attach ${item.id}`), () => void happened.push(`detach ${item.id}`)))
})
afterEach(() => vi.unstubAllGlobals())

const PNG = pngOf(1000, 625)

interface Gradient {
  from: [number, number]
  to: [number, number]
  stops: Array<[number, string]>
  addColorStop(at: number, colour: string): void
}

/**
 * A 2D context that keeps what is painted on it: each filled rectangle with its fill, and the words. There is no canvas
 * in a test; the e2e specs paint on a real one.
 */
function recorder() {
  const fills: Array<{ x: number; y: number; w: number; h: number; style: string | Gradient }> = []
  const texts: string[] = []
  const scales: number[] = []
  const pen = {
    fillStyle: '' as string | Gradient,
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: 'alphabetic',
    save: () => {},
    restore: () => {},
    scale: (x: number) => void scales.push(x),
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ x, y, w, h, style: pen.fillStyle })
    },
    strokeRect: () => {},
    fillText: (text: string) => void texts.push(text),
    // 6 pixels to a character, as near as the legend's faces are.
    measureText: (text: string) => ({ width: text.length * 6 }),
    createLinearGradient(x0: number, y0: number, x1: number, y1: number): Gradient {
      const made: Gradient = { from: [x0, y0], to: [x1, y1], stops: [], addColorStop: (at, colour) => void made.stops.push([at, colour]) }
      return made
    }
  }
  return Object.assign(pen as unknown as Pen, { fills, scales, words: () => texts })
}

/** Takes a picture, reading the scene with `look` where there would be pixels. */
async function pictured(asked: LookRequest, look: (scene: Scene) => void = () => {}, signal: AbortSignal = new AbortController().signal) {
  const deps: PictureDeps = { load: async () => parseGlb(glb()), read: async (scene) => (look(scene), PNG) }
  return scenePicture(asked, items, signal, deps)
}

describe('a picture of a 3D view', () => {
  test('of the Assembly draws the items, the selection and the layers, then lets the scene go', async () => {
    selectionStore.setState({ selection: { refs: ['todo/title'], from: 'agent' } })
    const picture = await pictured(request(), (scene) => {
      expect(scene.status().drawn).toEqual(['todo', 'ideas'])
      expect(scene.layerCount('todo')).toBe(1)
      expect(scene.highlighted()).toEqual(['todo/title'])
      // All of it is framed.
      expect(scene.camera().target[0]).toBeCloseTo(30)
      expect(happened).toEqual(['attach todo', 'attach ideas'])
    })
    expect(picture).toEqual({ data: PNG, mimeType: 'image/png', width: 1000, height: 625, notDrawn: [{ id: 'gone', problem: 'The folder gone is not there' }] })
    expect(happened).toEqual(['attach todo', 'attach ideas', 'detach todo', 'detach ideas'])
  })

  test('draws the pins of the open marks, each at its place on its item', async () => {
    const mark = (id: string, item: string, status: Mark['status'] = 'sent'): Mark => ({
      id, item, kind: 'pin', note: '', status, by: 'agent', madeAt: '', anchor: { in: 'scene', ref: null, point: [1, 2, 3] }
    })
    marksStore.setState({ list: [mark('1', 'todo'), mark('2', 'ideas'), mark('3', 'todo', 'resolved'), mark('4', 'gone')] })
    await pictured(request(), (scene) =>
      expect(scene.pins()).toEqual([
        { id: '1', point: [1, 2, 3] },
        { id: '2', point: [61, 2, 3] }
      ])
    )
  })

  describe('and alternates', () => {
    beforeEach(() => {
      content = async (id) => ({ ok: true, glb: id, refs, version: '1', alternates: [{ ok: true, name: 'flat', label: 'As printed', glb: 'flat', version: 'f' }] })
      uiLayers.reset()
      uiLayers.add('example', 'note', (_layer, ctx) => (happened.push(`attach ${ctx.item.id} ${ctx.alternate}`), () => {}))
    })
    afterEach(() => alternates.reset())

    test("draws the main content whatever the person's own view is switched to, and says which that is while it is on screen", async () => {
      alternates.set('p1', 'todo', 'flat')
      alternates.drawnOnScreen('p1', 'todo', 'flat')
      const alone = await pictured(request({ view: 'todo/scene' }), (scene) => expect(scene.alternates()).toEqual([]))
      expect(alone.looking).toBe('flat')
      const assembly = await pictured(request(), (scene) => expect(scene.alternates()).toEqual([]))
      expect(assembly).not.toHaveProperty('looking')
      expect(await pictured(request({ view: 'todo/scene', bare: true }))).not.toHaveProperty('looking')
      expect(happened.filter((one) => one.startsWith('attach')).every((one) => one.endsWith('null'))).toBe(true)
    })

    test('says nothing of the person where their view is on the main content', async () => {
      alternates.drawnOnScreen('p1', 'todo', null)
      expect(await pictured(request({ view: 'todo/scene' }))).not.toHaveProperty('looking')
    })

    test("says nothing of a choice whose view is not on screen, nor of another item's that is", async () => {
      alternates.set('p1', 'todo', 'flat')
      expect(await pictured(request({ view: 'todo/scene' }))).not.toHaveProperty('looking')
      alternates.drawnOnScreen('p1', 'ideas', 'flat')
      expect(await pictured(request({ view: 'todo/scene' }))).not.toHaveProperty('looking')
    })

    test('draws the one it is asked for, with no selection and no pins, and tells its layers', async () => {
      selectionStore.setState({ selection: { refs: ['todo'], from: 'agent' } })
      const picture = await pictured(request({ view: 'todo/scene', alternate: 'flat' }), (scene) => {
        expect(scene.alternates()).toEqual([{ item: 'todo', name: 'flat', label: 'As printed' }])
        expect(scene.highlighted()).toEqual([])
      })
      expect(picture).not.toHaveProperty('looking')
      expect(happened).toContain('attach todo flat')
      // The person's own view is left as it was.
      expect(alternates.get('p1', 'todo')).toBeNull()
    })

    test('refuses one that is there no more, rather than picture the main content as it', async () => {
      await expect(pictured(request({ view: 'todo/scene', alternate: 'open' }))).rejects.toThrow('todo/scene cannot be pictured: its build has no alternate "open" now.')
    })
  })

  describe('and scene controls', () => {
    afterEach(() => sceneControls.reset())

    test("draws none of the window's when it is asked for none", async () => {
      sceneControls.set('p1', 'todo', { hidden: ['todo/title'] })
      await pictured(request(), (scene) => expect(scene.draws('todo/title')).toBe(true))
    })

    test("draws those it is asked for, in its own scene alone: the window's stay as they are", async () => {
      sceneControls.set('p1', 'ideas', { hidden: ['ideas/title'] })
      const before = sceneControls.of('p1')
      await pictured(request({ controls: { todo: { hidden: ['todo/title'] } } }), (scene) => {
        expect(scene.draws('todo/title')).toBe(false)
        expect(scene.draws('ideas/title')).toBe(true)
      })
      expect(sceneControls.of('p1')).toEqual(before)
    })

    test("hands its layers its own, which are fixed: a change of the window's during it is not told", async () => {
      sceneControls.set('p1', 'ideas', { hidden: ['ideas/title'] })
      const read = new Map<string, () => unknown>()
      const heard = vi.fn()
      uiLayers.reset()
      uiLayers.add('example', 'note', (_layer, { item, controls }) => {
        read.set(item.id, controls.get)
        controls.on(heard)
        return () => {}
      })
      await pictured(request({ controls: { todo: { hidden: ['todo/title'] } } }), () => {
        sceneControls.set('p1', 'todo', { hidden: ['todo/body'] })
        expect(read.get('todo')!()).toEqual({ clip: null, offsets: {}, hidden: ['todo/title'] })
        expect(read.get('ideas')!()).toEqual({ clip: null, offsets: {}, hidden: [] })
      })
      expect(heard).not.toHaveBeenCalled()
    })
  })

  describe("and the person's view tools", () => {
    afterEach(() => {
      section.reset()
      partsExplode.reset()
      sizes.reset()
      sceneControls.reset()
    })
    const cutIn = (scene: Scene): unknown => (scene as unknown as { cut: unknown }).cut

    test("draws the view's Section in the agent's own look alone, and says where it cuts and what it leaves whole", async () => {
      section.set('p1', 'assembly', { on: true, axis: 'x', at: { x: 10 }, flip: true, whole: ['ideas'] })
      let drawn: unknown = 'not read'
      const own = await pictured(request({ own: true }), (scene) => (drawn = cutIn(scene)))
      expect(drawn).toEqual({ axis: 'x', at: 10, flip: true, whole: ['ideas'] })
      expect(own.tools).toEqual({ section: { axis: 'x', at: 10, flip: true, whole: ['ideas'] } })
      // Held within what is drawn, as the window holds it.
      section.set('p1', 'assembly', { at: { x: 500 } })
      expect((await pictured(request({ own: true }))).tools?.section?.at).toBe(80)
      // A toolkit's look, a picture the app takes for itself and one of an item whose view has none: no cut.
      for (const asked of [request(), request({ own: true, bare: true }), request({ own: true, view: 'todo/scene' })]) {
        const answer = await pictured(asked, (scene) => (drawn = cutIn(scene)))
        expect(drawn).toBeNull()
        expect(answer.tools).toBeUndefined()
      }
      // An item's own view has a Section of its own.
      section.set('p1', 'todo', { on: true, axis: 'z', at: { z: 2 }, flip: false, whole: [] })
      expect((await pictured(request({ own: true, view: 'todo/scene' }))).tools?.section).toEqual({ axis: 'z', at: 2, flip: false, whole: [] })
    })

    test("draws an item's parts moved apart by its Explode, in its view and the Assembly, and says which; never another's offsets", async () => {
      partsExplode.set('p1', 'todo', { on: true })
      partsExplode.move('p1', 'todo', { 'todo/title': [0, 0, 30] })
      const offsets = (scene: Scene): unknown => (scene as unknown as { dressed: Record<string, { offsets: unknown }> }).dressed.todo?.offsets
      let drawn: unknown
      expect((await pictured(request({ own: true, view: 'todo/scene' }), (scene) => (drawn = offsets(scene)))).tools).toEqual({ apart: ['todo'] })
      expect(drawn).toEqual({ 'todo/title': [0, 0, 30] })
      expect((await pictured(request({ own: true }), (scene) => (drawn = offsets(scene)))).tools).toEqual({ apart: ['todo'] })
      expect(drawn).toEqual({ 'todo/title': [0, 0, 30] })
      await pictured(request(), (scene) => (drawn = offsets(scene)))
      expect(drawn ?? {}).toEqual({})
      // Offsets a toolkit set turn it off: they are not the person's Explode.
      sceneControls.set('p1', 'todo', { offsets: { 'todo/title': [0, 0, 9] } })
      expect((await pictured(request({ own: true, view: 'todo/scene' }), (scene) => (drawn = offsets(scene)))).tools).toBeUndefined()
      expect(drawn ?? {}).toEqual({})
    })

    test('says the sizes the person took in the view, in words, with each end by its ref or its item', async () => {
      const face = (over: Partial<FaceHit>): FaceHit => ({
        item: 'todo', ref: 'todo/F1', part: 'todo/body', build: 1, point: [0, -10, 0], surface: { type: 'plane', at: [0, -10, 0], normal: [0, -1, 0] },
        alternate: false, mesh: {} as Mesh, triangles: [0], ...over
      })
      const frameOf = (one: string) => items.find((it) => it.id === one)?.frame ?? null
      const first = pressFace(NO_SIZES, face({}), frameOf, 1)!
      const both = pressFace(first, face({ item: 'ideas', ref: null, part: 'ideas/body', point: [0, 10, 0], surface: { type: 'plane', at: [0, 10, 0], normal: [0, 1, 0] } }), frameOf, 2)!
      sizes.put('p1', 'assembly', both)
      expect((await pictured(request({ own: true }))).tools).toEqual({ sizes: ['Distance from todo/F1 to a face of ideas: ≈ 20.0 mm'] })
      expect((await pictured(request())).tools).toBeUndefined()
      expect((await pictured(request({ own: true, view: 'todo/scene' }))).tools).toBeUndefined()
    })
  })

  test('tells each layer the newest good build of its item, which is fixed', async () => {
    const built = (good: number) => buildsStore.setState({ items: { todo: { item: 'todo', status: 'ok', number: good, stale: false, good } } })
    built(3)
    const read = new Map<string, () => unknown>()
    const heard = vi.fn()
    uiLayers.reset()
    uiLayers.add('example', 'note', (_layer, ctx) => {
      read.set(ctx.item.id, () => ctx.build)
      ctx.onBuild(heard)
      return () => {}
    })
    try {
      await pictured(request(), () => {
        built(4)
        expect(read.get('todo')!()).toEqual({ number: 3 })
        expect(read.get('ideas')!()).toBeNull()
      })
      expect(heard).not.toHaveBeenCalled()
    } finally {
      buildActions.reset()
    }
  })

  test('that the app takes for itself shows no selection and no marks', async () => {
    selectionStore.setState({ selection: { refs: ['todo/title'], from: 'agent' } })
    marksStore.setState({ list: [{ id: '1', item: 'todo', kind: 'pin', note: '', status: 'sent', by: 'agent', madeAt: '', anchor: { in: 'scene', ref: null, point: [1, 2, 3] } }] })
    await pictured(request({ bare: true }), (scene) => {
      expect(scene.status().drawn).toEqual(['todo', 'ideas'])
      expect(scene.highlighted()).toEqual([])
      expect(scene.pins()).toEqual([])
    })
  })

  test('is of the size asked, and 16:10', async () => {
    await pictured(request(), (scene) => {
      const at = scene.screenPoint('todo')!
      expect(at.x).toBeLessThan(1000)
      expect(at.y).toBeLessThan(625)
      expect(scene.screenPoint('ideas')!.x).toBeLessThan(1000)
    })
  })

  test("of an item's 3D view draws that item alone", async () => {
    await pictured(request({ view: 'ideas/scene' }), (scene) => expect(scene.status().drawn).toEqual(['ideas']))
  })

  test('frames a ref', async () => {
    await pictured(request({ ref: 'ideas/title' }), (scene) => {
      const at = scene.screenPoint('ideas/title')!
      expect(at.x).toBeCloseTo(500, 0)
      expect(at.y).toBeCloseTo(312.5, 0)
    })
  })

  test('looks from the camera asked, with the field of view of every scene', async () => {
    await pictured(request({ camera: { position: [0, -300, 100], target: [10, 20, 0] } }), (scene) =>
      expect(scene.camera()).toEqual({ position: [0, -300, 100], target: [10, 20, 0], fov: FOV })
    )
  })

  test.each<[string, Partial<LookRequest>, string]>([
    ["an item's 3D view that draws nothing", { view: 'gone/scene' }, 'gone/scene cannot be pictured: Nothing to draw (The folder gone is not there).'],
    ['a ref of which nothing is drawn', { ref: 'gone' }, 'gone cannot be framed in assembly: nothing of it is drawn.']
  ])('is refused for %s', async (_name, over, words) => {
    await expect(pictured(request(over))).rejects.toThrow(new Error(words))
  })

  test('is refused when nothing at all can be drawn', async () => {
    content = async () => ({ ok: false, problem: 'the .glb is not a glTF binary' })
    await expect(pictured(request())).rejects.toThrow(new Error('assembly cannot be pictured: nothing in it can be drawn.'))
  })

  test('draws what it can: one item whose content is refused costs no other', async () => {
    content = async (id) => (id === 'ideas' ? { ok: false, problem: 'it is too large' } : { ok: true, glb: id, refs, version: '1' })
    await pictured(request(), (scene) => expect(scene.status().drawn).toEqual(['todo']))
  })

  test('says which items it left out, with why, and nothing when it draws them all', async () => {
    content = async (id) => (id === 'ideas' ? { ok: false, problem: 'it is too large.' } : { ok: true, glb: id, refs, version: '1' })
    expect((await pictured(request())).notDrawn).toEqual([
      { id: 'ideas', problem: 'it is too large' },
      { id: 'gone', problem: 'The folder gone is not there' }
    ])
    content = async (id) => ({ ok: true, glb: id, refs, version: '1' })
    expect((await pictured(request({ view: 'todo/scene' }))).notDrawn).toEqual([])
  })

  test('is given up when the time is, and the scene let go', async () => {
    content = (id) => (id === 'ideas' ? new Promise(() => {}) : Promise.resolve({ ok: true, glb: id, refs, version: '1' }))
    const time = new AbortController()
    const taken = expect(pictured(request(), () => {}, time.signal)).rejects.toThrow('assembly did not give a picture in 15 s.')
    await new Promise((done) => setTimeout(done, 20))
    expect(happened).toEqual(['attach todo'])
    time.abort()
    await taken
    expect(happened).toEqual(['attach todo', 'detach todo'])
  })

  describe('with an item that stands on another', () => {
    const list = [item('todo'), item('s1', 0, { placedWith: 'todo' })]
    const drawnIn = async (over: Partial<LookRequest> = {}): Promise<string[]> => {
      let drawn: string[] = []
      await scenePicture(request(over), list, new AbortController().signal, {
        load: async () => parseGlb(glb()),
        read: async (scene) => ((drawn = scene.status().drawn), PNG)
      })
      return drawn
    }

    test('of the Assembly leaves it out until the person switches it on there', async () => {
      expect(await drawnIn()).toEqual(['todo'])
      assemblySwitches.set('p1', 's1', true)
      expect(await drawnIn()).toEqual(['todo', 's1'])
      // A picture MOLDA takes for itself has nothing of what the person switched.
      expect(await drawnIn({ bare: true })).toEqual(['todo'])
    })

    test('says which of them the Assembly drew', async () => {
      const said = async (view = 'assembly'): Promise<unknown> =>
        (await scenePicture(request({ view }), list, new AbortController().signal, { load: async () => parseGlb(glb()), read: async () => PNG })).followers
      expect(await said()).toBeUndefined()
      assemblySwitches.set('p1', 's1', true)
      expect(await said()).toEqual(['s1'])
      expect(await said('s1/scene')).toBeUndefined()
    })

    test("of an Assembly the person exploded is exploded in the agent's own look, and says so; no other picture is, nor an item alone", async () => {
      const taken = async (over: Partial<LookRequest> = {}): Promise<{ x: number; exploded?: string }> => {
        let x = 0
        const answer = await scenePicture(request(over), items, new AbortController().signal, {
          load: async () => parseGlb(glb()),
          read: async (scene) => ((x = scene.camera().target[0]), PNG)
        })
        return { x, ...(answer.tools?.exploded ? { exploded: answer.tools.exploded } : {}) }
      }
      const before = await taken({ own: true })
      expect(before).toEqual({ x: before.x })
      assemblyExplode.set('p1', { on: true, amount: 1 })
      const after = await taken({ own: true })
      // Items at 0, 60 and (not drawn, but placed) 0: the middle is 20, so the first goes 20 left and the other 40
      // right, and the middle of what is framed moves by 10.
      expect(after.exploded).toBe('middle')
      expect(after.x).toBeCloseTo(before.x + 10, 3)
      expect(await taken({ own: true, bare: true })).toEqual(before)
      // A toolkit's look draws what it asked for alone.
      expect(await taken()).toEqual(before)
      expect((await taken({ own: true, view: 'ideas/scene' })).exploded).toBeUndefined()
      assemblyExplode.set('p1', { way: 'y' })
      expect((await taken({ own: true })).exploded).toBe('y')
    })

    test('leaves out an item the person switched off, and says which; one the app takes for itself has it', async () => {
      const taken = (over: Partial<LookRequest> = {}) =>
        scenePicture(request(over), list, new AbortController().signal, { load: async () => parseGlb(glb()), read: async () => PNG })
      assemblySwitches.set('p1', 'todo', false)
      assemblySwitches.set('p1', 's1', true)
      expect((await taken()).hidden).toEqual(['todo'])
      expect(await drawnIn()).toEqual(['s1'])
      expect(await drawnIn({ bare: true })).toEqual(['todo'])
      expect((await taken({ bare: true })).hidden).toBeUndefined()
    })

    test('of an Assembly with everything switched off says that', async () => {
      assemblySwitches.set('p1', 'todo', false)
      await expect(drawnIn()).rejects.toThrow('assembly cannot be pictured: every item in it is switched off.')
    })

    test('of its own view draws it', async () => {
      expect(await drawnIn({ view: 's1/scene' })).toEqual(['s1'])
    })
  })

  describe('with a reference', () => {
    const list = [item('todo'), item('rig', 0, { reference: true })]
    const taken = (over: Partial<LookRequest> = {}) =>
      scenePicture(request(over), list, new AbortController().signal, { load: async () => parseGlb(glb()), read: async (scene) => ((drawn = scene.status().drawn), PNG) })
    let drawn: string[] = []

    test('of the Assembly leaves it out until the person switches it on there, and a bare picture never has it', async () => {
      const first = await taken()
      expect(drawn).toEqual(['todo'])
      // It began off: that is no switching off, so the answer does not say the person did it.
      expect(first.hidden).toBeUndefined()
      expect(first.references).toBeUndefined()
      assemblySwitches.set('p1', 'rig', true)
      await taken()
      expect(drawn).toEqual(['todo', 'rig'])
      const bare = await taken({ bare: true })
      expect(drawn).toEqual(['todo'])
      expect(bare.references).toBeUndefined()
    })

    test('says that the Assembly drew it, and no other item is named as a reference', async () => {
      assemblySwitches.set('p1', 'rig', true)
      expect((await taken()).references).toEqual(['rig'])
      // Its own view is of it alone, and names nothing.
      expect((await taken({ view: 'rig/scene' })).references).toBeUndefined()
    })

    test('switched on and then off again is named as switched off, like any other item the person switched off', async () => {
      assemblySwitches.set('p1', 'rig', true)
      assemblySwitches.set('p1', 'rig', false)
      const answer = await taken()
      expect(answer.hidden).toEqual(['rig'])
      expect(answer.references).toBeUndefined()
    })

    test('an Assembly of nothing but references says that nothing in it can be drawn, not that the person switched them off', async () => {
      const only = [item('rig', 0, { reference: true })]
      await expect(scenePicture(request(), only, new AbortController().signal, { load: async () => parseGlb(glb()), read: async () => PNG })).rejects.toThrow(
        'assembly cannot be pictured: nothing in it can be drawn.'
      )
    })

    test('its own view draws it, switch or none', async () => {
      await taken({ view: 'rig/scene' })
      expect(drawn).toEqual(['rig'])
    })
  })

  describe('and legends', () => {
    const legend: Legend = {
      label: 'Height',
      unit: 'mm',
      min: 0,
      max: 42,
      ramp: [{ at: 0, colour: '#1b1f5e' }, { at: 1, colour: '#f4e76e' }],
      marks: [{ value: 21, label: 'Limit' }],
      note: 'Estimate: from a coarse sample'
    }
    const withLegends = (...ids: string[]): void => {
      content = async (id) => ({ ok: true, glb: id, refs, version: '1', ...(ids.includes(id) ? { legend } : {}) })
    }

    /** What is painted over a picture of this size, which is read as `scale` pixels to one of the view. */
    async function painted(asked: LookRequest, scale = 1) {
      const pen = recorder()
      const { width, height } = asked.size
      await scenePicture(asked, items, new AbortController().signal, {
        load: async () => parseGlb(glb()),
        read: async (_scene, _size, over) => (over(pen, width * scale, height * scale), PNG)
      })
      return pen
    }

    test("paints a content's legend at the lower left, with its ramp and its words", async () => {
      withLegends('todo')
      const pen = await painted(request())
      // The bar: the ramp from min at the bottom to max at the top, in the window's place for it.
      const [bar, ...others] = pen.fills.filter((one) => typeof one.style !== 'string')
      expect(others).toEqual([])
      const ramp = bar!.style as Gradient
      expect(ramp.stops).toEqual([[0, '#1b1f5e'], [1, '#f4e76e']])
      expect(ramp.from[1]).toBeGreaterThan(ramp.to[1])
      expect(bar!).toMatchObject({ x: LEGEND_BOX.left + LEGEND_BOX.pad, w: LEGEND_BOX.barWidth, h: LEGEND_BOX.bar })
      expect(bar!.y + bar!.h).toBeLessThan(625 - LEGEND_BOX.bottom)
      expect(pen.words()).toEqual(['todo', 'Height (mm)', '42.0', '0', 'Limit', 'Estimate: from a coarse', 'sample'])
      // Nothing is painted past the view, nor in its right half.
      for (const { x, y, w, h } of pen.fills) {
        expect(x).toBeGreaterThanOrEqual(LEGEND_BOX.left)
        expect(x + w).toBeLessThanOrEqual(500)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y + h).toBeLessThanOrEqual(625 - LEGEND_BOX.bottom)
      }
    })

    test('paints nothing for content with none', async () => {
      const pen = await painted(request())
      expect(pen.fills).toEqual([])
      expect(pen.words()).toEqual([])
    })

    test('paints each item’s, the last of the list first', async () => {
      withLegends('todo', 'ideas')
      const pen = await painted(request())
      expect(pen.words().filter((word) => word === 'todo' || word === 'ideas')).toEqual(['ideas', 'todo'])
      const [first, second] = pen.fills.filter((one) => typeof one.style !== 'string')
      expect(second!.x).toBeGreaterThan(first!.x + LEGEND_BOX.barWidth)
    })

    test('paints none for a content the asked controls hide whole', async () => {
      withLegends('todo')
      const pen = await painted(request({ controls: { todo: { hidden: ['todo/body', 'todo/title'] } } }))
      expect(pen.words()).toEqual([])
    })

    test('paints none into a picture the app takes for itself', async () => {
      withLegends('todo')
      expect((await painted(request({ bare: true }))).fills).toEqual([])
    })

    test("paints at the picture's scale: the pixels of the picture to one of the view", async () => {
      withLegends('todo')
      const pen = await painted(request(), 2)
      expect(pen.scales).toEqual([2])
      expect(pen.fills.find((one) => typeof one.style !== 'string')).toMatchObject({ x: LEGEND_BOX.left + LEGEND_BOX.pad, h: LEGEND_BOX.bar })
    })

    test('makes them smaller where the picture has no room for them', () => {
      const pen = recorder()
      const shown = ['a', 'b', 'c'].map((id) => ({ id, legend }))
      drawLegends(pen, { shown, more: 2 }, 400, 250)
      const [fit] = pen.scales
      expect(fit).toBeLessThan(1)
      for (const { x, y, w, h } of pen.fills) {
        expect((x + w) * fit!).toBeLessThanOrEqual(400)
        expect(y * fit!).toBeGreaterThanOrEqual(0)
        expect((y + h) * fit!).toBeLessThanOrEqual(250)
      }
      expect(pen.words()).toContain('and 2 more')
    })
  })

  test('says why where this computer gives no WebGL', async () => {
    await expect(scenePicture(request(), items, new AbortController().signal, { load: async () => parseGlb(glb()) })).rejects.toThrow('WebGL')
  })
})

describe('a staged picture of the Assembly', () => {
  const list = [
    item('todo'),
    item('ideas', 60),
    item('loose', 0, { frame: null }),
    item('s1', 20, { placedWith: 'todo' }),
    item('rig', 80, { reference: true }),
    item('gone', 0, { state: 'folder-missing', problem: 'The folder gone is not there.' })
  ]
  const staged = (stage: Stage, over: Partial<LookRequest> = {}): LookRequest => request({ stage, ...over })
  /** Takes it, reading what the scene drew where there would be pixels. */
  async function taken(asked: LookRequest, look: (scene: Scene) => void = () => {}, pen?: Pen) {
    return scenePicture(asked, list, new AbortController().signal, {
      load: async () => parseGlb(glb()),
      read: async (scene, size, over) => (look(scene), pen && over(pen, size.width, size.height), PNG)
    })
  }

  test('draws only the items of the stage, at the frames the stage puts them at', async () => {
    const picture = await taken(staged({ items: ['ideas', 'todo', 's1'], moves: { ideas: [0, 10, 0], todo: [0, 0, 5] } }), (scene) => {
      expect(scene.status().drawn).toEqual(['ideas', 'todo', 's1'])
      // A move is the item's and goes to what stands on it.
      expect(scene.framesDrawn()).toEqual({ ideas: [60, 10, 0], todo: [0, 0, 5], s1: [20, 0, 5] })
    })
    expect(picture.notDrawn).toEqual([])
  })

  test('draws a reference it names, with no switch of the Assembly read', async () => {
    await taken(staged({ items: ['rig'] }), (scene) => expect(scene.status().drawn).toEqual(['rig']))
  })

  test('hides the refs it hides and highlights its emphasis alone', async () => {
    selectionStore.setState({ selection: { refs: ['ideas/body'], from: 'person' } })
    await taken(staged({ items: ['todo', 'ideas'], hidden: ['todo/title'], emphasis: ['ideas/title'] }), (scene) => {
      expect(scene.draws('todo/title')).toBe(false)
      expect(scene.draws('todo/body')).toBe(true)
      expect(scene.highlighted()).toEqual(['ideas/title'])
    })
  })

  test("hands its layers the stage's controls, with a ref's move turned into the item's frame", async () => {
    const read = new Map<string, () => unknown>()
    uiLayers.reset()
    uiLayers.add('example', 'note', (_layer, { item, controls }) => (read.set(item.id, controls.get), () => {}))
    sceneControls.set('p1', 'todo', { hidden: ['todo/body'] })
    await taken(staged({ items: ['todo', 'ideas'], hidden: ['ideas/body'], moves: { 'todo/title': [0, 0, 5] } }), () => {
      expect(read.get('todo')!()).toEqual({ clip: null, offsets: { 'todo/title': [0, 0, 5] }, hidden: [] })
      expect(read.get('ideas')!()).toEqual({ clip: null, offsets: {}, hidden: ['ideas/body'] })
    })
  })

  test("reads none of the person's switches, Explode, selection, marks or controls, and changes none", async () => {
    selectionStore.setState({ selection: { refs: ['todo/title'], from: 'agent' } })
    marksStore.setState({ list: [{ id: '1', item: 'todo', kind: 'pin', note: '', status: 'sent', by: 'agent', madeAt: '', anchor: { in: 'scene', ref: null, point: [1, 2, 3] } }] })
    assemblyExplode.set('p1', { on: true, amount: 1 })
    assemblySwitches.set('p1', 'ideas', false)
    assemblySwitches.set('p1', 's1', true)
    sceneControls.set('p1', 'todo', { hidden: ['todo/body'] })
    const kept = {
      explode: assemblyExplode.of('p1'),
      switches: [...assemblySwitches.of('p1')],
      selection: selectionActions.get(),
      marks: markActions.all(),
      controls: sceneControls.of('p1')
    }
    const picture = await taken(staged({ items: ['todo', 'ideas'] }), (scene) => {
      expect(scene.framesDrawn()).toEqual({ todo: [0, 0, 0], ideas: [60, 0, 0] })
      expect(scene.highlighted()).toEqual([])
      expect(scene.pins()).toEqual([])
      expect(scene.draws('todo/body')).toBe(true)
    })
    expect(picture).toEqual({ data: PNG, mimeType: 'image/png', width: 1000, height: 625, notDrawn: [] })
    expect({
      explode: assemblyExplode.of('p1'),
      switches: [...assemblySwitches.of('p1')],
      selection: selectionActions.get(),
      marks: markActions.all(),
      controls: sceneControls.of('p1')
    }).toEqual(kept)
  })

  test('says which items it left out, and why, in the order named', async () => {
    const picture = await taken(staged({ items: ['loose', 'todo', 'gone'] }), (scene) => expect(scene.status().drawn).toEqual(['todo']))
    expect(picture.notDrawn).toEqual([
      { id: 'loose', problem: 'not placed' },
      { id: 'gone', problem: 'The folder gone is not there.' }
    ])
  })

  test("adds those the scene could not read to those the stage left out", async () => {
    content = async (id) => (id === 'ideas' ? { ok: false, problem: 'it is too large.' } : { ok: true, glb: id, refs, version: '1' })
    const picture = await taken(staged({ items: ['loose', 'todo', 'ideas'] }))
    expect(picture.notDrawn).toEqual([
      { id: 'loose', problem: 'not placed' },
      { id: 'ideas', problem: 'it is too large' }
    ])
  })

  test('is refused, in its own words, where nothing in it can be drawn', async () => {
    await expect(taken(staged({ items: ['loose', 'gone'] }))).rejects.toThrow(new Error('assembly cannot be pictured: nothing in its stage can be drawn.'))
    await expect(taken(staged({ items: [] }))).rejects.toThrow(new Error('assembly cannot be pictured: nothing in its stage can be drawn.'))
    content = async () => ({ ok: false, problem: 'the .glb is not a glTF binary' })
    await expect(taken(staged({ items: ['todo'] }))).rejects.toThrow(new Error('assembly cannot be pictured: nothing in its stage can be drawn.'))
  })

  test('answers none of what an Assembly of the person says: followers, hidden, references, exploded', async () => {
    assemblyExplode.set('p1', { on: true, amount: 1 })
    assemblySwitches.set('p1', 'todo', false)
    const picture = await taken(staged({ items: ['todo', 's1', 'rig'] }))
    for (const key of ['followers', 'hidden', 'references', 'exploded', 'looking']) expect(picture).not.toHaveProperty(key)
  })

  test('is of the size asked, and looks from the camera asked, with the field of view of every scene', async () => {
    await taken(staged({ items: ['todo', 'ideas'] }, { size: { width: 800, height: 500 }, camera: { position: [0, -300, 100], target: [10, 20, 0] } }), (scene) =>
      expect(scene.camera()).toEqual({ position: [0, -300, 100], target: [10, 20, 0], fov: FOV })
    )
  })

  test('is framed on what it draws where it has no camera, as an unstaged picture is', async () => {
    let unstaged = 0
    await taken(request(), (scene) => (unstaged = scene.camera().target[0]!))
    await taken(staged({ items: ['todo', 'ideas'] }), (scene) => {
      expect(scene.camera().target[0]).toBeCloseTo(unstaged)
      expect(scene.camera().target[0]).toBeCloseTo(30)
    })
    // What is not in the stage is not framed: the middle of the one drawn.
    await taken(staged({ items: ['ideas'] }), (scene) => expect(scene.camera().target[0]).toBeCloseTo(60))
  })

  test('frames a ref, when it is asked to', async () => {
    await taken(staged({ items: ['todo', 'ideas'] }, { ref: 'ideas/title' }), (scene) => {
      const at = scene.screenPoint('ideas/title')!
      expect(at.x).toBeCloseTo(500, 0)
    })
  })

  describe('and labels', () => {
    test('paints the text of each label of a ref that is drawn, and of none that is not', async () => {
      const pen = recorder()
      await taken(
        staged({
          items: ['todo', 'ideas', 'loose'],
          hidden: ['ideas/title', 'ideas/body'],
          labels: [{ ref: 'todo/title', text: 'Lid' }, { ref: 'ideas', text: 'Hidden whole' }, { ref: 'loose', text: 'Not placed' }, { ref: 's1', text: 'Not in it' }]
        }),
        () => {},
        pen
      )
      expect(pen.words()).toEqual(['Lid'])
    })

    test('paints a label on a ref the item names none of, over the item', async () => {
      const pen = recorder()
      await taken(staged({ items: ['todo'], labels: [{ ref: 'todo/unnamed', text: 'X' }] }), () => {}, pen)
      expect(pen.words()).toEqual(['X'])
    })

    test('paints none into an unstaged picture', async () => {
      const pen = recorder()
      await taken(request(), () => {}, pen)
      expect(pen.words()).toEqual([])
    })

    test("paints at the picture's scale", async () => {
      const pen = recorder()
      await scenePicture(staged({ items: ['todo'], labels: [{ ref: 'todo', text: 'Lid' }] }), list, new AbortController().signal, {
        load: async () => parseGlb(glb()),
        read: async (_scene, _size, over) => (over(pen, 2000, 1250), PNG)
      })
      expect(pen.scales).toEqual([2])
    })
  })
})

describe('labels over a picture', () => {
  test('are a card in the raised colour with the ink on it, centred on the point', () => {
    const pen = recorder()
    drawLabels(pen, [{ text: 'Lid', x: 300, y: 200 }], 1, { width: 1000, height: 625 })
    expect(pen.words()).toEqual(['Lid'])
    const [card] = pen.fills
    expect(card!.x + card!.w / 2).toBeCloseTo(300)
    expect(card!.y + card!.h / 2).toBeCloseTo(200)
    // The card is the raised colour, and the words are written in the ink.
    expect(card!.style).toBe('#F8F9F9')
    expect(pen.fillStyle).toBe('#1E2427')
  })

  test('are kept inside the picture, whatever the point', () => {
    const pen = recorder()
    const view = { width: 1000, height: 625 }
    drawLabels(pen, [{ text: 'Left', x: -40, y: -40 }, { text: 'Right and further down', x: 5000, y: 5000 }], 2, view)
    expect(pen.scales).toEqual([2])
    for (const { x, y, w, h } of pen.fills) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(x + w).toBeLessThanOrEqual(view.width)
      expect(y + h).toBeLessThanOrEqual(view.height)
    }
  })

  test('paint nothing when there are none', () => {
    const pen = recorder()
    drawLabels(pen, [], 1, { width: 1000, height: 625 })
    expect(pen.fills).toEqual([])
  })
})
