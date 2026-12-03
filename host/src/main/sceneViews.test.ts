import { NO_CONTROLS, ORIGIN, type SceneControls } from '@molda/sdk'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../shared/items'
import { LOOK_TIMEOUT_MS, type LookRequest } from '../shared/look'
import type { ProjectInfo } from '../shared/project'
import type { ShowRequest } from '../shared/views'
import { pngOf } from '../test/png'
import { type SceneViewsDeps, sceneViews } from './sceneViews'
import { NoAnswer } from './window'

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

  test('with no controls asks for none', async () => {
    const views = sceneViews(deps())
    await views.look(project, { view: 'a/scene', ref: 'a/one' })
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
