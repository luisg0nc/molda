import { ORIGIN } from '@molda/sdk'
import type { UiHost, ViewContext, ViewDef } from '@molda/sdk/ui'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../../shared/items'
import { FakeElement } from '../../test/fakeElement'
import { buildActions, buildsStore } from '../state/builds'
import { markActions } from '../state/marks'
import { navActions } from '../state/nav'
import { actions } from '../state/store'
import { captureView, type Compared, mountPanel, mountView, panelOf, uiViews, viewOf } from './views'

const item = (over: Partial<ItemState> = {}): ItemState => ({
  id: 'todo', toolkit: 'kit', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [{ id: 'text', name: 'Text' }], ...over
})

type PanelDef = Parameters<UiHost['panels']['register']>[2]

/** A view that writes `words` and says what it was handed and when it was unmounted. */
function view(words = 'the text') {
  const seen = { mounted: [] as ViewContext[], unmounted: 0 }
  const def: ViewDef = {
    mount: (el, ctx) => {
      seen.mounted.push(ctx)
      el.textContent = words
      return () => void seen.unmounted++
    }
  }
  return { def, seen }
}

/** The toolkit's UI as it stands once it has registered this view and loaded. */
function loaded(def: ViewDef): void {
  uiViews.add('kit', 'note', 'text', def)
  uiViews.stand('kit', { state: 'loaded' })
}

let el: FakeElement
let quiet: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  uiViews.reset()
  actions.reset()
  actions.openProject({ id: 'p1', dir: '/projects/lamp', name: 'lamp' })
  el = new FakeElement()
  quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => quiet.mockRestore())

describe('what a view is told of builds', () => {
  const told = (good?: number, status: 'ok' | 'building' = 'ok'): void =>
    buildsStore.setState({ items: { todo: { item: 'todo', status, number: good ?? null, stale: false, ...(good === undefined ? {} : { good }) } } })
  afterEach(() => buildActions.reset())

  test('the build to draw is the newest good one, and there is no Compare', () => {
    told(3)
    const { def, seen } = view()
    loaded(def)
    mountView(el.asElement, item(), 'text')
    expect(seen.mounted[0].build).toEqual({ number: 3 })
    expect(seen.mounted[0].compare).toBeNull()
    told(4)
    // Read again, it is the one to draw now.
    expect(seen.mounted[0].build).toEqual({ number: 4 })
    told()
    expect(seen.mounted[0].build).toBeNull()
  })

  test('onBuild is called when the build to draw changes, and at no other change, until the view is unmounted or stops it', () => {
    const { def, seen } = view()
    loaded(def)
    const unmount = mountView(el.asElement, item(), 'text')
    const heard: unknown[] = []
    const others: unknown[] = []
    seen.mounted[0].onBuild((build) => heard.push(build))
    const stop = seen.mounted[0].onBuild((build) => others.push(build))
    told(1)
    told(1, 'building')
    stop()
    told(2)
    expect(heard).toEqual([{ number: 1 }, { number: 2 }])
    expect(others).toEqual([{ number: 1 }])
    unmount()
    told(3)
    expect(heard).toHaveLength(2)
  })

  test('a listener that throws is logged, and the others are still told', () => {
    const { def, seen } = view()
    loaded(def)
    mountView(el.asElement, item(), 'text')
    const heard: unknown[] = []
    seen.mounted[0].onBuild(() => {
      throw new Error('mine')
    })
    seen.mounted[0].onBuild((build) => heard.push(build))
    told(1)
    expect(heard).toEqual([{ number: 1 }])
  })

  test('in Compare a view and a panel have the build of their side, which does not change, and what Compare is, each its own copy', () => {
    told(9)
    const { def, seen } = view()
    loaded(def)
    const panel = view()
    uiViews.addPanel('kit', 'note', 'count', panel.def)
    const compared: Compared = { build: 3, compare: { side: 'from', other: 7, data: { added: ['lid'] } } }
    mountView(el.asElement, item(), 'text', compared)
    mountPanel(new FakeElement().asElement, item(), 'count', compared)
    for (const ctx of [seen.mounted[0], panel.seen.mounted[0]]) {
      expect(ctx.build).toEqual({ number: 3 })
      expect(ctx.compare).toEqual(compared.compare)
      expect(ctx.compare!.data).not.toBe(compared.compare.data)
    }
    expect(seen.mounted[0].compare!.data).not.toBe(panel.seen.mounted[0].compare!.data)
    const heard: unknown[] = []
    seen.mounted[0].onBuild((build) => heard.push(build))
    told(10)
    expect(heard).toEqual([])
    expect(seen.mounted[0].build).toEqual({ number: 3 })
  })

  test('a view that Compare has on show is not the one a picture is taken of', async () => {
    told(9)
    const { def, seen } = view()
    loaded({ ...def, capture: async () => ({ data: new Uint8Array([1]), mimeType: 'image/png', width: 1, height: 1 }) })
    mountView(el.asElement, item(), 'text', { build: 3, compare: { side: 'from', other: 7, data: null } })
    vi.stubGlobal('document', { createElement: () => new FakeElement(), body: new FakeElement() })
    try {
      await captureView(item(), 'text', {}, { width: 10, height: 10 }, new AbortController().signal)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(seen.mounted.map((ctx) => ctx.build)).toEqual([{ number: 3 }, { number: 9 }])
  })
})

describe('the views the toolkits registered', () => {
  test('are found by toolkit, kind and id, once their UI has loaded', () => {
    const { def } = view()
    uiViews.add('kit', 'note', 'text', def)
    expect(viewOf('kit', 'note', 'text')).toBeNull()
    uiViews.stand('kit', { state: 'loaded' })
    expect(viewOf('kit', 'note', 'text')).toBe(def)
    expect(viewOf('other', 'note', 'text')).toBeNull()
    expect(viewOf('kit', 'card', 'text')).toBeNull()
    expect(viewOf('kit', 'note', 'table')).toBeNull()
    uiViews.remove('kit')
    expect(viewOf('kit', 'note', 'text')).toBeNull()
  })

  test('are registered once for a kind and an id', () => {
    uiViews.add('kit', 'note', 'text', view().def)
    expect(() => uiViews.add('kit', 'note', 'text', view().def)).toThrow('views.register is called once for "text" of the kind "note"')
    expect(() => uiViews.add('kit', 'card', 'text', view().def)).not.toThrow()
  })
})

describe('whoever follows the toolkits’ UIs', () => {
  test('is told of each change, and which have loaded', () => {
    const heard = vi.fn()
    const off = uiViews.subscribe(heard)
    expect(uiViews.loaded('kit')).toBe(false)
    uiViews.stand('kit', { state: 'loading' })
    uiViews.stand('kit', { state: 'loaded' })
    expect(uiViews.loaded('kit')).toBe(true)
    expect(heard).toHaveBeenCalledTimes(2)
    off()
    uiViews.stand('kit', null)
    expect(heard).toHaveBeenCalledTimes(2)
  })
})

describe('a view mounted into an element', () => {
  test('is mounted into a child of it, with the project and the item, and unmounted with it', () => {
    const { def, seen } = view()
    loaded(def)
    const unmount = mountView(el.asElement, item(), 'text')
    expect(el.textContent).toBe('the text')
    expect(seen.mounted).toHaveLength(1)
    expect(seen.mounted[0].project).toEqual({ id: 'p1', dir: '/projects/lamp', name: 'lamp' })
    expect(seen.mounted[0].item).toEqual({ id: 'todo', toolkit: 'kit', kind: 'note' })
    unmount()
    expect(seen.unmounted).toBe(1)
    expect(el.children).toEqual([])
  })

  test('is told of the pin tool, and hears no more of it once unmounted, whether or not it lets it go', () => {
    const { def, seen } = view()
    loaded(def)
    markActions.reset()
    const unmount = mountView(el.asElement, item(), 'text')
    const { tool } = seen.mounted[0]
    const heard: string[] = []
    const off = tool.on((held) => heard.push(held))
    const kept: string[] = []
    tool.on((held) => kept.push(held))
    expect(tool.get()).toBe('none')
    markActions.setTool('pin')
    expect(tool.get()).toBe('pin')
    off()
    markActions.setTool('none')
    unmount()
    markActions.setTool('pin')
    expect(heard).toEqual(['pin'])
    expect(kept).toEqual(['pin', 'none'])
  })

  test('is drawn when its UI has loaded, once, whatever changes after', () => {
    const { def, seen } = view()
    uiViews.stand('kit', { state: 'loading' })
    mountView(el.asElement, item(), 'text')
    expect(el.textContent).toBe('Loading the view…')
    loaded(def)
    expect(el.textContent).toBe('the text')
    uiViews.stand('other', { state: 'loading' })
    expect(seen.mounted).toHaveLength(1)
    expect(seen.unmounted).toBe(0)
  })

  test("says the reason when its UI did not load, and is unmounted when the UI fails or goes", () => {
    const { def, seen } = view()
    loaded(def)
    mountView(el.asElement, item(), 'text')
    uiViews.remove('kit')
    uiViews.stand('kit', { state: 'failed', problem: 'it threw' })
    expect(seen.unmounted).toBe(1)
    expect(el.textContent).toBe('Its views did not load: it threw')
  })

  test.each<[string, () => void, string]>([
    ['a toolkit with no UI module', () => uiViews.stand('kit', { state: 'none' }), 'This view could not be drawn: its toolkit has no UI module'],
    ['a view its UI never registered', () => uiViews.stand('kit', { state: 'loaded' }), 'This view could not be drawn: its toolkit registered no view "text" for the kind "note"'],
    ['a toolkit the window has not heard of yet', () => {}, 'Loading the view…']
  ])('says why for %s', (_name, stand, words) => {
    stand()
    mountView(el.asElement, item(), 'text')
    expect(el.textContent).toBe(words)
  })

  test('says "This view could not be drawn" and the reason when its mount throws', () => {
    loaded({
      mount: (into) => {
        into.textContent = 'half drawn'
        throw new Error('no canvas')
      }
    })
    const unmount = mountView(el.asElement, item(), 'text')
    expect(el.textContent).toBe('This view could not be drawn: no canvas')
    expect(() => unmount()).not.toThrow()
  })

  test('costs nothing else when its unmount throws, or it answers none', () => {
    loaded({
      mount: () => () => {
        throw new Error('stuck')
      }
    })
    const unmount = mountView(el.asElement, item(), 'text')
    expect(() => unmount()).not.toThrow()
    expect(el.children).toEqual([])
    uiViews.reset()
    loaded({ mount: () => undefined as never })
    expect(() => mountView(el.asElement, item(), 'text')()).not.toThrow()
  })

  test('of an item that is not ready says why, and mounts nothing', () => {
    const { def, seen } = view()
    loaded(def)
    mountView(el.asElement, item({ state: 'toolkit-off', problem: 'Kit is switched off in this project.' }), 'text')
    expect(el.textContent).toBe('Kit is switched off in this project.')
    expect(seen.mounted).toEqual([])
  })

  test('hears no more of the toolkits once unmounted', () => {
    uiViews.stand('kit', { state: 'loading' })
    mountView(el.asElement, item(), 'text')()
    const { def, seen } = view()
    loaded(def)
    expect(seen.mounted).toEqual([])
    expect(el.children).toEqual([])
  })
})

describe('a picture of a view', () => {
  const size = { width: 1280, height: 800 }
  const picture = { data: new Uint8Array([1]), mimeType: 'image/png' as const, ...size }
  /** The window's page, with whatever is put in it off the screen. */
  let body: FakeElement
  beforeEach(() => {
    body = new FakeElement()
    vi.stubGlobal('document', { body, createElement: () => new FakeElement() })
  })
  afterEach(() => vi.unstubAllGlobals())

  /** A view that can be pictured, and what happened to it, in order. */
  function pictured(capture: NonNullable<ViewDef['capture']> = async () => picture) {
    const happened: string[] = []
    const { def, seen } = view()
    const mount = def.mount
    def.mount = (into, ctx) => {
      happened.push('mount')
      const unmount = mount(into, ctx)
      return () => (happened.push('unmount'), unmount())
    }
    def.capture = (options, asked, ctx) => (happened.push(`capture ${JSON.stringify(options)} ${asked.width}x${asked.height} ${ctx.item.id}, ${body.children.length} off screen`), capture(options, asked, ctx))
    return { def, seen, happened }
  }
  const take = (signal: AbortSignal = new AbortController().signal, over: Partial<ItemState> = {}) => captureView(item(over), 'text', { lines: 3 }, size, signal)

  test('of one that is not on show mounts it off the screen at that size, takes it, and unmounts it', async () => {
    const { def, happened } = pictured(async () => {
      const [off] = body.children
      expect(off.style).toMatchObject({ position: 'fixed', width: '1280px', height: '800px' })
      expect(Number.parseInt(off.style.left)).toBeLessThanOrEqual(-1280)
      // Nothing in it can take the keys from the person.
      expect(off.attributes).toHaveProperty('inert')
      return picture
    })
    loaded(def)
    await expect(take()).resolves.toBe(picture)
    expect(happened).toEqual(['mount', 'capture {"lines":3} 1280x800 todo, 1 off screen', 'unmount'])
    expect(body.children).toEqual([])
  })

  test('of one on show takes it as it is, and mounts no other; once off show it is mounted again', async () => {
    const { def, happened } = pictured()
    loaded(def)
    const unmount = mountView(el.asElement, item(), 'text')
    await take()
    expect(happened).toEqual(['mount', 'capture {"lines":3} 1280x800 todo, 0 off screen'])
    unmount()
    happened.length = 0
    await take()
    expect(happened).toEqual(['mount', 'capture {"lines":3} 1280x800 todo, 1 off screen', 'unmount'])
  })

  test('leaves nothing listening that the view began through its context, mounted for the picture or for it alone', async () => {
    const heard: string[] = []
    loaded({
      mount: (_into, ctx) => {
        ctx.tool.on((tool) => void heard.push(`mount ${tool}`))
        return () => {}
      },
      capture: async (_options, _size, ctx) => {
        ctx.tool.on((tool) => void heard.push(`capture ${tool}`))
        return picture
      }
    })
    await take()
    markActions.setTool('pin')
    expect(heard).toEqual([])
  })

  test('waits for its UI to load', async () => {
    const { def } = pictured()
    uiViews.stand('kit', { state: 'loading' })
    const taken = take()
    loaded(def)
    await expect(taken).resolves.toBe(picture)
  })

  test.each<[string, () => void, Partial<ItemState>, string]>([
    ['a view with no capture', () => loaded(view().def), {}, 'todo/text cannot be pictured.'],
    ['an item that is not ready', () => loaded(pictured().def), { state: 'toolkit-off', problem: 'Kit is switched off in this project.' }, 'todo/text cannot be pictured: Kit is switched off in this project.'],
    ['a UI that did not load', () => uiViews.stand('kit', { state: 'failed', problem: 'it threw' }), {}, 'todo/text cannot be pictured: Its views did not load: it threw'],
    ['a view its UI never registered', () => uiViews.stand('kit', { state: 'loaded' }), {}, 'todo/text cannot be pictured: This view could not be drawn: its toolkit registered no view "text" for the kind "note"'],
    ['a mount that throws', () => loaded({ mount: () => { throw new Error('no canvas') }, capture: async () => picture }), {}, 'todo/text cannot be pictured: This view could not be drawn: no canvas'],
    ['a capture that throws', () => loaded(pictured(async () => Promise.reject(new Error('no pixels'))).def), {}, 'todo/text cannot be pictured: no pixels']
  ])('is refused for %s, and leaves nothing off the screen', async (_name, stand, over, words) => {
    stand()
    await expect(take(undefined, over)).rejects.toThrow(new Error(words))
    expect(body.children).toEqual([])
  })

  test('is given up when the time is, and the view unmounted: while it is taken, or while its UI loads', async () => {
    const { def, happened } = pictured(() => new Promise(() => {}))
    uiViews.stand('kit', { state: 'loading' })
    const early = new AbortController()
    const waiting = expect(take(early.signal)).rejects.toThrow('todo/text did not give a picture in 15 s.')
    early.abort()
    await waiting
    loaded(def)
    expect(happened).toEqual([])
    const late = new AbortController()
    const taken = expect(take(late.signal)).rejects.toThrow('todo/text did not give a picture in 15 s.')
    await Promise.resolve()
    late.abort()
    await taken
    expect(happened.at(-1)).toBe('unmount')
    expect(body.children).toEqual([])
  })
})

describe('a place shown in a view (`ctx.onShow`)', () => {
  const at = { data: { line: 3 } }
  const show = () => navActions.showFromAgent('todo/text', null, 'select', at)
  /** A view that listens for places, as it is mounted or pictured. */
  function listening() {
    const heard: unknown[] = []
    const def: ViewDef = {
      mount: (_into, ctx) => {
        ctx.onShow((data) => void heard.push(data))
        return () => {}
      }
    }
    return { heard, def }
  }
  beforeEach(() => navActions.reset())

  test('is told to the view on show', async () => {
    const { heard, def } = listening()
    loaded(def)
    mountView(el.asElement, item(), 'text')
    await show()
    expect(heard).toEqual([{ line: 3 }])
  })

  test('that waited for the view is told as it listens, on mount', async () => {
    await show()
    const { heard, def } = listening()
    loaded(def)
    mountView(el.asElement, item(), 'text')
    expect(heard).toEqual([{ line: 3 }])
  })

  test('is not told to one that is unmounted, or has stopped listening', async () => {
    const { heard, def } = listening()
    loaded(def)
    mountView(el.asElement, item(), 'text')()
    let stop!: () => void
    uiViews.add('kit', 'note', 'table', { mount: (_into, ctx) => ((stop = ctx.onShow((data) => void heard.push(data))), () => {}) })
    mountView(new FakeElement().asElement, item(), 'table')
    stop()
    await show()
    await navActions.showFromAgent('todo/table', null, 'select', at)
    expect(heard).toEqual([])
  })

  test('is never told to a panel, even one that has the id of the view', async () => {
    await show()
    const { heard, def } = listening()
    uiViews.addPanel('kit', 'note', 'text', def)
    uiViews.stand('kit', { state: 'loaded' })
    mountPanel(el.asElement, item(), 'text')
    await show()
    expect(heard).toEqual([])
  })

  test('is never told to a side of Compare', async () => {
    await show()
    const { heard, def } = listening()
    loaded(def)
    mountView(el.asElement, item(), 'text', { build: 3, compare: { side: 'from', other: 7, data: null } })
    await show()
    expect(heard).toEqual([])
  })

  test('is never told to a view mounted only to be pictured', async () => {
    await show()
    const { heard, def } = listening()
    loaded({ ...def, capture: async () => ({ data: new Uint8Array(), mimeType: 'image/png', width: 1, height: 1 }) })
    vi.stubGlobal('document', { createElement: () => new FakeElement(), body: new FakeElement() })
    try {
      await captureView(item(), 'text', {}, { width: 10, height: 10 }, new AbortController().signal)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(heard).toEqual([])
  })
})

describe('a panel mounted into an element', () => {
  /** The toolkit's UI as it stands once it has registered this panel and loaded. */
  function withPanel(def: PanelDef, id = 'count'): void {
    uiViews.addPanel('kit', 'note', id, def)
    uiViews.stand('kit', { state: 'loaded' })
  }

  test('is found as a panel, never as a view, and goes with its toolkit', () => {
    const { def } = view()
    withPanel(def)
    expect(panelOf('kit', 'note', 'count')).toBe(def)
    expect(viewOf('kit', 'note', 'count')).toBeNull()
    uiViews.remove('kit')
    uiViews.stand('kit', { state: 'loaded' })
    expect(panelOf('kit', 'note', 'count')).toBeNull()
  })

  test('is registered once for a kind and an id, whatever view has that id', () => {
    uiViews.add('kit', 'note', 'text', view().def)
    uiViews.addPanel('kit', 'note', 'text', view().def)
    expect(() => uiViews.addPanel('kit', 'note', 'text', view().def)).toThrow('panels.register is called once for "text" of the kind "note"')
  })

  test('is mounted as a view is, with the same context, and unmounted with it', () => {
    const asView = view()
    loaded(asView.def)
    mountView(new FakeElement().asElement, item(), 'text')
    const { def, seen } = view('3 lines')
    withPanel(def)
    const unmount = mountPanel(el.asElement, item(), 'count')
    expect(el.textContent).toBe('3 lines')
    const [mine, theirs] = [seen.mounted[0], asView.seen.mounted[0]]
    expect(mine.project).toEqual(theirs.project)
    expect(mine.item).toEqual(theirs.item)
    expect(Object.keys(mine).sort()).toEqual(Object.keys(theirs).sort())
    unmount()
    expect(seen.unmounted).toBe(1)
    expect(el.children).toEqual([])
  })

  test('that throws says why in its own box, and the one beside it is drawn', () => {
    withPanel({
      mount: () => {
        throw new Error('no ruler')
      }
    }, 'broken')
    withPanel(view('3 lines').def)
    const other = new FakeElement()
    mountPanel(el.asElement, item(), 'broken')
    mountPanel(other.asElement, item(), 'count')
    expect(el.textContent).toBe('This panel could not be drawn: no ruler')
    expect(other.textContent).toBe('3 lines')
    expect(quiet).toHaveBeenCalled()
  })

  test('waits for its UI, and says why there is none', () => {
    uiViews.stand('kit', { state: 'loading' })
    mountPanel(el.asElement, item(), 'count')
    expect(el.textContent).toBe('Loading the panel…')
    uiViews.stand('kit', { state: 'failed', problem: 'it threw' })
    expect(el.textContent).toBe('Its panels did not load: it threw')
    uiViews.stand('kit', { state: 'none' })
    expect(el.textContent).toBe('This panel could not be drawn: its toolkit has no UI module')
    uiViews.stand('kit', { state: 'loaded' })
    expect(el.textContent).toBe('This panel could not be drawn: its toolkit registered no panel "count" for the kind "note"')
  })

  test('does not stand for a view of the same id when a picture is asked: the view is mounted for it', async () => {
    const panel = view('the panel')
    withPanel(panel.def, 'text')
    const asView = view()
    const picture = { data: new Uint8Array([1]), mimeType: 'image/png' as const, width: 1, height: 1 }
    loaded({ ...asView.def, capture: async () => picture })
    mountPanel(el.asElement, item(), 'text')
    vi.stubGlobal('document', { createElement: () => new FakeElement(), body: new FakeElement() })
    try {
      await captureView(item(), 'text', {}, { width: 10, height: 10 }, new AbortController().signal)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(asView.seen.mounted).toHaveLength(1)
  })
})
