import { beforeEach, describe, expect, test, vi } from 'vitest'
import { assemblySwitches } from './assemblySwitches'

beforeEach(() => assemblySwitches.reset())

const of = (project = 'p1'): Record<string, boolean> => Object.fromEntries(assemblySwitches.of(project))

describe('what the person switched in the Assembly', () => {
  test('is nothing at first, then what they switched, for each project by itself', () => {
    expect(of()).toEqual({})
    assemblySwitches.set('p1', 'a', false)
    assemblySwitches.set('p1', 's1', true)
    expect(of()).toEqual({ a: false, s1: true })
    expect(of('p2')).toEqual({})
  })

  test('shows only one: every other of those named is switched off', () => {
    assemblySwitches.set('p1', 'b', false)
    assemblySwitches.only('p1', 'b', ['a', 'b', 's1'])
    expect(of()).toEqual({ a: false, b: true, s1: false })
  })

  test('goes back to how the Assembly begins', () => {
    assemblySwitches.set('p1', 'a', false)
    assemblySwitches.showAll('p1')
    expect(of()).toEqual({})
  })

  test('tells who listens of a change, and of none that changes nothing; what was read stays as it was', () => {
    const told = vi.fn()
    const off = assemblySwitches.subscribe(told)
    const before = assemblySwitches.of('p1')
    assemblySwitches.showAll('p1')
    expect(told).not.toHaveBeenCalled()
    assemblySwitches.set('p1', 'a', false)
    assemblySwitches.set('p1', 'a', false)
    expect(told).toHaveBeenCalledTimes(1)
    expect(before.size).toBe(0)
    off()
    assemblySwitches.set('p1', 'a', true)
    expect(told).toHaveBeenCalledTimes(1)
  })
})
