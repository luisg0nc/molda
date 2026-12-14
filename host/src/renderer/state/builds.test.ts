import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { BuildState } from '../../shared/builds'
import { buildActions, buildsStore, connectBuilds, lastBuildWords, staleWords, statusBuild } from './builds'
import { actions, store } from './store'

const built = (item: string, over: Partial<BuildState> = {}): BuildState => ({
  item, status: 'ok', number: 12, startedAt: '2026-03-01T10:00:00.000Z', seconds: 3, verdict: 'made it', stale: false, ...over
})

describe('a build that waits for a turn held by a build that goes on in a closed project', () => {
  const waiting = built('wing', { waitsAway: { item: 'solve', project: 'lamp' } })

  test('says for what and where, on its card and in the status line', () => {
    expect(lastBuildWords(waiting)).toBe('waits for solve, still building in lamp')
    expect(statusBuild([waiting])).toEqual({ item: 'wing', words: 'wing waits for solve, still building in lamp', failed: false })
  })

  test('a build under way is said before it', () => {
    expect(statusBuild([waiting, built('box', { status: 'building' })])!.words).toBe('Building box #12')
  })
})

describe('what the status line says of the builds', () => {
  test('is the build under way: the one started last, when several are', () => {
    expect(statusBuild([built('box', { status: 'building' })])).toEqual({ item: 'box', words: 'Building box #12', failed: false })
    const later = built('lamp', { status: 'building', number: 2, startedAt: '2026-03-01T10:00:05.000Z' })
    expect(statusBuild([later, built('box', { status: 'building' })])!.words).toBe('Building lamp #2')
  })

  test('is under way still between a cancelled build and the one that follows it', () => {
    expect(statusBuild([built('box', { status: 'cancelled' })])!.words).toBe('Building box #12')
  })

  test('is a build under way before any that failed', () => {
    expect(statusBuild([built('box', { status: 'failed' }), built('lamp', { status: 'building', number: 3 })])!.words).toBe('Building lamp #3')
  })

  test('with none under way is the failure that ended last, of the items whose last build failed', () => {
    const early = built('box', { status: 'failed', seconds: 1 })
    // Started before, ended after.
    const late = built('lamp', { status: 'failed', number: 4, startedAt: '2026-03-01T09:59:00.000Z', seconds: 600 })
    expect(statusBuild([early, late, built('drum', { startedAt: '2026-03-01T11:00:00.000Z' })])).toEqual({ item: 'lamp', words: 'lamp #4 failed', failed: true })
    expect(statusBuild([early])!.words).toBe('box #12 failed')
  })

  const badly = { counts: { error: 3, warning: 1, info: 0 } }

  test('says a build made with errors, with its counts, as it says a failure', () => {
    expect(statusBuild([built('box', badly)])).toEqual({ item: 'box', words: 'box #12 made, 3 errors, 1 warning', failed: true })
    expect(statusBuild([built('box', { counts: { error: 0, warning: 4, info: 1 } })])).toBeNull()
  })

  test('says of those that failed or were made with errors the one that ended last, and a build under way before either', () => {
    const failed = built('lamp', { status: 'failed', number: 4, seconds: 1 })
    expect(statusBuild([failed, built('box', badly)])!.words).toBe('box #12 made, 3 errors, 1 warning')
    expect(statusBuild([built('box', badly), { ...failed, seconds: 60 }])!.words).toBe('lamp #4 failed')
    expect(statusBuild([built('box', badly), built('lamp', { status: 'building', number: 3 })])!.words).toBe('Building lamp #3')
  })

  test('is nothing when every item was built, or none was', () => {
    expect(statusBuild([built('box'), { item: 'new', status: 'idle', number: null, stale: false }])).toBeNull()
    expect(statusBuild([])).toBeNull()
  })
})

describe("what the Map says of an item's last build", () => {
  test.each([
    [built('box'), '#12 ok, 3 s'],
    [built('box', { counts: { error: 0, warning: 2, info: 0 } }), '#12 ok, 3 s'],
    [built('box', { counts: { error: 3, warning: 1, info: 0 } }), '#12 made, 3 errors, 1 warning'],
    [built('box', { empty: true }), '#12 ok, nothing built yet'],
    [built('box', { empty: true, counts: { error: 1, warning: 0, info: 0 } }), '#12 made, 1 error'],
    [built('box', { empty: true, status: 'building', number: 13 }), '#13 building'],
    [built('box', { seconds: 0.04 }), '#12 ok, 0 s'],
    [built('box', { seconds: 2.46 }), '#12 ok, 2.5 s'],
    [built('box', { seconds: 83.6 }), '#12 ok, 84 s'],
    [built('box', { status: 'failed', verdict: 'line 3: no such thing' }), '#12 failed: line 3: no such thing'],
    [built('box', { status: 'building', number: 13 }), '#13 building'],
    [built('box', { status: 'cancelled', number: 13 }), '#13 building'],
    [{ item: 'box', status: 'idle', number: null, stale: false } as BuildState, 'Not built yet']
  ])('%j reads %s', (state, words) => {
    expect(lastBuildWords(state)).toBe(words)
  })
})

describe('what a scene says of what it draws', () => {
  test('is stale after a failed build that leaves an older one drawn', () => {
    expect(staleWords(built('box', { status: 'failed', stale: true }))).toBe('stale (#12 failed)')
  })

  test('is nothing of a failure with nothing older to draw, of a good build, or of one under way', () => {
    expect(staleWords(built('box', { status: 'failed' }))).toBeUndefined()
    expect(staleWords(built('box'))).toBeUndefined()
    expect(staleWords(built('box', { status: 'building', stale: true }))).toBeUndefined()
    expect(staleWords(undefined)).toBeUndefined()
  })
})

describe('the builds as the window holds them', () => {
  let changed: (m: { projectId: string; state: BuildState }) => void
  let itemsChanged: () => void
  let state: ReturnType<typeof vi.fn>
  let request: ReturnType<typeof vi.fn>
  let offs: number

  beforeEach(() => {
    offs = 0
    buildActions.reset()
    actions.reset()
    state = vi.fn(async () => [built('box'), built('lamp')])
    request = vi.fn(async () => {})
    vi.stubGlobal('window', {
      molda: {
        builds: { state, request, onChange: (cb: typeof changed) => ((changed = cb), () => offs++) },
        items: { onChange: (cb: () => void) => ((itemsChanged = cb), () => offs++) }
      }
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  const settled = () => new Promise((done) => setTimeout(done))
  const held = () => Object.values(buildsStore.getState().items).map((one) => `${one.item} ${one.status}`)

  test("are the project's, read at once and then as main tells of each change", async () => {
    connectBuilds('p1')
    await settled()
    expect(state).toHaveBeenCalledWith('p1')
    expect(held()).toEqual(['box ok', 'lamp ok'])
    changed({ projectId: 'p1', state: built('box', { status: 'building' }) })
    changed({ projectId: 'p2', state: built('lamp', { status: 'failed' }) })
    expect(held()).toEqual(['box building', 'lamp ok'])
  })

  test('are read again when the items may be others, so that one that is built no more is let go', async () => {
    connectBuilds('p1')
    await settled()
    state.mockResolvedValueOnce([built('lamp')])
    itemsChanged()
    await settled()
    expect(held()).toEqual(['lamp ok'])
  })

  test('drop an answer older than the last ask', async () => {
    let late!: (states: BuildState[]) => void
    state.mockImplementationOnce(() => new Promise((done) => (late = done)))
    connectBuilds('p1')
    itemsChanged()
    await settled()
    late([built('old')])
    await settled()
    expect(held()).toEqual(['box ok', 'lamp ok'])
  })

  test('are put away with the project, and nothing heard after is taken', async () => {
    const off = connectBuilds('p1')
    off()
    await settled()
    expect(offs).toBe(2)
    expect(held()).toEqual([])
  })

  test('"Rebuild" asks main, and says why in the status line when it cannot', async () => {
    store.setState({ notice: null })
    await buildActions.rebuild('p1', 'box')
    expect(request).toHaveBeenCalledWith('p1', 'box')
    request.mockRejectedValueOnce(new Error('That project is not open'))
    await buildActions.rebuild('p1', 'box')
    expect(store.getState().notice).toBe('That project is not open')
  })
})
