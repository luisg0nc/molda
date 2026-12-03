import { type Frame, ORIGIN } from '@molda/sdk'
import { describe, expect, test } from 'vitest'
import type { Box } from '../shared/place'
import type { ProjectInfo } from '../shared/project'
import { placerBeside } from './placeBeside'

const project: ProjectInfo = { id: 'p0', dir: '/nowhere', name: 'lamp' }

/** A project's items, each with the frame it has, and what each draws. */
function setUp(frames: Record<string, Frame | null>, boxes: Record<string, Box> = {}) {
  const placed: Array<[string, Frame]> = []
  const place = placerBeside({
    items: {
      list: async () => Object.entries(frames).map(([id, frame]) => ({ id, toolkit: 'example', kind: 'note', kindName: 'Note', frame, placedWith: null, state: 'ready', views: [] })),
      place: async (_project, id, frame) => {
        // As slow as a write.
        await new Promise((done) => setTimeout(done, 5))
        frames[id] = frame
        placed.push([id, frame])
      }
    },
    box: async (_project, id) => boxes[id] ?? null
  })
  return { place: (id: string) => place(project, id), placed }
}

const wide = (half: number): Box => ({ min: [-half, -1, 0], max: [half, 1, 1] })

describe('Place', () => {
  test('puts the first item at the origin, through the place of the items', async () => {
    const { place, placed } = setUp({ lid: null }, { lid: wide(30) })
    await place('lid')
    expect(placed).toEqual([['lid', ORIGIN]])
  })

  test('puts an item 10 mm past what the two placed items draw, each where its frame says', async () => {
    const { place, placed } = setUp(
      { a: ORIGIN, b: { position: [100, 0, 0], rotation: [0, 0, 0] }, c: null, d: null },
      { a: wide(25), b: wide(5), c: wide(15), d: wide(40) }
    )
    await place('c')
    expect(placed).toEqual([['c', { position: [130, 0, 0], rotation: [0, 0, 0] }]])
  })

  test('of two asked at once, each goes past the one before it', async () => {
    const { place, placed } = setUp({ a: null, b: null }, { a: wide(10), b: wide(10) })
    await Promise.all([place('a'), place('b')])
    expect(placed.map(([id, frame]) => [id, frame.position[0]])).toEqual([['a', 0], ['b', 30]])
  })

  test('leaves where it is an item that is placed already', async () => {
    const { place, placed } = setUp({ a: ORIGIN })
    await place('a')
    expect(placed).toEqual([])
  })

  test('of one that stands on another asks the items, which refuse it, though it has a frame', async () => {
    const place = placerBeside({
      items: {
        list: async () => [{ id: 's1', toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: 'a', state: 'ready', views: [] }],
        place: async () => {
          throw new Error('s1 stands on a and moves with it: move a instead.')
        }
      },
      box: async () => null
    })
    await expect(place(project, 's1')).rejects.toThrow('s1 stands on a and moves with it: move a instead.')
  })

  test('refuses an item that is not listed, and the next asked still goes', async () => {
    const { place, placed } = setUp({ a: null })
    await expect(place('gone')).rejects.toThrow('There is no item "gone".')
    await place('a')
    expect(placed).toHaveLength(1)
  })
})
