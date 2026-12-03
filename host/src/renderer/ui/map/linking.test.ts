import { ORIGIN } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { ItemState } from '../../../shared/items'
import { dragWords, linkTargets, livePath, worldPoint } from './linking'

const item = (id: string, kindName = 'Note'): ItemState => ({ id, toolkit: 'example', kind: 'note', kindName, frame: ORIGIN, placedWith: null, state: 'ready', views: [] })

describe('a cable dragged out of a card', () => {
  test('ends where the pointer is on the board, whatever the view', () => {
    expect(worldPoint({ x: 300, y: 200 }, { left: 100, top: 50 }, { x: 20, y: -30, zoom: 0.5 })).toEqual({ x: 360, y: 360 })
  })

  test('leaves the card level, and comes to the pointer', () => {
    expect(livePath({ x: 100, y: 100 }, { x: 300, y: 200 })).toBe('M 100 100 C 200 100, 200 200, 300 200')
    // Back to the left too, it leaves to the right.
    expect(livePath({ x: 100, y: 100 }, { x: 40, y: 100 })).toBe('M 100 100 C 148 100, -8 100, 40 100')
  })

  test('says what a drop would do', () => {
    expect(dragWords('lever', 'bracket')).toBe('Drop on bracket to link lever to it. Esc or a drop on bare board cancels.')
    expect(dragWords('lever', null)).toBe('Drop on another card to link lever to it. Esc or a drop on bare board cancels.')
  })
})

describe('what "Link to…" lists', () => {
  const items = [item('lever'), item('bracket'), item('hall-board', 'Board'), item('pivot-pin')]

  test('every other item, in the project’s order', () => {
    expect(linkTargets(items, 'lever', '').map((one) => one.id)).toEqual(['bracket', 'hall-board', 'pivot-pin'])
  })

  test('those whose id or kind has every word typed', () => {
    expect(linkTargets(items, 'lever', 'BR').map((one) => one.id)).toEqual(['bracket'])
    expect(linkTargets(items, 'lever', 'board').map((one) => one.id)).toEqual(['hall-board'])
    expect(linkTargets(items, 'lever', 'pin note').map((one) => one.id)).toEqual(['pivot-pin'])
    expect(linkTargets(items, 'lever', 'lever')).toEqual([])
  })
})
