import { ORIGIN } from '@molda/sdk'
import type { SceneToolDef } from '@molda/sdk/ui'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../../shared/items'
import { FakeElement } from '../../test/fakeElement'
import { sceneTools, type ToolTarget } from '../state/sceneTools'
import { selectionActions, selectionStore } from '../state/selection'
import { actions } from '../state/store'
import { mountCard, uiViews } from '../toolkits/views'
import { AssemblyPage } from './AssemblyPage'
import { ItemPage } from './ItemPage'
import { SceneToolBar, SceneToolCards, sceneToolsShown, toolOfPress } from './SceneToolBar'

const PROJECT = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const item: ItemState = { id: 'todo', toolkit: 'kit', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [{ id: 'scene', name: '3D' }] }
const target: ToolTarget = { project: PROJECT, item: { id: 'todo', toolkit: 'kit', kind: 'note' } }
const tool = (id: string, name: string, type: SceneToolDef['type'], over: Partial<SceneToolDef> = {}): SceneToolDef => ({
  id,
  name,
  icon: `${id}.svg`,
  type,
  ...(type === 'choice' ? { options: [{ id: 'thin', name: 'Thin' }, { id: 'wide', name: 'Wide' }] } : {}),
  ...over
})
const card = { mount: (el: HTMLElement) => ((el.textContent = 'the card'), () => {}) }

beforeEach(async () => {
  sceneTools.reset()
  uiViews.reset()
  actions.reset()
  actions.openProject(PROJECT)
  sceneTools.read = async (url) => new Response(url.endsWith('size.svg') ? 'not an icon' : '<svg/>')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  sceneTools.register('kit', 'note', tool('probe', 'Probe', 'hold', { key: 'k', card }))
  sceneTools.register('kit', 'note', tool('frame', 'Frame', 'switch', { card }))
  sceneTools.register('kit', 'note', tool('size', 'Size', 'choice', { card }))
  await vi.waitFor(() => expect(sceneTools.of('kit', 'note')[1]!.icon).not.toBeNull())
  uiViews.stand('kit', { state: 'loaded' })
  sceneTools.stand({ project: 'p1', item: 'todo' })
  sceneTools.drawn('todo', ['todo'])
})

const bar = (of = 'todo', shown: ItemState | null = item): string => renderToStaticMarkup(<SceneToolBar of={of} item={shown} />)
const cards = (): string => renderToStaticMarkup(<SceneToolCards of="todo" item={item} />)
const button = (html: string, id: string): string => html.match(new RegExp(`<button[^>]*data-tool="${id}".*?</button>`))![0]

describe('the tools in the bar', () => {
  test("are the item's toolkit's, in the order registered, each a tool of the view with its name and key beside it", () => {
    const html = bar()
    expect([...html.matchAll(/data-tool="(\w+)"/g)].map((m) => m[1])).toEqual(['probe', 'frame', 'size'])
    expect(button(html, 'probe')).toMatch(/class="view-tool"/)
    expect(button(html, 'probe')).toMatch(/aria-label="Probe"/)
    expect(button(html, 'probe')).toMatch(/aria-keyshortcuts="K"/)
    expect(button(html, 'probe')).toContain('<span class="view-tip" aria-hidden="true"><span class="view-tip-name">Probe</span><kbd>K</kbd></span>')
    // With no key, its tooltip shows none.
    expect(button(html, 'frame')).toContain('<span class="view-tip" aria-hidden="true"><span class="view-tip-name">Frame</span></span>')
  })

  test('draw a good icon as a mask, and a tool with a bad one with its name', () => {
    const html = bar()
    expect(button(html, 'probe')).toContain('<span class="scene-tool-icon" style="mask-image:url(&quot;data:image/svg+xml,%3Csvg%2F%3E&quot;)" aria-hidden="true"></span>')
    expect(button(html, 'size')).toContain('class="view-tool view-tool-named"')
    expect(button(html, 'size')).toContain('<span class="scene-tool-name">Size</span>')
    expect(html.match(/scene-tool-icon/g)).toHaveLength(2)
  })

  test('say whether a hold is held and a switch is on, and which option a choice has, which is in a menu', () => {
    sceneTools.press(target, 'frame')
    sceneTools.press(target, 'size')
    const html = bar()
    expect(button(html, 'probe')).toContain('aria-pressed="false"')
    expect(button(html, 'frame')).toContain('aria-pressed="true"')
    expect(button(html, 'size')).not.toContain('aria-pressed')
    expect(button(html, 'size')).toMatch(/aria-description="Wide" aria-haspopup="menu" aria-expanded="false"/)
    expect(button(html, 'size')).toContain('<span class="view-tip-does">Wide</span>')
  })

  test('are there only while the scene draws the item and its toolkit has loaded', () => {
    expect(bar('todo', null)).toBe('')
    expect(bar('assembly')).toBe('')
    sceneTools.drawn('todo', [])
    expect(bar()).toBe('')
    sceneTools.drawn('todo', ['todo'])
    uiViews.stand('kit', { state: 'loading' })
    expect(bar()).toBe('')
    expect(sceneToolsShown('todo', { ...item, state: 'toolkit-off' })).toEqual([])
  })
})

describe('what the toolkit offers for the item', () => {
  test('a tool that is not shown is not drawn, and has no key and no card', () => {
    sceneTools.press(target, 'frame')
    sceneTools.offer(target, 'frame', { shown: false })
    expect([...bar().matchAll(/data-tool="(\w+)"/g)].map((m) => m[1])).toEqual(['probe', 'size'])
    expect(cards()).toBe('')
    sceneTools.offer(target, 'frame', null)
    expect([...bar().matchAll(/data-tool="(\w+)"/g)].map((m) => m[1])).toEqual(['probe', 'frame', 'size'])
  })

  test('a dimmed tool says why as its tooltip and its accessible description, and cannot be pressed', () => {
    sceneTools.offer(target, 'frame', { off: 'This part has one layout.' })
    const html = button(bar(), 'frame')
    expect(html).toContain('aria-disabled="true"')
    expect(html).toContain('aria-description="This part has one layout."')
    expect(html).toContain('<span class="view-tip-does">This part has one layout.</span>')
    expect(html).toContain('aria-pressed="false"')
    expect(button(bar(), 'probe')).not.toContain('aria-disabled')
  })

  test("a press on a dimmed tool takes nothing up (its key's own is held by the e2e spec)", () => {
    sceneTools.offer(target, 'probe', { off: 'Not here.' })
    sceneTools.press(target, 'probe')
    expect(sceneTools.held()).toBeNull()
  })

  test("a choice has the item's options, says why when dimmed, and is not drawn with none", () => {
    sceneTools.offer(target, 'size', { options: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }, { id: 'c', name: 'Gamma' }] })
    expect(button(bar(), 'size')).toContain('aria-description="Alpha"')
    sceneTools.press(target, 'size')
    expect(button(bar(), 'size')).toContain('aria-description="Beta"')
    sceneTools.offer(target, 'size', { off: 'One option here.' })
    expect(button(bar(), 'size')).toContain('aria-description="One option here."')
    expect(button(bar(), 'size')).toContain('aria-disabled="true"')
    sceneTools.register('kit', 'note', tool('later', 'Later', 'choice', { options: undefined }))
    expect(bar()).not.toContain('data-tool="later"')
    sceneTools.offer(target, 'later', { options: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] })
    expect(button(bar(), 'later')).toContain('aria-description="A"')
  })
})

describe('the cards', () => {
  test('there is one for each tool that is active and has one, and none for a choice', () => {
    expect(cards()).toBe('')
    sceneTools.press(target, 'probe')
    sceneTools.press(target, 'frame')
    sceneTools.press(target, 'size')
    const html = cards()
    expect([...html.matchAll(/<section class="scene-tool-card" aria-label="(\w+)"/g)].map((m) => m[1])).toEqual(['Probe', 'Frame'])
    sceneTools.drawn('todo', [])
    expect(cards()).toBe('')
  })

  test("a card is mounted as a panel is, with a panel's context, and a mount that throws is said in its place", () => {
    const el = new FakeElement()
    const seen: unknown[] = []
    let gone = 0
    const unmount = mountCard(el.asElement, item, 'probe', { mount: (into, ctx) => ((into.textContent = 'in'), seen.push(ctx.item), () => void gone++) })
    expect(el.textContent).toBe('in')
    expect(seen).toEqual([{ id: 'todo', toolkit: 'kit', kind: 'note' }])
    unmount()
    expect(gone).toBe(1)
    const broken = new FakeElement()
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    mountCard(broken.asElement, item, 'probe', {
      mount: () => {
        throw new Error('no ink')
      }
    })
    expect(broken.textContent).toBe('This card could not be drawn: no ink')
    quiet.mockRestore()
  })
})

describe('where the bar shows', () => {
  const other: ItemState = { ...item, id: 'ideas' }
  const page = (view: string): string =>
    renderToStaticMarkup(<ItemPage item={{ ...item, views: [{ id: 'scene', name: '3D' }, { id: 'text', name: 'Text' }] }} view={view} onView={() => {}} onMap={() => {}} />)
  const assembly = (): string => renderToStaticMarkup(<AssemblyPage items={[item, other]} builds={{}} onPlace={() => {}} onMap={() => {}} />)
  /** What stands in the toolkits' place of the bar. */
  const slot = (html: string): string => html.match(/data-group="toolkits">(.*?)<\/div><div class="view-tools-group">/)![1]!
  /** The bar's buttons by their names, in their order. */
  const names = (html: string): string[] => [...html.matchAll(/<button[^>]*class="view-tool[^"]*"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]!)
  afterEach(() => selectionActions.reset())

  test("in the item's scene, in the toolkits' place after the app's own tools, with the cards on the view", () => {
    sceneTools.press(target, 'frame')
    const html = page('scene')
    // The app's Section, Measure and Explode of its own scene come after Select and Pin, in a group of their own.
    expect(names(html)).toEqual(['Select', 'Pin', 'Section', 'Measure', 'Explode', 'Probe', 'Frame', 'Size', 'Keys'])
    expect(slot(html)).toContain('data-tool="probe"')
    expect(html).toContain('class="scene-tool-cards"')
  })

  test('and not in a view the toolkit draws itself', () => {
    sceneTools.press(target, 'frame')
    expect(names(page('text'))).toEqual(['Select', 'Pin', 'Keys'])
    expect(page('text')).not.toContain('scene-tool')
  })

  test('Select is not the tool in hand while a toolkit\'s tool is held', () => {
    const select = (): string => page('scene').match(/<button[^>]*aria-label="Select"[^>]*>/)![0]
    expect(select()).toContain('aria-pressed="true"')
    sceneTools.press(target, 'frame')
    expect(select()).toContain('aria-pressed="true"')
    sceneTools.press(target, 'probe')
    expect(select()).toContain('aria-pressed="false"')
  })

  test('in the Assembly for the selected item, when exactly one is selected', () => {
    sceneTools.drawn('assembly', ['todo', 'ideas'])
    const select = (...refs: string[]): void => selectionStore.setState({ selection: { refs, from: 'scene' } })
    expect(slot(assembly())).not.toContain('data-tool')
    select('todo/title')
    expect(slot(assembly())).toContain('data-tool="probe"')
    select('todo', 'ideas')
    expect(slot(assembly())).not.toContain('data-tool')
  })
})

describe('the keys', () => {
  const stage = { closest: (s: string) => (s === '.view-stage' ? {} : null), tagName: 'DIV' }
  const press = (key: string, over: Record<string, unknown> = {}) => ({ key, target: stage, ...over }) as unknown as KeyboardEvent
  const heard = (e: KeyboardEvent): string | null => toolOfPress(e, sceneTools.of('kit', 'note'))
  afterEach(() => vi.unstubAllGlobals())

  test("a tool's key is heard while the view has the focus", () => {
    expect(heard(press('k'))).toBe('probe')
    expect(heard(press('K', { shiftKey: true }))).toBe('probe')
    expect(heard(press('j'))).toBeNull()
  })

  test.each<[string, Record<string, unknown>]>([
    ['with the focus outside a view', { target: { closest: () => null, tagName: 'DIV' } }],
    ['with no element in focus', { target: null }],
    ['in a text field', { target: { ...stage, tagName: 'INPUT', type: 'text' } }],
    ['in a list', { target: { ...stage, tagName: 'SELECT' } }],
    ['in a menu', { target: { tagName: 'BUTTON', closest: () => ({}) } }],
    ['with Ctrl', { ctrlKey: true }],
    ['with Alt', { altKey: true }],
    ['with Meta', { metaKey: true }],
    ['held down', { repeat: true }],
    ['that something else took', { defaultPrevented: true }]
  ])('and not %s', (_what, over) => {
    expect(heard(press('k', over))).toBeNull()
  })

  test('and not while a dialog has the whole window', () => {
    vi.stubGlobal('document', { querySelector: () => ({}) })
    expect(heard(press('k'))).toBeNull()
  })

  test("the app's own keys of a view are refused to a toolkit", () => {
    for (const [i, key] of ['v', 'p', 'o', 'f', '?', '1'].entries()) sceneTools.register('kit', 'board', tool(`t${i}`, 'T', 'switch', { key }))
    expect(sceneTools.of('kit', 'board').filter((one) => one.key !== undefined)).toEqual([])
  })
})
