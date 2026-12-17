// Which page of the open project is on show, and what Claude asks to show there. The person goes where they like; what
// Claude shows takes the view and says so, with a way back. While the person is busy in the view (a button down in the
// scene, or typing) it is held as an offer instead: the view is never taken from under them.

import type { Ref, SceneControls } from '@molda/sdk'
import { useStore as useZustand } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { compareView, readCompareView } from '../../shared/compare'
import { controlsAlone } from '../../shared/controls'
import { drawnInAssembly } from '../../shared/place'
import { parseRef } from '../../shared/ref'
import type { ShowAnswer, ShowRequest, ViewName } from '../../shared/views'
import type { CameraState } from '../scene/cameraMoves'
import { sceneControls } from '../scene/controls'
import type { Scene } from '../scene/Scene'
import { reason } from '../ui/reason'
import { alternates } from './alternates'
import { assemblySwitches } from './assemblySwitches'
import { cameras } from './cameras'
import { itemsStore } from './items'
import { assemblyExplode } from './assemblyExplode'
import { partsExplode } from './partsExplode'
import { section } from './section'
import { selectionActions } from './selection'
import { sizes } from './sizes'

/** How long after a key in a text field the person is still typing. */
export const TYPING_MS = 2_000

export interface Offer {
  view: ViewName
  ref: Ref | null
  /** What is done with the ref (`ShowRequest`). */
  how: ShowRequest['how']
  /** A place of the view that is no ref. */
  at?: ShowRequest['at']
  /** The scene controls the items are to have (`ShowRequest`). */
  controls?: ShowRequest['controls']
}

export interface NavState {
  /** `map`, `brief` (the Brief page), `assembly`, `export` (the Export page), `<item>`, `<item>/<view id>`, or Compare's `<item>@<from>..<to>`. */
  view: ViewName
  /** Where the person was when Claude took the view; null while the view is their own. */
  mine: ViewName | null
  /** What Claude asked to show while the person was busy. */
  offer: Offer | null
  /** The ref or the view Claude is showing, for the pill that says so. */
  showing: string | null
  /** The toolkit the Toolkits room is shown at, over the page (`''`: at none); null while the page is on show. The view stays as it is. */
  toolkit: string | null
  /** The person went to the Brief page for what waits, and the page has not shown it yet. */
  waiting: boolean
  /** The person went to the Brief page to say what they are making, and the page has not opened its form yet. */
  saying: boolean
}

/** Of what the Brief page was gone to for: nothing. Any going from now on says so. */
const NO_ERRAND = { waiting: false, saying: false }

const FIRST: NavState = { view: 'map', mine: null, offer: null, showing: null, toolkit: null, ...NO_ERRAND }

export const navStore = createStore<NavState>(() => FIRST)

export const useNav = <T>(pick: (s: NavState) => T): T => useZustand(navStore, pick)

/** What of a scene on show is reached from here. */
export type ShownScene = Pick<Scene, 'frame' | 'camera' | 'setCamera' | 'onPointerBusy'>

/** Whose scene a view draws, if it draws one: `assembly`, or the item's id for its page and its 3D view. */
function sceneOf(view: ViewName): string | null {
  const [name, viewId] = view.split('/')
  // Compare's scenes are of builds that are named: nothing is framed or selected in them.
  if (view === 'map' || view === 'brief' || view === 'export' || readCompareView(view)) return null
  return viewId === undefined || viewId === 'scene' ? name : null
}

/** The project the window is connected for. */
let projectId: string | null = null
/** The scene on show, and whose it is. */
let onShow: { of: string; scene: ShownScene } | null = null
let pressed = false
let lastKey = -Infinity
/**
 * What the scene of a view is to do: frame a ref, or have its camera back. It holds until the view is left, so a scene
 * that comes on show later, or is made again, does it too.
 */
let wanted: { of: string; apply(scene: ShownScene): void } | null = null
/** The camera the person had, when what Claude showed took a view with a scene from them. */
let myCamera: CameraState | null = null
/** By item id: the scene controls the person had of each item that what Claude showed has changed since. */
const myControls = new Map<string, SceneControls>()

/** Gives the items Claude shows their scene controls, and keeps what the person had of each. */
function dress(controls: ShowRequest['controls']): void {
  if (!controls || projectId === null) return
  for (const [item, next] of Object.entries(controlsAlone(controls))) {
    if (!myControls.has(item)) myControls.set(item, sceneControls.get(projectId, item))
    sceneControls.set(projectId, item, next)
  }
}

/** The place of a view that is shown. It holds as `wanted` does, until the view is left. */
let place: { view: ViewName; data: unknown } | null = null
/** What listens for places, each for one view. */
const listeners = new Set<{ view: ViewName; fn: (data: unknown) => void }>()

/** Tells one that listens the place that is shown, if it is of its view: a copy of its own. */
function pass({ view, fn }: { view: ViewName; fn: (data: unknown) => void }): void {
  if (place?.view !== view) return
  try {
    fn(structuredClone(place.data))
  } catch (e) {
    console.error(e)
  }
}

function showPlace(next: typeof place): void {
  place = next
  for (const listener of [...listeners]) pass(listener)
}

function want(next: typeof wanted): void {
  wanted = next
  if (wanted && onShow?.of === wanted.of) wanted.apply(onShow.scene)
}

/**
 * The Assembly draws an item only while its switch is on (one that stands on another begins off): showing a ref of one
 * there turns it on.
 */
function switchOn(view: ViewName, ref: Ref | null): void {
  if (view !== 'assembly' || ref === null || projectId === null) return
  const item = itemsStore.getState().list?.find((one) => one.id === parseRef(ref)?.item)
  if (item && !drawnInAssembly(item, assemblySwitches.of(projectId))) assemblySwitches.set(projectId, item.id, true)
}

/** How long Claude's show waits to hear whether a scene on show drew the ref it framed. */
const FRAMED_WAIT_MS = 2000

/**
 * Sets a scene to frame what is shown, and passes its place on. Answers, for a ref framed in a scene that is on show
 * now, whether the scene drew anything of it; null where that is not asked or cannot be known.
 */
function aim({ view, ref, how, at }: Offer): Promise<boolean> | null {
  switchOn(view, ref)
  const of = sceneOf(view)
  // An alternate has no refs: one that is framed in an item's own view is framed in its main content.
  if (ref !== null && how === 'frame' && of !== null && of !== 'assembly' && projectId !== null) alternates.set(projectId, of, null)
  let framed: Promise<boolean> | null = null
  let settle: (drawn: boolean) => void = () => {}
  if (ref !== null && how === 'frame' && of !== null && onShow?.of === of) framed = new Promise((done) => (settle = done))
  want(
    ref !== null && how === 'frame' && of !== null
      ? { of, apply: (scene) => void Promise.resolve(scene.frame(ref)).then((went) => settle(went !== false)) }
      : null
  )
  showPlace(at ? { view, data: at.data } : null)
  return framed
}

/** Takes the view for what Claude shows. It rejects when the ref cannot be selected. */
async function take(offer: Offer): Promise<{ framed: Promise<boolean> | null }> {
  const { view, ref, how } = offer
  const { mine, view: was } = navStore.getState()
  if (mine === null) {
    myCamera = onShow && onShow.of === sceneOf(was) ? onShow.scene.camera() : null
    myControls.clear()
  }
  // Before the view changes, so that a scene made for it begins with them.
  dress(offer.controls)
  navStore.setState({ view, mine: mine ?? was, offer: null, showing: ref ?? view, toolkit: null, ...NO_ERRAND })
  const framed = aim(offer)
  if (ref === null || how !== 'select' || projectId === null) return { framed }
  // Main sets it, as Claude's: the window may not say that of a selection.
  const done = await window.molda.view.selectShown(projectId, ref)
  if (!done.ok) throw new Error(done.problem)
  return { framed }
}

export const navActions = {
  /** The person goes to a view. */
  go(view: ViewName): void {
    wanted = null
    place = null
    navStore.setState({ view, mine: null, showing: null, toolkit: null, ...NO_ERRAND })
  },
  /** The person goes to the Brief page for what waits: the Map's "N waiting for you". */
  showWaiting(): void {
    navActions.go('brief')
    navStore.setState({ waiting: true })
  },
  /** The Brief page has shown it: coming back to the page later shows it as any other going does. */
  waitingShown(): void {
    navStore.setState({ waiting: false })
  },
  /** The person goes to the Brief page to say what they are making: the Map's line with no words. */
  showSaying(): void {
    navActions.go('brief')
    navStore.setState({ saying: true })
  },
  /** The Brief page has opened its form for it: coming back to the page later opens none. */
  sayingShown(): void {
    navStore.setState({ saying: false })
  },
  /** The person asks about a toolkit of the project: its place in the Toolkits room. */
  showToolkit(id: string): void {
    navStore.setState({ toolkit: id })
  },
  /** The room itself, at no toolkit's tag. */
  showToolkits(): void {
    navStore.setState({ toolkit: '' })
  },
  leaveToolkit(): void {
    navStore.setState({ toolkit: null })
  },
  /**
   * What the person asks to show through a toolkit's view or panel (`UiHost.show`), as main resolved it: their own
   * going, so there is no pill and no way back, and nothing is offered. It rejects when the ref cannot be selected.
   */
  async showFromPerson(view: ViewName, ref: Ref | null, how: Offer['how'], at?: Offer['at']): Promise<void> {
    navActions.go(view)
    aim({ view, ref, how, ...(at ? { at } : {}) })
    if (ref === null || how !== 'select') return
    const done = await selectionActions.set([ref], 'person')
    if (!done.ok) throw new Error(done.problem)
  },
  /** The person compares two builds of an item. */
  compare(item: string, from: number, to: number): void {
    navActions.go(compareView(item, from, to))
  },
  /** What Claude asks to show: shown, or offered while the person is busy. */
  async showFromAgent(
    view: ViewName,
    ref: Ref | null,
    how: Offer['how'] = 'frame',
    at?: Offer['at'],
    controls?: Offer['controls']
  ): Promise<ShowAnswer['outcome']> {
    return (await navActions.askedFromAgent(view, ref, how, at, controls)).outcome
  },
  /** As `showFromAgent`, and with a ref framed in a scene on show, whether that scene drew nothing of it. */
  async askedFromAgent(
    view: ViewName,
    ref: Ref | null,
    how: Offer['how'] = 'frame',
    at?: Offer['at'],
    controls?: Offer['controls']
  ): Promise<ShowAnswer> {
    const offer: Offer = { view, ref, how, ...(at ? { at } : {}), ...(controls ? { controls } : {}) }
    if (navActions.busy()) {
      navStore.setState({ offer })
      return { outcome: 'offered' }
    }
    const { framed } = await take(offer)
    if (framed === null) return { outcome: 'shown' }
    // A scene that does not say in time is not known to draw nothing.
    const drawn = await Promise.race([framed, new Promise<boolean>((done) => setTimeout(() => done(true), FRAMED_WAIT_MS))])
    return drawn ? { outcome: 'shown' } : { outcome: 'shown', nothingDrawn: true }
  },
  /** "Back to my view". */
  back(): void {
    const { mine } = navStore.getState()
    if (mine === null) return
    place = null
    if (projectId !== null) for (const [item, controls] of myControls) sceneControls.set(projectId, item, controls)
    myControls.clear()
    navStore.setState({ view: mine, mine: null, showing: null, toolkit: null, ...NO_ERRAND })
    const of = sceneOf(mine)
    const camera = myCamera
    want(of !== null && camera !== null ? { of, apply: (scene) => scene.setCamera(camera) } : null)
  },
  /** "Show": the person takes up what was offered. */
  async accept(): Promise<void> {
    const { offer } = navStore.getState()
    if (offer) await take(offer)
  },
  /** "Not now". */
  dismiss(): void {
    navStore.setState({ offer: null })
  },
  /** The person sent a prompt: their typing is over, the key that sent it included. */
  promptSent(): void {
    lastKey = -Infinity
  },
  /** Whether the person is busy in the view. */
  busy(): boolean {
    return pressed || Date.now() - lastKey < TYPING_MS
  },
  /** A scene is on show: `assembly`'s, or an item's. Returns what says it is no more. */
  sceneShown(of: string, scene: ShownScene): () => void {
    const mine = (onShow = { of, scene })
    pressed = false
    const off = scene.onPointerBusy((busy) => {
      pressed = busy
    })
    if (wanted?.of === of) wanted.apply(scene)
    return () => {
      off()
      if (onShow !== mine) return
      onShow = null
      pressed = false
    }
  },
  /**
   * Hears each place of this view that is shown from now on, and the one that is shown as it begins to listen. Returns
   * what stops it.
   */
  onPlace(view: ViewName, fn: (data: unknown) => void): () => void {
    const listener = { view, fn }
    listeners.add(listener)
    pass(listener)
    return () => void listeners.delete(listener)
  },
  /** As the window began: nothing of a project. */
  reset(): void {
    wanted = null
    place = null
    myCamera = null
    myControls.clear()
    pressed = false
    lastKey = -Infinity
    navStore.setState(FIRST, true)
  }
}

/** The inputs that are not written in. */
const NOT_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'])

export function isTextField(target: EventTarget | null): boolean {
  const element = target as (EventTarget & { tagName?: string; type?: string; isContentEditable?: boolean }) | null
  if (!element) return false
  if (element.isContentEditable || element.tagName === 'TEXTAREA') return true
  return element.tagName === 'INPUT' && !NOT_TEXT.has(element.type ?? 'text')
}

/** What main asks of the window to show, and what the person types, for this project from now on. Returns what stops it. */
export function connectNav(project: string): () => void {
  projectId = project
  // The cameras kept of its views are of this opening alone: none from before, and none once it is closed. So are the
  // view's own tools.
  cameras.forget(project)
  forgetViewTools(project)

  const keyed = (e: Event): void => {
    if (isTextField(e.target)) lastKey = Date.now()
  }
  // Heard on the way down: a field that keeps its keys to itself is typed in too.
  window.addEventListener('keydown', keyed, true)

  const offAsk = window.molda.view.onAsk(({ id, kind, request }) => {
    if (kind !== 'show') return
    const { projectId: asked, view, ref, how, at, controls } = request as ShowRequest
    if (asked !== project) return window.molda.view.answer(id, { error: 'that project is not on show' })
    void navActions.askedFromAgent(view, ref, how, at, controls).then(
      (answer) => window.molda.view.answer(id, answer satisfies ShowAnswer),
      (e: unknown) => window.molda.view.answer(id, { error: reason(e) })
    )
  })

  return () => {
    offAsk()
    window.removeEventListener('keydown', keyed, true)
    projectId = null
    cameras.forget(project)
    forgetViewTools(project)
    navActions.reset()
  }
}

/** What the person set of a view's Section, Measure and Explode in a project: nothing of it is kept past its opening. */
function forgetViewTools(project: string): void {
  section.forget(project)
  sizes.forget(project)
  partsExplode.forget(project)
  assemblyExplode.forget(project)
}
