// What a new good build changes beside its record: the selection loses the item's refs that name something of the build
// before, the scene is told to ask again, and the marks stay as they are.

import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BuildAnswer, KindDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { MarkStore } from '../marks'
import { SelectionBook } from '../selection'
import { followGoodBuilds } from './followed'
import { Builds, SETTLE_MS } from './index'

const REFS = ['box', 'box/lid', 'box/lid/F12', 'lamp/base/F1']

let project: ProjectInfo
let answer: BuildAnswer
/** What the kind's build does: `answer`, unless a test says otherwise. */
let next: () => Promise<BuildAnswer>
let save: (item: string) => void
let builds: Builds
let selection: SelectionBook
let marks: MarkStore
let changed: string[]
let sources: number
let kind: KindDef

beforeEach(async () => {
  vi.useFakeTimers()
  project = { id: 'p0', dir: join(realpathSync(mkdtempSync(join(tmpdir(), 'molda-followed-'))), 'lamp'), name: 'lamp' }
  mkdirSync(project.dir)
  answer = { ok: true, verdict: 'made it', scene: null }
  next = async () => answer
  sources = 0
  kind = { kind: 'note', name: 'Note', sources: ['*.md'], build: () => next() }
  const listed = ['box'].map((id) => ({ item: { id, toolkit: 'kit', kind: 'note', dir: join(project.dir, id) }, kind }))
  builds = new Builds({
    items: { all: () => listed.map((one) => one.item), builders: () => listed, withKinds: () => listed, whyGone: () => null, standingOf: () => 'builds', onChange: () => () => {} },
    toolkitName: () => 'Kit',
    sources: async () => ({ sources: { 'note.md': String(sources) }, shared: {}, skipped: [] }),
    // The history is not these tests' concern, and it writes real files.
    keep: async () => ({ sources: { 'note.md': String(++sources) }, shared: {}, skipped: [] }),
    sceneProblem: async () => null,
    watch: (_root, onChange) => {
      save = (item) => onChange(item, join(project.dir, item, 'note.md'))
      return { set: () => {}, ready: async () => {}, close: async () => {} }
    }
  })
  selection = new SelectionBook({ items: () => ['box', 'lamp'] })
  marks = new MarkStore({ project: () => project, items: async () => [{ id: 'box', views: [] }], notices: { notify: () => {} } })
  await marks.open(project)
  changed = []
  followGoodBuilds(builds, { selection, scene: { changed: (projectId, itemId) => void changed.push(`${projectId} ${itemId}`) } })
  await builds.start(project)
  await vi.advanceTimersByTimeAsync(0)
  changed.length = 0
  selection.set(project.id, REFS, 'scene')
})

afterEach(async () => {
  await builds.stop()
  vi.useRealTimers()
  await marks.writing()
  rmSync(join(project.dir, '..'), { recursive: true, force: true })
})

const build = async (): Promise<void> => {
  save('box')
  await vi.advanceTimersByTimeAsync(SETTLE_MS)
}

describe('a build that is drawn', () => {
  test('leaves of its item the item and what its kind says lasts, and every ref of another', async () => {
    kind.lasting = (rest) => !rest.includes('/')
    await build()
    expect(selection.get(project.id)).toEqual({ refs: ['box', 'box/lid', 'lamp/base/F1'], from: 'scene' })
    expect(changed).toEqual(['p0 box'])
  })

  test('of a kind with no `lasting` leaves nothing below its item', async () => {
    await build()
    expect(selection.get(project.id).refs).toEqual(['box', 'lamp/base/F1'])
  })

  test("asks `lasting` as the kind's own, and keeps a deeper ref it says lasts", async () => {
    Object.assign(kind, { stable: 'lid/F12', lasting(this: { stable: string }, rest: string) { return rest === this.stable } })
    await build()
    expect(selection.get(project.id).refs).toEqual(['box', 'box/lid/F12', 'lamp/base/F1'])
  })

  test.each<[string, (rest: string) => boolean]>([
    ['throws', () => { throw new Error('no') }],
    ['answers what is not true', () => Promise.resolve(true) as unknown as boolean]
  ])('drops a ref whose `lasting` %s', async (_what, lasting) => {
    kind.lasting = lasting
    await build()
    expect(selection.get(project.id).refs).toEqual(['box', 'lamp/base/F1'])
  })

  test('that failed leaves them all, and the scene as it was', async () => {
    answer = { ok: false, verdict: 'broke' }
    await build()
    expect(builds.latest('box')[0].status).toBe('failed')
    expect(selection.get(project.id).refs).toEqual(REFS)
    expect(changed).toEqual([])
  })

  test('and one that newer changes cancelled, with the build that took its place failed, leave them too', async () => {
    let end!: (a: BuildAnswer) => void
    next = () => new Promise<BuildAnswer>((done) => (end = done))
    await build()
    const cancelled = end
    next = async () => ({ ok: false, verdict: 'broke' })
    save('box')
    cancelled({ ok: true, verdict: 'too late', scene: null })
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    expect(builds.latest('box', 5).map((record) => record.status)).toEqual(['failed', 'ok'])
    expect(selection.get(project.id).refs).toEqual(REFS)
    expect(changed).toEqual([])
  })

  test('changes no mark: it keeps its point, and its ref as it was said', async () => {
    const mark = await marks.add(project.id, { item: 'box', anchor: { in: 'scene', ref: 'box/lid/F12', point: [1, 2, 3] }, note: 'here', by: 'person' })
    await build()
    expect(marks.list(project.id)).toEqual([mark])
    expect(marks.list(project.id)[0].anchor).toEqual({ in: 'scene', ref: 'box/lid/F12', point: [1, 2, 3] })
  })
})
