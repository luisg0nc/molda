import type { Frame, Surface } from '@molda/sdk'
import type { Mesh } from 'three'
import { afterEach, describe, expect, test } from 'vitest'
import type { FaceHit } from '../scene/measure'
import {
  afterBuild, cannotKeep, fromAxis, keptWords, measuredOf, MOST_SIZES, NEITHER, NO_SIZES, pressFace, sizedOf, sizes, type SizesState, sizeWords, takeWall, textOf, TOO_MANY,
  turnRound, wentWords, withAnswers, withoutItem, withSurface
} from './sizes'

const mesh = (name: string): Mesh => ({ name }) as unknown as Mesh
const BODY = mesh('body')
const OTHER = mesh('other')

const plane = (at: [number, number, number], normal: [number, number, number]): Surface => ({ type: 'plane', at, normal })
const hole: Surface = { type: 'cylinder', at: [5, 0, 0], direction: [0, 0, 1], radius: 4 }

function face(over: Partial<FaceHit> = {}): FaceHit {
  return {
    item: 'lamp',
    ref: 'lamp/F1',
    part: 'lamp/body',
    build: 3,
    point: [0, -10, 1],
    surface: plane([0, -10, 0], [0, -1, 0]),
    alternate: false,
    mesh: BODY,
    triangles: [4, 5],
    ...over
  }
}

const AT: Record<string, Frame> = { lamp: { position: [0, 0, 0], rotation: [0, 0, 0] }, fan: { position: [100, 0, 0], rotation: [0, 0, 90] } }
const frameOf = (item: string): Frame | null => AT[item] ?? null

const press = (state: SizesState, hit: FaceHit | 'cut' | null, id = 1): SizesState => pressFace(state, hit, id) ?? state

afterEach(() => sizes.reset())

describe('a press of Measure', () => {
  test('on a round face is its diameter at once', () => {
    const state = press(NO_SIZES, face({ surface: hole, ref: 'lamp/H1' }))
    expect(state.sizes).toHaveLength(1)
    expect(state.sizes[0]!.measure).toBe('diameter')
    expect(state.first).toBeNull()
    expect(state.open).toBe(1)
    expect(textOf(sizedOf(state.sizes[0]!, frameOf)!)).toBe('≈ ⌀ 8.0 mm')
  })

  test('on a flat face waits for a second, which gives the distance where they are parallel, else the angle', () => {
    const waiting = press(NO_SIZES, face())
    expect(waiting.first?.ref).toBe('lamp/F1')
    expect(waiting.sizes).toHaveLength(0)
    const back = press(waiting, face({ ref: 'lamp/F2', point: [0, 10, 1], surface: plane([0, 10, 0], [0, 1, 0]), triangles: [6, 7] }))
    expect(back.sizes[0]!.measure).toBe('between')
    expect(sizedOf(back.sizes[0]!, frameOf)!).toMatchObject({ measure: 'distance', value: expect.closeTo(20) })
    const top = press(waiting, face({ ref: 'lamp/F3', point: [0, 0, 2], surface: plane([0, 0, 2], [0, 0, 1]), triangles: [8, 9] }))
    expect(sizedOf(top.sizes[0]!, frameOf)!).toMatchObject({ measure: 'angle', value: expect.closeTo(90) })
  })

  test('takes a second face on any item, in the project as the items stand, turned and moved', () => {
    const waiting = press(NO_SIZES, face())
    // fan is turned a quarter about Z and stands at x 100: its face whose normal is -X in its frame looks along -Y.
    const there = press(waiting, face({ item: 'fan', ref: 'fan/F1', mesh: OTHER, point: [-5, 0, 0], surface: plane([-5, 0, 0], [-1, 0, 0]) }))
    expect(sizedOf(there.sizes[0]!, frameOf)!.measure).toBe('distance')
    // lamp's face at y -10; fan's at y -5 in the project.
    expect(sizedOf(there.sizes[0]!, frameOf)!.value).toBeCloseTo(5)
  })

  test('says why a face that is neither flat nor round gives nothing, and lets the same face twice be', () => {
    expect(press(NO_SIZES, face({ surface: null })).note).toBe(NEITHER)
    const waiting = press(NO_SIZES, face())
    expect(pressFace(waiting, face(), 2)).toBeNull()
    expect(pressFace(NO_SIZES, null, 2)).toBeNull()
    expect(pressFace(NO_SIZES, 'cut', 2)).toBeNull()
  })

  test('takes the axis of a round second face, said so', () => {
    const waiting = press(NO_SIZES, face({ surface: plane([20, 0, 0], [1, 0, 0]), point: [20, 0, 0] }))
    const done = press(waiting, face({ ref: 'lamp/H1', surface: hole, triangles: [10] }))
    expect(done.sizes[0]!.b!.axis).toBe(true)
    expect(sizedOf(done.sizes[0]!, frameOf)!.value).toBeCloseTo(15)
  })

  test('takes no more than the most', () => {
    let state = NO_SIZES
    for (let i = 0; i < MOST_SIZES; i++) state = press(state, face({ surface: hole, ref: `lamp/H${i}`, triangles: [i] }), i + 1)
    expect(state.sizes).toHaveLength(MOST_SIZES)
    const over = press(state, face({ surface: hole, ref: 'lamp/H999', triangles: [999] }), 999)
    expect(over.sizes).toHaveLength(MOST_SIZES)
    expect(over.note).toBe(TOO_MANY)
  })
})

describe('a size in the lane', () => {
  test('a wall from the first face to the one behind it', () => {
    const waiting = press(NO_SIZES, face())
    const walled = takeWall(waiting, face({ ref: 'lamp/F2', point: [0, 10, 1], surface: plane([0, 10, 0], [0, 1, 0]), triangles: [6] }), 2)!
    expect(walled.sizes[0]!.measure).toBe('wall')
    expect(textOf(sizedOf(walled.sizes[0]!, frameOf)!)).toBe('≈ 20.0 mm')
  })

  test('a diameter turns to its radius and back, and its axis may be the first end of another', () => {
    const state = press(NO_SIZES, face({ surface: hole, ref: 'lamp/H1' }))
    const radius = turnRound(state, 1)
    expect(radius.sizes[0]!.measure).toBe('radius')
    expect(textOf(sizedOf(radius.sizes[0]!, frameOf)!)).toBe('≈ R 4.0 mm')
    expect(turnRound(radius, 1).sizes[0]!.measure).toBe('diameter')
    const axis = fromAxis(state, 1)!
    expect(axis.first?.axis).toBe(true)
    const holeToHole = press(axis, face({ ref: 'lamp/H2', surface: { ...hole, at: [25, 0, 0] }, triangles: [20] }), 2)
    expect(sizedOf(holeToHole.sizes[1]!, frameOf)!.value).toBeCloseTo(20)
  })

  test('is exact once every end is the toolkit’s', () => {
    const waiting = press(NO_SIZES, face())
    const done = press(waiting, face({ ref: 'lamp/F2', point: [0, 10, 1], surface: plane([0, 10, 0], [0, 1, 0]), triangles: [6] }))
    const size = done.sizes[0]!
    const half = { ...size, a: withSurface(size.a, plane([0, -10, 0], [0, -1, 0])) }
    expect(textOf(sizedOf(half, frameOf)!)).toBe('≈ 20.0 mm')
    const whole = { ...half, b: withSurface(half.b!, plane([0, 10, 0], [0, 1, 0])) }
    expect(textOf(sizedOf(whole, frameOf)!)).toBe('20.00 mm')
  })

  test('of a face its toolkit has answered is exact at once, the second time it is pressed too', () => {
    const exactHole: Surface = { ...hole, radius: 4.0001 }
    const known = new Map([['lamp\nlamp/H1\n3', exactHole]])
    const first = withAnswers(press(NO_SIZES, face({ surface: hole, ref: 'lamp/H1' })), known)
    expect(textOf(sizedOf(first.sizes[0]!, frameOf)!)).toBe('⌀ 8.00 mm')
    // The same face again, after its answer: no second ask, and exact all the same.
    const again = withAnswers(press(first, face({ surface: hole, ref: 'lamp/H1' }), 2), known)
    expect(again.sizes.map((size) => textOf(sizedOf(size, frameOf)!))).toEqual(['⌀ 8.00 mm', '⌀ 8.00 mm'])
    // A first face that waits takes it too; another build's face, or one with no ref, does not.
    const flat = new Map([['lamp\nlamp/F1\n3', plane([0, -10, 0], [0, -1, 0])]])
    expect(withAnswers(press(NO_SIZES, face()), flat).first?.exact).toBe(true)
    expect(withAnswers(press(NO_SIZES, face({ build: 4 })), flat).first?.exact).toBeFalsy()
    expect(withAnswers(press(NO_SIZES, face({ ref: null })), flat).first?.exact).toBeFalsy()
    // Nothing to answer: the very same state, so that nobody is told of a change.
    expect(withAnswers(again, known)).toBe(again)
  })

  test('is a distance or an angle as its ends now say, in its tag, its words and what is kept', () => {
    // Two faces a mesh's tenth of a degree takes as parallel; the toolkit's answers are 0.05 degrees apart.
    const tilt = (0.05 * Math.PI) / 180
    const leaning = plane([0, 10, 0], [0, Math.cos(tilt), Math.sin(tilt)])
    const waiting = press(NO_SIZES, face())
    const pressed = press(waiting, face({ ref: 'lamp/F2', point: [0, 10, 1], surface: leaning, triangles: [6] }))
    const size = pressed.sizes[0]!
    expect(sizedOf(size, frameOf)!.measure).toBe('distance')
    const answered = withAnswers(pressed, new Map([['lamp\nlamp/F1\n3', plane([0, -10, 0], [0, -1, 0])], ['lamp\nlamp/F2\n3', leaning]])).sizes[0]!
    const sized = sizedOf(answered, frameOf)!
    expect(sized).toMatchObject({ measure: 'angle', value: expect.closeTo(179.95, 6) })
    expect(keptWords(answered, sized)).toBe(`Angle from lamp/F1 to lamp/F2: ${textOf(sized)}`)
    expect(sizeWords(answered, sized)).toBe(keptWords(answered, sized))
    expect(measuredOf(answered, sized)!.size).toMatchObject({ measure: 'angle', exact: true })
  })

  test("passes over a toolkit's answer of another type than its face, and works out nothing that cannot be, never throwing", () => {
    const round = press(NO_SIZES, face({ surface: hole, ref: 'lamp/H1' }))
    const crossed = withAnswers(round, new Map([['lamp\nlamp/H1\n3', plane([0, 0, 0], [0, 0, 1])]]))
    expect(crossed).toBe(round)
    expect(textOf(sizedOf(crossed.sizes[0]!, frameOf)!)).toBe('≈ ⌀ 8.0 mm')
    expect(withSurface(round.sizes[0]!.a, plane([0, 0, 0], [0, 0, 1]))).toBe(round.sizes[0]!.a)
    // A diameter whose face is somehow flat is nothing to draw, not a throw.
    const flatDiameter = { ...round.sizes[0]!, a: { ...round.sizes[0]!.a, surface: plane([0, 0, 0], [0, 0, 1]) } }
    expect(sizedOf(flatDiameter, frameOf)).toBeNull()
  })

  test('is kept with its refs and builds, a round end by its axis; one with no name or on an alternate is not', () => {
    const waiting = press(NO_SIZES, face())
    const done = press(waiting, face({ item: 'fan', ref: 'fan/H1', build: 7, mesh: OTHER, surface: hole }))
    const size = done.sizes[0]!
    const kept = measuredOf(size, sizedOf(size, frameOf)!)!
    expect(kept.size.a).toEqual({ ref: 'lamp/F1' })
    expect(kept.size.b).toEqual({ ref: 'fan/H1', axis: true })
    expect(kept.of).toEqual({ 'lamp/F1': 3, 'fan/H1': 7 })
    expect(keptWords(size, sizedOf(size, frameOf)!)).toMatch(/^Distance from lamp\/F1 to fan\/H1: ≈ /)
    const wallSize = takeWall(press(NO_SIZES, face()), face({ ref: 'lamp/F2', point: [0, 10, 1], surface: plane([0, 10, 0], [0, 1, 0]), triangles: [6] }), 3)!.sizes[0]!
    const wallKept = measuredOf(wallSize, sizedOf(wallSize, frameOf)!)!
    expect(wallKept.size).toMatchObject({ measure: 'wall', a: { ref: 'lamp/F1' }, at: [0, -10, 1] })
    expect(wallKept.size.b).toBeUndefined()
    const nameless = press(NO_SIZES, face({ ref: null, surface: hole })).sizes[0]!
    expect(cannotKeep(nameless)).toMatch(/no name/)
    // In words for a picture, a face with no name is a face of its item, and a wall is of its first face.
    expect(sizeWords(nameless, sizedOf(nameless, frameOf)!)).toBe('Diameter of a face of lamp: ≈ ⌀ 8.0 mm')
    expect(sizeWords(wallSize, sizedOf(wallSize, frameOf)!)).toBe('Wall of lamp/F1: ≈ 20.0 mm')
    expect(sizeWords(size, sizedOf(size, frameOf)!)).toBe(keptWords(size, sizedOf(size, frameOf)!))
    const looking = press(NO_SIZES, face({ ref: null, alternate: true, surface: hole })).sizes[0]!
    expect(cannotKeep(looking)).toMatch(/for looking at only/)
    expect(measuredOf(looking, sizedOf(looking, frameOf)!)).toBeNull()
  })
})

describe('after a new build', () => {
  const two = (): SizesState => {
    const one = press(NO_SIZES, face({ surface: hole, ref: 'lamp/H1' }), 1)
    const waiting = press(one, face(), 2)
    return press(waiting, face({ item: 'fan', ref: 'fan/F1', mesh: OTHER }), 2)
  }

  test('takes each end of the item again, and drops a size whose face went, saying how many', () => {
    const { state, went } = afterBuild(two(), 'lamp', (end) => (end.ref === 'lamp/H1' ? null : { ...end, build: 4 }))
    expect(went).toBe(1)
    expect(state.sizes.map((one) => one.id)).toEqual([2])
    expect(state.sizes[0]!.a.build).toBe(4)
    expect(state.sizes[0]!.b!.build).toBe(3)
    expect(state.note).toBe(wentWords(1))
    expect(wentWords(2)).toBe('2 sizes were on faces the new build no longer has')
  })

  test('takes nothing of an item that left the scene, and says nothing', () => {
    const state = withoutItem(two(), 'fan')
    expect(state.sizes.map((one) => one.id)).toEqual([1])
    expect(state.note).toBeNull()
  })
})

describe('the store', () => {
  test('is by project and scene, lets go of a first face, and is forgotten with its project', () => {
    sizes.put('p', 'lamp', press(NO_SIZES, face()))
    expect(sizes.of('p', 'assembly')).toBe(NO_SIZES)
    expect(sizes.letGoFirst('p', 'lamp')).toBe(true)
    expect(sizes.letGoFirst('p', 'lamp')).toBe(false)
    sizes.put('p', 'lamp', press(NO_SIZES, face({ surface: hole }), 5))
    sizes.remove('p', 'lamp', 5)
    expect(sizes.of('p', 'lamp').sizes).toEqual([])
    sizes.forget('p')
    expect(sizes.of('p', 'lamp')).toBe(NO_SIZES)
  })
})
