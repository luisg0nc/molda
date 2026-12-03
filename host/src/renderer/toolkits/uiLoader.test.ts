import type { ToolkitUi, UiHost, ViewDef } from '@molda/sdk/ui'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ToolkitState, UiReport } from '../../shared/toolkits'
import { FakeElement } from '../../test/fakeElement'
import { uiLayers } from '../scene/layers'
import { sceneTools } from '../state/sceneTools'
import { actions } from '../state/store'
import { UI_TIMEOUT_MS, UiLoader } from './uiLoader'
import { mountView, uiViews, viewOf } from './views'

const text: ViewDef = { mount: (el) => ((el.textContent = 'drawn'), () => {}) }

const toolkit = (id: string, over: Partial<ToolkitState> = {}, start = 1): ToolkitState => ({
  id, name: id, version: '1.0.0', description: 'A fixture', dir: `/kits/${id}`, builtIn: false, status: 'loaded',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], tools: [], agents: [], agentProblems: [], readiness: { state: 'ready', checks: [] },
  uiModule: { path: 'dist/ui.js', views: [{ id: 'text', kind: 'note', name: 'Text' }], panels: [], start },
  ...over
})

/** Fixture UI modules, by toolkit: what its `import()` gives. */
let modules: Record<string, () => unknown>
let imported: string[]
let reports: UiReport[]
let loader: UiLoader

/** One that registers the text view, and keeps the host it was handed. */
function good(more: Partial<ToolkitUi> = {}) {
  const seen = { hosts: [] as UiHost[], deactivated: 0 }
  const module: ToolkitUi = {
    activate: (host) => {
      seen.hosts.push(host)
      host.views.register('note', 'text', text)
    },
    deactivate: () => void seen.deactivated++,
    ...more
  }
  return { module, seen }
}

const said = (id: string): UiReport['ui'] | undefined => reports.filter((r) => r.id === id).at(-1)?.ui
const never = (): Promise<never> => new Promise(() => {})

beforeEach(() => {
  uiViews.reset()
  uiLayers.reset()
  actions.reset()
  actions.openProject({ id: 'p1', dir: '/projects/lamp', name: 'lamp' })
  modules = {}
  imported = []
  reports = []
  loader = new UiLoader(async (url) => {
    imported.push(url)
    return modules[new URL(url).host]!()
  })
  vi.stubGlobal('window', { molda: { toolkitUi: { report: (r: UiReport) => reports.push(r), onEvent: () => () => {} } } })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('loading the UI modules of the toolkits', () => {
  test("imports each loaded toolkit's module from its own protocol, activates it, and tells main it loaded", async () => {
    const { module, seen } = good()
    modules.kit = () => module
    await loader.load([toolkit('kit'), toolkit('bare', { uiModule: undefined }), toolkit('broken', { status: 'failed' })])
    expect(imported).toEqual([expect.stringMatching(/^molda-toolkit:\/\/kit\/dist\/ui\.js\?load=\d+$/)])
    expect(seen.hosts[0].toolkit).toEqual({ id: 'kit', version: '1.0.0' })
    expect(viewOf('kit', 'note', 'text')).toBe(text)
    expect(reports).toEqual([{ id: 'kit', start: 1, ui: { state: 'loaded' } }])
  })

  test('loads a start of a toolkit once, however often the list is told', async () => {
    const { module, seen } = good()
    modules.kit = () => module
    await Promise.all([loader.load([toolkit('kit')]), loader.load([toolkit('kit')])])
    await loader.load([toolkit('kit')])
    expect(seen.hosts).toHaveLength(1)
    expect(imported).toHaveLength(1)
    expect(reports).toHaveLength(1)
  })

  test('loads another start anew, from another address, and lets the one before go', async () => {
    const first = good()
    modules.kit = () => first.module
    await loader.load([toolkit('kit')])
    const second = good()
    modules.kit = () => second.module
    await loader.load([toolkit('kit', {}, 2)])
    expect(imported[1]).not.toBe(imported[0])
    expect(first.seen.deactivated).toBe(1)
    expect(() => first.seen.hosts[0].selection.get()).toThrow('released')
    expect(viewOf('kit', 'note', 'text')).toBe(text)
    expect(reports.at(-1)).toEqual({ id: 'kit', start: 2, ui: { state: 'loaded' } })
  })

  test('takes away what a toolkit registered when it is no longer loaded, with nothing more to tell', async () => {
    const { module, seen } = good()
    modules.kit = () => module
    await loader.load([toolkit('kit')])
    await loader.load([])
    expect(viewOf('kit', 'note', 'text')).toBeNull()
    expect(seen.deactivated).toBe(1)
    expect(reports).toHaveLength(1)
  })

  test('a view that is mounted is unmounted while its host still takes calls', async () => {
    const unmounted: string[] = []
    modules.kit = () => ({
      activate: (host: UiHost) =>
        host.views.register('note', 'text', {
          mount: () => () => {
            host.selection.get()
            unmounted.push('whole')
          }
        })
    })
    await loader.load([toolkit('kit')])
    mountView(new FakeElement().asElement, { id: 'todo', toolkit: 'kit', kind: 'note', kindName: 'Note', frame: { position: [0, 0, 0], rotation: [0, 0, 0] }, placedWith: null, state: 'ready', views: [] }, 'text')
    await loader.load([])
    expect(unmounted).toEqual(['whole'])
  })

  test('a view of a toolkit with no UI module says so', async () => {
    await loader.load([toolkit('bare', { uiModule: undefined })])
    const el = new FakeElement()
    mountView(el.asElement, { id: 'todo', toolkit: 'bare', kind: 'note', kindName: 'Note', frame: { position: [0, 0, 0], rotation: [0, 0, 0] }, placedWith: null, state: 'ready', views: [] }, 'text')
    expect(el.textContent).toBe('This view could not be drawn: its toolkit has no UI module')
  })

  test.each<[string, () => unknown, string]>([
    ['throws in activate', () => ({ activate: () => Promise.reject(new Error('no WebGL')) }), 'no WebGL'],
    [
      'cannot be imported',
      () => {
        throw new TypeError('Failed to fetch dynamically imported module: molda-toolkit://odd/dist/ui.js?load=7')
      },
      'Failed to fetch dynamically imported module: molda-toolkit://odd/dist/ui.js'
    ],
    ['has no activate', () => ({ deactivate: () => {} }), 'dist/ui.js exports no activate'],
    [
      'registers a view that is not listed',
      () => ({
        activate: (host: UiHost) => {
          host.views.register('note', 'text', text)
          host.views.register('note', 'table', text)
        }
      }),
      'registers the view "table" of the kind "note", which toolkit.json does not list'
    ],
    [
      'registers a view that is not listed and keeps quiet about the refusal',
      () => ({
        activate: (host: UiHost) => {
          try {
            host.views.register('card', 'text', text)
          } catch {
            // As if nothing had happened.
          }
        }
      }),
      'registers the view "text" of the kind "card", which toolkit.json does not list'
    ]
  ])('one that %s is failed with the reason, and the others are loaded', async (_name, odd, reason) => {
    modules.odd = odd
    modules.kit = () => good().module
    await loader.load([toolkit('odd'), toolkit('kit')])
    expect(said('odd')).toEqual({ state: 'failed', problem: reason })
    expect(said('kit')).toEqual({ state: 'loaded' })
    expect(reports.filter((r) => r.id === 'odd')).toHaveLength(1)
    expect(viewOf('odd', 'note', 'text')).toBeNull()
    expect(viewOf('kit', 'note', 'text')).toBe(text)
    // Failed is where this start stays: it is not tried again with each change of the list.
    await loader.load([toolkit('odd'), toolkit('kit')])
    expect(reports).toHaveLength(2)
  })

  test.each<[string, () => unknown]>([
    ['whose import never answers', never],
    ['whose activate never answers', () => ({ activate: never })]
  ])('one %s is failed after 10 s, and holds no other back', async (_name, odd) => {
    vi.useFakeTimers()
    modules.odd = odd
    modules.kit = () => good().module
    const done = loader.load([toolkit('odd'), toolkit('kit')])
    await vi.advanceTimersByTimeAsync(0)
    expect(said('kit')).toEqual({ state: 'loaded' })
    await vi.advanceTimersByTimeAsync(UI_TIMEOUT_MS - 1)
    expect(said('odd')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    await done
    expect(UI_TIMEOUT_MS).toBe(10_000)
    expect(said('odd')).toEqual({ state: 'failed', problem: 'did not finish loading in 10 s' })
  })

  test('the 10 s are for the import and activate together', async () => {
    vi.useFakeTimers()
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
    modules.odd = () => wait(6_000).then(() => ({ activate: () => wait(6_000) }))
    const done = loader.load([toolkit('odd')])
    await vi.advanceTimersByTimeAsync(10_000)
    await done
    expect(said('odd')).toEqual({ state: 'failed', problem: 'did not finish loading in 10 s' })
  })

  test('one that finishes too late registers nothing, and is deactivated', async () => {
    vi.useFakeTimers()
    let finish!: () => void
    let late!: UiHost
    let deactivated = 0
    modules.odd = () => ({
      activate: async (host: UiHost) => {
        late = host
        host.views.register('note', 'text', text)
        await new Promise<void>((done) => (finish = done))
      },
      deactivate: () => void deactivated++
    })
    const done = loader.load([toolkit('odd')])
    await vi.advanceTimersByTimeAsync(UI_TIMEOUT_MS)
    await done
    expect(() => late.views.register('note', 'text', text)).toThrow('released')
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(deactivated).toBe(1)
    expect(viewOf('odd', 'note', 'text')).toBeNull()
    expect(reports).toHaveLength(1)
  })

  test('one that goes while it is loading is let go, with nothing told', async () => {
    let finish!: (module: unknown) => void
    modules.kit = () => new Promise((done) => (finish = done))
    const first = loader.load([toolkit('kit')])
    await loader.load([])
    const { module, seen } = good()
    finish(module)
    await first
    expect(seen.hosts).toEqual([])
    expect(reports).toEqual([])
    expect(viewOf('kit', 'note', 'text')).toBeNull()
  })

  test('one that registers an unlisted view after it has loaded is failed then', async () => {
    const { module, seen } = good()
    modules.kit = () => module
    await loader.load([toolkit('kit')])
    expect(() => seen.hosts[0].views.register('note', 'late', text)).toThrow('does not list')
    expect(said('kit')).toEqual({ state: 'failed', problem: 'registers the view "late" of the kind "note", which toolkit.json does not list' })
    expect(viewOf('kit', 'note', 'text')).toBeNull()
    expect(seen.deactivated).toBe(1)
  })

  test('a deactivate that throws is logged and costs nothing', async () => {
    modules.kit = () => good({ deactivate: () => Promise.reject(new Error('stuck')) }).module
    await loader.load([toolkit('kit')])
    await expect(loader.load([])).resolves.toBeUndefined()
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
  })

  test('the scene tools of a toolkit are removed when its UI is released, and when it fails', async () => {
    const tooled = (): ToolkitUi => ({
      activate: (host) => host.scene.tools.register('note', { id: 'frame', name: 'Frame', icon: 'f.svg', type: 'switch' })
    })
    modules.kit = tooled
    modules.odd = () => ({
      activate: (host: UiHost) => {
        tooled().activate(host)
        throw new Error('no paint')
      }
    })
    sceneTools.read = async () => new Response('<svg/>')
    await loader.load([toolkit('kit'), toolkit('odd')])
    expect([sceneTools.of('kit', 'note').length, sceneTools.of('odd', 'note').length]).toEqual([1, 0])
    await loader.load([])
    expect(sceneTools.of('kit', 'note')).toEqual([])
  })

  test('the layers of a toolkit are removed when its UI is released, and when it fails', async () => {
    const layered = (more: Partial<ToolkitUi> = {}): ToolkitUi => ({
      activate: (host) => host.scene.layers.register('note', { attach: () => () => {} }),
      ...more
    })
    modules.kit = () => layered()
    modules.odd = () => ({
      activate: (host: UiHost) => {
        host.scene.layers.register('note', { attach: () => () => {} })
        throw new Error('no paint')
      }
    })
    await loader.load([toolkit('kit'), toolkit('odd')])
    expect(uiLayers.byKind().get('note')!.map((layer) => layer.toolkit)).toEqual(['kit'])
    await loader.load([])
    expect(uiLayers.byKind().size).toBe(0)
  })
})
