import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { JobState } from '../../shared/jobs'
import { connectJobs, jobActions, jobsStore } from './jobs'
import { actions, store } from './store'

const job = (item: string, over: Partial<JobState> = {}): JobState => ({
  item, label: 'Counting', startedAt: '2026-03-01T10:00:00.000Z', line: null, cancelling: false, ...over
})

describe('the jobs as the window holds them', () => {
  let changed: (m: { projectId: string; jobs: JobState[] }) => void
  let list: ReturnType<typeof vi.fn>
  let cancel: ReturnType<typeof vi.fn>
  let offs: number

  beforeEach(() => {
    offs = 0
    jobActions.reset()
    actions.reset()
    list = vi.fn(async () => [job('box')])
    cancel = vi.fn(async () => {})
    vi.stubGlobal('window', { molda: { jobs: { list, cancel, onChange: (cb: typeof changed) => ((changed = cb), () => offs++) } } })
  })
  afterEach(() => vi.unstubAllGlobals())

  const settled = () => new Promise((done) => setTimeout(done))
  const held = () => jobsStore.getState().running.map((one) => `${one.item} ${one.line}`)

  test("are the project's, read at once and then as main tells of each change", async () => {
    connectJobs('p1')
    await settled()
    expect(list).toHaveBeenCalledWith('p1')
    expect(held()).toEqual(['box null'])
    changed({ projectId: 'p1', jobs: [job('box', { line: 'one' }), job('lamp')] })
    changed({ projectId: 'p2', jobs: [] })
    expect(held()).toEqual(['box one', 'lamp null'])
  })

  test('what was told while they were being read is not put back by an older answer', async () => {
    let late!: (jobs: JobState[]) => void
    list.mockImplementationOnce(() => new Promise((done) => (late = done)))
    connectJobs('p1')
    changed({ projectId: 'p1', jobs: [] })
    late([job('box')])
    await settled()
    expect(held()).toEqual([])
  })

  test('are put away with the project, and nothing heard after is taken', async () => {
    const off = connectJobs('p1')
    off()
    await settled()
    expect(offs).toBe(1)
    expect(held()).toEqual([])
  })

  test('Cancel asks main, and says why in the status line when it cannot', async () => {
    store.setState({ notice: null })
    await jobActions.cancel('p1', 'box')
    expect(cancel).toHaveBeenCalledWith('p1', 'box')
    cancel.mockRejectedValueOnce(new Error('That project is not open'))
    await jobActions.cancel('p1', 'box')
    expect(store.getState().notice).toBe('That project is not open')
  })
})
