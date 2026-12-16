import { NO_CONTROLS, ORIGIN } from '@molda/sdk'
import type { ItemState } from '../../shared/items'
import { drawnInAssembly } from '../../shared/place'
import { isShown, onlyPart, type ScenePart } from '../scene/parts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { sceneControls } from '../scene/controls'
import { assemblySwitches } from './assemblySwitches'
import { type Only, onlyShown } from './onlyShown'

beforeEach(() => {
  onlyShown.reset()
  sceneControls.reset()
  assemblySwitches.reset()
})

const CUT = { at: [0, 0, 5] as [number, number, number], normal: [0, 0, 1] as [number, number, number] }
const switches = (project = 'p1'): Record<string, boolean> => Object.fromEntries(assemblySwitches.of(project))
const hidden = (item: string, project = 'p1'): string[] => sceneControls.get(project, item).hidden

/** Shows a part of `todo` alone, as the tree does: every other part of both notes is hidden. */
const partOnly = (ref: string, project = 'p1'): [Only, () => void] => [
  { scene: 'assembly', ref, name: ref },
  () => {
    const all = ['todo/title', 'todo/body', 'ideas/title', 'ideas/body']
    for (const item of ['todo', 'ideas']) sceneControls.set(project, item, { hidden: all.filter((one) => one.startsWith(`${item}/`) && one !== ref) })
  }
]
/** Draws an item alone in the Assembly, as its row does. */
const itemOnly = (id: string, project = 'p1'): [Only, () => void] => [
  { scene: 'assembly', ref: id, name: id },
  () => assemblySwitches.only(project, id, ['todo', 'ideas', 'rig'])
]

describe('showing one thing only, and going back from it', () => {
  test('pressed again, puts back exactly what was hidden and switched before', () => {
    sceneControls.set('p1', 'ideas', { hidden: ['ideas/title'] })
    assemblySwitches.set('p1', 'todo', false)
    onlyShown.toggle('p1', ...partOnly('todo/body'))
    expect(onlyShown.of('p1')).toEqual({ scene: 'assembly', ref: 'todo/body', name: 'todo/body' })
    expect(hidden('todo')).toEqual(['todo/title'])
    onlyShown.toggle('p1', ...itemOnly('ideas'))
    expect(switches()).toEqual({ todo: false, ideas: true, rig: false })

    onlyShown.toggle('p1', ...itemOnly('ideas'))
    expect(onlyShown.of('p1')).toBeNull()
    expect(hidden('todo')).toEqual([])
    expect(hidden('ideas')).toEqual(['ideas/title'])
    expect(switches()).toEqual({ todo: false })
  })

  test('says what was shown before the first press while it is on, and nothing after', () => {
    sceneControls.set('p1', 'ideas', { hidden: ['ideas/title'] })
    assemblySwitches.set('p1', 'todo', false)
    expect(onlyShown.before('p1')).toBeNull()
    onlyShown.toggle('p1', ...partOnly('todo/body'))
    onlyShown.toggle('p1', ...itemOnly('ideas'))
    const before = onlyShown.before('p1')!
    expect(Object.fromEntries(before.switches)).toEqual({ todo: false })
    expect(before.hidden).toEqual({ ideas: ['ideas/title'] })
    onlyShown.back('p1')
    expect(onlyShown.before('p1')).toBeNull()
  })

  test('on another row while it is on, shows that one alone, and going back is to what was before the first', () => {
    sceneControls.set('p1', 'ideas', { hidden: ['ideas/title'] })
    onlyShown.toggle('p1', ...partOnly('todo/body'))
    onlyShown.toggle('p1', ...partOnly('ideas/body'))
    expect(onlyShown.of('p1')?.ref).toBe('ideas/body')
    expect(hidden('todo')).toEqual(['todo/title', 'todo/body'])
    onlyShown.toggle('p1', ...partOnly('ideas/body'))
    expect(onlyShown.of('p1')).toBeNull()
    expect(hidden('todo')).toEqual([])
    expect(hidden('ideas')).toEqual(['ideas/title'])
  })

  test('back puts it back too, and says so; with none on it says not and changes nothing', () => {
    expect(onlyShown.back('p1')).toBe(false)
    onlyShown.toggle('p1', ...partOnly('todo/body'))
    expect(onlyShown.back('p1')).toBe(true)
    expect(hidden('todo')).toEqual([])
    expect(hidden('ideas')).toEqual([])
    expect(onlyShown.back('p1')).toBe(false)
  })

  test("ends at any other change of what is hidden, such as an eye's, which it leaves as that change made it", () => {
    onlyShown.toggle('p1', ...partOnly('todo/body'))
    sceneControls.set('p1', 'ideas', { hidden: [] })
    expect(onlyShown.of('p1')).toBeNull()
    expect(onlyShown.back('p1')).toBe(false)
    expect(hidden('ideas')).toEqual([])
    expect(hidden('todo')).toEqual(['todo/title'])
  })

  test("ends at any other change of a switch, such as an item's own or Show all", () => {
    onlyShown.toggle('p1', ...itemOnly('ideas'))
    assemblySwitches.set('p1', 'todo', true)
    expect(onlyShown.of('p1')).toBeNull()
    expect(switches()).toEqual({ todo: true, ideas: true, rig: false })

    onlyShown.toggle('p1', ...itemOnly('ideas'))
    assemblySwitches.showAll('p1')
    expect(onlyShown.back('p1')).toBe(false)
    expect(switches()).toEqual({})
  })

  test('does not end at a cut or a move apart, and going back keeps them', () => {
    sceneControls.set('p1', 'todo', { offsets: { 'todo/title': [0, 0, 4] } })
    onlyShown.toggle('p1', ...partOnly('todo/body'))
    sceneControls.set('p1', 'todo', { clip: CUT })
    sceneControls.set('p1', 'ideas', { offsets: { 'ideas/body': [1, 0, 0] } })
    expect(onlyShown.of('p1')?.ref).toBe('todo/body')
    expect(onlyShown.back('p1')).toBe(true)
    expect(sceneControls.get('p1', 'todo')).toEqual({ clip: CUT, offsets: { 'todo/title': [0, 0, 4] }, hidden: [] })
    expect(sceneControls.get('p1', 'ideas')).toEqual({ ...NO_CONTROLS, offsets: { 'ideas/body': [1, 0, 0] } })
  })

  test("leaves another project's as it is", () => {
    sceneControls.set('p2', 'todo', { hidden: ['todo/body'] })
    assemblySwitches.set('p2', 'rig', true)
    onlyShown.toggle('p1', ...partOnly('todo/title'))
    onlyShown.toggle('p2', ...itemOnly('todo', 'p2'))
    expect(onlyShown.back('p1')).toBe(true)
    expect(onlyShown.of('p2')?.ref).toBe('todo')
    sceneControls.set('p1', 'todo', { hidden: ['todo/title'] })
    expect(onlyShown.of('p2')?.ref).toBe('todo')
    expect(onlyShown.back('p2')).toBe(true)
    expect(hidden('todo', 'p2')).toEqual(['todo/body'])
    expect(switches('p2')).toEqual({ rig: true })
  })

  test('keeps a reference the person switched on by hand on, once it is back', () => {
    assemblySwitches.set('p1', 'rig', true)
    onlyShown.toggle('p1', ...itemOnly('todo'))
    expect(switches().rig).toBe(false)
    onlyShown.toggle('p1', ...itemOnly('todo'))
    expect(switches()).toEqual({ rig: true })
  })

  test('end forgets it and changes nothing drawn', () => {
    onlyShown.toggle('p1', ...itemOnly('todo'))
    onlyShown.end('p1')
    expect(onlyShown.of('p1')).toBeNull()
    expect(switches()).toEqual({ todo: true, ideas: false, rig: false })
  })

  test('tells who listens when it begins, moves to another and ends, and not of what it writes itself besides', () => {
    const told = vi.fn()
    const off = onlyShown.subscribe(told)
    onlyShown.toggle('p1', ...partOnly('todo/body'))
    expect(told).toHaveBeenCalledTimes(1)
    onlyShown.toggle('p1', ...partOnly('ideas/body'))
    expect(told).toHaveBeenCalledTimes(2)
    sceneControls.set('p1', 'todo', { hidden: [] })
    expect(told).toHaveBeenCalledTimes(3)
    off()
    onlyShown.toggle('p1', ...partOnly('todo/body'))
    expect(told).toHaveBeenCalledTimes(3)
  })
})

describe('from a part to an item and back, with the writes of the tree', () => {
  /** Two placed items of two parts each, and a reference that begins off. */
  const ITEMS = [{ id: 'a' }, { id: 'b' }, { id: 'rig', reference: true }].map(({ id, reference }) => ({
    id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [], ...(reference ? { reference } : {})
  })) as ItemState[]
  const PARTS: ScenePart[] = ['a/top', 'a/base', 'b/top', 'b/base', 'rig/top'].map((ref) => ({ ref, item: ref.split('/')[0]!, name: ref.split('/')[1]!, above: [], covered: false }))
  const hiddenOf = (item: string): string[] => sceneControls.get('p1', item).hidden
  /** The parts the Assembly reads: those of the items it draws. */
  const read = (): ScenePart[] => PARTS.filter((part) => drawnInAssembly(ITEMS.find((item) => item.id === part.item)!, assemblySwitches.of('p1')))
  /** What is drawn: each part read that is not hidden. */
  const drawn = (): string[] => read().filter((part) => isShown(part, hiddenOf(part.item))).map((part) => part.ref)
  /** The presses of the tree's rows: a part's, of what the scene has read, and an item's. */
  const pressPart = (ref: string): void =>
    onlyShown.toggle('p1', { scene: 'assembly', ref, name: ref }, () => {
      for (const [item, hidden] of Object.entries(onlyPart(read(), hiddenOf, ref))) sceneControls.set('p1', item, { hidden })
    })
  const pressItem = (id: string): void =>
    onlyShown.toggle('p1', { scene: 'assembly', ref: id, name: id }, () => assemblySwitches.only('p1', id, ITEMS.map((item) => item.id)))
  /** As the person had it before the first press: a part hidden by hand, and the reference switched on. */
  const asBefore = (): void => {
    sceneControls.set('p1', 'a', { hidden: ['a/base'] })
    assemblySwitches.set('p1', 'rig', true)
  }
  const isAsBefore = (): void => {
    expect(onlyShown.of('p1')).toBeNull()
    expect(switches()).toEqual({ rig: true })
    expect([hiddenOf('a'), hiddenOf('b'), hiddenOf('rig')]).toEqual([['a/base'], [], []])
    expect(drawn()).toEqual(['a/top', 'b/top', 'b/base', 'rig/top'])
  }

  test('a part of one item, then another item: that item alone is drawn whole, and going back puts both back', () => {
    asBefore()
    pressPart('a/top')
    expect(drawn()).toEqual(['a/top'])
    pressItem('b')
    expect(drawn()).toEqual(['b/top', 'b/base'])
    expect(onlyShown.of('p1')?.ref).toBe('b')
    pressItem('b')
    isAsBefore()
  })

  test('an item, then a part of it: that part alone, the other items still left out, and going back puts both back', () => {
    asBefore()
    pressItem('b')
    pressPart('b/top')
    expect(drawn()).toEqual(['b/top'])
    expect(switches()).toEqual({ a: false, b: true, rig: false })
    expect(onlyShown.back('p1')).toBe(true)
    isAsBefore()
  })

  test('a part, an item, then a part again: each alone in turn, and going back is to before the first', () => {
    asBefore()
    pressPart('a/top')
    pressItem('b')
    pressPart('b/base')
    expect(drawn()).toEqual(['b/base'])
    pressPart('b/base')
    isAsBefore()
  })
})
