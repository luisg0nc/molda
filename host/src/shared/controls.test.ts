import { applyFrame, type Frame, NO_CONTROLS, ORIGIN, type SceneControls, type Vec3 } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import { clipOf, controlsProblem, controlWords, MOST_CONTROLLED, mergeControls } from './controls'

const clip = { at: [0, 0, 5] as Vec3, normal: [0, 0, 1] as Vec3 }
const many = (n: number): string[] => Array.from({ length: n }, (_, i) => `a/n${i}`)

describe('what is wrong with controls', () => {
  test('nothing, of whole ones, of a part of them, and of the most there may be', () => {
    expect(controlsProblem(NO_CONTROLS, 'a')).toBeNull()
    expect(controlsProblem({}, 'a')).toBeNull()
    expect(controlsProblem({ clip, offsets: { 'a/one': [10, 0, 0] }, hidden: ['a/two', 'a'] }, 'a')).toBeNull()
    expect(controlsProblem({ offsets: Object.fromEntries(many(MOST_CONTROLLED).map((ref) => [ref, [1e9, -1e9, 0]])), hidden: many(MOST_CONTROLLED) }, 'a')).toBeNull()
    expect(MOST_CONTROLLED).toBe(500)
  })

  test.each<[string, unknown, string]>([
    ['no object', null, 'controls are an object with clip, offsets and hidden'],
    ['a list', [], 'controls are an object with clip, offsets and hidden'],
    ['a field that is none of the three', { hiden: [] }, '"hiden" is no control: they are clip, offsets and hidden'],
    ['a zero normal', { clip: { at: [0, 0, 0], normal: [0, 0, 0] } }, "clip.normal is zero, so it points to no side"],
    ['a point that is no number', { clip: { at: [0, 0, Number.NaN], normal: [0, 0, 1] } }, 'clip.at is three finite numbers, none past 1e9 mm'],
    ['a point with two numbers', { clip: { at: [0, 0], normal: [0, 0, 1] } }, 'clip.at is three finite numbers, none past 1e9 mm'],
    ['a normal past the most', { clip: { at: [0, 0, 0], normal: [0, 0, 2e9] } }, 'clip.normal is three finite numbers, none past 1e9 mm'],
    ['a clip that is no plane', { clip: 5 }, 'clip is null, or a plane { at, normal }'],
    ['offsets that are a list', { offsets: [] }, 'offsets is an object of refs, each with how far it is moved'],
    ['501 offsets', { offsets: Object.fromEntries(many(501).map((ref) => [ref, [1, 0, 0]])) }, 'offsets names 501 refs: 500 at most'],
    ['an offset past the most', { offsets: { 'a/one': [Infinity, 0, 0] } }, 'offsets["a/one"] is three finite numbers, none past 1e9 mm'],
    ["another item's offset", { offsets: { 'b/one': [1, 0, 0] } }, 'offsets["b/one"] is not a ref of a'],
    ['hidden that is no list', { hidden: 'a/one' }, 'hidden is a list of refs'],
    ['501 hidden refs', { hidden: many(501) }, 'hidden names 501 refs: 500 at most'],
    ['a hidden ref of another item', { hidden: ['a/one', 'ab/one'] }, 'hidden[1] is not a ref of a'],
    ['a hidden thing that is no ref', { hidden: [7] }, 'hidden[0] is not a ref of a'],
    ['a hole in the list', { hidden: new Array(1) }, 'hidden[0] is not a ref of a']
  ])('%s', (_name, value, words) => {
    expect(controlsProblem(value, 'a')).toBe(words)
  })
})

describe('controls with a change', () => {
  const now: SceneControls = { clip, offsets: { 'a/one': [1, 0, 0] }, hidden: ['a/two'] }

  test('take each field that is given and keep the others', () => {
    expect(mergeControls(now, { clip: null })).toEqual({ ...now, clip: null })
    expect(mergeControls(now, { offsets: {} })).toEqual({ ...now, offsets: {} })
    expect(mergeControls(now, { hidden: [] })).toEqual({ ...now, hidden: [] })
    expect(mergeControls(now, {})).toEqual(now)
    expect(mergeControls(now, { clip: undefined })).toEqual(now)
  })

  test('are a copy of their own: neither what they were made from nor NO_CONTROLS changes them, nor they it', () => {
    const change = { hidden: ['a/one'] }
    const merged = mergeControls(NO_CONTROLS, change)
    change.hidden.push('a/more')
    merged.offsets['a/one'] = [1, 1, 1]
    expect(merged.hidden).toEqual(['a/one'])
    expect(NO_CONTROLS.offsets).toEqual({})
  })

  test('are said in words: cut, moved apart and hidden, and nothing for none', () => {
    expect(controlWords(NO_CONTROLS)).toEqual([])
    expect(controlWords({ ...NO_CONTROLS, offsets: { 'a/one': [0, 0, 0] } })).toEqual([])
    expect(controlWords(now)).toEqual(['Cut', 'Moved apart', 'Hidden'])
  })
})

describe("an item's clip in the project's frame, as three's Plane takes it", () => {
  /** How far a point is on the side that is kept: below nothing, it is cut away. */
  const kept = ({ normal, constant }: { normal: Vec3; constant: number }, p: Vec3): number => normal[0] * p[0] + normal[1] * p[1] + normal[2] * p[2] + constant

  test('cuts away the side the normal points to, whatever its length', () => {
    const found = clipOf({ at: [0, 0, 5], normal: [0, 0, 20] }, ORIGIN)
    expect(found.normal).toEqual([0, 0, -1])
    expect(found.constant).toBeCloseTo(5)
    expect(kept(found, [3, 4, 6])).toBeCloseTo(-1)
    expect(kept(found, [3, 4, 4])).toBeCloseTo(1)
  })

  test('goes with the item to its place, turned as it is', () => {
    const frame: Frame = { position: [100, -20, 7], rotation: [90, 30, 45] }
    const plane = { at: [1, 2, 3] as Vec3, normal: [1, 0, 0] as Vec3 }
    const found = clipOf(plane, frame)
    expect(Math.hypot(...found.normal)).toBeCloseTo(1)
    expect(kept(found, applyFrame(frame, [1, 9, -4]))).toBeCloseTo(0)
    expect(kept(found, applyFrame(frame, [3, 9, -4]))).toBeCloseTo(-2)
    expect(kept(found, applyFrame(frame, [0, 9, -4]))).toBeCloseTo(1)
  })
})
