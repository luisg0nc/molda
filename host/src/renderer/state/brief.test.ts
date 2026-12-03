import type { EntryScope } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Entry } from '../../shared/brief'
import type { LinkState } from '../../shared/links'
import { briefActions, briefStore, connectBrief, entriesOn } from './brief'
import { setHomes } from './home'
import { actions } from './store'

const entry = (id: string, scope: EntryScope = { on: 'project' }, more: Partial<Entry> = {}): Entry => ({ id, kind: 'decision', scope, text: id, by: 'person', madeAt: '2026-03-01T10:00:00.000Z', ...more })
const link = (id: string, a: string, b: string): LinkState => ({ id, a, b, says: 'holds', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' })
const onItem = (item: string): EntryScope => ({ on: 'item', item })
const onLink = (id: string): EntryScope => ({ on: 'link', link: id })

describe('what is read of the entries', () => {
  test('entriesOn is those of one scope', () => {
    const all = [entry('E1'), entry('E2', onItem('a')), entry('E3', onLink('a')), entry('E4', onItem('b'))]
    expect(entriesOn(all, onItem('a')).map((one) => one.id)).toEqual(['E2'])
    expect(entriesOn(all, onLink('a')).map((one) => one.id)).toEqual(['E3'])
    expect(entriesOn(all, { on: 'project' }).map((one) => one.id)).toEqual(['E1'])
  })
})

describe('the brief as the window holds it', () => {
  let entriesChanged: (m: { projectId: string; entries: Entry[] }) => void
  let linksChanged: (m: { projectId: string; links: LinkState[] }) => void
  let list: ReturnType<typeof vi.fn>
  let add: ReturnType<typeof vi.fn>
  let state: ReturnType<typeof vi.fn>
  let offs: number
  let stop: () => void

  beforeEach(() => {
    offs = 0
    actions.reset()
    list = vi.fn(async () => [entry('E1', onItem('a'))])
    state = vi.fn(async () => ({ kept: 2, refusal: null, apart: { newer: 2, unreadable: 0, twice: [] } }))
    add = vi.fn(async () => entry('E9', onItem('a'), { turn: { prompt: 'u1' } }))
    vi.stubGlobal('window', {
      molda: {
        brief: { list, state, add, onChange: (cb: typeof entriesChanged) => ((entriesChanged = cb), () => offs++) },
        links: { list: vi.fn(async () => [link('a-b', 'a', 'b')]), onChange: (cb: typeof linksChanged) => ((linksChanged = cb), () => offs++) }
      }
    })
    stop = connectBrief()
  })
  afterEach(() => {
    stop()
    vi.unstubAllGlobals()
  })

  const settled = () => new Promise((done) => setTimeout(done))
  const open = async (id = 'p1'): Promise<void> => {
    actions.openProject({ id, dir: `/work/${id}`, name: id })
    await settled()
  }
  const held = () => briefStore.getState()
  const ids = (entries: Array<{ id: string }>) => entries.map((one) => one.id)

  test("is the open project's: read at once, then as main tells of each change", async () => {
    await open()
    expect(list).toHaveBeenCalledWith('p1')
    expect([held().projectId, ids(held().entries), ids(held().links), held().kept, held().refusal]).toEqual(['p1', ['E1'], ['a-b'], { newer: 2, unreadable: 0, twice: [] }, null])
    state.mockResolvedValue({ kept: 0, refusal: 'newer' })
    entriesChanged({ projectId: 'p1', entries: [entry('E1'), entry('E2')] })
    linksChanged({ projectId: 'p1', links: [] })
    entriesChanged({ projectId: 'p2', entries: [] })
    await settled()
    // A state with nothing kept leaves nothing of the one before.
    expect([ids(held().entries), held().links, held().refusal, held().kept]).toEqual([['E1', 'E2'], [], 'newer', { newer: 0, unreadable: 0, twice: [] }])
  })

  test('says why it is not written with a path under the home shown as ~', async () => {
    setHomes(['/people/ana'])
    state.mockResolvedValue({ kept: 0, refusal: 'MOLDA will not write over /people/ana/lamp/.molda/brief.json.' })
    await open()
    expect(held().refusal).toBe('MOLDA will not write over ~/lamp/.molda/brief.json.')
    setHomes([])
  })

  test('what was told while it was being read is not put back by an older answer, and it is put away with the project', async () => {
    let late!: (entries: Entry[]) => void
    list.mockImplementationOnce(() => new Promise((done) => (late = done)))
    actions.openProject({ id: 'p1', dir: '/work/p1', name: 'p1' })
    entriesChanged({ projectId: 'p1', entries: [] })
    late([entry('E1')])
    await settled()
    expect(held().entries).toEqual([])
    actions.closeProject()
    expect([held().projectId, held().entries, held().links]).toEqual([null, [], []])
  })

  test("an item's are its own and its links', as a toolkit is handed them", async () => {
    await open()
    entriesChanged({
      projectId: 'p1',
      entries: [entry('E1', onItem('a'), { turn: { prompt: 'u1' }, from: { by: 'agent', at: 'x' }, was: [] }), entry('E2', onLink('a-b')), entry('E3', onItem('b')), entry('E4', onLink('c-d')), entry('E5')]
    })
    const got = briefActions.of('a')
    expect(ids(got)).toEqual(['E1', 'E2'])
    expect(Object.keys(got[0]).sort()).toEqual(['by', 'id', 'kind', 'madeAt', 'scope', 'text'])
  })

  test('a listener of an item hears each change to its set, a link of its included, and nothing else', async () => {
    await open()
    linksChanged({ projectId: 'p1', links: [link('a-c', 'a', 'c'), link('b-c', 'b', 'c')] })
    entriesChanged({ projectId: 'p1', entries: [] })
    const heard: string[][] = []
    const off = briefActions.on('a', (entries) => heard.push(ids(entries)))
    entriesChanged({ projectId: 'p1', entries: [entry('E1', onItem('b'))] })
    entriesChanged({ projectId: 'p1', entries: [entry('E1', onItem('b')), entry('E2', onLink('b-c'))] })
    expect(heard).toEqual([])
    entriesChanged({ projectId: 'p1', entries: [entry('E1', onItem('b')), entry('E2', onLink('b-c')), entry('E3', onLink('a-c'))] })
    expect(heard).toEqual([['E3']])
    // The same set again, and a change of what a toolkit is not handed.
    entriesChanged({ projectId: 'p1', entries: [entry('E3', onLink('a-c'), { turn: { prompt: 'u7' } })] })
    expect(heard).toEqual([['E3']])
    // The link goes to other items.
    linksChanged({ projectId: 'p1', links: [link('a-c', 'b', 'c')] })
    expect(heard).toEqual([['E3'], []])
    off()
    entriesChanged({ projectId: 'p1', entries: [entry('E4', onItem('a'))] })
    expect(heard).toHaveLength(2)
  })

  test("add is the person's, of an item of the open project, and answers as a toolkit is handed it", async () => {
    await open()
    // A check goes only as the second argument says it, which the toolkit's host makes: the entry's own is not taken.
    const made = await briefActions.add({ item: 'a', kind: 'decision', text: 'Matte', check: { check: 'x', params: {} } })
    expect(add).toHaveBeenCalledWith('p1', { kind: 'decision', scope: onItem('a'), text: 'Matte' })
    const check = { test: 'toolkit', toolkit: 'kit', check: 'x', params: {} } as const
    await briefActions.add({ item: 'a', kind: 'requirement', text: 'Fits' }, check)
    expect(add).toHaveBeenLastCalledWith('p1', { kind: 'requirement', scope: onItem('a'), text: 'Fits', check })
    expect(made).not.toHaveProperty('turn')
    add.mockRejectedValueOnce(new Error('A question is not yours.'))
    await expect(briefActions.add({ item: 'a', kind: 'question' as never, text: 'x' })).rejects.toThrow('A question is not yours.')
  })
})
