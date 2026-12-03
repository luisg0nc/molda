import { beforeEach, describe, expect, test, vi } from 'vitest'
import { LEAST_OPACITY, partsView } from './partsView'

beforeEach(() => partsView.reset())

describe('how the person has the list of parts', () => {
  test('keeps the opacity of a part for its project, held to its range, and none for one drawn as it is', () => {
    partsView.setOpacity('p1', 'todo/body', 0.4)
    partsView.setOpacity('p1', 'todo/title', 0)
    expect(partsView.of('p1').opacity).toEqual({ 'todo/body': 0.4, 'todo/title': LEAST_OPACITY })
    expect(partsView.of('p2').opacity).toEqual({})
    partsView.setOpacity('p1', 'todo/body', 1)
    partsView.setOpacity('p1', 'todo/title', 3)
    expect(partsView.of('p1').opacity).toEqual({})
  })

  test('keeps which rows are folded', () => {
    partsView.setFolded('p1', 'todo/lid', true)
    expect([...partsView.of('p1').folded]).toEqual(['todo/lid'])
    partsView.setFolded('p1', 'todo/lid', false)
    expect([...partsView.of('p1').folded]).toEqual([])
  })

  test('is the same until something of it is another, and tells of that alone; one part of it keeps the others', () => {
    const told = vi.fn()
    partsView.subscribe(told)
    const before = partsView.of('p1')
    partsView.setOpacity('p1', 'todo/body', 1)
    partsView.setFolded('p1', 'todo/lid', false)
    expect(told).not.toHaveBeenCalled()
    expect(partsView.of('p1')).toBe(before)
    partsView.setFolded('p1', 'todo/lid', true)
    expect(told).toHaveBeenCalledTimes(1)
    expect(partsView.of('p1')).not.toBe(before)
    expect(partsView.of('p1').opacity).toBe(before.opacity)
  })
})
