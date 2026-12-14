import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BuildRecord, CheckBuild, EntryCheck, EntryScope, Feature, KindDef, RequirementCheckDef, ToolkitManifest, Verdict } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import { type Entry, NOT_CHECKED } from '../../shared/brief'
import { linkStates } from '../../shared/links'
import type { ProjectInfo } from '../../shared/project'
import type { ToolkitState } from '../../shared/toolkits'
import { Items } from '../items'
import { Notices } from '../notices'
import { ProjectBook } from '../projectFile'
import { CHECK_SETTLE_MS, CHECK_TIMEOUT_MS, Checker, CHECKS_AT_ONCE, newestGood } from './checks'

let root: string
let project: ProjectInfo
let book: ProjectBook
let items: Items
let states: ToolkitState[]
let manifests: ToolkitManifest[]
let kinds: Map<string, Map<string, KindDef>>
let on: Set<string>
let entries: Entry[]
/** The verdicts the checker wrote, in order. */
let written: Array<{ id: string; verdict: Verdict }>
/** The newest good build of each item; none for one with no good build. */
let good: Map<string, CheckBuild>
/** What each kind's `features` was asked. */
let asked: Array<{ ref: string; build: CheckBuild }>
let defs: Map<string, RequirementCheckDef>
let checker: Checker

/** Each item's toolkit has its own name, so that words say which. */
const NAMES: Record<string, string> = { kit: 'Kit', other: 'Other' }

const manifest = (id: string): ToolkitManifest => ({
  id, name: NAMES[id], version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', items: [{ kind: 'note', name: 'Note' }], dependsOn: [], views: [], panels: []
})
const stateOf = (id: string, status: ToolkitState['status'] = 'loaded'): ToolkitState => ({
  id, name: NAMES[id], version: '1.0.0', description: 'A fixture', dir: '/kits/' + id, builtIn: true, status,
  ...(status === 'loaded' ? {} : { problem: 'boom' }), items: manifest(id).items, dependsOn: [], tools: [], agents: [], agentProblems: [],
  readiness: { state: 'ready', checks: [] }
})

/** The features of a ref in these tests: a point where its rest says, `at-1-2-3`; `none` has none. */
const featuresOf = (ref: string): Feature[] | null => {
  const rest = ref.slice(ref.indexOf('/') + 1)
  if (rest === 'none') return []
  const at = /^at-(-?[\d.]+)-(-?[\d.]+)-(-?[\d.]+)$/.exec(rest)
  return at ? [{ type: 'point', at: [Number(at[1]), Number(at[2]), Number(at[3])] }] : null
}
const usual: KindDef = {
  kind: 'note', name: 'Note',
  features: async (ref, _item, { build }) => (asked.push({ ref, build }), featuresOf(ref))
}
const kindOf = (toolkit: string, features: KindDef['features']): void => void kinds.get(toolkit)!.set('note', { ...usual, features })

const frame = (x = 0, y = 0, z = 0) => ({ position: [x, y, z], rotation: [0, 0, 0] })

let numbered = 0
function entry(over: Partial<Entry> & { scope: EntryScope; check?: EntryCheck }): Entry {
  const made: Entry = { id: `E${++numbered}`, kind: 'requirement', text: 'x', by: 'person', madeAt: '2026-01-01T00:00:00.000Z', ...over }
  entries.push(made)
  return made
}
/** A lines-up requirement on the link `a-b`. */
const link = (a = 'a/at-0-0-0', b = 'b/at-0-0-0', mm = 0.3): Entry => entry({ scope: { on: 'link', link: 'a-b' }, check: { test: 'lines-up', a, b, mm } })
const ofItem = (check: string, params: Record<string, unknown>, item = 'a', toolkit = 'kit'): Entry =>
  entry({ scope: { on: 'item', item }, check: { test: 'toolkit', toolkit, check, params } })

const register = (def: Partial<RequirementCheckDef>): void => {
  const made: RequirementCheckDef = {
    id: 'says', kind: 'note', name: 'Says', description: 'A fixture', input: { words: z.string() },
    run: async () => ({ state: 'passing', words: 'Passing' }), ...def
  }
  defs.set(`kit ${made.id}`, made)
}

const verdictOf = (one: Entry): Verdict => one.verdict ?? NOT_CHECKED
const words = (one: Entry): string => verdictOf(one).words

/** Every check, now, to its end. */
const runAll = () => checker.run(project)

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-checks-'))
  const dir = join(root, 'lamp')
  mkdirSync(dir)
  for (const id of ['a', 'b', 'c']) mkdirSync(join(dir, id))
  project = { id: 'p0', dir, name: 'lamp' }
  const stored = (id: string, toolkit: string) => ({ id, toolkit, kind: 'note', folder: id, frame: frame() })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({
    format: 1, name: 'lamp', toolkits: ['kit', 'other'],
    items: [stored('a', 'kit'), stored('b', 'other'), stored('c', 'kit')],
    links: [{ id: 'a-b', a: 'a', b: 'b', says: 'sits in' }, { id: 'a-gone', a: 'a', b: 'gone', says: 'holds' }]
  }))
  manifests = [manifest('kit'), manifest('other')]
  states = [stateOf('kit'), stateOf('other')]
  kinds = new Map([['kit', new Map([['note', usual]])], ['other', new Map([['note', usual]])]])
  on = new Set(['kit', 'other'])
  entries = []
  written = []
  asked = []
  numbered = 0
  defs = new Map()
  good = new Map(['a', 'b', 'c'].map((id, i) => [id, { number: i + 1, out: `/builds/${id}` }]))
  book = await ProjectBook.open(project, { notices: new Notices(() => {}), loadedToolkits: () => ['kit', 'other'] })
  items = new Items({
    book: () => book,
    toolkits: { states: () => states, loaded: () => manifests.map((m) => ({ manifest: m, dir: '/kits/' + m.id })) },
    kinds: (id) => kinds.get(id) ?? new Map()
  })
  checker = new Checker({
    brief: {
      list: () => structuredClone(entries.map((one) => (one.check ? { ...one, verdict: one.verdict ?? NOT_CHECKED } : one))),
      setVerdict: async (_project, id, verdict) => {
        written.push({ id, verdict })
        entries.find((one) => one.id === id)!.verdict = verdict
      }
    },
    links: async () => linkStates(book.get().links, new Set((await items.list(project)).filter((one) => one.state !== 'folder-missing').map((one) => one.id)), entries),
    items: (open) => items.list(open),
    info: (open, id) => items.all(open).find((one) => one.id === id) ?? null,
    features: (open, ref, build, signal) => items.features(open, ref, build, signal),
    toolkitCheck: (toolkit, check) => defs.get(`${toolkit} ${check}`),
    latestGood: (_project, item) => good.get(item) ?? null,
    switchedOn: () => on,
    toolkitName: (id) => NAMES[id] ?? id
  })
})
afterEach(() => {
  checker.close(project.id)
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

const move = (item: string, to: ReturnType<typeof frame> | null): Promise<void> =>
  book.change((file) => ({ ...file, items: file.items.map((one) => (one.id === item ? { ...one, frame: to as never } : one)) }))

test('the limits of the plan', () => {
  expect([CHECK_SETTLE_MS, CHECK_TIMEOUT_MS]).toEqual([300, 20_000])
})

describe("a link's check", () => {
  test("is worked from the features of both refs, in the items' frames, read from each item's newest good build", async () => {
    const one = link('a/at-1-0-0', 'b/at-0-0-0')
    await move('b', frame(1.12))
    expect(await runAll()).toEqual([{ id: one.id, verdict: one.verdict }])
    expect(one.verdict).toEqual({ state: 'passing', words: 'Passing, 0.12 mm', value: 0.12, checkedAt: expect.stringMatching(/^\d{4}-/), builds: { a: 1, b: 2 } })
    expect(asked).toEqual([{ ref: 'a/at-1-0-0', build: { number: 1, out: '/builds/a' } }, { ref: 'b/at-0-0-0', build: { number: 2, out: '/builds/b' } }])
  })

  test.each<[NonNullable<Extract<EntryCheck, { mm: number }>['test']>, string]>([
    ['fits-inside', 'Not checked: b/at-0-0-0 has no box or outline'],
    ['clearance', 'Failing, they touch']
  ])('runs the test it names: %s', async (name, answered) => {
    const one = link()
    one.check = { test: name, a: 'a/at-0-0-0', b: 'b/at-0-0-0', mm: 1 }
    await runAll()
    expect(words(one)).toBe(answered)
  })

  test('a ref with no feature to compare is not checked, in the words of the check, with the builds it was read from', async () => {
    const one = link('a/none')
    await runAll()
    expect(one.verdict).toMatchObject({ state: 'unchecked', words: 'Not checked: a/none has no outline, axis, point or box', builds: { a: 1, b: 2 } })
  })

  test('a ref many entries name is asked of its kind once in a run', async () => {
    link()
    link()
    link('a/at-0-0-0', 'b/at-9-0-0')
    await runAll()
    expect(asked.map((one) => one.ref).sort()).toEqual(['a/at-0-0-0', 'b/at-0-0-0', 'b/at-9-0-0'])
    expect(written).toHaveLength(3)
  })

  test(`at most ${CHECKS_AT_ONCE} checks run at once`, async () => {
    let now = 0
    let most = 0
    register({
      run: async () => {
        most = Math.max(most, ++now)
        await new Promise((done) => setTimeout(done, 5))
        now--
        return { state: 'passing', words: 'Passing' }
      }
    })
    for (let i = 0; i < 12; i++) ofItem('says', { words: String(i) })
    await runAll()
    expect(most).toBe(CHECKS_AT_ONCE)
    expect(written).toHaveLength(12)
  })

  test('an entry with no check is let be, and with none to run nothing is asked of the project', async () => {
    entry({ scope: { on: 'project' }, kind: 'decision' })
    expect(await runAll()).toEqual([])
    expect(written).toEqual([])
  })

  test('with an item that has no good build, it says so, and the kinds are not asked of that item', async () => {
    good.delete('b')
    const one = link()
    await runAll()
    expect(one.verdict).toEqual({ state: 'unchecked', words: 'Not checked: b has no good build yet', checkedAt: expect.any(String) })
    expect(asked).toEqual([])
  })

  test('Review Focus 1: a link to an item that is gone says it is not in this project', async () => {
    const one = entry({ scope: { on: 'link', link: 'a-gone' }, check: { test: 'lines-up', a: 'a/at-0-0-0', b: 'gone/at-0-0-0', mm: 1 } })
    await runAll()
    expect(words(one)).toBe('Not checked: gone is not in this project')
    expect(asked).toEqual([])
  })

  test('an item whose folder is gone is not in the project either, and neither is a link that was taken out of molda.json', async () => {
    rmSync(join(project.dir, 'b'), { recursive: true })
    const one = link()
    const other = entry({ scope: { on: 'link', link: 'old' }, check: { test: 'lines-up', a: 'a/at-0-0-0', b: 'c/at-0-0-0', mm: 1 } })
    await runAll()
    expect(words(one)).toBe('Not checked: b is not in this project')
    expect(words(other)).toBe('Not checked: the link old is not in this project')
  })

  test('an item that is not placed has no frame to compare by', async () => {
    await move('b', null)
    const one = link()
    await runAll()
    expect(words(one)).toBe('Not checked: b is not placed in the Assembly yet')
    expect(asked).toEqual([])
  })
})

describe('a link with an item whose kind draws nothing', () => {
  test('is not checked, in words that say it has no place, whatever molda.json holds for it', async () => {
    kinds.get('other')!.set('note', { kind: 'note', name: 'Note', drawsNothing: true })
    const one = link()
    await runAll()
    expect(words(one)).toBe('Not checked: b draws nothing, so it has no place in the Assembly')
    expect(asked).toEqual([])
  })
})

describe('Review Focus 3: with the toolkit of one side unable to answer, a check is unchecked, never failing, and keeps its last verdict', () => {
  /** A check that has passed, then run again after `then`. */
  async function after(then: () => void | Promise<void>): Promise<{ one: Entry; passed: Verdict }> {
    const one = link()
    await runAll()
    const passed = one.verdict!
    expect(passed.state).toBe('passing')
    await then()
    await runAll()
    return { one, passed }
  }
  const lastOf = (passed: Verdict): Verdict['last'] => passed

  test.each<[string, () => void | Promise<void>, string]>([
    ['missing', () => {
      states = [stateOf('kit')]
      manifests = [manifest('kit')]
      NAMES.other = 'other'
    }, 'Not checked: other is not loaded'],
    ['failed', () => {
      states = [stateOf('kit'), stateOf('other', 'failed')]
      manifests = [manifest('kit')]
    }, 'Not checked: Other did not load'],
    ['switched off in molda.json', () => book.change((file) => ({ ...file, toolkits: ['kit'] })), 'Not checked: Other is switched off in this project'],
    ['switched off', () => void on.delete('other'), 'Not checked: Other is switched off in this project'],
    ['throwing', () => kindOf('other', async () => { throw new Error('boom') }), 'Not checked: Other could not give the features of b/at-0-0-0: boom'],
    ['answering a point of words', () => kindOf('other', async () => [{ type: 'point', at: ['x', 0, 0] }] as never), "Not checked: b/at-0-0-0's features are not usable: features[0].at is not three numbers within 1e9 mm"],
    ['not knowing the ref', () => kindOf('other', async () => null), 'Not checked: Other does not know b/at-0-0-0'],
    ['with no features', () => kindOf('other', undefined), 'Not checked: Other says no features of b']
  ])('%s', async (_what, then, why) => {
    try {
      const { one, passed } = await after(then)
      expect(one.verdict).toEqual({ state: 'unchecked', words: why, checkedAt: expect.any(String), last: lastOf(passed) })
    } finally {
      NAMES.other = 'Other'
    }
  })

  test('slow: a `features` that never answers is given 10 s', async () => {
    const signals: AbortSignal[] = []
    let one!: Entry
    let passed!: Verdict
    one = link()
    await runAll()
    passed = one.verdict!
    kindOf('other', (_ref, _item, { signal }) => (signals.push(signal), new Promise(() => {})))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const done = runAll()
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(10_000)
    await done
    expect(signals[0].aborted).toBe(true)
    expect(one.verdict).toEqual({ state: 'unchecked', words: 'Not checked: Other did not answer in 10 s', checkedAt: expect.any(String), last: passed })
  })

  test('a second unchecked verdict keeps the same last one, and a verdict that is worked out again has none', async () => {
    const { one, passed } = await after(() => void good.delete('b'))
    on.delete('other')
    await runAll()
    expect(one.verdict).toMatchObject({ words: 'Not checked: Other is switched off in this project', last: passed })
    expect(one.verdict!.last).not.toHaveProperty('last')
    on.add('other')
    good.set('b', { number: 9, out: '/builds/b9' })
    await runAll()
    expect(one.verdict).toMatchObject({ state: 'passing', builds: { a: 1, b: 9 } })
    expect(one.verdict).not.toHaveProperty('last')
  })
})

describe('what is written', () => {
  test('a verdict that says what the one held says, of the same builds, is not written again', async () => {
    const one = link()
    await runAll()
    const first = one.verdict
    expect(await runAll()).toEqual([{ id: one.id, verdict: first }])
    expect(written).toHaveLength(1)
    good.set('a', { number: 7, out: '/builds/a7' })
    await runAll()
    expect(written).toHaveLength(2)
    await move('b', frame(5))
    await runAll()
    expect(written.at(-1)!.verdict.words).toBe('Failing, 5.00 mm off (0.30 allowed)')
  })

  test('nothing is written for an entry whose check changed, or that went, while it was worked out', async () => {
    const one = link()
    const gone = link()
    kindOf('other', async (ref) => {
      one.check = { test: 'lines-up', a: 'a/at-0-0-0', b: 'b/at-0-0-0', mm: 2 }
      entries = entries.filter((other) => other !== gone)
      return featuresOf(ref)
    })
    expect(await runAll()).toEqual([])
    expect(written).toEqual([])
  })

  test('a write that is refused costs that verdict alone', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const one = link()
    const other = link()
    const real = one.id
    entries = [one, other]
    checker = new Checker({
      brief: {
        list: () => structuredClone(entries),
        setVerdict: async (_project, id, verdict) => {
          if (id === real) throw new Error('brief-state.json would not be written')
          written.push({ id, verdict })
        }
      },
      links: async () => linkStates(book.get().links, new Set(['a', 'b', 'c']), []),
      items: (open) => items.list(open),
      info: () => null,
      features: (open, ref, build, signal) => items.features(open, ref, build, signal),
      toolkitCheck: () => undefined,
      latestGood: (_project, item) => good.get(item) ?? null,
      switchedOn: () => on,
      toolkitName: (id) => NAMES[id]
    })
    await runAll()
    expect(written.map((write) => write.id)).toEqual([other.id])
    expect(said).toHaveBeenCalled()
    said.mockRestore()
  })
})

describe("a toolkit's check", () => {
  test('runs with the item, its params as the input reads them, and the newest good build, which the verdict records', async () => {
    const seen: unknown[] = []
    register({
      input: { words: z.string(), times: z.number().default(1) },
      run: async (item, params, ctx) => (seen.push([item, params, ctx]), { state: 'passing', words: 'Passing, twice', value: 2 })
    })
    const one = ofItem('says', { words: 'milk' })
    await runAll()
    expect(seen).toEqual([[
      { id: 'a', toolkit: 'kit', kind: 'note', dir: join(project.dir, 'a') },
      { words: 'milk', times: 1 },
      { project, build: { number: 1, out: '/builds/a' }, signal: expect.any(AbortSignal) }
    ]])
    expect(one.verdict).toEqual({ state: 'passing', words: 'Passing, twice', value: 2, checkedAt: expect.any(String), builds: { a: 1 } })
  })

  test('needs no place in the Assembly', async () => {
    register({})
    await move('a', null)
    const one = ofItem('says', { words: 'milk' })
    await runAll()
    expect(words(one)).toBe('Passing')
  })

  test.each<[string, Record<string, unknown>, string]>([
    ['one of another type', { words: 3 }, 'Not checked: its params no longer fit: words: Invalid input: expected string, received number'],
    ['one it takes no more', { words: 'x', size: 2 }, 'Not checked: its params no longer fit: Unrecognized key: "size"']
  ])("with params that fit its input no more (%s), it says zod's first issue and does not run", async (_what, params, why) => {
    const run = vi.fn()
    register({ run })
    const one = ofItem('says', params)
    await runAll()
    expect(words(one)).toBe(why)
    expect(run).not.toHaveBeenCalled()
  })

  test('with no good build it does not run', async () => {
    const run = vi.fn()
    register({ run })
    good.delete('a')
    const one = ofItem('says', { words: 'x' })
    await runAll()
    expect(words(one)).toBe('Not checked: a has no good build yet')
    expect(run).not.toHaveBeenCalled()
  })

  test.each<[string, () => void, string]>([
    ['its item is not in the project', () => rmSync(join(project.dir, 'a'), { recursive: true }), 'Not checked: a is not in this project'],
    ['its toolkit is switched off', () => void on.delete('kit'), 'Not checked: Kit is switched off in this project'],
    ['its toolkit did not load', () => { states = [stateOf('kit', 'failed'), stateOf('other')]; manifests = [manifest('other')] }, 'Not checked: Kit did not load'],
    ['its toolkit has no such check', () => defs.clear(), 'Not checked: Kit has no check "says" for a'],
    ['the check is of another kind', () => register({ kind: 'drawing' }), 'Not checked: Kit has no check "says" for a'],
    ['it throws', () => register({ run: async () => { throw new Error('boom') } }), 'Not checked: Kit could not check it: boom'],
    ['it answers no result', () => register({ run: async () => ({ state: 'fine' }) as never }), 'Not checked: Kit gave no answer MOLDA could read']
  ])('when %s, it is unchecked in words', async (_what, then, why) => {
    register({})
    const one = ofItem('says', { words: 'x' })
    then()
    await runAll()
    expect(verdictOf(one)).toMatchObject({ state: 'unchecked', words: why })
  })

  test('its words are held to one line, and it hands on what a verdict has and no more', async () => {
    register({ run: async () => ({ state: 'failing', words: ' Failing,\n  too long ' + 'x'.repeat(600), extra: 1 }) as never })
    const one = ofItem('says', { words: 'x' })
    await runAll()
    expect(words(one)).toHaveLength(500)
    expect(words(one).startsWith('Failing, too long x')).toBe(true)
    expect(Object.keys(one.verdict!)).toEqual(['state', 'words', 'checkedAt', 'builds'])
  })

  test('is given 20 s, after which its signal aborts', async () => {
    const signals: AbortSignal[] = []
    register({ run: (_item, _params, { signal }) => (signals.push(signal), new Promise(() => {})) })
    const one = ofItem('says', { words: 'x' })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const done = runAll()
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS - 1000)
    expect(signals[0].aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(signals[0].aborted).toBe(true)
    expect(words(one)).toBe('Not checked: Kit did not answer in 20 s')
  })
})

describe('when checks run', () => {
  /** `soon` waits on a timer; what follows it reads the disk, so it is waited for by what it writes. */
  const clock = (): void => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  /** Lets what is under way, which reads the disk, run to its end, and gives what should not run a moment to. */
  const settle = async (): Promise<void> => {
    vi.useRealTimers()
    await checker.settled(project.id)
    await new Promise((done) => setTimeout(done, 30))
  }

  test('Review Focus 1: records of an item run the check once, 300 ms after, however many come in that time', async () => {
    const one = link()
    clock()
    for (let i = 0; i < 5; i++) {
      checker.soon(project, { item: 'a' })
      await vi.advanceTimersByTimeAsync(50)
    }
    await vi.advanceTimersByTimeAsync(CHECK_SETTLE_MS - 250 - 1)
    expect(asked).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(asked).toHaveLength(2)
    expect(written.map((write) => write.id)).toEqual([one.id])
  })

  test('soon about an item runs the checks that read it and those on its links; about an entry, that one; else all', async () => {
    register({})
    const between = link()
    const mine = ofItem('says', { words: 'x' }, 'c')
    const aside = entry({ scope: { on: 'link', link: 'a-gone' }, check: { test: 'lines-up', a: 'a/at-0-0-0', b: 'gone/at-0-0-0', mm: 1 } })
    const ran = async (about?: { item?: string; entry?: string }): Promise<string[]> => {
      written = []
      for (const one of entries) delete one.verdict
      clock()
      checker.soon(project, about)
      await vi.advanceTimersByTimeAsync(CHECK_SETTLE_MS)
      await settle()
      return written.map((write) => write.id).sort()
    }
    expect(await ran({ item: 'b' })).toEqual([between.id])
    expect(await ran({ item: 'a' })).toEqual([between.id, aside.id])
    expect(await ran({ item: 'c' })).toEqual([mine.id])
    expect(await ran({ entry: mine.id })).toEqual([mine.id])
    expect(await ran()).toEqual([between.id, mine.id, aside.id])
  })

  test('what is asked for while a run is under way runs after it, and one run goes at a time', async () => {
    let end!: () => void
    let started = 0
    let now = 0
    register({
      run: async () => {
        started++
        expect(++now).toBe(1)
        await new Promise<void>((done) => (end = done))
        now--
        return { state: 'passing', words: `Passing, run ${started}` }
      }
    })
    const one = ofItem('says', { words: 'x' })
    const first = runAll()
    await vi.waitFor(() => expect(started).toBe(1))
    good.set('a', { number: 2, out: '/builds/a2' })
    checker.soon(project, { item: 'a' })
    await new Promise((done) => setTimeout(done, CHECK_SETTLE_MS + 50))
    expect(started).toBe(1)
    end()
    await first
    await vi.waitFor(() => expect(started).toBe(2))
    end()
    await vi.waitFor(() => expect(one.verdict).toMatchObject({ words: 'Passing, run 2', builds: { a: 2 } }))
  })

  test('run answers for one entry alone', async () => {
    link()
    const two = link()
    expect(await checker.run(project, { entry: two.id })).toEqual([{ id: two.id, verdict: two.verdict }])
    expect(written).toHaveLength(1)
    expect(await checker.run(project, { entry: 'E99' })).toEqual([])
  })

  test('run answers at its time with what it has, and says which are still running; they are written when they end', async () => {
    let end!: () => void
    register({ run: async () => new Promise((done) => (end = () => done({ state: 'passing', words: 'Passing' }))) })
    const fast = link()
    const slow = ofItem('says', { words: 'x' })
    const answer = await checker.run(project, { ms: 100 })
    expect(answer).toEqual([
      { id: fast.id, verdict: fast.verdict },
      { id: slow.id, verdict: { state: 'unchecked', words: 'Not checked: still running', checkedAt: expect.any(String) } }
    ])
    expect(written.map((write) => write.id)).toEqual([fast.id])
    end()
    await vi.waitFor(() => expect(words(slow)).toBe('Passing'))
  })

  test('close aborts what runs, answers who waits, writes nothing and starts nothing more of what was asked', async () => {
    const signals: AbortSignal[] = []
    register({ run: (_item, _params, { signal }) => (signals.push(signal), new Promise(() => {})) })
    ofItem('says', { words: 'x' })
    const waiting = runAll()
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    checker.soon(project)
    checker.close(project.id)
    expect(signals[0].aborted).toBe(true)
    expect(await waiting).toEqual([])
    await new Promise((done) => setTimeout(done, CHECK_SETTLE_MS + 50))
    expect(signals).toHaveLength(1)
    expect(written).toEqual([])
  })

  test.each([
    ['one that had been checked', true],
    ['one that never was', false]
  ])('after close, of %s, nothing is started until it is opened again', async (_what, before) => {
    link()
    if (before) await runAll()
    checker.close(project.id)
    const already = { asked: asked.length, written: written.length }
    clock()
    // As a build's record does while the project's sessions and builds are still being ended.
    checker.soon(project, { item: 'a' })
    checker.soon(project)
    expect(vi.getTimerCount()).toBe(0)
    await settle()
    expect(await runAll()).toEqual([])
    expect(await checker.run(project, { ms: 100 })).toEqual([])
    expect({ asked: asked.length, written: written.length }).toEqual(already)

    checker.open(project.id)
    expect(await runAll()).toHaveLength(1)
  })

  test('a project that cannot be looked at fails the run, not the checker', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    link()
    const real = book
    items.list = async () => {
      throw new Error('The project lamp is not open.')
    }
    expect(await runAll()).toEqual([])
    expect(said).toHaveBeenCalled()
    said.mockRestore()
    book = real
  })
})

describe('newestGood', () => {
  const record = (number: number, status: BuildRecord['status']): BuildRecord => ({
    item: 'a', number, status, startedAt: '', endedAt: '', verdict: '', problems: [], sources: {}, kept: true, counts: { error: 0, warning: 0, info: 0 }
  })

  test("is the newest ok build, with its folder, whatever failed since", () => {
    const builds = { latest: () => [record(4, 'failed'), record(3, 'ok'), record(2, 'ok')], out: (_item: string, number: number) => `/out/${number}` }
    expect(newestGood(builds, 'a')).toEqual({ number: 3, out: '/out/3' })
  })

  test('is null with no ok build, and when the folder of the newest one is gone, an older one’s or not', () => {
    expect(newestGood({ latest: () => [record(1, 'failed')], out: () => '/out/1' }, 'a')).toBeNull()
    expect(newestGood({ latest: () => [record(3, 'ok'), record(2, 'ok')], out: (_item, number) => (number === 3 ? null : '/out/2') }, 'a')).toBeNull()
  })
})
