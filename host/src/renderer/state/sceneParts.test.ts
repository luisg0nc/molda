import { beforeEach, describe, expect, test, vi } from 'vitest'
import { sceneParts } from './sceneParts'

beforeEach(() => sceneParts.reset())

describe('what the scenes on show have read', () => {
  const said = () => ({ parts: [], frame: () => {} })

  test('is kept by the scene it is of, until that scene takes it back, and whoever listens is told of both', () => {
    const told = vi.fn()
    sceneParts.subscribe(told)
    const lamp = said()
    const off = sceneParts.show('lamp', lamp)
    expect(sceneParts.of('lamp')).toBe(lamp)
    expect(sceneParts.of('assembly')).toBeNull()
    off()
    expect(sceneParts.of('lamp')).toBeNull()
    expect(told).toHaveBeenCalledTimes(2)
  })

  test('stays when what it was before is taken back late', () => {
    const off = sceneParts.show('lamp', said())
    const next = said()
    sceneParts.show('lamp', next)
    off()
    expect(sceneParts.of('lamp')).toBe(next)
  })
})
