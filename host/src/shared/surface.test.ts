import { describe, expect, test } from 'vitest'
import { surfaceOf, surfaceProblem } from './surface'

const plane = { type: 'plane', at: [0, 0, 2], normal: [0, 0, 1] }
const cylinder = { type: 'cylinder', at: [20, 15, 0], direction: [0, 0, 1], radius: 4 }

describe("the rules a toolkit's surface is held to", () => {
  test('a plane and a cylinder pass, with a normal of any length', () => {
    expect(surfaceProblem(plane)).toBeNull()
    expect(surfaceProblem(cylinder)).toBeNull()
    expect(surfaceProblem({ ...plane, normal: [0, 0, -12.5] })).toBeNull()
    expect(surfaceProblem({ ...plane, at: [1e9, -1e9, 0] })).toBeNull()
  })

  test.each([
    ['nothing', undefined, 'it is no surface'],
    ['a number', 3, 'it is no surface'],
    ['a list', [plane], 'it is no surface'],
    ['another type', { ...plane, type: 'cone' }, 'its type is neither plane nor cylinder'],
    ['no point', { type: 'plane', normal: [0, 0, 1] }, 'its at is not three numbers within 1e9'],
    ['two numbers', { ...plane, at: [0, 0] }, 'its at is not three numbers within 1e9'],
    ['a fourth number', { ...plane, at: [0, 0, 0, 0] }, 'its at is not three numbers within 1e9'],
    ['a text for a number', { ...plane, at: [0, '0', 0] }, 'its at is not three numbers within 1e9'],
    ['a number that is none', { ...plane, at: [0, Number.NaN, 0] }, 'its at is not three numbers within 1e9'],
    ['a number too far', { ...plane, at: [0, 2e9, 0] }, 'its at is not three numbers within 1e9'],
    ['a normal of length zero', { ...plane, normal: [0, 0, 0] }, 'its normal is not a direction'],
    ['no normal', { type: 'plane', at: [0, 0, 0] }, 'its normal is not a direction'],
    ['a direction of length zero', { ...cylinder, direction: [0, 0, 0] }, 'its direction is not a direction'],
    ['a normal in place of a direction', { type: 'cylinder', at: [0, 0, 0], normal: [0, 0, 1], radius: 1 }, 'its direction is not a direction'],
    ['a radius of zero', { ...cylinder, radius: 0 }, 'its radius is not a number above 0 and within 1e9'],
    ['a radius below zero', { ...cylinder, radius: -1 }, 'its radius is not a number above 0 and within 1e9'],
    ['a radius that is infinite', { ...cylinder, radius: Number.POSITIVE_INFINITY }, 'its radius is not a number above 0 and within 1e9'],
    ['no radius', { type: 'cylinder', at: [0, 0, 0], direction: [0, 0, 1] }, 'its radius is not a number above 0 and within 1e9']
  ])('%s is refused', (_name, value, why) => {
    expect(surfaceProblem(value)).toBe(why)
  })

  test("what is kept of an answer is a surface's own fields, copied", () => {
    const given = { ...cylinder, at: [20, 15, 0], extra: 'x' }
    const kept = surfaceOf(given)
    expect(kept).toEqual(cylinder)
    given.at[0] = 99
    expect(kept).toEqual(cylinder)
    expect(surfaceOf({ ...plane, radius: 3 })).toEqual(plane)
  })

  test('an answer that breaks a rule, or that throws as it is read, is no surface', () => {
    expect(surfaceOf({ ...cylinder, radius: 0 })).toBeNull()
    const thrower = {
      get type(): string {
        throw new Error('not today')
      }
    }
    expect(surfaceOf(thrower)).toBeNull()
  })
})
