import { ORIGIN } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { ItemState } from '../../shared/items'
import { ghostItems, ghostParts } from './ghosts'

describe('what "Only" took away', () => {
  test('of parts, is what is hidden now and was not before', () => {
    const before = { todo: ['todo/lid'], ideas: [] }
    const now = { todo: ['todo/lid', 'todo/body'], ideas: ['ideas/title', 'ideas/body'], rig: ['rig/arm'] }
    expect(ghostParts(before, now)).toEqual({ todo: ['todo/body'], ideas: ['ideas/title', 'ideas/body'], rig: ['rig/arm'] })
    expect(ghostParts(now, now)).toEqual({})
  })

  test('of items, is those the switches before drew and those now do not', () => {
    const item = (id: string, over: Partial<ItemState> = {}) => ({ id, toolkit: 'example', kind: 'note', state: 'ready', frame: ORIGIN, ...over }) as ItemState
    const items = [item('todo'), item('ideas'), item('rig', { reference: true }), item('lid', { frame: null })]
    const before = new Map([['rig', false]])
    const now = new Map([['todo', true], ['ideas', false], ['rig', false]])
    expect(ghostItems(items, before, now).map((one) => one.id)).toEqual(['ideas'])
    expect(ghostItems(items, now, now)).toEqual([])
  })
})
