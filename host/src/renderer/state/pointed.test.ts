import { afterEach, expect, test } from 'vitest'
import { isPointed, pointed } from './pointed'

afterEach(() => pointed.reset())

test('is one thing pointed at, from the scene or the list, told once for each change', () => {
  let told = 0
  pointed.subscribe(() => told++)
  expect(pointed.get()).toBeNull()
  pointed.set({ projectId: 'p1', scene: 'assembly', ref: 'todo/lid', from: 'scene' })
  pointed.set({ projectId: 'p1', scene: 'assembly', ref: 'todo/lid', from: 'scene' })
  expect(pointed.get()).toEqual({ projectId: 'p1', scene: 'assembly', ref: 'todo/lid', from: 'scene' })
  pointed.set(null)
  expect(pointed.get()).toBeNull()
  expect(told).toBe(2)
})

test("lights a row that is what is pointed at, and a folded one for what is under it, of its own scene alone", () => {
  const at = { projectId: 'p1', scene: 'assembly', ref: 'todo/knob', from: 'scene' } as const
  const above = { 'todo/knob': ['todo/lid'] }
  expect(isPointed(at, 'p1', 'assembly', 'todo/knob', false, above)).toBe(true)
  expect(isPointed(at, 'p1', 'assembly', 'todo/lid', false, above)).toBe(false)
  expect(isPointed(at, 'p1', 'assembly', 'todo/lid', true, above)).toBe(true)
  // An item's row, folded, stands for all of it.
  expect(isPointed(at, 'p1', 'assembly', 'todo', true, above)).toBe(true)
  expect(isPointed(at, 'p1', 'assembly', 'todo', false, above)).toBe(false)
  expect(isPointed(at, 'p1', 'todo', 'todo/knob', false, above)).toBe(false)
  expect(isPointed(null, 'p1', 'assembly', 'todo/knob', false, above)).toBe(false)
})

test('tells a row only when whether it is lit changes, so a move of the pointer draws two rows, not all', () => {
  const above: Record<string, string[]> = {}
  const refs = Array.from({ length: 200 }, (_, i) => `todo/p${i}`)
  let told = 0
  const offs = refs.map((ref) => pointed.watchRow({ projectId: 'p1', scene: 'todo', ref, folded: false, above }, () => told++))
  pointed.set({ projectId: 'p1', scene: 'todo', ref: refs[0]!, from: 'scene' })
  expect(told).toBe(1)
  for (let i = 1; i < 50; i++) pointed.set({ projectId: 'p1', scene: 'todo', ref: refs[i]!, from: 'scene' })
  expect(told).toBe(1 + 49 * 2)
  pointed.set({ projectId: 'p1', scene: 'other', ref: refs[60]!, from: 'scene' })
  expect(told).toBe(1 + 49 * 2 + 1)
  for (const off of offs) off()
  pointed.set(null)
  expect(told).toBe(1 + 49 * 2 + 1)
})
