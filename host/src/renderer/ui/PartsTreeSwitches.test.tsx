// The switches of an item's toolkit on its row of the Assembly's Items tree: switches alone, as the toolkit's offer
// says, and no card. A press turns the item's switch with the item not in hand.

import { ORIGIN } from '@molda/sdk'
import type { SceneToolDef } from '@molda/sdk/ui'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ItemState } from '../../shared/items'
import { partsView } from '../state/partsView'
import { sceneTools, type ToolTarget } from '../state/sceneTools'
import { actions } from '../state/store'
import { uiViews } from '../toolkits/views'
import { PartsTree } from './PartsTree'

const PROJECT = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const item = (id: string, over: Partial<ItemState> = {}): ItemState => ({ id, toolkit: 'kit', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [], ...over })
const target = (id: string): ToolTarget => ({ project: PROJECT, item: { id, toolkit: 'kit', kind: 'note' } })
const mount = vi.fn(() => () => {})
const tool = (id: string, name: string, type: SceneToolDef['type'], over: Partial<SceneToolDef> = {}): SceneToolDef => ({
  id,
  name,
  icon: `${id}.svg`,
  type,
  ...(type === 'choice' ? { options: [{ id: 'thin', name: 'Thin' }, { id: 'wide', name: 'Wide' }] } : {}),
  ...over
})
let changed: Array<[string, boolean]>

beforeEach(async () => {
  partsView.reset()
  sceneTools.reset()
  uiViews.reset()
  actions.reset()
  actions.openProject(PROJECT)
  mount.mockClear()
  changed = []
  sceneTools.read = async () => new Response('<svg/>')
  sceneTools.register('kit', 'note', tool('probe', 'Probe', 'hold', { card: { mount } }))
  sceneTools.register('kit', 'note', tool('spread', 'Spread', 'switch', { card: { mount }, changed: (state, { item: on }) => void changed.push([on.id, state.active]) }))
  sceneTools.register('kit', 'note', tool('size', 'Size', 'choice'))
  sceneTools.register('kit', 'other', tool('elsewhere', 'Elsewhere', 'switch'))
  await vi.waitFor(() => expect(sceneTools.of('kit', 'note')[1]!.icon).not.toBeNull())
  uiViews.stand('kit', { state: 'loaded' })
})

const draw = (items: ItemState[]): string =>
  renderToStaticMarkup(<PartsTree projectId="p1" scene="assembly" assembly={{ items, switched: new Map() }} parts={[]} controls={{}} selected={[]} onHidden={() => {}} onSelect={() => {}} onFrame={() => {}} />)
const row = (html: string, id: string): string => new RegExp(`<div class="parts-row"[^>]*data-item="${id}".*?</div>`).exec(html)![0]
const names = (html: string): string[] => [...html.matchAll(/<button[^>]*data-tool="(\w+)"/g)].map((m) => m[1]!)

describe("an item's switches on its row of the Items tree", () => {
  test("are its toolkit's switches for its kind, and no hold, no choice and no other kind's", () => {
    const html = row(draw([item('todo')]), 'todo')
    expect(names(html)).toEqual(['spread'])
    expect(html).toContain('aria-label="Spread todo"')
    expect(html).toContain('aria-pressed="false"')
  })

  test('are drawn for every row, a follower and one that is not drawn there too, and for no item that is not ready or whose UI has not loaded', () => {
    const items = [item('a'), item('b', { placedWith: 'a' }), item('c', { state: 'folder-missing' }), item('d', { toolkit: 'dormant' })]
    const html = draw(items)
    expect(names(row(html, 'a'))).toEqual(['spread'])
    expect(names(row(html, 'b'))).toEqual(['spread'])
    expect(names(row(html, 'c'))).toEqual([])
    expect(names(row(html, 'd'))).toEqual([])
    uiViews.stand('kit', { state: 'loading' })
    expect(names(draw([item('a')]))).toEqual([])
  })

  test("are as the toolkit's offer says for each item: not drawn for one that hides it, dimmed with its words for one that turns it off", () => {
    sceneTools.offer(target('plain'), 'spread', { shown: false })
    sceneTools.offer(target('locked'), 'spread', { off: 'This note is locked.' })
    const html = draw([item('todo'), item('plain'), item('locked')])
    expect(names(row(html, 'todo'))).toEqual(['spread'])
    expect(names(row(html, 'plain'))).toEqual([])
    const locked = row(html, 'locked')
    expect(locked).toContain('aria-disabled="true"')
    expect(locked).toContain('aria-description="This note is locked."')
    expect(locked).toContain('This note is locked.')
    expect(row(html, 'todo')).not.toContain('aria-disabled')
  })

  test('say it is on, as the item has it, and show no card whether it is on or not', () => {
    sceneTools.set(target('todo'), 'spread', { active: true })
    const html = draw([item('todo'), item('lid')])
    expect(row(html, 'todo')).toContain('aria-pressed="true"')
    expect(row(html, 'lid')).toContain('aria-pressed="false"')
    expect(html).not.toContain('scene-tool-card')
    expect(mount).not.toHaveBeenCalled()
  })

  test('are turned by the press of the row, for that item, with no card mounted and the item not in hand', () => {
    sceneTools.stand({ project: 'p1', item: 'lid' })
    sceneTools.press(target('todo'), 'spread')
    expect(changed).toEqual([['todo', true]])
    expect(draw([item('todo')])).toContain('aria-pressed="true"')
    sceneTools.press(target('todo'), 'spread')
    expect(changed).toEqual([['todo', true], ['todo', false]])
    expect(mount).not.toHaveBeenCalled()
  })
})
