import { ORIGIN } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { BuildState } from '../../shared/builds'
import type { ItemState } from '../../shared/items'
import { plainText } from '../../test/plainText'
import { barCurrent, behindSaid, ProjectNav } from './ProjectNav'

const item = (id: string, over: Partial<ItemState> = {}): ItemState => ({ id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [{ id: 'text', name: 'Text' }], ...over })
const items = [item('todo'), item('ideas')]

const links = (html: string) =>
  [...html.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map((m) => ({
    name: plainText(m[2]!),
    current: m[1]!.includes('aria-current="page"'),
    title: /title="([^"]*)"/.exec(m[1]!)?.[1],
    tone: /data-tone="([^"]*)"/.exec(m[2]!)?.[1]
  }))
const draw = (view: string, list: ItemState[] | null = items, builds: Record<string, BuildState> = {}) =>
  renderToStaticMarkup(<ProjectNav view={view} items={list} builds={builds} onGo={() => {}} />)
const current = (view: string, list?: ItemState[]) => links(draw(view, list)).filter((one) => one.current).map((one) => one.name)

describe("the project's pages, in the bar", () => {
  test('are the Brief, the Map, the Assembly, Export and each item, under their names, the Brief left of the Map', () => {
    const html = draw('map')
    expect(html).toMatch(/<nav [^>]*aria-label="Project"/)
    expect(links(html).map((one) => one.name)).toEqual(['Brief', 'Map', 'Assembly', 'Export', 'todo', 'ideas'])
    expect(current('export')).toEqual(['Export'])
    expect(barCurrent('export', [])).toBe('map')
  })

  test('are the Brief and the Map alone before the items are listed, and with none', () => {
    expect(links(draw('map', null)).map((one) => one.name)).toEqual(['Brief', 'Map'])
    expect(links(draw('assembly', [])).map((one) => one.name)).toEqual(['Brief', 'Map'])
    expect(current('brief', [])).toEqual(['Brief'])
  })

  test('mark the one on show, and no other', () => {
    expect(current('brief')).toEqual(['Brief'])
    expect(current('map')).toEqual(['Map'])
    expect(current('assembly')).toEqual(['Assembly'])
    expect(current('todo')).toEqual(['todo'])
    expect(current('todo/text')).toEqual(['todo'])
    // Compare is of an item.
    expect(current('ideas@1..2')).toEqual(['ideas'])
  })

  test('mark the Map when what was asked for is not there, which is what the page shows', () => {
    expect(barCurrent('gone/text', items)).toBe('map')
    expect(barCurrent('gone@1..2', items)).toBe('map')
    expect(barCurrent('assembly', [])).toBe('map')
    expect(barCurrent('assembly', null)).toBe('map')
  })

  test('say how an item stands in words, and in a shape of its dot, not in colour alone', () => {
    const built = (id: string, over: Partial<BuildState>): BuildState => ({ item: id, status: 'ok', number: 2, stale: false, seconds: 1, ...over })
    const list = [item('fine'), item('broken'), item('making'), item('off', { state: 'toolkit-off' }), item('lost', { state: 'folder-missing' })]
    const html = draw('map', list, { broken: built('broken', { status: 'failed', verdict: 'no shape' }), making: built('making', { status: 'building' }) })
    expect(links(html).slice(4).map(({ name, title, tone }) => [name, title, tone])).toEqual([
      ['fine', 'Note', 'plain'],
      ['broken', 'Note, #2 failed: no shape', 'failed'],
      ['making', 'Note, #2 building', 'running'],
      ['off', 'Note, Toolkit off', 'off'],
      ['lost', 'Note, Folder missing', 'failed']
    ])
  })
})

describe("an item's link in the bar", () => {
  const owner = { name: 'Example', icon: { id: 'example', stamp: 1, light: 'a.svg', small: { light: 's.svg' } } }
  const link = (over: Partial<ItemState>): string => [...draw('map', [item('todo', over)]).matchAll(/<a [^>]*bar-page-item[^>]*>.*?<\/a>/g)][0]![0]

  test('has its toolkit’s small logo under the toolkit’s name, after the dot and before the id', () => {
    expect(link({ owner })).toMatch(/<span class="bar-dot"[^>]*><\/span><img class="toolkit-logo" alt="Example" title="Example" [^>]*src="molda-toolkit:\/\/example\/s\.svg\?v=1"[^>]*\/><span class="num">todo<\/span><\/a>$/)
  })

  test('keeps the logo as it is however the item stands: the dot says the state', () => {
    const logo = (state: ItemState['state']): string => /<img [^>]*>/.exec(link({ owner, state }))![0]
    expect(logo('toolkit-failed')).toBe(logo('ready'))
  })

  test('the Map and the Assembly have none', () => {
    expect(draw('map', [])).not.toContain('toolkit-logo')
  })
})

describe('what the button says of the items behind it', () => {
  test('is the worst of their states, failed before running, waiting and off, with how many are that way', () => {
    expect(behindSaid(['plain', 'off', 'waiting', 'running', 'failed', 'failed'])).toEqual({ tone: 'failed', words: '2 failed' })
    expect(behindSaid(['off', 'waiting', 'running'])).toEqual({ tone: 'running', words: '1 building' })
    expect(behindSaid(['off', 'waiting', 'waiting', 'plain'])).toEqual({ tone: 'waiting', words: '2 waiting for you' })
    expect(behindSaid(['plain', 'off'])).toEqual({ tone: 'off', words: '1 off' })
  })

  test('is nothing where all of them are well', () => {
    expect(behindSaid(['plain', 'plain'])).toBeNull()
    expect(behindSaid([])).toBeNull()
  })
})

describe('a reference, in the bar', () => {
  const failed: BuildState = { item: 'rig', status: 'failed', number: 3, seconds: 1, verdict: 'no shape', stale: false }

  test('is a link like any item, in the order of molda.json, with the dot of how it stands', () => {
    const list = [item('todo'), item('rig', { reference: true }), item('ideas')]
    expect(links(draw('map', list, { rig: failed })).slice(4).map(({ name, title, tone }) => [name, title, tone])).toEqual([
      ['todo', 'Note', 'plain'],
      ['rig', 'Note, #3 failed: no shape', 'failed'],
      ['ideas', 'Note', 'plain']
    ])
  })

  test('counts in the dot of the button as any item does, where it is among those behind it', () => {
    const tones = [item('todo'), item('rig', { reference: true }), item('ideas')].map((one) => links(draw('map', [one], one.id === 'rig' ? { rig: failed } : {})).slice(4)[0]!.tone as never)
    expect(behindSaid(tones)).toEqual({ tone: 'failed', words: '1 failed' })
    expect(behindSaid(tones.filter((_tone, at) => at !== 1))).toBeNull()
  })
})

describe('an item a question waits on', () => {
  const marked = (list: ItemState[], builds: Record<string, BuildState> = {}) =>
    links(renderToStaticMarkup(<ProjectNav view="map" items={list} builds={builds} waiting={{ todo: 1, ideas: 2 }} onGo={() => {}} />)).slice(4).map(({ title, tone }) => [title, tone])

  test('has the waiting dot, and says in words how many wait', () => {
    expect(marked([item('todo'), item('ideas'), item('done')])).toEqual([
      ['Note, 1 question waiting for you', 'waiting'],
      ['Note, 2 questions waiting for you', 'waiting'],
      ['Note', 'plain']
    ])
  })

  test('keeps the dot of what went wrong, and says both', () => {
    expect(marked([item('todo', { state: 'toolkit-off' })], {})).toEqual([['Note, Toolkit off, 1 question waiting for you', 'off']])
    expect(marked([item('todo')], { todo: { item: 'todo', status: 'failed', number: 2, seconds: 1, verdict: 'no shape', stale: false } })).toEqual([['Note, #2 failed: no shape, 1 question waiting for you', 'failed']])
  })
})
