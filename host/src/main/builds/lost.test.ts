import { describe, expect, test } from 'vitest'
import { leaveQuestion, lostBuilds } from './lost'
import type { UnderWay } from './queue'

const since = '2026-03-01T10:00:00.000Z'

describe('the builds a quit would lose', () => {
  test("are the running builds of long kinds alone, with their progress", () => {
    const underWay: UnderWay[] = [
      { item: 'solve', number: 3, startedAt: since, long: true, progress: { line: 'solving', fraction: 0.5, since } },
      { item: 'quick', number: 2, startedAt: since },
      { item: 'later', number: 4, startedAt: null, long: true },
      { item: 'mesh', number: 1, startedAt: since, long: true }
    ]
    expect(lostBuilds(underWay)).toEqual([
      { item: 'solve', number: 3, progress: { line: 'solving', fraction: 0.5, since } },
      { item: 'mesh', number: 1 }
    ])
  })

  test('none is no question', () => {
    expect(lostBuilds([{ item: 'quick', number: 2, startedAt: since }])).toEqual([])
    expect(leaveQuestion([])).toBeNull()
  })
})

describe('the question before they are lost', () => {
  test('names the one build with its progress line, for a quit', () => {
    expect(leaveQuestion([{ item: 'solve', number: 3, progress: { line: 'solving', fraction: 0.5, since } }])).toEqual({
      label: 'solve is still building (solving, 50%). Quit and lose it?',
      lines: [],
      accept: 'Quit',
      cancel: 'Keep building'
    })
  })

  test('before an open of another project, in the same words, with Open', () => {
    expect(leaveQuestion([{ item: 'solve', number: 3, progress: { line: 'solving', fraction: 0.5, since } }], 'open')).toEqual({
      label: 'solve is still building (solving, 50%). Open and lose it?',
      lines: [],
      accept: 'Open',
      cancel: 'Keep building'
    })
    expect(leaveQuestion([{ item: 'solve', number: 3 }, { item: 'wing', number: 1 }], 'open')?.label).toBe('solve and wing are still building. Open and lose them?')
  })

  test('names each of several on a line of its own', () => {
    const question = leaveQuestion(
      [
        { item: 'solve', number: 3, progress: { line: 'meshing', since } },
        { item: 'wing', number: 1 }
      ]
    )
    expect(question).toEqual({
      label: 'solve and wing are still building. Quit and lose them?',
      lines: ['solve is still building (meshing).', 'wing is still building.'],
      accept: 'Quit',
      cancel: 'Keep building'
    })
  })
})
