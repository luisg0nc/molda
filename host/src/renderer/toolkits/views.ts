// The views and panels the toolkits' UI modules registered, how each of those modules stands, and the mounting of one
// into an element of the window's. What cannot be drawn says why, in its place.

import type { Picture, UiHost, ViewContext, ViewDef } from '@molda/sdk/ui'
import type { ItemState } from '../../shared/items'
import { type PictureSize, tooSlow } from '../../shared/look'
import { said } from '../../shared/within'
import { type LayerKind, uiLayers } from '../scene/layers'
import { buildsStore } from '../state/builds'
import { markActions, toolkitTool } from '../state/marks'
import { navActions } from '../state/nav'
import { store } from '../state/store'

/** How a toolkit's UI module stands; `none` for a toolkit whose manifest names none. */
export type UiStanding = { state: 'loading' | 'loaded' | 'none' } | { state: 'failed'; problem: string }

/** What makes a view or a panel one side of Compare: the build it draws, which does not change, and `ctx.compare`. */
export interface Compared {
  build: number
  compare: NonNullable<ViewContext['compare']>
}

/** A panel, which stands beside an item's view. */
export type PanelDef = Parameters<UiHost['panels']['register']>[2]

/** By toolkit, then by `<kind>/<id>`: neither has a `/`. */
type Registry<T> = Map<string, Map<string, T>>
const registered: Registry<ViewDef> = new Map()
const panels: Registry<PanelDef> = new Map()
const standings = new Map<string, UiStanding>()
const listeners = new Set<() => void>()
/** The views mounted on the screen now, by `<item>/<view id>`: how many times each. */
const onShow = new Map<string, number>()

function changed(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch (e) {
      console.error(e)
    }
  }
}

function put<T>(into: Registry<T>, call: string, toolkit: string, kind: string, id: string, def: T): void {
  let mine = into.get(toolkit)
  if (!mine) into.set(toolkit, (mine = new Map()))
  if (mine.has(`${kind}/${id}`)) throw new Error(`${call} is called once for "${id}" of the kind "${kind}"`)
  mine.set(`${kind}/${id}`, def)
  changed()
}

export const uiViews = {
  add(toolkit: string, kind: string, viewId: string, view: ViewDef): void {
    put(registered, 'views.register', toolkit, kind, viewId, view)
  },
  addPanel(toolkit: string, kind: string, panelId: string, panel: PanelDef): void {
    put(panels, 'panels.register', toolkit, kind, panelId, panel)
  },
  /** Takes away the views and panels a toolkit registered. */
  remove(toolkit: string): void {
    const views = registered.delete(toolkit)
    if (panels.delete(toolkit) || views) changed()
  },
  /** Null for a toolkit of which nothing is known any more. */
  stand(toolkit: string, standing: UiStanding | null): void {
    if (standing) standings.set(toolkit, standing)
    else standings.delete(toolkit)
    changed()
  },
  /** Whether the toolkit's UI module has loaded. */
  loaded: (toolkit: string): boolean => standings.get(toolkit)?.state === 'loaded',
  /** Told of each change of the views, or of how a UI stands. Returns what stops it. */
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** As the window began: for tests. */
  reset(): void {
    registered.clear()
    panels.clear()
    standings.clear()
    listeners.clear()
    onShow.clear()
  }
}

function of<T>(from: Registry<T>, toolkit: string, kind: string, id: string): T | null {
  if (standings.get(toolkit)?.state !== 'loaded') return null
  return from.get(toolkit)?.get(`${kind}/${id}`) ?? null
}

/** The view a toolkit registered for a kind, once its UI has loaded; null for none. */
export const viewOf = (toolkit: string, kind: string, viewId: string): ViewDef | null => of(registered, toolkit, kind, viewId)

/** The same for a panel. */
export const panelOf = (toolkit: string, kind: string, panelId: string): PanelDef | null => of(panels, toolkit, kind, panelId)

/** The layers of the toolkits whose UI has loaded, by kind: what a scene is given. */
export function layersNow(): Map<string, LayerKind[]> {
  return new Map([...uiLayers.byKind()].map(([kind, layers]) => [kind, layers.filter((layer) => uiViews.loaded(layer.toolkit))]))
}

type Noun = 'view' | 'panel' | 'card'

const cannotDraw = (noun: Noun): string => `This ${noun} could not be drawn`

/** What goes in the place of a view or a panel now: the toolkit's, or words that say why there is none. */
function whatToDraw<T>(noun: Noun, find: (toolkit: string, kind: string, id: string) => T | null, item: ItemState, id: string): T | string {
  if (item.state !== 'ready') return item.problem ?? 'This item is not ready.'
  const found = find(item.toolkit, item.kind, id)
  if (found) return found
  const standing = standings.get(item.toolkit)
  // Not heard of yet: the list of toolkits may come after the list of items.
  if (!standing || standing.state === 'loading') return `Loading the ${noun}…`
  if (standing.state === 'failed') return `Its ${noun}s did not load: ${standing.problem}`
  if (standing.state === 'none') return `${cannotDraw(noun)}: its toolkit has no UI module`
  return `${cannotDraw(noun)}: its toolkit registered no ${noun} "${id}" for the kind "${item.kind}"`
}

/**
 * The newest good build of an item whose folder is there, as main last told it: the one a view or a panel is told to
 * draw, and so what a pick made in one is of.
 */
export function goodBuild(itemId: string): number | undefined {
  const { items } = buildsStore.getState()
  return Object.hasOwn(items, itemId) ? items[itemId]!.good : undefined
}

const asBuild = (number: number | undefined): ViewContext['build'] => (number === undefined ? null : { number })

/**
 * What a view is told of where it is drawn. What it listens to is kept in `listening`, to go with it. `shown` names a
 * view that is on show, `<item>/<view id>`, which alone is told of places: not a panel, a side of Compare, nor a view
 * mounted to be pictured. `compared` is what one side of Compare is told.
 */
function contextOf(item: ItemState, listening: Set<() => void>, { shown, compared }: { shown?: string; compared?: Compared } = {}): ViewContext | null {
  const project = store.getState().project
  if (!project) return null
  const { id, dir, name } = project
  /** Stops with the view, if the view does not stop it before. */
  const kept = (stop: () => void): (() => void) => {
    const off = (): void => {
      listening.delete(off)
      stop()
    }
    listening.add(off)
    return off
  }
  /** The build a view outside Compare was last known to have: what `onBuild` is told a change from. */
  const first = goodBuild(item.id)
  return {
    project: { id, dir, name },
    item: { id: item.id, toolkit: item.toolkit, kind: item.kind },
    tool: {
      get: () => toolkitTool(markActions.tool()),
      on: (fn) => {
        // Told a change of what it knows of alone: from Pin to Measure is from Pin to Select, and on to Select is none.
        let told = toolkitTool(markActions.tool())
        return kept(
          markActions.onTool((tool) => {
            if (toolkitTool(tool) === told) return
            told = toolkitTool(tool)
            try {
              fn(told)
            } catch (e) {
              console.error(e)
            }
          })
        )
      }
    },
    onShow: (fn) => (shown === undefined ? () => {} : kept(navActions.onPlace(shown, fn))),
    get build() {
      return asBuild(compared ? compared.build : goodBuild(item.id))
    },
    onBuild: (fn) => {
      if (compared) return () => {}
      let last = first
      return kept(
        buildsStore.subscribe(() => {
          const now = goodBuild(item.id)
          if (now === last) return
          last = now
          try {
            fn(asBuild(now))
          } catch (e) {
            console.error(e)
          }
        })
      )
    },
    // Each its own copy: what one view makes of the diff's data is not another's.
    compare: compared ? structuredClone(compared.compare) : null
  }
}

/**
 * Draws into `el`, which it takes over, what `next` says is to be there, and keeps it so while the toolkits' UIs load,
 * fail and go. Returns what unmounts it. Its faults cost that box alone. `shown` names a view that is counted among
 * those on show while it is mounted.
 */
function mountInto(el: HTMLElement, item: ItemState, noun: Noun, next: () => PanelDef | string, shown?: string, compared?: Compared): () => void {
  let drawn: PanelDef | string | undefined
  let unmount: (() => void) | undefined
  /** What stops each thing the view on show listens to through its context. */
  const listening = new Set<() => void>()
  /** The view is counted among those on show. */
  let counted = false
  const count = (more: number): void => {
    if (shown === undefined) return
    const now = (onShow.get(shown) ?? 0) + more
    if (now > 0) onShow.set(shown, now)
    else onShow.delete(shown)
  }

  const clear = (): void => {
    const mine = unmount
    unmount = undefined
    if (counted) count(-1)
    counted = false
    try {
      mine?.()
    } catch (e) {
      console.error(e)
    }
    for (const off of [...listening]) off()
    // Whatever the view left behind goes with its element.
    el.replaceChildren()
  }

  /** An element of its own for each drawing, so that nothing of one is in the next. */
  const child = (className: string, words = ''): HTMLElement => {
    const into = el.ownerDocument.createElement('div')
    into.className = className
    into.textContent = words
    el.replaceChildren(into)
    return into
  }

  const draw = (): void => {
    const now = next()
    if (now === drawn) return
    clear()
    drawn = now
    if (typeof now === 'string') return void child('view-words', now)
    const ctx = contextOf(item, listening, { shown, compared })
    if (!ctx) return
    try {
      const answer: unknown = now.mount(child('view-body'), ctx)
      if (typeof answer === 'function') unmount = answer as () => void
      counted = true
      count(1)
    } catch (e) {
      console.error(e)
      child('view-words', `${cannotDraw(noun)}: ${said(e)}`)
    }
  }

  listeners.add(draw)
  draw()
  return () => {
    listeners.delete(draw)
    clear()
  }
}

/**
 * Draws a view of an item into `el`: see `mountInto`. One side of Compare is not counted among the views on show: it is
 * of a build that may be an older one, so a picture of the view is not taken of it.
 */
export const mountView = (el: HTMLElement, item: ItemState, viewId: string, compared?: Compared): (() => void) =>
  mountInto(el, item, 'view', () => whatToDraw('view', viewOf, item, viewId), compared ? undefined : `${item.id}/${viewId}`, compared)

/** Draws a panel of an item into `el`, as a view is drawn. No picture is taken of one. */
export const mountPanel = (el: HTMLElement, item: ItemState, panelId: string, compared?: Compared): (() => void) =>
  mountInto(el, item, 'panel', () => whatToDraw('panel', panelOf, item, panelId), undefined, compared)

/**
 * Draws the card of a scene tool of an item's into `el`, as a panel is drawn. The tool is the caller's to show or not:
 * it is unmounted when its tool is no longer active.
 */
export const mountCard = (el: HTMLElement, item: ItemState, toolId: string, card: PanelDef): (() => void) =>
  mountInto(el, item, 'card', () => (item.state === 'ready' ? card : (item.problem ?? `${cannotDraw('card')}: ${toolId} is of an item that is not ready`)))

/** What `work` gives, unless the time is up first: then it rejects with `late`. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal, late: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(new Error(late))
    if (signal.aborted) stop()
    else signal.addEventListener('abort', stop, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/** Once the toolkit's UI module has loaded or failed. */
function uiSettled(toolkit: string): { done: Promise<void>; stop(): void } {
  let stop = (): void => {}
  const done = new Promise<void>((resolve) => {
    const look = (): void => {
      const standing = standings.get(toolkit)
      if (!standing || standing.state === 'loading') return
      stop()
      resolve()
    }
    stop = () => void listeners.delete(look)
    listeners.add(look)
    look()
  })
  return { done, stop: () => stop() }
}

/** An element of this size that is on the page and off the screen, for a view that has to be somewhere to be pictured. */
function offScreen({ width, height }: PictureSize): HTMLElement {
  const el = document.createElement('div')
  Object.assign(el.style, { position: 'fixed', top: '0px', left: `${-(width + 10_000)}px`, width: `${width}px`, height: `${height}px`, overflow: 'hidden' })
  // Nothing in it takes the keys or a click.
  el.setAttribute('inert', '')
  el.setAttribute('aria-hidden', 'true')
  document.body.append(el)
  return el
}

/**
 * A picture of a view of an item by the view's own `capture`. One that is not on show is mounted off the screen for it,
 * and unmounted after, whether it gave one or not. It rejects with why there is none, in a sentence. What it answers is
 * not yet taken for a picture.
 */
export async function captureView(
  item: ItemState,
  viewId: string,
  options: Record<string, unknown>,
  size: PictureSize,
  signal: AbortSignal
): Promise<Picture> {
  const name = `${item.id}/${viewId}`
  const cannot = (why?: string): Error => new Error(`${name} cannot be pictured${why === undefined ? '.' : `: ${why}`}`)
  if (item.state === 'ready') {
    const settled = uiSettled(item.toolkit)
    try {
      await unlessAborted(settled.done, signal, tooSlow(name))
    } finally {
      settled.stop()
    }
  }
  const view = whatToDraw('view', viewOf, item, viewId)
  if (typeof view === 'string') throw cannot(view)
  if (typeof view.capture !== 'function') throw cannot()
  /** What stops each thing the view listens to through this context: it goes once the picture is had. */
  const listening = new Set<() => void>()
  const ctx = contextOf(item, listening)
  if (!ctx) throw cannot('no project is open')

  let el: HTMLElement | undefined
  let unmount: (() => void) | undefined
  try {
    if (!onShow.has(name)) {
      el = offScreen(size)
      const into = el.ownerDocument.createElement('div')
      into.className = 'view-body'
      el.append(into)
      try {
        const answer: unknown = view.mount(into, ctx)
        if (typeof answer === 'function') unmount = answer as () => void
      } catch (e) {
        console.error(e)
        throw cannot(`${cannotDraw('view')}: ${said(e)}`)
      }
    }
    const taken = (async () => view.capture!(options, { ...size }, ctx))().catch((e: unknown) => {
      console.error(e)
      throw cannot(said(e))
    })
    return await unlessAborted(taken, signal, tooSlow(name))
  } finally {
    try {
      unmount?.()
    } catch (e) {
      console.error(e)
    }
    for (const off of [...listening]) off()
    el?.remove()
  }
}
