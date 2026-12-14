import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { AwayBuild } from '../../shared/builds'
import { awayActions, awayStore, connectAwayBuilds } from './awayBuilds'
import { store } from './store'

const one: AwayBuild = { projectId: 'p1', dir: '/x/lamp', project: 'lamp', item: 'solve', number: 2, startedAt: '2026-03-10T11:00:00.000Z' }

let tell: (builds: AwayBuild[]) => void
let answer: (builds: AwayBuild[]) => void
let cancelAway: ReturnType<typeof vi.fn>

beforeEach(() => {
  awayStore.setState({ builds: [] })
  cancelAway = vi.fn(async () => {})
  vi.stubGlobal('window', {
    molda: {
      builds: {
        onAway: (cb: (builds: AwayBuild[]) => void) => ((tell = cb), () => {}),
        away: () => new Promise<AwayBuild[]>((resolve) => (answer = resolve)),
        cancelAway
      }
    }
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('the builds that go on in projects that were closed', () => {
  test('are asked for at the start, and each change told after replaces them', async () => {
    connectAwayBuilds()
    answer([one])
    await Promise.resolve()
    expect(awayStore.getState().builds).toEqual([one])
    tell([])
    expect(awayStore.getState().builds).toEqual([])
  })

  test('an answer that comes after a change was told is older, and is dropped', async () => {
    connectAwayBuilds()
    tell([])
    answer([one])
    await Promise.resolve()
    expect(awayStore.getState().builds).toEqual([])
  })

  test("Cancel asks main, and a refusal is said, not thrown", async () => {
    await awayActions.cancel('p1', 'solve')
    expect(cancelAway).toHaveBeenCalledWith('p1', 'solve')
    cancelAway.mockRejectedValueOnce(new Error('No build of solve is running.'))
    await awayActions.cancel('p1', 'solve')
    expect(store.getState().notice).toContain('No build of solve is running.')
  })
})
