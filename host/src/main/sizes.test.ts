import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ItemInfo, KindDef, MeasuredSize, Ref, RequirementCheckDef, Surface } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import type { ProjectInfo } from '../shared/project'
import { MOST_SURFACES_KEPT, SURFACE_TIMEOUT_MS } from '../shared/surface'
import { BriefStore } from './brief/store'
import { Carry } from './carry'
import { SizesDesk, type SizesDeps } from './sizes'

let root: string
let project: ProjectInfo
let brief: BriefStore
let carry: Carry
/** The items of the project, and the toolkit and kind of each. */
let items: ItemInfo[]
/** The newest good build of each item. */
let good: Map<string, number>
/** The builds that are kept, `<item> <number>`. */
let kept: Set<string>
let kind: KindDef
let checks: Array<{ toolkit: string; def: RequirementCheckDef }>
let links: Array<{ id: string; a: string; b: string }>
let version: string
let surface: ReturnType<typeof vi.fn<NonNullable<KindDef['surface']>>>
let logged: string[]
let checked: string[]
let overtaken: string[]
/** Why `find` refuses, when it does. */
let refusal: string | null

const plane: Surface = { type: 'plane', at: [0, 0, 2], normal: [0, 0, 1] }
const itemOf = (id: string, kindName = 'note', toolkit = 'kit'): ItemInfo => ({ id, toolkit, kind: kindName, dir: join(project.dir, id) })

/** A check of `kind` that takes a distance between two faces of one item. */
const gap = (id: string, over: Partial<RequirementCheckDef> = {}): { toolkit: string; def: RequirementCheckDef } => ({
  toolkit: 'kit',
  def: {
    id,
    kind: 'note',
    name: `Check ${id}`,
    description: 'A fixture',
    input: { a: z.string(), b: z.string(), mm: z.number(), tolerance: z.number().min(0) },
    refs: ['a', 'b'],
    fromSize: (size, held) => (size.measure === 'distance' && size.b ? { a: size.a.ref, b: size.b.ref, mm: held.target, tolerance: held.tolerance ?? 0.1 } : null),
    run: async () => ({ state: 'passing', words: 'Passing' }),
    ...over
  } as RequirementCheckDef
})

const distance = (a: Ref, b: Ref, value = 30): MeasuredSize => ({ measure: 'distance', a: { ref: a }, b: { ref: b }, value, exact: false })

const desk = (over: Partial<SizesDeps> = {}): SizesDesk =>
  new SizesDesk({
    find: async (_project, id) => {
      const item = items.find((one) => one.id === id)
      return !item || refusal !== null ? { problem: refusal ?? `there is no item ${id}` } : { item, kind }
    },
    info: (_project, id) => items.find((one) => one.id === id) ?? null,
    good: (_project, id, number) => (kept.has(`${id} ${number}`) ? { number: number!, out: `/builds/${id}/${number}` } : { problem: 'not kept' }),
    toolkitVersion: () => version,
    likes: (open, item, from, refs) => carry.likes(open, item, from, refs),
    checks: () => checks,
    links: () => links,
    brief,
    checkSoon: (_project, entry) => void checked.push(entry),
    latestGood: (_project, id) => good.get(id) ?? null,
    overtaken: (_project, id) => void overtaken.push(id),
    log: (line) => logged.push(line),
    ...over
  })

const built = (item: string, number: number): void => {
  good.set(item, number)
  kept.add(`${item} ${number}`)
}

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-sizes-'))
  const dir = join(root, 'lamp')
  mkdirSync(dir)
  project = { id: 'p0', dir, name: 'lamp' }
  items = [itemOf('a'), itemOf('b'), itemOf('c', 'other')]
  good = new Map()
  kept = new Set()
  logged = []
  checked = []
  overtaken = []
  refusal = null
  version = '1.0.0'
  links = []
  checks = [gap('gap')]
  surface = vi.fn<NonNullable<KindDef['surface']>>(async () => plane)
  kind = { kind: 'note', name: 'Note', lasting: (rest) => rest === 'title', surface }
  brief = new BriefStore({
    project: (id) => (id === project.id ? project : undefined),
    scopes: () => ({ items: new Set(items.map((one) => one.id)), links: new Set(links.map((one) => one.id)) }),
    notices: { notify: () => {} },
    namedBy: (open, scope, check, drawn) => carry.namedBy(open, scope, check, drawn),
    ofOneBuild: (open, scope, check) => carry.ofOneBuild(open, scope, check)
  })
  carry = new Carry({
    kinds: () => kind,
    info: (_project, id) => items.find((one) => one.id === id) ?? null,
    latestGood: (_project, id) => good.get(id) ?? null,
    check: (_toolkit, id) => checks.find((one) => one.def.id === id)?.def,
    selection: { refsHeld: () => [], carried: () => {} },
    marks: { refsHeld: () => [], carry: async () => {} },
    brief,
    out: (_project, id, n) => (kept.has(`${id} ${n}`) ? `/builds/${id}/${n}` : null)
  })
  await brief.open(project)
  built('a', 3)
  built('b', 1)
})

afterEach(async () => {
  vi.useRealTimers()
  await brief.writing()
  rmSync(root, { recursive: true, force: true })
})

describe('the face a ref is, as its kind says', () => {
  const ask = (d: SizesDesk, ref: Ref = 'a/face-1', build = 3) => d.surface(project, ref, build)

  test('a good kept build is asked, with its own folder', async () => {
    expect(await ask(desk())).toEqual(plane)
    expect(surface).toHaveBeenCalledWith('a/face-1', items[0], expect.objectContaining({ project, build: { number: 3, out: '/builds/a/3' }, signal: expect.any(AbortSignal) }))
  })

  test('an answer is kept by item, build, ref and version: the same again asks nothing', async () => {
    const d = desk()
    const [first, second] = await Promise.all([ask(d), ask(d)])
    await ask(d)
    expect([first, second]).toEqual([plane, plane])
    expect(surface).toHaveBeenCalledTimes(1)
    built('a', 4)
    await ask(d, 'a/face-1', 4)
    await ask(d, 'a/face-2')
    await ask(d, 'b/face-1', 1)
    version = '1.0.1'
    await ask(d)
    expect(surface).toHaveBeenCalledTimes(5)
  })

  test('what is handed out is a copy', async () => {
    const d = desk()
    const first = (await ask(d)) as { at: number[] }
    first.at[0] = 99
    expect(await ask(d)).toEqual(plane)
  })

  test('a kind that says null has answered, and is not asked again', async () => {
    surface.mockResolvedValue(null)
    const d = desk()
    expect(await ask(d)).toBeNull()
    expect(await ask(d)).toBeNull()
    expect(surface).toHaveBeenCalledTimes(1)
    expect(logged).toEqual([])
  })

  test.each([
    ['a kind with no surface', () => void delete kind.surface],
    ['an item that is not ready', () => void (refusal = 'its toolkit is switched off')],
    ['a build that is not good or not kept', () => void kept.delete('a 3')]
  ])('%s answers null and nothing is asked', async (_name, arrange) => {
    arrange()
    expect(await ask(desk())).toBeNull()
    expect(surface).not.toHaveBeenCalled()
  })

  test('what is no ref, or no number of a build, answers null', async () => {
    const d = desk()
    expect(await ask(d, 'no ref at all')).toBeNull()
    expect(await ask(d, 'a/face-1', 1.5)).toBeNull()
    expect(surface).not.toHaveBeenCalled()
  })

  test('a throw is null, logged, and asked again next time', async () => {
    surface.mockRejectedValueOnce(new Error('it broke'))
    const d = desk()
    expect(await ask(d)).toBeNull()
    expect(logged.join('\n')).toContain('it broke')
    expect(await ask(d)).toEqual(plane)
  })

  test('an answer that breaks a rule is null, logged and not kept', async () => {
    surface.mockResolvedValueOnce({ ...plane, normal: [0, 0, 0] })
    const d = desk()
    expect(await ask(d)).toBeNull()
    expect(logged.join('\n')).toContain('a/face-1')
    expect(await ask(d)).toEqual(plane)
  })

  test('a slow answer is null at the limit, and its signal is aborted', async () => {
    vi.useFakeTimers()
    let signal!: AbortSignal
    surface.mockImplementation((_ref, _item, ctx) => ((signal = ctx.signal), new Promise<never>(() => {})))
    const asking = ask(desk())
    await vi.advanceTimersByTimeAsync(SURFACE_TIMEOUT_MS)
    expect(await asking).toBeNull()
    expect(signal.aborted).toBe(true)
    expect(logged.join('\n')).toContain('5 s')
  })

  test.each([
    ['the release of the toolkit', (d: SizesDesk) => d.release('kit')],
    ["the project's close", (d: SizesDesk) => d.closed(project.id)]
  ])('%s aborts what is under way, answers null and keeps nothing', async (_name, end) => {
    let signal!: AbortSignal
    surface.mockImplementationOnce((_ref, _item, ctx) => ((signal = ctx.signal), new Promise<never>(() => {})))
    const d = desk()
    const asking = ask(d)
    await vi.waitFor(() => expect(surface).toHaveBeenCalled())
    end(d)
    expect(await asking).toBeNull()
    expect(signal.aborted).toBe(true)
    expect(await ask(d)).toEqual(plane)
  })

  test('an end while the item is being found leaves nothing asked', async () => {
    let found!: () => void
    const d = desk({ find: () => new Promise((done) => (found = () => done({ item: items[0], kind }))) })
    const asking = ask(d)
    d.closed(project.id)
    found()
    expect(await asking).toBeNull()
    expect(surface).not.toHaveBeenCalled()
  })

  test('the oldest answer goes past the most that are kept', async () => {
    const d = desk()
    for (let n = 0; n <= MOST_SURFACES_KEPT; n++) await ask(d, `a/face-${n}`)
    surface.mockClear()
    await ask(d, `a/face-${MOST_SURFACES_KEPT}`)
    expect(surface).not.toHaveBeenCalled()
    await ask(d, 'a/face-0')
    expect(surface).toHaveBeenCalledTimes(1)
  })
})

describe('what measured refs have become', () => {
  test('the refs of an item are asked of what carries them', async () => {
    kind.carry = async (refs) => Object.fromEntries(refs.map((ref) => [ref, 'a/face-9']))
    built('a', 4)
    expect(await desk().carry(project, 'a', 3, ['a/face-1'])).toEqual({ build: 4, refs: { 'a/face-1': 'a/face-9' } })
  })

  test('of an item the project does not list, none has a like', async () => {
    expect(await desk().carry(project, 'z', 3, ['z/face-1'])).toEqual({ build: 3, refs: { 'z/face-1': null } })
  })
})

describe('which check would hold a size', () => {
  const by = (size: MeasuredSize, d = desk()) => d.checkedBy(project, size)

  test('the first check of the kind, in the order they were registered, that answers', async () => {
    checks = [gap('none', { fromSize: () => null }), gap('other-kind', { kind: 'other' }), gap('gap'), gap('later')]
    expect(await by(distance('a/face-1', 'a/face-2'))).toBe('Check gap')
  })

  test('it is asked before the press, with the size as its target and no tolerance', async () => {
    const fromSize = vi.fn(() => null)
    checks = [gap('gap', { fromSize })]
    await by(distance('a/face-1', 'a/face-2', 12.5))
    expect(fromSize).toHaveBeenCalledWith(distance('a/face-1', 'a/face-2', 12.5), { target: 12.5 })
  })

  test.each([
    ['ends on two items', distance('a/face-1', 'b/face-1')],
    ['an item of a kind with no check', distance('c/face-1', 'c/face-2')],
    ['an item the project does not list', distance('z/face-1', 'z/face-2')],
    ['what is no ref', distance('no ref', 'a/face-2')],
    ['a size the check does not take', { measure: 'diameter', a: { ref: 'a/face-1' }, value: 8, exact: false } as MeasuredSize]
  ])('%s is held by nothing', async (_name, size) => {
    expect(await by(size)).toBeNull()
  })

  test("a check of another toolkit than the item's is not asked", async () => {
    checks = [{ ...gap('gap'), toolkit: 'another' }]
    expect(await by(distance('a/face-1', 'a/face-2'))).toBeNull()
  })

  test.each([
    ['throws', () => {
      throw new Error('it broke')
    }],
    ['answers params that do not fit', () => ({ a: 'a/face-1', b: 'a/face-2', mm: 'thirty', tolerance: 0.1 })],
    ['answers a param its input does not name', (size: MeasuredSize) => ({ a: size.a.ref, b: 'a/face-2', mm: 30, tolerance: 0.1, more: 1 })],
    ['answers a promise', async () => null],
    ['answers what is no object', () => 3]
  ])('a fromSize that %s is no check, and the next one is asked', async (_name, fromSize) => {
    checks = [gap('bad', { fromSize: fromSize as RequirementCheckDef['fromSize'] })]
    expect(await by(distance('a/face-1', 'a/face-2'))).toBeNull()
    checks.push(gap('gap'))
    expect(await by(distance('a/face-1', 'a/face-2'))).toBe('Check gap')
  })
})

describe('keeping a size as a requirement', () => {
  const keep = (size: MeasuredSize, held: { target: number; tolerance?: number } = { target: 30 }, of: Record<string, number> = { 'a/face-1': 3, 'a/face-2': 3 }, words = '30 mm between the faces', d = desk()) =>
    d.keep(project, size, of, held, words)
  const entries = () => brief.list(project.id)

  test("with a check that takes it, the person's requirement on the item, checked, with its builds noted", async () => {
    expect(await keep(distance('a/face-1', 'a/face-2'), { target: 30, tolerance: 0.2 })).toEqual({ id: 'E1' })
    expect(entries()).toMatchObject([
      {
        id: 'E1',
        kind: 'requirement',
        by: 'person',
        scope: { on: 'item', item: 'a' },
        text: '30 mm between the faces',
        check: { test: 'toolkit', toolkit: 'kit', check: 'gap', params: { a: 'a/face-1', b: 'a/face-2', mm: 30, tolerance: 0.2 } },
        of: { 'a/face-1': 3, 'a/face-2': 3 }
      }
    ])
    expect(checked).toEqual(['E1'])
    expect(overtaken).toEqual([])
  })

  test('refs of an older build than the newest are noted as of it, and are carried from there', async () => {
    built('a', 4)
    await keep(distance('a/face-1', 'a/face-2'))
    expect(entries()[0].of).toEqual({ 'a/face-1': 3, 'a/face-2': 3 })
    expect(overtaken).toEqual(['a'])
  })

  test('a build the window could not have measured is not taken', async () => {
    await keep(distance('a/face-1', 'a/face-2'), { target: 30 }, { 'a/face-1': 9, 'a/face-2': -1 })
    expect(entries()[0].of).toEqual({ 'a/face-1': 3, 'a/face-2': 3 })
  })

  test('with no check for it, a requirement with none, on the item', async () => {
    checks = []
    await keep(distance('a/face-1', 'a/face-2'))
    expect(entries()).toMatchObject([{ kind: 'requirement', scope: { on: 'item', item: 'a' } }])
    expect(entries()[0]).not.toHaveProperty('check')
    expect(entries()[0]).not.toHaveProperty('of')
    expect(checked).toEqual([])
  })

  test('across two items, on the link between them where there is exactly one, else on the project', async () => {
    links = [{ id: 'b-a', a: 'b', b: 'a' }]
    await keep(distance('a/face-1', 'b/face-1'))
    links = [{ id: 'b-a', a: 'b', b: 'a' }, { id: 'a-b', a: 'a', b: 'b' }]
    await keep(distance('a/face-1', 'b/face-1'))
    links = [{ id: 'a-c', a: 'a', b: 'c' }]
    await keep(distance('a/face-1', 'b/face-1'))
    expect(entries().map((one) => one.scope)).toEqual([{ on: 'link', link: 'b-a' }, { on: 'project' }, { on: 'project' }])
  })

  test.each([
    ['no words', () => keep(distance('a/face-1', 'a/face-2'), { target: 30 }, {}, '  '), 'An entry has a text.'],
    ['words too long', () => keep(distance('a/face-1', 'a/face-2'), { target: 30 }, {}, 'x'.repeat(2001)), 'at most 2000 characters'],
    ['an item that has gone', () => keep(distance('a/face-1', 'z/face-2')), 'There is no item "z" in this project.'],
    ['what is no ref', () => keep(distance('a/face-1', 'no ref')), '"no ref" is not a ref'],
    ['a target that is no number', () => keep(distance('a/face-1', 'a/face-2'), { target: Number.NaN }), 'is a number'],
    ['a tolerance below zero', () => keep(distance('a/face-1', 'a/face-2'), { target: 30, tolerance: -1 }), 'of 0 or more']
  ])('%s is refused in words, and nothing is written', async (_name, attempt, why) => {
    expect(await attempt()).toEqual({ problem: expect.stringContaining(why) })
    expect(entries()).toEqual([])
  })

  test('a brief that will not take it says why', async () => {
    const d = desk({ brief: { add: async () => Promise.reject(new Error('brief.json was changed outside MOLDA')) } })
    expect(await keep(distance('a/face-1', 'a/face-2'), { target: 30 }, {}, 'x', d)).toEqual({ problem: 'brief.json was changed outside MOLDA' })
    expect(checked).toEqual([])
  })
})
