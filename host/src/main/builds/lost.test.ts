import { describe, expect, test } from 'vitest'
import { leaveQuestion, lostBuilds } from './lost'
import type { UnderWay } from './queue'

const since = '2026-03-01T10:00:00.000Z'

describe('the builds a quit or a close would lose', () => {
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
    expect(leaveQuestion([], 'quit')).toBeNull()
  })
})

describe('the question before they are lost', () => {
  test('names the one build with its progress line, for a quit', () => {
    expect(leaveQuestion([{ item: 'solve', number: 3, progress: { line: 'solving', fraction: 0.5, since } }], 'quit')).toEqual({
      label: 'solve is still building (solving, 50%). Quit and lose it?',
      lines: [],
      accept: 'Quit',
      cancel: 'Keep building'
    })
  })

  test('for a close, says Close', () => {
    expect(leaveQuestion([{ item: 'solve', number: 3 }], 'close')).toEqual({
      label: 'solve is still building. Close and lose it?',
      lines: [],
      accept: 'Close',
      cancel: 'Keep building'
    })
  })

  test('names each of several on a line of its own', () => {
    const question = leaveQuestion(
      [
        { item: 'solve', number: 3, progress: { line: 'meshing', since } },
        { item: 'wing', number: 1 }
      ],
      'quit'
    )
    expect(question).toEqual({
      label: 'solve and wing are still building. Quit and lose them?',
      lines: ['solve is still building (meshing).', 'wing is still building.'],
      accept: 'Quit',
      cancel: 'Keep building'
    })
  })
})
