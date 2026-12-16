import { NO_CONTROLS } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../../shared/items'
import type { ShowRequest } from '../../shared/views'
import { sceneControls } from '../scene/controls'
import { alternates } from './alternates'
import { assemblySwitches } from './assemblySwitches'
import { cameras } from './cameras'
import { itemActions, itemsStore } from './items'
import { selectionActions } from './selection'
import { actions } from './store'
import { connectNav, isTextField, navActions, navStore, TYPING_MS } from './nav'

type Ask = { id: number; kind: string; request: unknown }
let ask: (m: Ask) => void
let selected: Array<[string, string]>
/** What the window set of the selection, and why main would not. */
let picked: Array<[string, string[], string]>
let refuse: string | null
let select: () => Promise<{ ok: true } | { ok: false; problem: string }>
let answered: Array<[number, unknown]>
let keys: Array<(e: unknown) => void>
const off = vi.fn()
let stop: () => void

beforeEach(() => {
  vi.useFakeTimers()
  selected = []
  picked = []
  refuse = null
  selectionActions.reset()
  actions.reset()
  actions.openProject({ id: 'p1', dir: '/projects/lamp', name: 'lamp' })
  answered = []
  keys = []
  off.mockClear()
  select = async () => ({ ok: true })
  vi.stubGlobal('window', {
    molda: {
      selection: {
        set: async (projectId: string, refs: string[], from: string) => (picked.push([projectId, refs, from]), refuse === null ? { ok: true } : { ok: false, problem: refuse })
      },
      view: {
        onAsk: (cb: typeof ask) => ((ask = cb), off),
        answer: (id: number, answer: unknown) => answered.push([id, answer]),
        selectShown: (projectId: string, ref: string) => (selected.push([projectId, ref]), select())
      }
    },
    addEventListener: (type: string, fn: (e: unknown) => void) => type === 'keydown' && keys.push(fn),
    removeEventListener: (type: string, fn: (e: unknown) => void) => type === 'keydown' && keys.splice(keys.indexOf(fn), 1)
  })
  stop = connectNav('p1')
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const now = () => {
  const { view, mine, offer, showing } = navStore.getState()
  return { view, mine, offer, showing }
}

describe('the Map’s "N waiting for you"', () => {
  test('goes to the Brief page, which is to show what waits, once', () => {
    navActions.showWaiting()
    expect(now()).toEqual({ view: 'brief', mine: null, offer: null, showing: null })
    expect(navStore.getState().waiting).toBe(true)
    navActions.waitingShown()
    expect(navStore.getState().waiting).toBe(false)
  })

  test('is forgotten by any other going: the Brief asked for by its link shows everything', () => {
    navActions.showWaiting()
    navActions.go('brief')
    expect(navStore.getState().waiting).toBe(false)
  })

  test('is forgotten when Claude takes the view', async () => {
    navActions.showWaiting()
    await navActions.showFromAgent('map', null)
    expect(navStore.getState().waiting).toBe(false)
  })
})

describe('the Map’s "Say what you are making"', () => {
  test('goes to the Brief page, which is to open its form for your words, once', () => {
    navActions.showSaying()
    expect(now()).toEqual({ view: 'brief', mine: null, offer: null, showing: null })
    expect(navStore.getState()).toMatchObject({ saying: true, waiting: false })
    navActions.sayingShown()
    expect(navStore.getState().saying).toBe(false)
  })

  test('is forgotten by any other going, to what waits too', () => {
    navActions.showSaying()
    navActions.go('brief')
    expect(navStore.getState().saying).toBe(false)
    navActions.showSaying()
    navActions.showWaiting()
    expect(navStore.getState().saying).toBe(false)
  })

  test('is forgotten when Claude takes the view', async () => {
    navActions.showSaying()
    await navActions.showFromAgent('map', null)
    expect(navStore.getState().saying).toBe(false)
  })
})

/** A scene as the window has one on show. */
function fakeScene() {
  let busy: (on: boolean) => void = () => {}
  const camera = { position: [1, 2, 3] as [number, number, number], target: [0, 0, 0] as [number, number, number], fov: 30 }
  return {
    frame: vi.fn(),
    setCamera: vi.fn(),
    camera: vi.fn(() => camera),
    onPointerBusy: (fn: (on: boolean) => void) => ((busy = fn), () => void (busy = () => {})),
    press: (down: boolean) => busy(down),
    at: camera
  }
}

const field = (tagName: string, more: object = {}): EventTarget => ({ tagName, ...more }) as unknown as EventTarget
const type = (target: EventTarget = field('TEXTAREA')): void => keys.forEach((fn) => fn({ target }))

describe('a show of an item that stands on another', () => {
  const listed = (id: string, placedWith: string | null): ItemState => ({
    id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: null, placedWith, state: 'ready', owner: { name: 'Example' }, views: []
  })
  beforeEach(() => {
    assemblySwitches.reset()
    itemsStore.setState({ list: [listed('box', null), listed('s1', 'box'), listed('s2', 'box')] })
  })
  afterEach(() => itemActions.reset())
  const on = (): string[] => [...assemblySwitches.of('p1')].flatMap(([id, drawn]) => (drawn ? [id] : []))

  test('turns on again one the person switched off, which stands on none', async () => {
    assemblySwitches.set('p1', 'box', false)
    await navActions.showFromAgent('assembly', 'box/title')
    expect(on()).toEqual(['box'])
  })

  test('in the Assembly turns its switch on', async () => {
    await navActions.showFromAgent('assembly', 's1/title')
    expect(on()).toEqual(['s1'])
  })

  test('as does one that selects, and one the person asks for through a toolkit', async () => {
    await navActions.showFromAgent('assembly', 's1', 'select')
    await navActions.showFromPerson('assembly', 's2/title', 'frame')
    expect(on()).toEqual(['s1', 's2'])
  })

  test('that is offered turns it on only once the person takes it up', async () => {
    type()
    expect(await navActions.showFromAgent('assembly', 's1/title')).toBe('offered')
    expect(on()).toEqual([])
    await navActions.accept()
    expect(on()).toEqual(['s1'])
  })

  test.each<[string, string, string | null]>([
    ['of its own view', 's1/scene', 's1/title'],
    ['of the Assembly with no ref', 'assembly', null],
    ['of an item that stands on none', 'assembly', 'box/title']
  ])('%s switches nothing', async (_what, view, ref) => {
    await navActions.showFromAgent(view, ref)
    expect(on()).toEqual([])
  })
})

describe('a show of a reference', () => {
  const listed = (id: string, reference?: true): ItemState => ({
    id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: { position: [0, 0, 0], rotation: [0, 0, 0] }, placedWith: null, state: 'ready', owner: { name: 'Example' }, views: [], ...(reference ? { reference } : {})
  })
  beforeEach(() => {
    assemblySwitches.reset()
    itemsStore.setState({ list: [listed('box'), listed('rig', true)] })
  })
  afterEach(() => itemActions.reset())
  const on = (): string[] => [...assemblySwitches.of('p1')].flatMap(([id, drawn]) => (drawn ? [id] : []))

  test('in the Assembly turns its switch on, which began off', async () => {
    await navActions.showFromAgent('assembly', 'rig/title')
    expect(on()).toEqual(['rig'])
  })

  test('as does one that selects, and one that is offered once the person takes it up', async () => {
    await navActions.showFromAgent('assembly', 'rig', 'select')
    expect(on()).toEqual(['rig'])
    assemblySwitches.reset()
    type()
    expect(await navActions.showFromAgent('assembly', 'rig/title')).toBe('offered')
    expect(on()).toEqual([])
    await navActions.accept()
    expect(on()).toEqual(['rig'])
  })

  test.each<[string, string, string | null]>([
    ['of its own view', 'rig/scene', 'rig/title'],
    ['of the Assembly with no ref', 'assembly', null],
    ['of an item that is no reference', 'assembly', 'box/title']
  ])('%s switches nothing', async (_what, view, ref) => {
    await navActions.showFromAgent(view, ref)
    expect(on()).toEqual([])
  })
})

describe('Compare', () => {
  test('is a view of its own, of two builds of an item, and the person goes back to the Map from it', () => {
    navActions.compare('box', 3, 7)
    expect(now()).toEqual({ view: 'box@3..7', mine: null, offer: null, showing: null })
    navActions.go('map')
    expect(now().view).toBe('map')
  })
})

describe('a show while an item is on an alternate', () => {
  afterEach(() => alternates.reset())

  test.each([
    ['the agent', (view: string, ref: string) => navActions.showFromAgent(view, ref)],
    ['a toolkit, as the person', (view: string, ref: string) => navActions.showFromPerson(view, ref, 'frame')]
  ])("that frames a ref in the item's own 3D view, of %s, goes back to the main content, which has the refs", async (_who, show) => {
    for (const view of ['todo', 'todo/scene']) {
      alternates.set('p1', 'todo', 'flat')
      alternates.set('p1', 'box', 'flat')
      await show(view, 'todo/title')
      expect([alternates.get('p1', 'todo'), alternates.get('p1', 'box')]).toEqual([null, 'flat'])
    }
  })

  test.each([['the Assembly', 'assembly', 'todo/title'], ['another view', 'todo/text', null], ['its 3D view with no ref', 'todo', null]])(
    'of %s leaves the choice as it is',
    async (_what, view, ref) => {
      alternates.set('p1', 'todo', 'flat')
      await navActions.showFromAgent(view, ref)
      expect(alternates.get('p1', 'todo')).toBe('flat')
    }
  )

  test('that is only offered changes nothing until it is taken up', async () => {
    alternates.set('p1', 'todo', 'flat')
    type()
    expect(await navActions.showFromAgent('todo', 'todo/title')).toBe('offered')
    expect(alternates.get('p1', 'todo')).toBe('flat')
    await navActions.accept()
    expect(alternates.get('p1', 'todo')).toBeNull()
  })
})

describe('going', () => {
  test('begins on the Map, and goes where the person says', () => {
    expect(now()).toEqual({ view: 'map', mine: null, offer: null, showing: null })
    navActions.go('todo/text')
    expect(now()).toEqual({ view: 'todo/text', mine: null, offer: null, showing: null })
  })

  test("what Claude shows is gone to, and back returns to the person's view", async () => {
    navActions.go('ideas')
    await expect(navActions.showFromAgent('assembly', null)).resolves.toBe('shown')
    expect(now()).toEqual({ view: 'assembly', mine: 'ideas', offer: null, showing: 'assembly' })
    // A second show: the person's view is still the one they were on.
    await navActions.showFromAgent('todo/text', 'todo/title', 'select')
    expect(now()).toEqual({ view: 'todo/text', mine: 'ideas', offer: null, showing: 'todo/title' })
    navActions.back()
    expect(now()).toEqual({ view: 'ideas', mine: null, offer: null, showing: null })
    navActions.back()
    expect(now().view).toBe('ideas')
  })

  test('once the person goes somewhere, what was shown is no longer said, and that is their view', async () => {
    await navActions.showFromAgent('assembly', null)
    navActions.go('todo')
    expect(now()).toEqual({ view: 'todo', mine: null, offer: null, showing: null })
    await navActions.showFromAgent('assembly', null)
    expect(now().mine).toBe('todo')
  })

  test('another project begins on the Map', async () => {
    await navActions.showFromAgent('assembly', null)
    stop()
    expect(now()).toEqual({ view: 'map', mine: null, offer: null, showing: null })
    expect(off).toHaveBeenCalled()
    expect(keys).toEqual([])
    stop = connectNav('p2')
  })

  test("forgets the cameras of its views as it is closed, and those kept before as it opens", () => {
    const camera = { position: [0, -100, 50] as [number, number, number], target: [0, 0, 0] as [number, number, number], fov: 30 }
    cameras.keep('p1', 'assembly', camera)
    cameras.keep('p2', 'assembly', camera)
    stop()
    expect(cameras.of('p1', 'assembly')).toBeNull()
    expect(cameras.of('p2', 'assembly')).toEqual(camera)
    stop = connectNav('p2')
    expect(cameras.of('p2', 'assembly')).toBeNull()
  })
})

describe("what Claude shows with scene controls", () => {
  const AT_5 = { at: [0, 0, 5] as [number, number, number], normal: [0, 0, 1] as [number, number, number] }
  const mine = () => sceneControls.of('p1')
  const person = { clip: null, offsets: {}, hidden: ['todo/title'] }
  beforeEach(() => {
    sceneControls.reset()
    sceneControls.set('p1', 'todo', person)
  })

  test('draws the items it names as a picture with them would, and "Back to my view" puts the person’s back', async () => {
    await navActions.showFromAgent('assembly', null, 'frame', undefined, { todo: { clip: AT_5 }, ideas: { hidden: ['ideas/body'] } })
    expect(mine()).toEqual({ todo: { clip: AT_5, offsets: {}, hidden: [] }, ideas: { clip: null, offsets: {}, hidden: ['ideas/body'] } })
    // A second show: the person's are still those they had before the first.
    await navActions.showFromAgent('todo', null, 'frame', undefined, { todo: { offsets: { 'todo/title': [0, 0, 9] } } })
    expect(mine().todo).toEqual({ clip: null, offsets: { 'todo/title': [0, 0, 9] }, hidden: [] })
    navActions.back()
    expect(mine()).toEqual({ todo: person })
  })

  test('leaves the items it does not name, and a show with none leaves all', async () => {
    await navActions.showFromAgent('assembly', null, 'frame', undefined, { ideas: { hidden: ['ideas/body'] } })
    await navActions.showFromAgent('todo', null)
    expect(mine()).toEqual({ todo: person, ideas: { clip: null, offsets: {}, hidden: ['ideas/body'] } })
    navActions.back()
    expect(mine()).toEqual({ todo: person })
  })

  test('"Back to my view" puts them back after the person cleared them', async () => {
    await navActions.showFromAgent('todo', null, 'frame', undefined, { todo: { clip: AT_5 } })
    sceneControls.set('p1', 'todo', NO_CONTROLS)
    expect(mine()).toEqual({})
    navActions.back()
    expect(mine()).toEqual({ todo: person })
  })

  test('once the person goes somewhere, they stay as they are, and a later "Back" does not undo them', async () => {
    await navActions.showFromAgent('todo', null, 'frame', undefined, { todo: { clip: AT_5 } })
    navActions.go('map')
    expect(mine().todo.clip).toEqual(AT_5)
    await navActions.showFromAgent('assembly', null)
    navActions.back()
    expect(mine().todo.clip).toEqual(AT_5)
  })

  test('are held with an offer, and set when the person takes it up', async () => {
    type()
    await expect(navActions.showFromAgent('todo', null, 'frame', undefined, { todo: { clip: AT_5 } })).resolves.toBe('offered')
    expect(mine()).toEqual({ todo: person })
    await navActions.accept()
    expect(mine().todo.clip).toEqual(AT_5)
    navActions.back()
    expect(mine()).toEqual({ todo: person })
  })

  test('come with what main asks of the window', async () => {
    ask({ id: 1, kind: 'show', request: { projectId: 'p1', view: 'todo', ref: null, how: 'frame', controls: { todo: { clip: AT_5 } } } })
    await vi.advanceTimersByTimeAsync(0)
    expect(answered).toEqual([[1, { outcome: 'shown' }]])
    expect(mine().todo.clip).toEqual(AT_5)
  })
})

describe('the Toolkits room, shown over the open project’s page', () => {
  const room = (): string | null => navStore.getState().toolkit

  test('is shown at one toolkit, changes no view, and is left by the person', () => {
    navActions.go('todo/text')
    navActions.showToolkit('alpha')
    expect(room()).toBe('alpha')
    expect(now().view).toBe('todo/text')
    navActions.leaveToolkit()
    expect(room()).toBeNull()
    expect(now().view).toBe('todo/text')
  })

  test('is shown at none of them from the foot of the list of switches', () => {
    navActions.showToolkits()
    // Shown, and at no toolkit's tag.
    expect(room()).toBe('')
    navActions.leaveToolkit()
    expect(room()).toBeNull()
  })

  test('is left when the person goes to a page, and when what Claude shows takes the view', async () => {
    navActions.showToolkit('alpha')
    navActions.go('map')
    expect(room()).toBeNull()
    navActions.showToolkit('alpha')
    await navActions.showFromAgent('assembly', null)
    expect(room()).toBeNull()
    // And "Back to my view" goes to the page, not to the room.
    navActions.showToolkit('alpha')
    navActions.back()
    expect(room()).toBeNull()
  })

  test('is not kept for another project', () => {
    navActions.showToolkit('alpha')
    stop()
    expect(room()).toBeNull()
    stop = connectNav('p2')
  })
})

describe('what the person shows, through a toolkit', () => {
  test('is their own going: no pill, no way back, and the place is passed to the view as the agent’s is', async () => {
    const heard: unknown[] = []
    navActions.onPlace('todo/text', (data) => heard.push(data))
    await navActions.showFromAgent('assembly', null)
    await navActions.showFromPerson('todo/text', null, 'select', { data: { line: 2 } })
    expect(now()).toEqual({ view: 'todo/text', mine: null, offer: null, showing: null })
    expect(heard).toEqual([{ line: 2 }])
    // One who listens after it is told as well, until the person leaves.
    const late: unknown[] = []
    navActions.onPlace('todo/text', (data) => late.push(data))
    expect(late).toEqual([{ line: 2 }])
  })

  test('is shown at once while they are typing: nothing is offered', async () => {
    type()
    await navActions.showFromPerson('assembly', null, 'frame')
    expect(now()).toEqual({ view: 'assembly', mine: null, offer: null, showing: null })
  })

  test('frames the ref in a scene that comes on show', async () => {
    await navActions.showFromPerson('assembly', 'todo/title', 'frame')
    const scene = fakeScene()
    navActions.sceneShown('assembly', scene)
    expect(scene.frame).toHaveBeenCalledWith('todo/title')
    expect(picked).toEqual([])
  })

  test('Claude’s show says when the scene on show drew nothing of the ref, and not otherwise', async () => {
    const scene = fakeScene()
    navActions.go('assembly')
    navActions.sceneShown('assembly', scene)
    scene.frame.mockResolvedValueOnce(false)
    expect(await navActions.askedFromAgent('assembly', 'todo/title')).toEqual({ outcome: 'shown', nothingDrawn: true })
    scene.frame.mockResolvedValueOnce(true)
    expect(await navActions.askedFromAgent('assembly', 'todo/title')).toEqual({ outcome: 'shown' })
    // A scene that gives no answer is not known to draw nothing.
    expect(await navActions.askedFromAgent('assembly', 'todo/title')).toEqual({ outcome: 'shown' })
  })

  test("selects the ref, as the person's, in a view that is no scene, and rejects where it is refused", async () => {
    await navActions.showFromPerson('todo/text', 'todo/title', 'select')
    expect(picked).toEqual([['p1', ['todo/title'], 'person']])
    expect(selected).toEqual([])
    picked = []
    refuse = 'There is no item "todo".'
    await expect(navActions.showFromPerson('todo/text', 'todo/title', 'select')).rejects.toThrow('There is no item "todo".')
  })
})

describe('a show while the person is busy', () => {
  test('is held as an offer while a pointer button is down in the scene', async () => {
    const scene = fakeScene()
    navActions.go('assembly')
    navActions.sceneShown('assembly', scene)
    scene.press(true)
    await expect(navActions.showFromAgent('todo/text', 'todo/title', 'select')).resolves.toBe('offered')
    expect(now()).toEqual({ view: 'assembly', mine: null, offer: { view: 'todo/text', ref: 'todo/title', how: 'select' }, showing: null })
    expect(selected).toEqual([])
    scene.press(false)
    expect(navActions.busy()).toBe(false)
  })

  test('a scene that goes while pressed holds nothing', () => {
    const scene = fakeScene()
    const gone = navActions.sceneShown('assembly', scene)
    scene.press(true)
    expect(navActions.busy()).toBe(true)
    gone()
    expect(navActions.busy()).toBe(false)
  })

  test('is held for 2 s after a key in a text field', async () => {
    type()
    vi.advanceTimersByTime(TYPING_MS - 1)
    await expect(navActions.showFromAgent('assembly', null)).resolves.toBe('offered')
    vi.advanceTimersByTime(1)
    await expect(navActions.showFromAgent('assembly', null)).resolves.toBe('shown')
  })

  test('is not held once the prompt is sent: the key that sent it does not count, nor those before it', async () => {
    // The Enter that sends is heard in the field first, and then the field is emptied by the send.
    type()
    navActions.promptSent()
    await expect(navActions.showFromAgent('assembly', null)).resolves.toBe('shown')
    // What is typed after it is typing again.
    type()
    await expect(navActions.showFromAgent('ideas', null)).resolves.toBe('offered')
  })

  test('a prompt sent lets go of no button down in the scene', async () => {
    const scene = fakeScene()
    navActions.sceneShown('assembly', scene)
    scene.press(true)
    navActions.promptSent()
    await expect(navActions.showFromAgent('assembly', null)).resolves.toBe('offered')
  })

  test('a key elsewhere is no typing', async () => {
    for (const target of [field('BUTTON'), field('DIV'), field('INPUT', { type: 'checkbox' }), field('SELECT')]) type(target)
    await expect(navActions.showFromAgent('assembly', null)).resolves.toBe('shown')
  })

  test('a text field is a textarea, a field text is written in, or what can be edited', () => {
    for (const target of [field('TEXTAREA'), field('INPUT', { type: 'text' }), field('INPUT', { type: 'number' }), field('INPUT', { type: 'search' }), field('DIV', { isContentEditable: true })]) {
      expect(isTextField(target)).toBe(true)
    }
    for (const target of [null, field('BODY'), field('INPUT', { type: 'radio' }), field('INPUT', { type: 'button' }), field('INPUT', { type: 'range' })]) {
      expect(isTextField(target)).toBe(false)
    }
  })

  test('accept shows it, busy or not, and back returns', async () => {
    navActions.go('ideas')
    type()
    await navActions.showFromAgent('todo/text', 'todo/title', 'select')
    await navActions.accept()
    expect(now()).toEqual({ view: 'todo/text', mine: 'ideas', offer: null, showing: 'todo/title' })
    expect(selected).toEqual([['p1', 'todo/title']])
    navActions.back()
    expect(now().view).toBe('ideas')
  })

  test('dismiss lets it go, and the view is not taken', async () => {
    type()
    await navActions.showFromAgent('assembly', null)
    navActions.dismiss()
    expect(now()).toEqual({ view: 'map', mine: null, offer: null, showing: null })
    await navActions.accept()
    expect(now().view).toBe('map')
  })

  test("a later show takes the offer's place, and the person's own going leaves it", async () => {
    type()
    await navActions.showFromAgent('assembly', null)
    await navActions.showFromAgent('ideas', null)
    navActions.go('todo')
    expect(now().offer?.view).toBe('ideas')
    vi.advanceTimersByTime(TYPING_MS)
    await navActions.showFromAgent('assembly', null)
    expect(now().offer).toBeNull()
  })
})

describe('the ref', () => {
  test('is selected, as Claude asked, in a view that is no scene', async () => {
    await navActions.showFromAgent('todo/text', 'todo/title', 'select')
    expect(selected).toEqual([['p1', 'todo/title']])
  })

  test('is framed in the scene on show', async () => {
    const scene = fakeScene()
    navActions.go('assembly')
    navActions.sceneShown('assembly', scene)
    await navActions.showFromAgent('assembly', 'todo/title')
    expect(scene.frame).toHaveBeenCalledWith('todo/title')
    expect(selected).toEqual([])
  })

  test("is framed in a scene that comes on show with the view, and not in another view's", async () => {
    const old = fakeScene()
    navActions.go('assembly')
    const gone = navActions.sceneShown('assembly', old)
    await navActions.showFromAgent('todo/scene', 'todo/title')
    expect(old.frame).not.toHaveBeenCalled()
    gone()
    const next = fakeScene()
    navActions.sceneShown('todo', next)
    expect(next.frame).toHaveBeenCalledWith('todo/title')
    // One made again for the same view, as the window may do, is framed again.
    const again = fakeScene()
    navActions.sceneShown('todo', again)
    expect(again.frame).toHaveBeenCalledWith('todo/title')
  })

  test("a show of an item's page with no view id frames its 3D view", async () => {
    await navActions.showFromAgent('todo', 'todo/title')
    const scene = fakeScene()
    navActions.sceneShown('todo', scene)
    expect(scene.frame).toHaveBeenCalledWith('todo/title')
  })

  test("is not framed once the person has gone elsewhere, and a show with none leaves the camera", async () => {
    await navActions.showFromAgent('assembly', 'todo')
    navActions.go('map')
    navActions.go('assembly')
    const scene = fakeScene()
    navActions.sceneShown('assembly', scene)
    expect(scene.frame).not.toHaveBeenCalled()
    await navActions.showFromAgent('assembly', null)
    expect(scene.frame).not.toHaveBeenCalled()
  })

  test("back puts the camera of the person's scene where it was", async () => {
    const mine = fakeScene()
    navActions.go('assembly')
    navActions.sceneShown('assembly', mine)
    await navActions.showFromAgent('assembly', 'todo/title')
    await navActions.showFromAgent('assembly', 'ideas')
    navActions.back()
    expect(mine.setCamera).toHaveBeenCalledTimes(1)
    expect(mine.setCamera).toHaveBeenCalledWith(mine.at)
  })

  test('and does so in the scene made again when the show had left it', async () => {
    const mine = fakeScene()
    navActions.go('assembly')
    const gone = navActions.sceneShown('assembly', mine)
    await navActions.showFromAgent('todo/text', null)
    gone()
    navActions.back()
    const next = fakeScene()
    navActions.sceneShown('assembly', next)
    expect(next.setCamera).toHaveBeenCalledWith(mine.at)
  })
})

describe('a place of a view', () => {
  const at = { data: { line: 3 } }
  const heard = (view = 'todo/text') => {
    const got: unknown[] = []
    return { got, off: navActions.onPlace(view, (data) => void got.push(data)) }
  }

  test('is told to the view on show, each time it is shown, and to no other', async () => {
    const mine = heard()
    const other = heard('todo/plan')
    await navActions.showFromAgent('todo/text', null, 'select', at)
    await navActions.showFromAgent('todo/text', null, 'select', at)
    expect(mine.got).toEqual([{ line: 3 }, { line: 3 }])
    expect(other.got).toEqual([])
    expect(now()).toEqual({ view: 'todo/text', mine: 'map', offer: null, showing: 'todo/text' })
    expect(selected).toEqual([])
  })

  test('waits for the view that comes on show with it, and is told again to one made again: each its own copy', async () => {
    await navActions.showFromAgent('todo/text', null, 'select', at)
    const first = heard()
    ;(first.got[0] as { line: number }).line = 9
    expect(heard().got).toEqual([{ line: 3 }])
  })

  test('is no more once it has stopped listening', async () => {
    const mine = heard()
    mine.off()
    await navActions.showFromAgent('todo/text', null, 'select', at)
    expect(mine.got).toEqual([])
  })

  test.each<[string, () => unknown]>([
    ['the person goes elsewhere', () => navActions.go('todo/text')],
    ['the person goes back', () => navActions.back()],
    ['something else is shown', () => navActions.showFromAgent('todo/text', null, 'select')],
    ['the project is left', () => navActions.reset()]
  ])('is let go once %s', async (_what, leave) => {
    await navActions.showFromAgent('todo/text', null, 'select', at)
    await leave()
    expect(heard().got).toEqual([])
  })

  test('offered to a busy person is told only when they take it up', async () => {
    const mine = heard()
    type()
    await expect(navActions.showFromAgent('todo/text', null, 'select', at)).resolves.toBe('offered')
    expect(mine.got).toEqual([])
    await navActions.accept()
    expect(mine.got).toEqual([{ line: 3 }])
  })

  test('comes with what main asks', async () => {
    const mine = heard()
    ask({ id: 9, kind: 'show', request: { projectId: 'p1', view: 'todo/text', ref: null, how: 'select', at } })
    await vi.advanceTimersByTimeAsync(0)
    expect(mine.got).toEqual([{ line: 3 }])
    expect(answered).toEqual([[9, { outcome: 'shown' }]])
  })

  test('is told on when one that listens throws', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    navActions.onPlace('todo/text', () => {
      throw new Error('no')
    })
    const mine = heard()
    await navActions.showFromAgent('todo/text', null, 'select', at)
    expect(mine.got).toHaveLength(1)
    expect(quiet).toHaveBeenCalled()
    quiet.mockRestore()
  })
})

describe('what main asks', () => {
  const request: ShowRequest = { projectId: 'p1', view: 'todo/text', ref: 'todo/title', how: 'select' }
  const settled = () => vi.advanceTimersByTimeAsync(0)

  test('a show is answered once its ref is selected', async () => {
    let done!: () => void
    select = () => new Promise((resolve) => (done = () => resolve({ ok: true })))
    ask({ id: 4, kind: 'show', request })
    await settled()
    expect(answered).toEqual([])
    done()
    await settled()
    expect(answered).toEqual([[4, { outcome: 'shown' }]])
    expect(now().view).toBe('todo/text')
  })

  test('says it was offered when the person is busy', async () => {
    type()
    ask({ id: 5, kind: 'show', request })
    await settled()
    expect(answered).toEqual([[5, { outcome: 'offered' }]])
  })

  test('refuses in words a ref that could not be selected, and a project that is not on show', async () => {
    select = async () => ({ ok: false, problem: 'There is no item "todo".' })
    ask({ id: 6, kind: 'show', request })
    await settled()
    ask({ id: 7, kind: 'show', request: { ...request, projectId: 'p2' } })
    await settled()
    expect(answered).toEqual([
      [6, { error: 'There is no item "todo".' }],
      [7, { error: 'that project is not on show' }]
    ])
  })

  test('leaves a question of another kind to whoever answers it', async () => {
    ask({ id: 8, kind: 'look', request: {} })
    await settled()
    expect(answered).toEqual([])
  })
})
