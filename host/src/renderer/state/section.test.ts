import { afterEach, describe, expect, test, vi } from 'vitest'
import { sceneControls } from '../scene/controls'
import type { SectionBar } from '../scene/section'
import { cutOf, firstCut, heldIn, section, SECTION_OFF } from './section'

const bar = (from: number, to: number): SectionBar => ({ ref: 'a', name: 'a', colour: '#000000', from, to })
const CLIP = { at: [0, 0, 1] as [number, number, number], normal: [0, 0, 1] as [number, number, number] }

afterEach(() => {
  section.reset()
  sceneControls.reset()
})

describe('a first cut', () => {
  test('goes across the axis the camera looks most along, through the middle, open towards the viewer', () => {
    const bars = { x: [bar(-10, 30)], y: [bar(0, 4)], z: [bar(-5, 15)] }
    // From in front, looking along +Y: the viewer is short of the middle, so that side is cut away.
    expect(firstCut([0.2, 1, -0.3], (axis) => bars[axis])).toEqual({ axis: 'y', at: { y: 2 }, flip: true })
    // From above, looking down: what is over the middle goes.
    expect(firstCut([0.1, 0.2, -1], (axis) => bars[axis])).toEqual({ axis: 'z', at: { z: 5 }, flip: false })
    expect(firstCut([-1, 0, 0], () => [])).toEqual({ axis: 'x', at: { x: 0 }, flip: false })
  })

  test('meets something: where the middle of the whole lies in no bar, it goes to the middle of the bar nearest it', () => {
    // Two items with a gap between them: the middle of the whole, 20, is in neither.
    expect(firstCut([0, 1, 0], () => [bar(-15, 15), bar(24, 55)])).toEqual({ axis: 'y', at: { y: 39.5 }, flip: true })
    expect(firstCut([0, 1, 0], () => [bar(-15, 18), bar(25, 55)])).toEqual({ axis: 'y', at: { y: 1.5 }, flip: true })
    // As near to both: the first of them.
    expect(firstCut([0, 1, 0], () => [bar(-15, 15), bar(25, 55)])).toEqual({ axis: 'y', at: { y: 0 }, flip: true })
    // A middle in a bar stays, the edge of one too.
    expect(firstCut([0, 1, 0], () => [bar(0, 10), bar(10, 30)])).toEqual({ axis: 'y', at: { y: 15 }, flip: true })
    expect(firstCut([0, 1, 0], () => [bar(0, 15), bar(20, 30)])).toEqual({ axis: 'y', at: { y: 15 }, flip: true })
  })

  test('is held within what is drawn', () => {
    expect([heldIn(50, [bar(0, 10), bar(5, 20)]), heldIn(-50, [bar(0, 10)]), heldIn(Number.NaN, [bar(0, 10)])]).toEqual([20, 0, 5])
    const on = { ...SECTION_OFF, on: true, axis: 'x' as const, at: { x: 99 } }
    expect(cutOf(on, [bar(0, 10)])).toEqual({ axis: 'x', at: 10, flip: false, whole: [] })
    expect(cutOf(SECTION_OFF, [bar(0, 10)])).toBeNull()
  })
})

describe('the Section of a scene', () => {
  test('is off at first, and keeps where it was for the next on', () => {
    expect(section.of('p', 'assembly')).toEqual(SECTION_OFF)
    section.turnOn('p', 'assembly', [0, 0, -1], () => [bar(0, 10)])
    section.set('p', 'assembly', { at: { z: 3 }, whole: ['lamp'] })
    section.set('p', 'assembly', { on: false })
    const barsAsked = vi.fn(() => [bar(0, 100)])
    section.turnOn('p', 'assembly', [1, 0, 0], barsAsked)
    expect(barsAsked).not.toHaveBeenCalled()
    expect(section.of('p', 'assembly')).toEqual({ on: true, axis: 'z', at: { z: 3 }, flip: false, whole: ['lamp'] })
    // Each scene and each project has its own.
    expect(section.of('p', 'lamp').on).toBe(false)
    expect(section.of('q', 'assembly').on).toBe(false)
  })

  test('turned on before anything is read, has its first cut worked out once there are bars, and never moves one set', () => {
    let bars: SectionBar[] = []
    const stop = section.provide('p', 'lamp', { look: () => [0, 0, -1], barsOf: () => bars })
    section.toggle('p', 'lamp')
    expect(section.of('p', 'lamp')).toMatchObject({ on: true, at: {} })
    section.placeFirst('p', 'lamp')
    expect(section.of('p', 'lamp').at).toEqual({})
    bars = [bar(10, 30)]
    section.placeFirst('p', 'lamp')
    expect(section.of('p', 'lamp')).toMatchObject({ on: true, axis: 'z', at: { z: 20 } })
    // A place set is the person's: no later bars move it.
    section.set('p', 'lamp', { at: { z: 12 } })
    bars = [bar(50, 90)]
    section.placeFirst('p', 'lamp')
    expect(section.of('p', 'lamp').at).toEqual({ z: 12 })
    stop()
  })

  test('leaves a ref whole, and cuts it again', () => {
    section.toggleWhole('p', 'lamp', 'lamp/body')
    section.toggleWhole('p', 'lamp', 'lamp/lid')
    section.toggleWhole('p', 'lamp', 'lamp/body')
    expect(section.of('p', 'lamp').whole).toEqual(['lamp/lid'])
  })

  test('turned on, empties the clip of each item the scene draws, and of what comes into it while on', () => {
    sceneControls.set('p', 'lamp', { clip: CLIP })
    sceneControls.set('p', 'fan', { clip: CLIP })
    section.draws('p', 'assembly', ['lamp'])
    section.set('p', 'assembly', { on: true })
    expect([sceneControls.get('p', 'lamp').clip, sceneControls.get('p', 'fan').clip]).toEqual([null, CLIP])
    section.draws('p', 'assembly', ['lamp', 'fan'])
    expect(sceneControls.get('p', 'fan').clip).toBeNull()
  })

  test("is turned off in each scene that draws an item a toolkit's new clip is set on", () => {
    section.draws('p', 'assembly', ['lamp', 'fan'])
    section.draws('p', 'lamp', ['lamp'])
    section.draws('p', 'fan', ['fan'])
    for (const scene of ['assembly', 'lamp', 'fan']) section.set('p', scene, { on: true })
    const told = vi.fn()
    section.subscribe(told)
    sceneControls.set('p', 'lamp', { clip: CLIP })
    expect(['assembly', 'lamp', 'fan'].map((scene) => section.of('p', scene).on)).toEqual([false, false, true])
    expect(told).toHaveBeenCalled()
    // Its other controls change nothing.
    section.set('p', 'fan', { on: true })
    sceneControls.set('p', 'fan', { offsets: { 'fan/a': [1, 0, 0] } })
    expect(section.of('p', 'fan').on).toBe(true)
  })

  test('is forgotten with its project', () => {
    section.set('p', 'assembly', { on: true, at: { z: 4 } })
    section.forget('p')
    expect(section.of('p', 'assembly')).toEqual(SECTION_OFF)
  })
})
