import { type Legend, ORIGIN, type SceneControls } from '@molda/sdk'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { square, testGlb } from '../../test/glb'
import { plainText } from '../../test/plainText'
import { parseGlb, type SceneItem } from '../scene/content'
import { Scene } from '../scene/Scene'
import { SceneLegend } from './SceneLegend'

const legend: Legend = {
  label: 'Height',
  unit: 'mm',
  min: 0,
  max: 42,
  ramp: [{ at: 0, colour: '#1b1f5e' }, { at: 0.25, colour: '#2f8f8a' }, { at: 1, colour: '#f4e76e' }],
  marks: [{ value: 21, label: 'Limit' }],
  note: 'Estimate: from a coarse sample'
}

const read = (html: string): string => plainText(html.replace(/<\/(p|span|figure|div)>/g, ' ')).replace(/\s+/g, ' ').trim()
const draw = (ids: string[], more = 0, over: Legend = legend): string =>
  renderToStaticMarkup(<SceneLegend legends={{ shown: ids.map((id) => ({ id, legend: over })), more }} />)

describe('the legend over a scene', () => {
  test('says the item, the label and unit, the two ends, each mark and the note', () => {
    const html = draw(['s1'])
    expect(read(html)).toBe('s1 Height (mm) 42.0 Limit 0 Estimate: from a coarse sample')
    expect(html).toContain('aria-label="Legend of s1"')
  })

  test('draws the ramp as it is given, from the bottom up, and each mark as a line at its value', () => {
    const html = draw(['s1'])
    expect(html).toContain('linear-gradient(to top, #1b1f5e 0%, #2f8f8a 25%, #f4e76e 100%)')
    expect(html).toMatch(/class="scene-legend-line" style="top:60px"/)
  })

  test('says how many more there are', () => {
    expect(read(draw(['d', 'c', 'b'], 1))).toContain('and 1 more')
    expect(read(draw(['s1']))).not.toContain('more')
  })

  test('is not there where no content has one', () => {
    expect(draw([])).toBe('')
  })
})

// What a scene says there is to draw: asked of a scene off the screen, which reads its content with no WebGL.
describe('the legends of a scene', () => {
  const refs: RefMap = { format: 1, nodes: { body: 'body', title: 'title' }, ranges: [] }
  const glb = () => testGlb([{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }], [[square(40, 0)], [square(10, 4, 0, 10)]])

  const item = (id: string, given?: Legend, version = '1'): SceneItem => ({
    id, toolkit: 'example', kind: 'note', frame: ORIGIN, content: { glb: `${id}@${version}`, refs, version, ...(given ? { legend: given } : {}) }
  })

  async function sceneOf(items: SceneItem[], controls: Record<string, SceneControls> = {}): Promise<Scene> {
    const scene = new Scene(null, { project: { id: 'p1', dir: '/projects/lamp', name: 'lamp' }, load: async () => parseGlb(glb()) })
    scene.setItems(items)
    scene.setControls(controls)
    await scene.settled()
    return scene
  }
  const hidden = (...names: string[]): SceneControls => ({ clip: null, offsets: {}, hidden: names })

  test('are of the items that draw and have one, the last of the list first', async () => {
    const scene = await sceneOf([item('a', legend), item('plain'), item('b', legend)])
    expect(scene.legends()).toEqual({ shown: [{ id: 'b', legend }, { id: 'a', legend }], more: 0 })
    scene.dispose()
  })

  test('past 3 are counted: and 1 more for four', async () => {
    const scene = await sceneOf(['a', 'b', 'c', 'd'].map((id) => item(id, legend)))
    expect(scene.legends().shown.map((one) => one.id)).toEqual(['d', 'c', 'b'])
    expect(read(renderToStaticMarkup(<SceneLegend legends={scene.legends()} />))).toContain('and 1 more')
    scene.dispose()
  })

  test('leave out a content hidden whole, and keep one of which something is drawn', async () => {
    const scene = await sceneOf([item('a', legend), item('b', legend)], { a: hidden('a/body', 'a/title'), b: hidden('b/body') })
    expect(scene.legends().shown.map((one) => one.id)).toEqual(['b'])
    scene.setControls({})
    expect(scene.legends().shown.map((one) => one.id)).toEqual(['b', 'a'])
    scene.setControls({ a: hidden('a/body', 'a/title'), b: hidden('b/body', 'b/title') })
    expect(renderToStaticMarkup(<SceneLegend legends={scene.legends()} />)).toBe('')
    scene.dispose()
  })

  test("of a content that a follower's covers is not drawn: the follower's stands in its place, until it is hidden whole", async () => {
    const own = { ...legend, label: 'Over it' }
    const follower = (covers: boolean, given?: Legend): SceneItem => {
      const made = item('s1', given)
      return { ...made, placedWith: 'a', content: { ...made.content!, ...(covers ? { covers: true as const } : {}) } }
    }
    const ids = (scene: Scene): string[] => scene.legends().shown.map((one) => one.id)

    const scene = await sceneOf([item('a', legend), follower(true, own)])
    expect(scene.legends()).toEqual({ shown: [{ id: 's1', legend: own }], more: 0 })
    scene.setControls({ s1: hidden('s1/body', 's1/title') })
    expect(ids(scene)).toEqual(['a'])
    scene.setControls({})
    expect(ids(scene)).toEqual(['s1'])
    scene.dispose()

    // A follower with no legend of its own still covers: the covered one's goes with its content.
    const bare = await sceneOf([item('a', legend), follower(true)])
    expect(ids(bare)).toEqual([])
    bare.dispose()
    const over = await sceneOf([item('a', legend), follower(false, own)])
    expect(ids(over)).toEqual(['s1', 'a'])
    over.dispose()
  })

  // The rule that says whether a follower still covers: both go by it.
  test('go by the nodes the ref map names in saying that a content is hidden whole', async () => {
    const some: RefMap = { format: 1, nodes: { body: 'body' }, ranges: [] }
    const made = item('a', legend)
    const scene = await sceneOf([{ ...made, content: { ...made.content!, refs: some } }], { a: hidden('a/body') })
    expect(scene.legends().shown).toEqual([])
    scene.dispose()
  })

  test('are of what is drawn: a new content brings its own, or none, and an item that leaves takes it', async () => {
    const scene = await sceneOf([item('a', legend)])
    const hotter = { ...legend, max: 80 }
    scene.setItems([item('a', hotter, '2')])
    // The old content is drawn until the new one is read, and so is its legend.
    expect(scene.legends().shown).toEqual([{ id: 'a', legend }])
    await scene.settled()
    expect(scene.legends().shown).toEqual([{ id: 'a', legend: hotter }])
    scene.setItems([item('a', undefined, '3')])
    await scene.settled()
    expect(scene.legends().shown).toEqual([])
    scene.setItems([item('a', legend, '4')])
    await scene.settled()
    scene.setItems([])
    expect(scene.legends().shown).toEqual([])
    scene.dispose()
  })
})
