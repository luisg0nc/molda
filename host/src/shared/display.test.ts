import { describe, expect, test } from 'vitest'
import { AS_THE_APP_DRAWS, displayKept, displayOf, isDisplay, nextGroundOf } from './display'

describe('how a 3D view draws, as the person chose it', () => {
  test('the app draws a floor grid, edges and ghosts', () => {
    expect(AS_THE_APP_DRAWS).toEqual({ ground: 'floor', style: 'edges', others: 'ghosts' })
  })

  test('each field is read by itself, and an unknown one is the app\'s', () => {
    expect(displayOf({ ground: 'x', style: 'wireframe' })).toEqual({ ground: 'floor', style: 'wireframe', others: 'ghosts' })
    expect(displayOf({ ground: 'plain', style: 12, others: 'hidden' })).toEqual({ ground: 'plain', style: 'edges', others: 'hidden' })
    for (const nothing of [null, undefined, 'plain', 3, []]) expect(displayOf(nothing)).toEqual(AS_THE_APP_DRAWS)
  })

  test('what is kept is what differs from the app\'s, and nothing at all where none does', () => {
    expect(displayKept(AS_THE_APP_DRAWS)).toBeUndefined()
    expect(displayKept({ ground: 'plain', style: 'edges', others: 'ghosts' })).toEqual({ ground: 'plain' })
    expect(displayKept({ ground: 'pattern', style: 'see-through', others: 'hidden' })).toEqual({ ground: 'pattern', style: 'see-through', others: 'hidden' })
  })

  test('a whole choice is told from what is none', () => {
    expect(isDisplay({ ground: 'plain', style: 'shaded', others: 'ghosts' })).toBe(true)
    for (const none of [null, 'plain', { ground: 'plain' }, { ground: 'x', style: 'edges', others: 'ghosts' }, { ground: 'floor', style: 'edges', others: true }]) {
      expect(isDisplay(none)).toBe(false)
    }
  })

  test('the backgrounds are stepped through in the card\'s order', () => {
    expect([nextGroundOf('floor'), nextGroundOf('pattern'), nextGroundOf('plain')]).toEqual(['pattern', 'plain', 'floor'])
  })
})
