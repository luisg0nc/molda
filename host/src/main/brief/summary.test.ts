import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { KnownProject } from '../../shared/project'
import { projectOf } from '../project'
import { answerElsewhere } from './store'
import { MOST_AT_ONCE, projectSummary, SUMMARY_MS, summaries } from './summary'

let dir: string
beforeEach(() => {
  dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'molda-summary-'))), 'lamp')
  mkdirSync(dir)
})
afterEach(() => rmSync(join(dir, '..'), { recursive: true, force: true }))

const known = (over: Partial<KnownProject> = {}): KnownProject => ({ dir, name: 'lamp', openedAt: '2026-03-01T10:00:00.000Z', missing: false, archived: false, ...over })
const put = (path: string, text: string | Uint8Array): void => {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), text)
}
const projectFile = JSON.stringify({
  format: 1,
  name: 'lamp',
  toolkits: ['kit-a', 'kit-b'],
  items: ['a', 'b', 'c'].map((id) => ({ id, toolkit: 'kit-a', kind: 'thing', folder: id })),
  links: [{ id: 'a-b', a: 'a', b: 'b', says: 'sits in' }]
})
const question = (n: number, scope: object, state = 'open') => ({
  id: `E${n}`, kind: 'question', scope, text: `Question ${n}?`, by: 'agent', at: '2026-03-01T10:00:00.000Z', seq: n,
  question: { options: ['Up', 'Down'], multi: false, state, ...(state === 'answered' ? { answer: 'Up' } : {}) }
})
const brief = (entries: object[]): string => JSON.stringify({ format: 1, next: 20, seq: 20, entries })
const record = (item: string, number: number, status: 'ok' | 'failed', endedAt: string, verdict: string): string =>
  `${JSON.stringify({ item, number, status, startedAt: endedAt, endedAt, verdict, problems: [], sources: {} })}\n`
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

const NOTHING = { toolkits: [], items: 0, waiting: [], lastBuild: null, picture: null }

describe("what the Projects room shows of a project", () => {
  test('its toolkits and items, the open questions with where they are, the newest build of any item, and its picture', async () => {
    put('molda.json', projectFile)
    put('.molda/brief.json', brief([question(12, { on: 'link', link: 'a-b' }), question(3, { on: 'project' }), question(4, { on: 'item', item: 'a' }, 'answered'), question(5, { on: 'item', item: 'gone' }, 'dropped')]))
    put('.molda/builds/a.jsonl', record('a', 1, 'failed', '2026-03-01T09:00:00.000Z', 'old') + record('a', 2, 'ok', '2026-03-01T11:00:00.000Z', 'built'))
    put('.molda/builds/b.jsonl', record('b', 1, 'ok', '2026-03-01T10:00:00.000Z', 'built') + record('b', 2, 'failed', '2026-03-01T12:00:00.000Z', '2 errors'))
    put('.molda/pictures/project.png', PNG)

    const got = await projectSummary(known())

    expect(got).toMatchObject({ dir, toolkits: ['kit-a', 'kit-b'], items: 3 })
    expect(got.waiting.map((one) => [one.entry.id, one.scopeLabel, one.dir, one.projectName])).toEqual([
      ['E3', 'the whole project', dir, 'lamp'],
      ['E12', 'a sits in b', dir, 'lamp']
    ])
    // The entry as it is handed out: without what only the file has.
    expect(got.waiting[0]!.entry).not.toHaveProperty('seq')
    expect(got.lastBuild).toEqual({ item: 'b', status: 'failed', endedAt: '2026-03-01T12:00:00.000Z', verdict: '2 errors' })
    expect(got.picture).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
  })

  test('reads the last line of a file of builds however long it is, and writes nothing', async () => {
    put('molda.json', projectFile)
    const long = 'x'.repeat(200_000)
    put('.molda/builds/a.jsonl', record('a', 1, 'ok', '2026-03-01T09:00:00.000Z', long) + record('a', 2, 'ok', '2026-03-01T10:00:00.000Z', long))
    expect((await projectSummary(known())).lastBuild).toMatchObject({ item: 'a', endedAt: '2026-03-01T10:00:00.000Z' })
    put('.molda/builds/a.jsonl', record('a', 3, 'ok', '2026-03-01T11:00:00.000Z', 'one line'))
    expect((await projectSummary(known())).lastBuild).toMatchObject({ verdict: 'one line' })
    expect(() => readFileSync(join(dir, '.molda', 'brief-state.json'))).toThrow()
  })

  test('of a folder with nothing of the app in it, and of one that is not there, is nothing', async () => {
    expect(await projectSummary(known())).toEqual({ dir, ...NOTHING })
    expect(await projectSummary(known({ missing: true }))).toEqual({ dir, ...NOTHING })
    expect(await projectSummary(known({ dir: join(dir, 'gone') }))).toEqual({ dir: join(dir, 'gone'), ...NOTHING })
  })

  test('follows no link: a brief, a folder of builds or of pictures that is one is left out', async () => {
    put('molda.json', projectFile)
    put('elsewhere/brief.json', brief([question(1, { on: 'project' })]))
    put('elsewhere/a.jsonl', record('a', 1, 'ok', '2026-03-01T09:00:00.000Z', 'built'))
    put('elsewhere/project.png', PNG)
    mkdirSync(join(dir, '.molda'))
    symlinkSync(join(dir, 'elsewhere', 'brief.json'), join(dir, '.molda', 'brief.json'))
    symlinkSync(join(dir, 'elsewhere'), join(dir, '.molda', 'builds'))
    symlinkSync(join(dir, 'elsewhere'), join(dir, '.molda', 'pictures'))
    expect(await projectSummary(known())).toMatchObject({ items: 3, waiting: [], lastBuild: null, picture: null })
  })

  test('gives nothing through a .molda that is a link', async () => {
    put('molda.json', projectFile)
    put('elsewhere/brief.json', brief([question(1, { on: 'project' })]))
    symlinkSync(join(dir, 'elsewhere'), join(dir, '.molda'))
    expect(await projectSummary(known())).toMatchObject({ items: 3, waiting: [] })
  })

  test('of a brief of a newer format it gives the rest, and no question', async () => {
    put('molda.json', projectFile)
    put('.molda/brief.json', JSON.stringify({ format: 2, entries: [] }))
    put('.molda/builds/a.jsonl', record('a', 1, 'ok', '2026-03-01T09:00:00.000Z', 'built'))
    expect(await projectSummary(known())).toMatchObject({ items: 3, waiting: [], lastBuild: { item: 'a' } })
  })

  test('with a molda.json that is not JSON it still gives the questions, each by the id of what it is on, and the picture', async () => {
    put('molda.json', '{ not json')
    put('.molda/brief.json', brief([question(1, { on: 'item', item: 'a' }), question(2, { on: 'project' })]))
    put('.molda/pictures/project.png', PNG)
    const got = await projectSummary(known())
    expect(got).toMatchObject({ toolkits: [], items: 0, lastBuild: null })
    expect(got.waiting.map((one) => one.scopeLabel)).toEqual(['a', 'the whole project'])
    expect(got.picture).not.toBeNull()
  })

  test('takes no picture over 512 KB, and none that is no PNG', async () => {
    put('.molda/pictures/project.png', Buffer.concat([PNG, Buffer.alloc(512 * 1024)]))
    expect((await projectSummary(known())).picture).toBeNull()
    put('.molda/pictures/project.png', 'not a picture')
    expect((await projectSummary(known())).picture).toBeNull()
  })

  test('an answer given from the room, for a project that is not open, is written and the question waits no more', async () => {
    put('molda.json', projectFile)
    put('.molda/brief.json', brief([question(1, { on: 'item', item: 'a' }), question(2, { on: 'project' })]))
    const project = await projectOf(dir)

    const answered = await answerElsewhere(project, 'E1', 'Down', { notify: vi.fn() })

    expect(answered).toMatchObject({ entry: { question: { state: 'answered', answer: 'Down', where: 'list' } } })
    expect(JSON.parse(readFileSync(join(dir, '.molda', 'brief.json'), 'utf8')).entries[0].question).toMatchObject({ state: 'answered', answer: 'Down' })
    expect(JSON.parse(readFileSync(join(dir, '.molda', 'brief-state.json'), 'utf8')).untold).toEqual(['E1'])
    expect((await projectSummary(known())).waiting.map((one) => one.entry.id)).toEqual(['E2'])
  })
})

describe('the summaries of many projects', () => {
  test('are read 8 at once, in the order asked', async () => {
    let running = 0
    let most = 0
    const read = vi.fn(async (one: KnownProject) => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running--
      return { dir: one.dir, ...NOTHING }
    })
    const all = Array.from({ length: 30 }, (_, i) => known({ dir: `/x/${i}` }))
    expect((await summaries(all, read)).map((one) => one.dir)).toEqual(all.map((one) => one.dir))
    expect(most).toBe(MOST_AT_ONCE)
    expect(MOST_AT_ONCE).toBe(8)
    expect(SUMMARY_MS).toBe(2000)
  })
})
