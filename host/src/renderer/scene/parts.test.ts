import { ORIGIN } from '@molda/sdk'
import { afterEach, describe, expect, test } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { square, testGlb } from '../../test/glb'
import { parseGlb, type SceneItem } from './content'
import { isShown, onlyPart, partTree, type ScenePart, showAllParts, showGroup, showPart } from './parts'
import { Scene } from './Scene'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const refs: RefMap = { format: 1, nodes: { body: 'body', title: 'title', gone: 'gone' }, ranges: [] }
const item = (id: string, over: Partial<SceneItem> = {}, map: RefMap = refs): SceneItem => ({
  id, toolkit: 'example', kind: 'note', frame: ORIGIN, content: { glb: id, refs: map, version: '1' }, ...over
})

const made: Scene[] = []
afterEach(() => {
  for (const one of made.splice(0)) one.dispose()
})
async function scene(nodes: Parameters<typeof testGlb>[0], ...list: SceneItem[]): Promise<Scene> {
  const one = new Scene(null, { project, load: async () => parseGlb(testGlb(nodes, [[square(40, 0)], [square(10, 4)]])) })
  made.push(one)
  one.setItems(list)
  await one.settled()
  return one
}
const FLAT = [{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }, { name: 'unnamed', mesh: 1 }]

const part = (ref: string, above: string[] = [], covered = false): ScenePart => ({
  ref, item: ref.split('/')[0]!, name: ref.split('/').slice(1).join('/'), above, covered
})

/** A part with a mesh of its own, drawn in the material of a file that names none, which is white. */
const meshed = (ref: string): ScenePart => ({ ...part(ref), colour: '#ffffff' })

describe('the parts of a scene', () => {
  test("are the nodes its items' ref maps name and their content has, in the content's order", async () => {
    const one = await scene(FLAT, item('todo'), item('ideas'))
    expect(one.parts()).toEqual([meshed('todo/body'), meshed('todo/title'), meshed('ideas/body'), meshed('ideas/title')])
  })

  test('are one for each ref, however many nodes it names', async () => {
    const one = await scene(FLAT, item('todo', {}, { format: 1, nodes: { body: 'lid', title: 'lid' }, ranges: [] }))
    expect(one.parts()).toEqual([meshed('todo/lid')])
  })

  test('say which of them each is within', async () => {
    const one = await scene([{ name: 'body', children: [1] }, { name: 'title', mesh: 1 }], item('todo'))
    expect(one.parts()).toStrictEqual([part('todo/body'), { ...part('todo/title', ['todo/body']), parent: 'todo/body', colour: '#ffffff' }])
  })

  test('have the colour of their own material, a group none that has only what is within it', async () => {
    const bytes = () =>
      testGlb([{ name: 'body', children: [1] }, { name: 'title', mesh: 0 }, { name: 'gone', mesh: 1 }], [[square(40, 0)], [square(10, 4)]], undefined, [
        [1, 0, 0],
        [0, 0, 1]
      ])
    const one = new Scene(null, { project, load: async () => parseGlb(bytes()) })
    made.push(one)
    one.setItems([item('todo')])
    await one.settled()
    const colours = (): Array<[string, string | undefined]> => one.parts().map((each) => [each.ref, each.colour])
    expect(colours()).toEqual([['todo/body', undefined], ['todo/title', '#ff0000'], ['todo/gone', '#0000ff']])
    // What is drawn over it for the selection, or to see through it, is not its colour.
    one.select(['todo/title'])
    one.setOpacity({ 'todo/gone': 0.5 })
    expect(colours()).toEqual([['todo/body', undefined], ['todo/title', '#ff0000'], ['todo/gone', '#0000ff']])
  })

  test('say which build of its item each is of', async () => {
    const one = await scene(FLAT, item('todo', { content: { glb: 'todo', refs, version: '1', build: 3 } }))
    expect(one.parts().map((each) => each.build)).toEqual([3, 3])
  })

  test("say which are of a content a follower's covers", async () => {
    const one = await scene(FLAT, item('todo'), item('study', { placedWith: 'todo', content: { glb: 's', refs, version: '1', covers: true } }))
    expect(one.parts().filter((each) => each.covered).map((each) => each.ref)).toEqual(['todo/body', 'todo/title'])
  })
})

describe('what showing and hiding parts asks of the scene controls', () => {
  // A lid with a knob in it, a base, and a part of another item.
  const parts = [part('box/lid'), part('box/knob', ['box/lid']), part('box/base'), part('arm/bar')]
  const none = (): string[] => []

  test('hides one, keeping what else is hidden, a toolkit\'s own too, and shows it again', () => {
    const hidden = (item: string): string[] => (item === 'box' ? ['box/screw'] : [])
    expect(showPart(parts, hidden, 'box/base', false)).toEqual({ box: ['box/screw', 'box/base'] })
    expect(showPart(parts, () => ['box/screw', 'box/base'], 'box/base', true)).toEqual({ box: ['box/screw'] })
  })

  test('says a part is shown while neither it nor one it is within is hidden, and showing it shows those too', () => {
    const hidden = (_item: string): string[] => ['box/lid']
    expect(parts.map((one) => isShown(one, hidden(one.item)))).toEqual([false, false, true, true])
    expect(showPart(parts, hidden, 'box/knob', true)).toEqual({ box: [] })
  })

  test('shows one only: every other part of every item is hidden, but what it is within and what is within it', () => {
    expect(onlyPart(parts, none, 'box/base')).toEqual({ box: ['box/lid', 'box/knob'], arm: ['arm/bar'] })
    expect(onlyPart(parts, none, 'box/knob')).toEqual({ box: ['box/base'], arm: ['arm/bar'] })
    expect(onlyPart(parts, none, 'box/lid')).toEqual({ box: ['box/base'], arm: ['arm/bar'] })
    // What was hidden of it is shown, and what is no part of the list stays hidden.
    expect(onlyPart(parts, (item) => (item === 'box' ? ['box/base', 'box/screw'] : []), 'box/base').box).toEqual(['box/screw', 'box/lid', 'box/knob'])
  })

  test('shows all, and leaves hidden what is no part of the list', () => {
    expect(showAllParts(parts, (item) => (item === 'box' ? ['box/lid', 'box/screw'] : ['arm/bar']))).toEqual({ box: ['box/screw'], arm: [] })
  })
})

describe('the parts as a tree', () => {
  const parts = [part('box/lid'), { ...part('box/knob', ['box/lid']), parent: 'box/lid' }, { ...part('box/cap', ['box/lid', 'box/knob']), parent: 'box/knob' }, part('box/base')]

  test('has each under the one it is within, in their order', () => {
    const shape = (nodes: ReturnType<typeof partTree>): unknown[] => nodes.map((node) => [node.part.name, shape(node.children)])
    expect(shape(partTree(parts))).toEqual([['lid', [['knob', [['cap', []]]]]], ['base', []]])
  })

  test('hides a group by its own ref, and showing it shows all of it again', () => {
    expect(showGroup(parts, () => ['box/screw'], 'box/lid', false)).toEqual({ box: ['box/screw', 'box/lid'] })
    expect(showGroup(parts, () => ['box/screw', 'box/lid', 'box/cap', 'box/base'], 'box/lid', true)).toEqual({ box: ['box/screw', 'box/base'] })
    // What it is within is shown too.
    expect(showGroup(parts, () => ['box/lid', 'box/cap'], 'box/knob', true)).toEqual({ box: [] })
  })
})

describe('the opacity of parts', () => {
  const NESTED = [{ name: 'body', children: [1] }, { name: 'title', mesh: 1 }, { name: 'gone', mesh: 1 }]

  test('is drawn on that part alone, though others share its material, and is taken off at 1', async () => {
    const one = await scene(FLAT, item('todo'), item('ideas'))
    one.setOpacity({ 'todo/title': 0.4 })
    expect(one.faded()).toEqual({ 'todo/title': 0.4 })
    one.setOpacity({ 'todo/title': 0.7, 'ideas/body': 0.2 })
    expect(one.faded()).toEqual({ 'todo/title': 0.7, 'ideas/body': 0.2 })
    one.setOpacity({ 'todo/title': 1 })
    expect(one.faded()).toEqual({})
  })

  test('stays through a selection, and through what the controls do', async () => {
    const one = await scene(FLAT, item('todo'))
    one.setOpacity({ 'todo/title': 0.4 })
    one.select(['todo/title'])
    expect(one.highlighted()).toEqual(['todo/title'])
    expect(one.faded()).toEqual({ 'todo/title': 0.4 })
    one.setControls({ todo: { clip: null, offsets: {}, hidden: ['todo/body'] } })
    expect(one.faded()).toEqual({ 'todo/title': 0.4 })
    one.select([])
    expect(one.faded()).toEqual({ 'todo/title': 0.4 })
    one.setOpacity({})
    expect(one.faded()).toEqual({})
  })

  test('is put on content that is read after it was chosen', async () => {
    const one = await scene(NESTED, item('todo'))
    one.setOpacity({ 'todo/title': 0.4 })
    one.setItems([item('todo', { content: { glb: 'todo-2', refs, version: '2' } })])
    await one.settled()
    expect(one.faded()).toEqual({ 'todo/title': 0.4 })
  })
})
