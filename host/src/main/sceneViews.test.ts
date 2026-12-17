import { NO_CONTROLS, ORIGIN, type SceneControls } from '@molda/sdk'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../shared/items'
import { LOOK_TIMEOUT_MS, type LookRequest } from '../shared/look'
import type { ProjectInfo } from '../shared/project'
import type { ShowRequest } from '../shared/views'
import { pngOf } from '../test/png'
import { type SceneViewsDeps, sceneViews } from './sceneViews'
import { NoAnswer, NotHeard } from './window'

const project: ProjectInfo = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const item = (id: string): ItemState => ({
  id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [{ id: 'scene', name: '3D' }, { id: 'text', name: 'Text' }]
})

let looked: LookRequest[]
let shown: ShowRequest[]
let outcome: unknown

const deps = (over: Partial<SceneViewsDeps> = {}): SceneViewsDeps => {
  looked = []
  shown = []
  outcome = { outcome: 'shown' }
  return {
    items: { list: vi.fn(async () => [item('a'), item('b')]), knows: async (_p, ref) => ref !== 'a/nothing' },
    builds: { latest: () => [] },
    jobs: { last: () => [] },
    captureOptions: () => undefined,
    sessionToolkits: () => undefined,
    look: async (request) => {
      looked.push(request)
      return { picture: { data: pngOf(1280, 800), mimeType: 'image/png', width: 1280, height: 800 } }
    },
    show: async (request) => {
      shown.push(request)
      return outcome as { outcome: 'shown' }
    },
    ...over
  }
}
const going = (): void => {}
const cut: Partial<SceneControls> = { clip: { at: [0, 0, 5], normal: [0, 0, 1] } }
afterEach(() => vi.useRealTimers())

describe('a picture a toolkit asks for', () => {
  test('is answered as a picture, and asks the window with the controls it was given and no other', async () => {
    const views = sceneViews(deps())
    const picture = await views.look(project, { view: 'assembly', controls: { a: cut, b: { hidden: ['b/one'] } } })
    expect(picture).toEqual({ data: pngOf(1280, 800), mimeType: 'image/png', width: 1280, height: 800 })
    expect(picture.data).toBeInstanceOf(Uint8Array)
    expect(looked).toEqual([expect.objectContaining({ view: 'assembly', ref: null, camera: null, controls: { a: cut, b: { hidden: ['b/one'] } } })])
    expect(looked[0].bare).toBeUndefined()
    expect(shown).toEqual([])
  })

  test("with no controls asks for none, nor for the person's view tools, which are the agent's own look's alone", async () => {
    const views = sceneViews(deps())
    await views.look(project, { view: 'a/scene', ref: 'a/one' })
    await views.look(project, { view: 'assembly' })
    await views.look(project, { view: 'assembly', stage: { items: ['a'] } })
    expect(looked.map((one) => one.own)).toEqual([undefined, undefined, undefined])
    expect(looked[0]).not.toHaveProperty('controls')
    expect(looked[0]).toMatchObject({ view: 'a/scene', ref: 'a/one' })
  })

  test.each<[object, string]>([
    [{ view: 'nowhere' }, 'There is no item "nowhere". The items are a, b.'],
    [{ view: 'a/scene', ref: 'a/nothing' }, "a/nothing is not one of a's."],
    [{ view: 'a/text', controls: { a: cut } }, 'a/text is not a 3D view: it takes no controls.'],
    [{ view: 'assembly', controls: { c: cut } }, 'The controls name "c", which is no item. The items are a, b.'],
    [{ view: 'assembly', controls: { a: { clip: { at: [0, 0, 0], normal: [0, 0, 0] } } } }, 'The controls of a: clip.normal is zero, so it points to no side.'],
    [{ view: 'assembly', controls: [] }, 'controls are by item id.'],
    [{ view: 5 }, 'A view and a ref are words of 200 characters at most.'],
    [{ view: 'a', ref: 'x'.repeat(201) }, 'A view and a ref are words of 200 characters at most.']
  ])('is refused for %j, and the window is not asked', async (spec, words) => {
    const views = sceneViews(deps())
    await expect(views.look(project, spec as never)).rejects.toThrow(words)
    expect(looked).toEqual([])
  })

  test("says the window's own words, and gives up at a look's time", async () => {
    await expect(sceneViews(deps({ look: async () => Promise.reject(new NoAnswer('there is no window')) })).look(project, { view: 'assembly' })).rejects.toThrow(
      'assembly was not pictured: there is no window.'
    )
    vi.useFakeTimers()
    const slow = sceneViews(deps({ look: () => new Promise(() => {}) })).look(project, { view: 'assembly' })
    const failed = expect(slow).rejects.toThrow('assembly did not give a picture in 15 s.')
    await vi.advanceTimersByTimeAsync(LOOK_TIMEOUT_MS)
    await failed
  })
})

describe('a staged picture a toolkit asks for', () => {
  const stage = { items: ['a', 'b'], hidden: ['a/one'], moves: { b: [10, 0, 0] as [number, number, number] }, emphasis: ['b'], labels: [{ ref: 'a', text: 'front' }] }
  const camera = { position: [100, 100, 100] as [number, number, number], target: [0, 0, 0] as [number, number, number] }
  const size = { width: 800, height: 500 }

  test('asks the window for the stage, the camera and the size, and answers a picture of that size', async () => {
    const views = sceneViews(deps({ look: async (request) => (looked.push(request), { picture: { data: pngOf(800, 500), mimeType: 'image/png', width: 800, height: 500 } }) }))
    const taken = await views.look(project, { view: 'assembly', stage, camera, size })
    expect(taken).toMatchObject({ mimeType: 'image/png', width: 800, height: 500 })
    expect(looked).toEqual([expect.objectContaining({ view: 'assembly', ref: null, camera, size, stage })])
    expect(looked[0]).not.toHaveProperty('controls')
  })

  test('hands the window a copy of the stage, so that a later change of the toolkit\'s own is not heard', async () => {
    const mine = { items: ['a'] }
    let seen: unknown
    const views = sceneViews(deps({ look: async (request) => ((seen = request.stage), { picture: { data: pngOf(1280, 800), mimeType: 'image/png', width: 1280, height: 800 } }) }))
    await views.look(project, { view: 'assembly', stage: mine })
    expect(seen).toEqual(mine)
    expect(seen).not.toBe(mine)
  })

  test('with neither a camera nor a size asks the usual size, with no camera', async () => {
    await sceneViews(deps()).look(project, { view: 'assembly', stage })
    expect(looked[0]).toMatchObject({ camera: null, size: { width: 1280, height: 800 } })
  })

  test.each<[object, string]>([
    [{ view: 'a/scene', stage }, 'A stage is of the Assembly: give the view assembly.'],
    [{ view: 'todo/scene', stage }, 'A stage is of the Assembly: give the view assembly.'],
    [{ view: 'assembly', stage, controls: { a: cut } }, 'Give a stage or controls, not both.'],
    [{ view: 'assembly', stage, controls: {} }, 'Give a stage or controls, not both.'],
    [{ view: 'assembly', stage: { items: ['c'] } }, 'stage.items[0] is no item of the project'],
    [{ view: 'assembly', stage: { items: ['a'], hidden: ['b/one'] } }, 'stage.hidden[0] is not a ref within an item of stage.items'],
    [{ view: 'assembly', stage: 5 }, 'a stage is an object'],
    [{ view: 'assembly', stage, camera: { position: [1, 1, 1], target: [1, 1, 1] } }, 'camera.position and camera.target are one point'],
    [{ view: 'assembly', stage, camera: { position: [1, 1] , target: [0, 0, 0] } }, 'camera.position'],
    [{ view: 'assembly', stage, size: { width: 100, height: 500 } }, 'size.width is a whole number from 400 to 2000'],
    [{ view: 'assembly', stage, size: { width: 800, height: 500, depth: 1 } }, '"depth" is no field of a size'],
    [{ view: 'assembly', stage, size: 800 }, 'a size is an object with width and height']
  ])('is refused for %j, and the window is not asked', async (spec, words) => {
    await expect(sceneViews(deps()).look(project, spec as never)).rejects.toThrow(words)
    expect(looked).toEqual([])
  })

  test('is refused when nothing of the stage can be drawn, and not when some of it can', async () => {
    const unplaced = { ...item('b'), frame: null }
    const views = sceneViews(deps({ items: { list: async () => [item('a'), unplaced], knows: async () => true } }))
    await expect(views.look(project, { view: 'assembly', stage: { items: ['b'] } })).rejects.toThrow('Nothing in the stage can be drawn. Not drawn: b (not placed).')
    await expect(views.look(project, { view: 'assembly', stage: { items: [] } })).rejects.toThrow('The stage names no item.')
    expect(looked).toEqual([])
    await expect(views.look(project, { view: 'assembly', stage: { items: ['a', 'b'] } })).resolves.toMatchObject({ width: 1280 })
    expect(looked).toHaveLength(1)
  })

  test('is refused when the window left out everything it was to draw', async () => {
    const views = sceneViews(deps({ look: async () => ({ picture: { data: pngOf(1280, 800), mimeType: 'image/png', width: 1280, height: 800 }, notDrawn: [{ id: 'a', problem: 'no scene' }, { id: 'b', problem: 'no scene' }] }) }))
    await expect(views.look(project, { view: 'assembly', stage })).rejects.toThrow('Nothing in the stage can be drawn. Not drawn: a (no scene), b (no scene).')
  })

  test("says the window's words when there is none, and holds the picture to the size asked", async () => {
    await expect(sceneViews(deps({ look: async () => Promise.reject(new NotHeard('there is no window')) })).look(project, { view: 'assembly', stage })).rejects.toThrow(
      'assembly was not pictured: there is no window.'
    )
    // The default size comes back where 800 by 500 was asked: not a picture of this size.
    await expect(sceneViews(deps()).look(project, { view: 'assembly', stage, size })).rejects.toThrow('it is 1280x800, not 800x500')
  })

  test('takes a camera and a size of a look with no stage too, and asks the usual ones of none', async () => {
    const views = sceneViews(deps({ look: async (request) => (looked.push(request), { picture: { data: pngOf(800, 500), mimeType: 'image/png', width: 800, height: 500 } }) }))
    await views.look(project, { view: 'assembly', camera, size })
    expect(looked[0]).toMatchObject({ camera, size })
    expect(looked[0]).not.toHaveProperty('stage')
  })

  test('takes a size of a 3D view or the Assembly alone, as it takes a camera', async () => {
    const views = sceneViews(deps({ look: async (request) => (looked.push(request), { picture: { data: pngOf(800, 500), mimeType: 'image/png', width: 800, height: 500 } }) }))
    await views.look(project, { view: 'a/scene', size })
    expect(looked[0]).toMatchObject({ view: 'a/scene', size })
    await expect(views.look(project, { view: 'a/text', size })).rejects.toThrow('a/text is not a 3D view: it takes no size.')
    await expect(views.look(project, { view: 'a/text', camera })).rejects.toThrow('a/text is not a 3D view: it takes no ref and no camera.')
    expect(looked).toHaveLength(1)
  })

  test('is of the items as the window draws them, whatever the chat was started with', async () => {
    // A chat started before `example` was switched on is given no toolkit: it sees no item. The window draws by `molda.json`.
    const list = vi.fn(async (_project: ProjectInfo, on?: ReadonlySet<string>) => (on ? [] : [item('a'), item('b')]))
    const views = sceneViews(deps({ items: { list, knows: async () => true }, sessionToolkits: () => new Set(['other']) }))
    await expect(views.look(project, { view: 'assembly', stage })).resolves.toMatchObject({ width: 1280 })
    expect(looked).toEqual([expect.objectContaining({ stage })])
    // A look with no stage keeps what it was given.
    await expect(views.look(project, { view: 'a/scene' })).rejects.toThrow('There is no item "a"')
  })
})

describe('what a toolkit shows', () => {
  test('goes where the show tool would, with the controls', async () => {
    const views = sceneViews(deps())
    await views.show(project, { view: 'assembly', ref: 'a/one', controls: { a: cut, b: NO_CONTROLS } }, going)
    expect(shown).toEqual([{ projectId: 'p1', view: 'assembly', ref: 'a/one', how: 'frame', controls: { a: cut, b: NO_CONTROLS } }])
  })

  test('is shown or offered, and is done either way', async () => {
    const views = sceneViews(deps())
    outcome = { outcome: 'offered' }
    await expect(views.show(project, { view: 'a' }, going)).resolves.toBeUndefined()
  })

  test.each<[object, string]>([
    [{ view: 'nowhere' }, 'There is no item "nowhere".'],
    [{ view: 'assembly', controls: { a: { hidden: ['b/one'] } } }, 'The controls of a: hidden[0] is not a ref of a.']
  ])('is refused for %j, and nothing is shown', async (spec, words) => {
    const views = sceneViews(deps())
    await expect(views.show(project, spec as never, going)).rejects.toThrow(words)
    expect(shown).toEqual([])
  })

  test('is not sent to the window once the call it came from is over', async () => {
    const views = sceneViews(deps())
    let asked = 0
    const over = (): void => {
      asked++
      throw new Error('the call is over')
    }
    await expect(views.show(project, { view: 'a' }, over)).rejects.toThrow('the call is over')
    expect(asked).toBe(1)
    expect(shown).toEqual([])
  })

  test("says why the window did not show it", async () => {
    const views = sceneViews(deps({ show: async () => Promise.reject(new NoAnswer('the window did not answer in 10 s')) }))
    await expect(views.show(project, { view: 'a' }, going)).rejects.toThrow('The window did not show a: the window did not answer in 10 s.')
  })
})
