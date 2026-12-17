// Refs carried to their like in a new build, over the real selection, marks, brief and checks. The kind does what the
// example toolkit's does: `a/face-1` is `a/face-2` after a build, `a/face-3` has no like, and its title lasts.

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BuildAnswer, EntryCheck, EntryScope, KindDef, Ref, RequirementCheckDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { briefEntryOf, type Entry } from '../shared/brief'
import type { ItemState } from '../shared/items'
import type { LinkState } from '../shared/links'
import type { ProjectInfo } from '../shared/project'
import { Checker } from './brief/checks'
import { BriefStore } from './brief/store'
import { Builds, SETTLE_MS } from './builds'
import { followGoodBuilds } from './builds/followed'
import { Carry, CARRY_TIMEOUT_MS } from './carry'
import { MarkStore } from './marks'
import { SelectionBook } from './selection'

let root: string
let project: ProjectInfo
let selection: SelectionBook
let marks: MarkStore
let brief: BriefStore
let carry: Carry
let checker: Checker
/** The folder of each build, `<item> <number>`; one that is not here is gone. */
let outs: Map<string, string>
/** The newest good build of each item. */
let good: Map<string, number>
/** What the kind's `carry` was asked, in order. */
let asked: Array<{ refs: Ref[]; item: string; from: number; to: number; signal: AbortSignal }>
let answer: (refs: Ref[]) => Promise<unknown>
let kind: KindDef
/** False: the toolkit is off, failed or not loaded. */
let there: boolean
let logged: string[]
/** The items a pick was made in of a build before the newest good one. */
let overtaken: string[]

const LIKE: Record<string, Ref | null> = { 'a/face-1': 'a/face-2', 'a/face-2': 'a/face-2', 'a/face-3': null }
const likeOf = async (refs: Ref[]): Promise<Record<Ref, Ref | null>> => Object.fromEntries(refs.map((ref) => [ref, LIKE[ref] ?? null]))

const defs: Record<string, Pick<RequirementCheckDef, 'kind' | 'refs' | 'input' | 'run'>> = {
  near: {
    kind: 'note',
    refs: ['face', 'faces'],
    input: { face: z.string().optional(), faces: z.array(z.string()).optional(), other: z.string().optional() },
    run: async () => ({ state: 'failing', words: 'Failing, as it was run' })
  }
}

const stored = (id: string): ItemState => ({ id, toolkit: 'kit', kind: 'note', kindName: 'Note', frame: { position: [0, 0, 0], rotation: [0, 0, 0] }, placedWith: null, state: 'ready', views: [] })

/** The item's newest good build is now this one, with a folder. */
const built = (item: string, number: number): void => {
  good.set(item, number)
  outs.set(`${item} ${number}`, `/builds/${item}/${number}`)
}

const info = (id: string) => ({ id, toolkit: 'kit', kind: 'note', dir: join(project.dir, id) })
const run = (to: number, item = 'a') => carry.carryTo(project, info(item), to)

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-carry-'))
  const dir = join(root, 'lamp')
  mkdirSync(dir)
  project = { id: 'p0', dir, name: 'lamp' }
  const open = (id: string): ProjectInfo | undefined => (id === project.id ? project : undefined)
  outs = new Map()
  good = new Map()
  asked = []
  logged = []
  answer = likeOf
  there = true
  kind = {
    kind: 'note',
    name: 'Note',
    lasting: (rest) => rest === 'title',
    features: async () => null,
    carry: async (refs, item, { from, to, signal }) => {
      asked.push({ refs, item: item.id, from: from.number, to: to.number, signal })
      return (await answer(refs)) as Record<Ref, Ref | null>
    }
  }
  overtaken = []
  const stamps = {
    builtOf: (projectId: string, ref: Ref, drawn?: unknown) => carry.builtOf(open(projectId)!, ref, drawn),
    latestGood: (_projectId: string, item: string) => good.get(item) ?? null,
    overtaken: (_projectId: string, item: string) => void overtaken.push(item)
  }
  selection = new SelectionBook({ items: () => ['a', 'b'], ...stamps })
  marks = new MarkStore({ project: open, items: async () => [{ id: 'a', views: [] }, { id: 'b', views: [] }], notices: { notify: () => {} }, ...stamps })
  brief = new BriefStore({
    project: open,
    scopes: () => ({ items: new Set(['a', 'b']), links: new Set(['a-b']) }),
    notices: { notify: () => {} },
    namedBy: (open, scope, check) => carry.namedBy(open, scope, check),
    ofOneBuild: (open, scope, check) => carry.ofOneBuild(open, scope, check)
  })
  carry = new Carry({
    kinds: () => (there ? kind : undefined),
    info: (_project, id) => info(id),
    latestGood: (_project, id) => good.get(id) ?? null,
    check: (toolkit, id) => (toolkit === 'kit' && there ? defs[id] : undefined),
    selection,
    marks,
    brief,
    out: (_project, item, n) => outs.get(`${item} ${n}`) ?? null,
    log: (line) => logged.push(line)
  })
  const link: LinkState = { id: 'a-b', a: 'a', b: 'b', says: 'holds', state: 'ok', checks: { passing: 0, failing: 0, unchecked: 0 }, cable: 'unchecked' }
  checker = new Checker({
    brief,
    links: async () => [link],
    items: async () => [stored('a'), stored('b')],
    info: (_project, id) => info(id),
    features: async () => [{ type: 'point', at: [0, 0, 0] }],
    toolkitCheck: (_toolkit, id) => defs[id] as RequirementCheckDef | undefined,
    latestGood: (_project, id) => (good.has(id) ? { number: good.get(id)!, out: `/builds/${id}` } : null),
    carries: () => there && kind.carry !== undefined,
    switchedOn: () => new Set(['kit']),
    toolkitName: () => 'Kit'
  })
  await marks.open(project)
  await brief.open(project)
  built('a', 3)
  built('b', 1)
})

afterEach(async () => {
  checker.close(project.id)
  vi.useRealTimers()
  await marks.writing()
  await brief.writing()
  rmSync(root, { recursive: true, force: true })
})

const person = { by: 'person' } as const
const linkEntry = (a: Ref, b: Ref = 'b/title'): Promise<Entry> =>
  brief.add(project.id, { kind: 'requirement', scope: { on: 'link', link: 'a-b' }, text: 'They line up', check: { test: 'lines-up', a, b, mm: 0.3 } }, person)
const ownEntry = (params: Record<string, unknown>, scope: EntryScope = { on: 'item', item: 'a' }): Promise<Entry> =>
  brief.add(project.id, { kind: 'requirement', scope, text: 'Near', check: { test: 'toolkit', toolkit: 'kit', check: 'near', params } }, person)
const markOn = (ref: Ref) => marks.add(project.id, { item: 'a', anchor: { in: 'scene', ref, point: [1, 2, 3] }, note: 'here', by: 'person' })
const entry = (id: string): Entry => brief.list(project.id).find((one) => one.id === id)!
const paramsOf = (id: string): unknown => (entry(id).check as Extract<EntryCheck, { test: 'toolkit' }>).params
const onDisk = (name: string): string => readFileSync(join(project.dir, '.molda', name), 'utf8')

describe('the build a ref is named in', () => {
  test('is kept for a ref below its item that does not last: of a mark beside the ref, of a check by the ref', async () => {
    const mark = await markOn('a/face-1')
    expect(mark.anchor).toEqual({ in: 'scene', ref: 'a/face-1', point: [1, 2, 3], of: 3 })
    const link = await linkEntry('a/face-1', 'b/face-9')
    expect(entry(link.id)).toMatchObject({ of: { 'a/face-1': 3, 'b/face-9': 1 } })
    await marks.writing()
    await brief.writing()
    expect(JSON.parse(onDisk('marks.json')).marks[0].anchor.of).toBe(3)
    expect(JSON.parse(onDisk('brief.json')).entries[0].of).toEqual({ 'a/face-1': 3, 'b/face-9': 1 })
    // It is the host's own: a toolkit is not handed it.
    expect(briefEntryOf(entry(link.id))).not.toHaveProperty('of')
  })

  test('is not kept for an item, for a ref that lasts, or with no good build', async () => {
    expect((await markOn('a/title')).anchor).not.toHaveProperty('of')
    expect((await markOn('a')).anchor).not.toHaveProperty('of')
    good.delete('a')
    expect((await markOn('a/face-1')).anchor).not.toHaveProperty('of')
    expect(entry((await linkEntry('a/face-1')).id)).not.toHaveProperty('of')
  })

  test('is taken again for a check that is changed, and not for words that are', async () => {
    const { id } = await linkEntry('a/face-1')
    built('a', 4)
    await brief.edit(project.id, id, { text: 'Other words' }, person)
    expect(entry(id)).toMatchObject({ of: { 'a/face-1': 3 } })
    await brief.edit(project.id, id, { check: { test: 'lines-up', a: 'a/face-2', b: 'b/title', mm: 0.3 } }, person)
    expect(entry(id).of).toEqual({ 'a/face-2': 4 })
    await brief.edit(project.id, id, { check: null }, person)
    expect(entry(id)).not.toHaveProperty('of')
  })
})

describe('a pick from a window that still draws the build before', () => {
  beforeEach(() => built('a', 4))

  test('of the selection is of the build the window drew: put away, and carried from that one at once', async () => {
    expect(selection.set(project.id, ['a/face-1', 'a/title'], 'scene', { a: 3 })).toEqual({ ok: true })
    expect(selection.refsHeld(project.id, 'a')).toEqual([{ ref: 'a/face-1', build: 3 }])
    expect(selection.get(project.id).refs).toEqual(['a/title'])
    expect(overtaken).toEqual(['a'])
    await run(4)
    expect(asked.map((one) => [one.refs, one.from, one.to])).toEqual([[['a/face-1'], 3, 4]])
    expect(selection.get(project.id).refs).toEqual(['a/face-2', 'a/title'])
  })

  test('of a pin keeps the build the window drew beside its ref, and is carried at once', async () => {
    const mark = await marks.add(project.id, { item: 'a', anchor: { in: 'scene', ref: 'a/face-1', point: [1, 2, 3] }, note: '', by: 'person', drawn: 3 })
    expect(mark.anchor).toMatchObject({ of: 3 })
    expect(overtaken).toEqual(['a'])
    await run(4)
    expect(marks.list(project.id)[0]!.anchor).toMatchObject({ ref: 'a/face-2', of: 4 })
  })

  test.each<[string, Record<string, number> | undefined]>([
    ['the newest', { a: 4 }],
    ['one that is not there yet', { a: 9 }],
    ['no number', { a: '3' as unknown as number }],
    ['nothing of the item', { b: 3 }],
    ['nothing', undefined]
  ])('that names %s is of the newest good one, and nothing is carried for it', async (_what, drawn) => {
    selection.set(project.id, ['a/face-1'], 'scene', drawn)
    expect(selection.refsHeld(project.id, 'a')).toEqual([{ ref: 'a/face-1', build: 4 }])
    expect(selection.get(project.id).refs).toEqual(['a/face-1'])
    await marks.add(project.id, { item: 'a', anchor: { in: 'scene', ref: 'a/face-1', point: [1, 2, 3] }, note: '', by: 'person', drawn: drawn?.a })
    expect(marks.list(project.id)[0]!.anchor).toMatchObject({ of: 4 })
    expect(overtaken).toEqual([])
  })
})

describe('a check that was brought over with a folder', () => {
  const brought = (params: Record<string, unknown>): Promise<Entry> =>
    brief.addBrought(project.id, { kind: 'requirement', scope: { on: 'item', item: 'a' }, text: 'Near', check: { test: 'toolkit', toolkit: 'kit', check: 'near', params } }, 'person', 'kit')
  const UNNAMED: string = 'Not checked: a/face-1 was named before this folder came into MOLDA: name it again'
  const verdict = async (id: string): Promise<[string, string]> => {
    await checker.run(project)
    const { state, words } = entry(id).verdict!
    return [state, words]
  }

  test.each([
    ['with a good build there already', () => {}],
    ['before the first build, which then lands', () => void good.delete('a')]
  ])('is never measured on a ref of one build, %s: no build is kept beside it', async (_what, first) => {
    const ran = vi.spyOn(defs.near!, 'run')
    first()
    const { id } = await brought({ face: 'a/face-1' })
    built('a', 4)
    expect(entry(id).unnamed).toBe('a/face-1')
    expect(entry(id).of).toBeUndefined()
    expect(await verdict(id)).toEqual(['unchecked', UNNAMED])
    await run(4)
    expect(asked).toEqual([])
    built('a', 5)
    expect(await verdict(id)).toEqual(['unchecked', UNNAMED])
    expect(paramsOf(id)).toEqual({ face: 'a/face-1' })
    expect(ran).not.toHaveBeenCalled()
    ran.mockRestore()
  })

  test('says the first such ref, of a list too', async () => {
    const { id } = await brought({ face: 'a/title', faces: ['a/title', 'a/face-3', 'a/face-2'] })
    expect(entry(id).unnamed).toBe('a/face-3')
  })

  test('with refs that last, or none, it is checked as any is', async () => {
    const lasting = await brought({ face: 'a/title' })
    const whole = await brought({ face: 'a', other: 'a/face-1' })
    expect([entry(lasting.id).unnamed, entry(whole.id).unnamed]).toEqual([undefined, undefined])
    expect(await verdict(lasting.id)).toEqual(['failing', 'Failing, as it was run'])
  })

  test('stays unchecked over a new text, and the file keeps why', async () => {
    const { id } = await brought({ face: 'a/face-1' })
    await brief.edit(project.id, id, { text: 'Near enough' }, person)
    expect(await verdict(id)).toEqual(['unchecked', UNNAMED])
    await brief.writing()
    expect(JSON.parse(readFileSync(join(project.dir, '.molda', 'brief.json'), 'utf8')).entries[0].unnamed).toBe('a/face-1')
    brief.keepOnly(null)
    await brief.open(project)
    expect(entry(id).unnamed).toBe('a/face-1')
  })

  test('is checked once the check is set again, the very same one too: its refs are named now, and carried from here', async () => {
    const { id } = await brought({ face: 'a/face-1' })
    await brief.edit(project.id, id, { check: structuredClone(entry(id).check!) }, person)
    expect(entry(id).unnamed).toBeUndefined()
    expect(entry(id).of).toEqual({ 'a/face-1': 3 })
    expect(await verdict(id)).toEqual(['failing', 'Failing, as it was run'])
    built('a', 4)
    await run(4)
    expect(paramsOf(id)).toEqual({ face: 'a/face-2' })
  })

  test('nothing of it is left once the check is taken off, and a toolkit is not handed why', async () => {
    const { id } = await brought({ face: 'a/face-1' })
    expect(briefEntryOf(entry(id))).not.toHaveProperty('unnamed')
    await brief.edit(project.id, id, { check: null }, person)
    expect(entry(id).unnamed).toBeUndefined()
  })
})

describe('a new build', () => {
  test('that lands while the one before is still being carried: what that one answers is never selected, and the next takes the ref from its first build', async () => {
    selection.set(project.id, ['a/face-1'], 'scene')
    const shown: Ref[][] = []
    selection.onChange((_id, now) => shown.push(now.refs))
    let release!: () => void
    const slow = new Promise<void>((resolve) => (release = resolve))
    answer = async (refs) => {
      if (asked.length === 1) {
        await slow
        return { 'a/face-1': 'a/face-4' }
      }
      return Object.fromEntries(refs.map((ref) => [ref, 'a/face-5']))
    }
    built('a', 4)
    selection.rebuilt(project.id, 'a', () => false, true)
    const first = run(4)
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    built('a', 5)
    selection.rebuilt(project.id, 'a', () => false, true)
    const second = run(5)
    release()
    await Promise.all([first, second])

    expect(asked.map((one) => [one.refs, one.from, one.to])).toEqual([
      [['a/face-1'], 3, 4],
      [['a/face-1'], 3, 5]
    ])
    expect(shown).toEqual([[], ['a/face-5']])
    expect(selection.refsHeld(project.id, 'a')).toEqual([{ ref: 'a/face-5', build: 5 }])
  })

  test('a ref that has no like in it is dropped, kept or unchecked, as its holder says, and never failing', async () => {
    selection.set(project.id, ['a/face-1', 'a/title', 'a/face-3'], 'scene')
    const lost = await markOn('a/face-3')
    const check = await linkEntry('a/face-3')
    await checker.run(project)
    expect(entry(check.id).verdict?.state).not.toBe('failing')
    built('a', 4)

    expect(await run(4)).toEqual({ carried: { 'a/face-1': 'a/face-2' }, lost: ['a/face-3'] })

    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ item: 'a', from: 3, to: 4 })
    expect([...asked[0].refs].sort()).toEqual(['a/face-1', 'a/face-3'])
    expect(selection.get(project.id).refs).toEqual(['a/face-2', 'a/title'])
    // A mark keeps its point and its old ref, and is carried no more.
    expect(marks.list(project.id).find((one) => one.id === lost.id)!.anchor).toEqual({ in: 'scene', ref: 'a/face-3', point: [1, 2, 3] })
    expect(entry(check.id).check).toEqual(check.check)
    await checker.run(project)
    expect(entry(check.id).verdict).toMatchObject({ state: 'unchecked', words: 'Not checked: a/face-3 of #3 has no like in #4' })

    // And so it stays: no later build asks of it again.
    built('a', 5)
    asked.length = 0
    await run(5)
    await checker.run(project)
    expect(asked.flatMap((one) => one.refs)).not.toContain('a/face-3')
    expect(entry(check.id).verdict?.words).toBe('Not checked: a/face-3 of #3 has no like in #4')

    // Until the check is changed.
    await brief.edit(project.id, check.id, { check: { test: 'lines-up', a: 'a/title', b: 'b/title', mm: 0.3 } }, person)
    await checker.run(project)
    expect(entry(check.id)).not.toHaveProperty('lost')
    expect(entry(check.id).verdict?.words).not.toContain('has no like')
  })

  test('a carried ref is written in place: the selection, the mark and the check, with nothing else of the entry changed', async () => {
    selection.set(project.id, ['b', 'a/face-1', 'a/title'], 'view:a/text')
    await markOn('a/face-1')
    const made = await linkEntry('a/face-1')
    built('a', 4)
    await run(4)
    expect(selection.get(project.id)).toEqual({ refs: ['b', 'a/face-2', 'a/title'], from: 'view:a/text' })
    expect(marks.list(project.id)[0].anchor).toEqual({ in: 'scene', ref: 'a/face-2', point: [1, 2, 3], of: 4 })
    const after = entry(made.id)
    expect(after).toMatchObject({ check: { test: 'lines-up', a: 'a/face-2', b: 'b/title', mm: 0.3 }, of: { 'a/face-2': 4 }, carried: { from: 3, to: 4 } })
    expect({ text: after.text, by: after.by, madeAt: after.madeAt }).toEqual({ text: made.text, by: made.by, madeAt: made.madeAt })
    expect(after).not.toHaveProperty('changedAt')
    await brief.writing()
    expect(JSON.parse(onDisk('brief.json')).entries[0]).toMatchObject({ of: { 'a/face-2': 4 }, carried: { from: 3, to: 4 } })
    // The person's entry is not new to the next prompt for it.
    brief.takeNews(project.id)
    built('a', 5)
    await run(5)
    expect(brief.takeNews(project.id).changed).toEqual([])
  })

  test('a param named in refs is carried, one that is not is left, and a list goes member by member', async () => {
    const one = await ownEntry({ face: 'a/face-1', other: 'a/face-1' })
    const many = await ownEntry({ faces: ['a/face-1', 'a/title', 'a/face-2'] })
    built('a', 4)
    await run(4)
    expect(paramsOf(one.id)).toEqual({ face: 'a/face-2', other: 'a/face-1' })
    expect(paramsOf(many.id)).toEqual({ faces: ['a/face-2', 'a/title', 'a/face-2'] })
    const after = entry(one.id)
    expect({ text: after.text, by: after.by, madeAt: after.madeAt }).toEqual({ text: one.text, by: one.by, madeAt: one.madeAt })
  })

  test('a list with one member that has no like keeps the old list, and is lost', async () => {
    const { id } = await ownEntry({ face: 'a/face-1', faces: ['a/face-1', 'a/face-3'] })
    built('a', 4)
    await run(4)
    expect(paramsOf(id)).toEqual({ face: 'a/face-1', faces: ['a/face-1', 'a/face-3'] })
    await checker.run(project)
    expect(entry(id).verdict).toMatchObject({ state: 'unchecked', words: 'Not checked: a/face-3 of #3 has no like in #4' })
  })

  test('a check of refs the build before named is not run on the new one until they are carried', async () => {
    const { id } = await ownEntry({ face: 'a/face-1' })
    built('a', 4)
    await checker.run(project)
    expect(entry(id).verdict).toMatchObject({ state: 'unchecked', words: 'Not checked: a/face-1 of #3 is not carried to #4 yet' })
    await run(4)
    await checker.run(project)
    expect(entry(id).verdict?.words).toBe('Failing, as it was run')
  })

  test('of a kind with no carry, the check runs on the refs as they are', async () => {
    delete kind.carry
    const { id } = await ownEntry({ face: 'a/face-1' })
    built('a', 4)
    await run(4)
    await checker.run(project)
    expect(entry(id).verdict?.words).toBe('Failing, as it was run')
  })

  test('asks nothing of a ref of that build already, of one that lasts, of a resolved mark or of another item', async () => {
    const resolved = await markOn('a/face-1')
    await marks.resolve(project.id, resolved.id)
    await linkEntry('a/title', 'b/face-9')
    built('a', 4)
    selection.set(project.id, ['a/face-1', 'b/face-9'], 'scene')
    expect(await run(4)).toEqual({ carried: {}, lost: [] })
    expect(asked).toEqual([])
  })

  test.each<[string, () => void]>([
    ['a kind with no carry', () => delete kind.carry],
    ['a toolkit that is off, failed or not loaded', () => (there = false)]
  ])('keeps the refs as they are for %s, with their build', async (_what, away) => {
    selection.set(project.id, ['a/face-1'], 'scene')
    await markOn('a/face-1')
    const { id } = await linkEntry('a/face-1')
    away()
    built('a', 4)
    expect(await run(4)).toEqual({ carried: {}, lost: [] })
    expect(asked).toEqual([])
    expect(selection.get(project.id).refs).toEqual(['a/face-1'])
    expect(marks.list(project.id)[0].anchor).toMatchObject({ ref: 'a/face-1', of: 3 })
    expect(entry(id)).toMatchObject({ of: { 'a/face-1': 3 } })
  })

  test('a ref held through builds #4 to #9 is carried from #3 to #9 in one call', async () => {
    selection.set(project.id, ['a/face-1'], 'scene')
    for (let n = 4; n <= 9; n++) built('a', n)
    await run(9)
    expect(asked.map(({ refs, from, to }) => ({ refs, from, to }))).toEqual([{ refs: ['a/face-1'], from: 3, to: 9 }])
    expect(selection.get(project.id).refs).toEqual(['a/face-2'])
  })

  test('with the folder of the build it is of gone, a ref is lost with no call', async () => {
    selection.set(project.id, ['a/face-1'], 'scene')
    const { id } = await linkEntry('a/face-1')
    built('a', 9)
    outs.delete('a 3')
    expect(await run(9)).toEqual({ carried: {}, lost: ['a/face-1'] })
    expect(asked).toEqual([])
    expect(selection.get(project.id).refs).toEqual([])
    expect(entry(id)).toMatchObject({ lost: { ref: 'a/face-1', from: 3, to: 9 } })
  })

  test('refs of two builds make a call for each', async () => {
    await markOn('a/face-1')
    built('a', 5)
    await markOn('a/face-2')
    built('a', 9)
    await run(9)
    expect(asked.map(({ refs, from, to }) => ({ refs, from, to })).sort((x, y) => x.from - y.from)).toEqual([
      { refs: ['a/face-1'], from: 3, to: 9 },
      { refs: ['a/face-2'], from: 5, to: 9 }
    ])
    expect(marks.list(project.id).map((mark) => mark.anchor)).toMatchObject([{ ref: 'a/face-2', of: 9 }, { ref: 'a/face-2', of: 9 }])
  })

  test.each<[string, () => Promise<unknown>]>([
    ['throws', async () => { throw new Error('no') }],
    ['answers nothing', async () => undefined],
    ['answers a list', async () => ['a/face-2']],
    ['answers a ref of another item', async () => ({ 'a/face-1': 'b/x', 'a/face-2': 'a/face-2' })],
    ['answers what is no ref', async () => ({ 'a/face-1': 'a/two words', 'a/face-2': 'a/face-2' })],
    ['leaves the ref out', async () => ({})]
  ])('loses the refs of a call that %s', async (_what, gives) => {
    selection.set(project.id, ['a/face-1', 'a/face-2'], 'scene')
    built('a', 4)
    answer = gives
    expect((await run(4)).lost.sort()).toEqual(['a/face-1', 'a/face-2'])
    expect(selection.get(project.id).refs).toEqual([])
  })

  test(`gives carry ${CARRY_TIMEOUT_MS / 1000} s: one that takes longer has its signal aborted, and its refs are lost`, async () => {
    selection.set(project.id, ['a/face-1'], 'scene')
    built('a', 4)
    answer = (refs) => new Promise((done) => setTimeout(() => done(likeOf(refs)), 11_000))
    vi.useFakeTimers()
    const done = run(4)
    await vi.advanceTimersByTimeAsync(CARRY_TIMEOUT_MS)
    expect(await done).toEqual({ carried: {}, lost: ['a/face-1'] })
    expect(asked[0].signal.aborted).toBe(true)
    expect(CARRY_TIMEOUT_MS).toBe(10_000)
  })

  test('changes nothing that was changed while the kind was asked', async () => {
    selection.set(project.id, ['a/face-1'], 'scene')
    const { id } = await linkEntry('a/face-1')
    built('a', 4)
    let end!: () => void
    answer = (refs) => new Promise((done) => (end = () => done(likeOf(refs))))
    const done = run(4)
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    selection.set(project.id, ['a/title'], 'person')
    await brief.edit(project.id, id, { check: { test: 'lines-up', a: 'a/face-3', b: 'b/title', mm: 0.3 } }, person)
    end()
    await done
    expect(selection.get(project.id).refs).toEqual(['a/title'])
    expect(entry(id).check).toMatchObject({ a: 'a/face-3' })
    expect(entry(id)).not.toHaveProperty('carried')
  })

  test('keeps the refs when the toolkit goes while it is asked', async () => {
    selection.set(project.id, ['a/face-1'], 'scene')
    built('a', 4)
    answer = async () => {
      there = false
      throw new Error('released')
    }
    expect(await run(4)).toEqual({ carried: {}, lost: [] })
    expect(selection.get(project.id).refs).toEqual(['a/face-1'])
  })
})

describe('after a good build', () => {
  let builds: Builds
  let save: () => void
  let answered: BuildAnswer
  let sources: number
  /** What was there when `carry` was called, and what the selection showed. */
  let seen: Array<{ from: boolean; shown: Ref[] }>
  let held: Array<() => void>

  beforeEach(async () => {
    vi.useFakeTimers()
    good.clear()
    outs.clear()
    seen = []
    held = []
    sources = 0
    answered = { ok: true, verdict: 'made it', scene: null }
    kind.sources = ['*.md']
    kind.build = async () => answered
    const listed = [{ item: info('a'), kind }]
    builds = new Builds({
      items: { all: () => listed.map((one) => one.item), builders: () => listed, withKinds: () => listed, whyGone: () => null, standingOf: () => 'builds', onChange: () => () => {} },
      toolkitName: () => 'Kit',
      sources: async () => ({ sources: { 'note.md': String(sources) }, shared: {}, skipped: [] }),
      keep: async () => ({ sources: { 'note.md': String(++sources) }, shared: {}, skipped: [] }),
      sceneProblem: async () => null,
      watch: (_root, onChange) => {
        save = () => onChange('a', '/lamp/a/note.md')
        return { set: () => {}, ready: async () => {}, close: async () => {} }
      },
      carry: async (open, itemId, to) => {
        await carry.carryTo(open, info(itemId), to)
      }
    })
    carry = new Carry({
      kinds: () => kind,
      info: (_project, id) => info(id),
      latestGood: (_project, id) => builds.newestGood(id),
      check: () => undefined,
      selection,
      marks,
      brief,
      out: (_project, item, n) => builds.out(item, n)
    })
    followGoodBuilds(builds, { selection, scene: { changed: () => {} } })
    await builds.start(project)
    await vi.advanceTimersByTimeAsync(0)
  })

  afterEach(async () => {
    await builds.stop()
    await builds.writing()
  })

  const build = async (ok = true): Promise<void> => {
    answered = ok ? { ok: true, verdict: 'made it', scene: null } : { ok: false, verdict: 'broke' }
    save()
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
  }
  const folders = (): number[] => builds.latest('a', 100).filter((record) => record.kept).map((record) => record.number).sort((a, b) => a - b)

  test('the refs are carried, and the folder of the build before, past the newest 5, is there until then', async () => {
    expect(builds.newestGood('a')).toBe(1)
    selection.set(project.id, ['a/face-1'], 'scene')
    for (let n = 2; n <= 6; n++) await build(false)
    kind.carry = async (refs, _item, { from }) => {
      seen.push({ from: builds.out('a', from.number) !== null, shown: selection.get(project.id).refs })
      await new Promise<void>((done) => held.push(done))
      return likeOf(refs)
    }
    await build()
    // While the kind is asked, nothing of the build before is drawn lit, and no folder has gone.
    expect(seen).toEqual([{ from: true, shown: [] }])
    expect(folders()).toEqual([1, 2, 3, 4, 5, 6, 7])
    held[0]()
    await vi.advanceTimersByTimeAsync(0)
    expect(selection.get(project.id).refs).toEqual(['a/face-2'])
    expect(folders()).toEqual([3, 4, 5, 6, 7])
  })

  test('a carry that takes too long loses the refs, and the folders go all the same', async () => {
    selection.set(project.id, ['a/face-1'], 'scene')
    for (let n = 2; n <= 6; n++) await build(false)
    kind.carry = () => new Promise(() => {})
    await build()
    // A build that fails meanwhile waits for it too: the folder it is carried from stays.
    await build(false)
    expect(folders()).toContain(1)
    await vi.advanceTimersByTimeAsync(CARRY_TIMEOUT_MS)
    expect(selection.get(project.id).refs).toEqual([])
    expect(folders()).toEqual([4, 5, 6, 7, 8])
  })

  // A toolkit's ref that lasts (a tag the model names) may be one the build's ref map does not name, as a tag of edges alone is:
  // the scene has no triangles for it, and that says nothing of whether it has a like. Here the build has no scene at all.
  test('a ref that lasts is kept whatever the build draws of it: the selection, a mark with its point and a check', async () => {
    kind.lasting = (rest) => rest === 'title' || rest.includes('/@')
    const tag = 'a/lid/@rim'
    selection.set(project.id, [tag], 'scene')
    await markOn(tag)
    const { id } = await linkEntry(tag)
    await build()
    await build()
    expect(selection.get(project.id).refs).toEqual([tag])
    expect(marks.list(project.id)[0].anchor).toEqual({ in: 'scene', ref: tag, point: [1, 2, 3] })
    expect(entry(id).check).toMatchObject({ a: tag })
    expect(entry(id)).not.toHaveProperty('of')
    expect(asked).toEqual([])
  })

  test('of a kind with no carry, the selection lets go what does not last', async () => {
    delete kind.carry
    selection.set(project.id, ['a/face-1', 'a/title'], 'scene')
    await build()
    expect(selection.get(project.id).refs).toEqual(['a/title'])
  })
})

describe('what refs the window holds have become', () => {
  const likes = (from: number, refs: Ref[]) => carry.likes(project, info('a'), from, refs)
  beforeEach(() => built('a', 4))

  test('each is its like in the newest good build, or null with none, by one call of the kind', async () => {
    expect(await likes(3, ['a/face-1', 'a/face-3', 'a/face-1'])).toEqual({ build: 4, refs: { 'a/face-1': 'a/face-2', 'a/face-3': null } })
    expect(asked.map(({ refs, from, to }) => ({ refs, from, to }))).toEqual([{ refs: ['a/face-1', 'a/face-3'], from: 3, to: 4 }])
  })

  test("the item's own ref and one that lasts are kept, and are not asked of", async () => {
    expect(await likes(3, ['a', 'a/title'])).toEqual({ build: 4, refs: { a: 'a', 'a/title': 'a/title' } })
    expect(asked).toEqual([])
  })

  test('what is no ref of the item is null', async () => {
    expect(await likes(3, ['b/face-1', 'no ref at all'])).toEqual({ build: 4, refs: { 'b/face-1': null, 'no ref at all': null } })
    expect(asked).toEqual([])
  })

  test('refs of the newest good build are what they were', async () => {
    expect(await likes(4, ['a/face-3'])).toEqual({ build: 4, refs: { 'a/face-3': 'a/face-3' } })
    expect(asked).toEqual([])
  })

  test('with no carry they are kept', async () => {
    delete kind.carry
    expect(await likes(3, ['a/face-3'])).toEqual({ build: 4, refs: { 'a/face-3': 'a/face-3' } })
  })

  test('with its toolkit away they are kept, as of the build they were', async () => {
    there = false
    expect(await likes(3, ['a/face-1'])).toEqual({ build: 3, refs: { 'a/face-1': 'a/face-1' } })
  })

  test('where the folder of their build has gone, they have no like', async () => {
    outs.delete('a 3')
    expect(await likes(3, ['a/face-1', 'a/title'])).toEqual({ build: 4, refs: { 'a/face-1': null, 'a/title': 'a/title' } })
    expect(asked).toEqual([])
  })

  test('a carry that throws leaves each with no like, and says so in the log', async () => {
    answer = async () => {
      throw new Error('it broke')
    }
    expect(await likes(3, ['a/face-1'])).toEqual({ build: 4, refs: { 'a/face-1': null } })
    expect(logged.join('\n')).toContain('it broke')
  })

  test('it writes nothing: the selection and the marks hold what they held', async () => {
    built('a', 3)
    good.set('a', 3)
    selection.set(project.id, ['a/face-1'], 'scene')
    built('a', 4)
    await likes(3, ['a/face-1'])
    expect(selection.refsHeld(project.id, 'a')).toEqual([{ ref: 'a/face-1', build: 3 }])
  })
})
