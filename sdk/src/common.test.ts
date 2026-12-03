import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { applyFrame, type Feature, type Frame, frameMatrix, NO_CONTROLS, ORIGIN, type Vec3 } from './index'

const near = (got: number[], want: number[]): void => {
  expect(got).toHaveLength(want.length)
  got.forEach((value, i) => expect(value).toBeCloseTo(want[i], 9))
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const TILTED: Frame = { position: [5, -7, 11], rotation: [30, -45, 120] }

describe('applyFrame', () => {
  test('turns about X first, then about the fixed Z', () => {
    near(applyFrame({ position: [0, 0, 0], rotation: [90, 0, 90] }, [0, 1, 0]), [0, 0, 1])
  })

  test('turns before it moves', () => {
    near(applyFrame({ position: [10, 0, 0], rotation: [0, 0, 90] }, [1, 0, 0]), [10, 1, 0])
  })
})

describe('frameMatrix', () => {
  test('of the origin is the identity', () => expect(frameMatrix(ORIGIN)).toEqual(IDENTITY))

  test('agrees with applyFrame on a frame with all three angles', () => {
    const m = frameMatrix(TILTED)
    const [x, y, z]: Vec3 = [1, 2, 3]
    near(applyFrame(TILTED, [x, y, z]), [0, 1, 2].map((row) => m[row] * x + m[row + 4] * y + m[row + 8] * z + m[row + 12]))
  })

  test("is three.js's matrix of the Euler order 'ZYX', then the position", () => {
    const radians = TILTED.rotation.map((degrees) => (degrees * Math.PI) / 180) as Vec3
    const theirs = new Matrix4().compose(
      new Vector3(...TILTED.position),
      new Quaternion().setFromEuler(new Euler(...radians, 'ZYX')),
      new Vector3(1, 1, 1)
    )
    near(frameMatrix(TILTED), theirs.elements)
  })
})

test('ORIGIN is nowhere, turned no way, and nobody can move it', () => {
  expect(ORIGIN).toEqual({ position: [0, 0, 0], rotation: [0, 0, 0] })
  expect(() => (ORIGIN.position[0] = 1)).toThrow(TypeError)
  expect(() => (ORIGIN.rotation = [1, 0, 0])).toThrow(TypeError)
})

test('NO_CONTROLS cuts, moves and hides nothing, and nobody can change it', () => {
  expect(NO_CONTROLS).toEqual({ clip: null, offsets: {}, hidden: [] })
  expect(() => ((NO_CONTROLS as { clip: unknown }).clip = { at: [0, 0, 0], normal: [0, 0, 1] })).toThrow(TypeError)
  expect(() => (NO_CONTROLS.offsets['a/one'] = [1, 0, 0])).toThrow(TypeError)
  expect(() => NO_CONTROLS.hidden.push('a/one')).toThrow(TypeError)
})

test("a reader of a ref's features narrows each by its type", () => {
  // What a link check does with each kind of feature: the points of it, in the item's frame.
  const points = (feature: Feature): Vec3[] => {
    switch (feature.type) {
      case 'point':
      case 'axis':
        return [feature.at]
      case 'outline':
        return feature.points
      case 'box':
        return [feature.min, feature.max]
    }
  }
  expect(points({ type: 'axis', at: [1, 2, 3], direction: [0, 0, 2] })).toEqual([[1, 2, 3]])
  expect(points({ type: 'box', min: [0, 0, 0], max: [4, 3, 2] })).toEqual([[0, 0, 0], [4, 3, 2]])
})
