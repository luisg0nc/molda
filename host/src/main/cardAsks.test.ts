import type { ItemInfo, KindDef } from '@molda/sdk'
import { beforeEach, describe, expect, test } from 'vitest'
import { CardAsks } from './cardAsks'

const project = { id: 'p1', dir: '/p', name: 'p' }

describe('CardAsks', () => {
  let open: typeof project | null
  let listed: Array<{ id: string; toolkit: string; cardLine: boolean }>
  let on: string[]
  let asked: string[]
  let kept: Array<{ projectId: string; stays: Array<Array<string | boolean>> }>
  let asks: CardAsks

  beforeEach(() => {
    open = project
    listed = [
      { id: 'a-one', toolkit: 'a', cardLine: true },
      { id: 'b-one', toolkit: 'b', cardLine: true },
      { id: 'b-two', toolkit: 'b', cardLine: false }
    ]
    on = ['a']
    asked = []
    kept = []
    asks = new CardAsks({
      project: () => open,
      all: () => listed.map(({ id, toolkit }) => ({ id, toolkit })),
      withKinds: () =>
        listed
          .filter(({ toolkit }) => on.includes(toolkit))
          .map((one) => ({
            item: { id: one.id, toolkit: one.toolkit, kind: 'k', dir: `/p/${one.id}` } as ItemInfo,
            kind: (one.cardLine ? { kind: 'k', name: 'k', cardLine: () => null } : { kind: 'k', name: 'k' }) as KindDef
          })),
      switchedOn: () => on,
      lines: {
        ask: (projectId, itemId) => void asked.push(`${projectId}/${itemId}`),
        keep: (projectId, stays) =>
          void kept.push({
            projectId,
            stays: [['a-one', 'a'], ['b-one', 'b'], ['b-two', 'b']].map(([id, toolkit]) => [id, toolkit, stays(id, toolkit)])
          })
      }
    })
  })

  test('a toolkit switched on in a project opened with it off is asked, with no change heard before', () => {
    asks.opened(project)
    on = ['a', 'b']
    asks.itemsChanged()
    expect(asked).toEqual(['p1/b-one'])
  })

  test('a toolkit that was on at the open is not asked again by a later change', () => {
    asks.opened(project)
    asks.itemsChanged()
    expect(asked).toEqual([])
  })

  test('a toolkit switched off then on is asked when it is on again', () => {
    asks.opened(project)
    on = []
    asks.itemsChanged()
    on = ['a']
    asks.itemsChanged()
    expect(asked).toEqual(['p1/a-one'])
  })

  test('the items that stay are those listed under their toolkit and switched on: a switch off or a removal drops the rest', () => {
    asks.opened(project)
    on = []
    listed = listed.filter((one) => one.id !== 'b-one')
    asks.itemsChanged()
    const { stays } = kept.at(-1)!
    expect(stays).toEqual([
      ['a-one', 'a', false],
      ['b-one', 'b', false],
      ['b-two', 'b', false]
    ])
    on = ['a']
    asks.itemsChanged()
    expect(kept.at(-1)!.stays[0]).toEqual(['a-one', 'a', true])
  })

  test('no project open: nothing is asked or kept', () => {
    open = null
    asks.itemsChanged()
    asks.started('a')
    asks.recorded('p1', 'a-one')
    expect(asked).toEqual([])
    expect(kept).toEqual([])
  })

  test('a toolkit loaded asks the items of that toolkit that have a line', () => {
    on = ['a', 'b']
    asks.started('b')
    expect(asked).toEqual(['p1/b-one'])
  })

  test('a build that leaves a record asks that item, for a project that is open only', () => {
    asks.recorded('p1', 'a-one')
    asks.recorded('other', 'a-one')
    expect(asked).toEqual(['p1/a-one'])
  })

  test('a build that leaves a record is asked about once: the state that follows the record asks nothing more', () => {
    asks.built({ item: 'a-one', status: 'building' })
    asks.recorded('p1', 'a-one')
    asks.built({ item: 'a-one', status: 'ok' })
    expect(asked).toEqual(['p1/a-one'])
  })

  test('a build that leaves no record asks when it leaves building, whatever its state then: a cancel, a stop, a failure', () => {
    for (const status of ['cancelled', 'idle', 'ok', 'failed'] as const) {
      asked = []
      asks.built({ item: 'a-one', status: 'building' })
      asks.built({ item: 'a-one', status })
      expect(asked, status).toEqual(['p1/a-one'])
    }
  })

  test('a state that did not follow building asks nothing, and building itself asks nothing', () => {
    asks.built({ item: 'a-one', status: 'building' })
    asks.built({ item: 'a-one', status: 'building' })
    asks.built({ item: 'a-one', status: 'idle' })
    asked = []
    asks.built({ item: 'a-one', status: 'idle' })
    expect(asked).toEqual([])
  })

  test('a new project forgets the builds that ran in the last', () => {
    asks.built({ item: 'a-one', status: 'building' })
    asks.opened(project)
    asks.built({ item: 'a-one', status: 'idle' })
    expect(asked).toEqual([])
  })

  test('opening asks every item whose kind has a line, once its toolkit is on', () => {
    on = ['a', 'b']
    asks.ask()
    expect(asked).toEqual(['p1/a-one', 'p1/b-one'])
  })
})
