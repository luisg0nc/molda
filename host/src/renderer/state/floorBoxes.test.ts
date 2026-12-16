import { afterEach, expect, test } from 'vitest'
import { floorBoxes } from './floorBoxes'

afterEach(() => floorBoxes.reset())

test("each side of Compare is told the other's box, and nothing once that side is gone", () => {
  let told = 0
  floorBoxes.subscribe(() => told++)
  const box = { min: [0, 0, 0], max: [1, 1, 1] } as const
  floorBoxes.set('from', { min: [...box.min], max: [...box.max] })
  expect(floorBoxes.other('to')).toEqual(box)
  expect(floorBoxes.other('from')).toBeNull()
  floorBoxes.forget('from')
  expect(floorBoxes.other('to')).toBeNull()
  expect(told).toBe(2)
})
