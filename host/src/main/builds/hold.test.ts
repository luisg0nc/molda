// What a session hears of builds: the lines of a prompt, the hold of a turn and the wait of `build_wait`. The builds are
// the real ones, with a fake kind and fake timers; the watcher and the reading of sources are stood in for.

import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BuildAnswer, ItemInfo, KindDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { HostDomain, MOST_HOLDS, STOP_TIMEOUT_MS } from '../hostDomain'
import { type HostToolDeps, registerHostTools } from '../mcp/hostTools'
import type { RegisteredTool, ToolRegistry } from '../mcp/registry'
import { BUILDS_LIMIT, HOLD_WAIT_MS, MOST_LINES, SessionBuilds, WATCH_GRACE_MS, waitForBuilds } from './hold'
import { Builds, type BuildsDeps, SETTLE_MS } from './index'

interface Call {
  item: string
  number: number
  end(answer?: Partial<BuildAnswer>): Promise<void>
}

let temp: string
let project: ProjectInfo
let calls: Call[]
let listed: Array<{ item: ItemInfo; kind: KindDef }>
let itemListeners: Set<() => void>
/** The sources of each item as they stand. */
let disk: Map<string, Record<string, string>>
let hear: ((item: string) => void) | null
/** Of an item not listed that is in the project still: its toolkit is off there. */
let away: Map<string, 'off'>
let builds: Builds
let heard: SessionBuilds
let kind: KindDef

const flush = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

const fakeKind = (): KindDef => ({
  kind: 'note',
  name: 'Note',
  sources: ['*.md'],
  build: (item, ctx) =>
    new Promise<BuildAnswer>((resolve) => {
      calls.push({
        item: item.id,
        number: ctx.number,
        end: async (answer = {}) => {
          resolve({ ok: true, verdict: 'made it', ...answer })
          await flush()
        }
      })
    })
})

const readDisk: NonNullable<BuildsDeps['sources']> = async (dir) => {
  const files = disk.get(dir.slice(project.dir.length + 1))
  return files ? { sources: { ...files }, shared: {}, skipped: [] } : null
}

async function list(...ids: string[]): Promise<void> {
  listed = ids.map((id) => ({ item: { id, toolkit: 'kit', kind: 'note', dir: join(project.dir, id) }, kind }))
  for (const id of ids) if (!disk.has(id)) disk.set(id, { 'note.md': `${id} 1` })
  for (const listener of itemListeners) listener()
  await flush()
}

/** The project opened with these items, each built at open, and what that said already taken by a prompt. */
async function opened(...ids: string[]): Promise<void> {
  await list(...ids)
  await builds.start(project)
  await flush()
  for (const call of calls.splice(0)) await call.end()
  heard.lines(project.id)
}

/** A source of the item is written; the watcher says so. */
function write(id: string, text = String(Math.random())): void {
  disk.set(id, { 'note.md': text })
  hear!(id)
}

/** A source is saved and the build it starts is under way. */
async function save(id: string): Promise<Call> {
  write(id)
  await flush(SETTLE_MS)
  return calls.at(-1)!
}

/** The next prompt begins a turn, a moment after what came before. */
async function turn(): Promise<void> {
  await flush(10)
  heard.turnBegins(project.id)
}

/** The hold, asked now: `said()` is what it has answered, or 'nothing yet'. */
function asked(): { said(): string | null } {
  let answer: string | null = 'nothing yet'
  void heard.hold(project.id).then((a) => (answer = a))
  return { said: () => answer }
}

async function held(): Promise<string | null> {
  const hold = asked()
  await flush(HOLD_WAIT_MS)
  return hold.said()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'))
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'molda-hold-')))
  project = { id: 'p0', dir: join(temp, 'lamp'), name: 'lamp' }
  mkdirSync(project.dir)
  calls = []
  listed = []
  itemListeners = new Set()
  disk = new Map()
  away = new Map()
  hear = null
  kind = fakeKind()
  builds = new Builds({
    items: {
      all: (p) => (p.id === project.id ? listed.map((one) => one.item) : []),
      builders: (p) => (p.id === project.id ? listed : []),
      withKinds: (p) => (p.id === project.id ? listed : []),
      whyGone: () => null,
      standingOf: (_p, id) => (listed.some((one) => one.item.id === id) ? 'builds' : (away.get(id) ?? 'gone')),
      onChange: (fn) => {
        itemListeners.add(fn)
        return () => void itemListeners.delete(fn)
      }
    },
    toolkitName: () => 'Kit',
    sources: readDisk,
    keep: (_project, item, globs) => readDisk(item.dir, globs),
    watch: (_root, onChange) => {
      hear = (item) => onChange(item, join(project.dir, item, 'note.md'))
      return { set: () => {}, ready: async () => {}, close: async () => {} }
    }
  })
  heard = new SessionBuilds(builds)
})

afterEach(async () => {
  const done = builds.stop()
  vi.useRealTimers()
  await done
  rmSync(temp, { recursive: true, force: true })
})

describe('the lines of a prompt', () => {
  test('with nothing built there are none', async () => {
    await opened()
    expect(heard.lines(project.id)).toBe('')
  })

  test('each build that ended since the last prompt is said once, in the order they ended', async () => {
    await opened('box', 'lid')
    await (await save('box')).end({ verdict: 'Made 2 things.' })
    await (await save('lid')).end({ ok: false, verdict: 'It broke' })
    expect(heard.lines(project.id)).toBe('Build box #2 ok: Made 2 things.\nBuild lid #2 failed: It broke')
    expect(heard.lines(project.id)).toBe('')
  })

  test('the builds of the opening are said with the first prompt; those of earlier runs are not', async () => {
    await list('box')
    await builds.start(project)
    await flush()
    await calls[0].end()
    expect(heard.lines(project.id)).toBe('Build box #1 ok: made it')
    await builds.stop()
    // The same sources: nothing is built again, and what the records hold is not news.
    await builds.start(project)
    await flush()
    expect(heard.lines(project.id)).toBe('')
  })

  test(`at most ${MOST_LINES}, the newest, then how many more there are`, async () => {
    await opened('box')
    for (let i = 0; i < MOST_LINES + 2; i++) await (await save('box')).end({ verdict: `v${i}` })
    const lines = heard.lines(project.id).split('\n')
    expect(lines).toEqual([2, 3, 4, 5, 6].map((i) => `Build box #${i + 2} ok: v${i}`).concat('and 2 more: call mcp__molda__builds'))
    expect(heard.lines(project.id)).toBe('')
  })

  test('a build that runs is said with each prompt while it runs', async () => {
    await opened('box')
    const call = await save('box')
    expect(heard.lines(project.id)).toBe('Building: box #2')
    expect(heard.lines(project.id)).toBe('Building: box #2')
    await call.end()
    expect(heard.lines(project.id)).toBe('Build box #2 ok: made it')
  })

  test(`at most ${MOST_LINES} that run are named`, async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((letter) => `item-${letter}`)
    await list(...ids)
    await builds.start(project)
    await flush()
    const lines = heard.lines(project.id).split('\n')
    expect(lines).toHaveLength(MOST_LINES + 1)
    expect(lines.at(-1)).toBe('and 2 more building: call mcp__molda__builds')
  })

  test('a long verdict is cut, and the longest lines there can be fit the limit whole', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `${'x'.repeat(37)}-${String(i).padStart(2, '0')}`)
    await opened(...ids)
    for (const id of ids.slice(0, 7)) await (await save(id)).end({ ok: false, verdict: 'v'.repeat(500) })
    for (const id of ids) write(id)
    await flush(SETTLE_MS)
    const text = heard.lines(project.id)
    expect(text.length).toBeLessThanOrEqual(BUILDS_LIMIT)
    expect(text.split('\n')).toHaveLength(2 * MOST_LINES + 2)
    expect(text).toMatch(/v…\n/)
  })

  test('a build made with errors says its counts in place of ok', async () => {
    await opened('box')
    const problems = [{ message: 'a' }, { message: 'b' }, { message: 'c' }, { message: 'd', severity: 'warning' as const }]
    await (await save('box')).end({ verdict: 'Made it, badly.', problems })
    expect(heard.lines(project.id).split('\n')[0]).toBe('Build box #2 made, 3 errors, 1 warning: Made it, badly.')
  })

  test('at most 5 problems of the latest build to end are listed under it, errors first', async () => {
    await opened('box', 'lid')
    await (await save('box')).end({ ok: false, verdict: 'no', problems: [{ message: 'of the box' }] })
    const problems = [
      ...Array.from({ length: 5 }, (_, i) => ({ message: `w${i}`, severity: 'warning' as const })),
      { message: 'broken', ref: 'lid/rim' }
    ]
    await (await save('lid')).end({ verdict: 'Made it.', problems })
    expect(heard.lines(project.id)).toBe(
      [
        'Build box #2 failed: no',
        'Build lid #2 made, 1 error, 5 warnings: Made it.',
        '  - problem 6: broken (lid/rim)',
        ...[1, 2, 3, 4].map((n) => `  - problem ${n}: warning: w${n - 1}`),
        '  - and 1 more'
      ].join('\n')
    )
  })

  test('the longest problems there can be fit the limit whole, with all the rest', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `${'x'.repeat(37)}-${String(i).padStart(2, '0')}`)
    await opened(...ids)
    const problems = Array.from({ length: 100 }, () => ({ message: 'm'.repeat(2000), ref: `${ids[6]}/${'r'.repeat(150)}` }))
    for (const id of ids.slice(0, 7)) await (await save(id)).end({ verdict: 'v'.repeat(500), problems })
    for (const id of ids) write(id)
    await flush(SETTLE_MS)
    const text = heard.lines(project.id)
    expect(text.length).toBeLessThanOrEqual(BUILDS_LIMIT)
    expect(text.split('\n')).toHaveLength(2 * MOST_LINES + 2 + 6)
  })

  test('of another project nothing is said', async () => {
    await opened('box')
    await (await save('box')).end()
    expect(heard.lines('p1')).toBe('')
  })

  test("a toolkit switched off: what of it ran is not said to run", async () => {
    await opened('box')
    await save('box')
    await list()
    expect(heard.lines(project.id)).toBe('')
  })
})

describe('an item that is blocked', () => {
  const readerKind = (reads: Record<string, string[]>): KindDef => ({ ...fakeKind(), reads: async (item) => ({ items: reads[item.id] ?? [] }) })

  /** The project opened with `box` and the readers, with every build ended well, and what that said taken by a prompt. */
  async function openedWith(reads: Record<string, string[]>, ...plain: string[]): Promise<void> {
    const reader = readerKind(reads)
    await list(...plain, ...Object.keys(reads))
    listed = listed.map((one) => (reads[one.item.id] ? { item: { ...one.item, kind: 'reading' }, kind: reader } : one))
    for (const listener of itemListeners) listener()
    await builds.start(project)
    for (let i = 0; i < 5; i++) {
      await flush(SETTLE_MS)
      for (const call of calls.splice(0)) await call.end()
    }
    heard.lines(project.id)
  }

  /** `box` is switched off, which leaves `lid`, that reads it, blocked. */
  async function switchOff(): Promise<void> {
    listed = listed.filter((one) => one.item.id !== 'box')
    away.set('box', 'off')
    for (const listener of itemListeners) listener()
    await flush()
  }

  const WORDS = "lid: Not built: box's toolkit is off in this project"

  test('is said in one prompt and no other, and holds no turn', async () => {
    await openedWith({ lid: ['box'] }, 'box')
    heard.turnBegins(project.id)
    await switchOff()
    const held = heard.hold(project.id)
    await flush(WATCH_GRACE_MS + 200)
    await expect(held).resolves.toBeNull()
    expect(heard.lines(project.id)).toBe(WORDS)
    expect(heard.lines(project.id)).toBe('')
    // A save of its own leaves it blocked, which has been said.
    write('lid')
    await flush(SETTLE_MS)
    expect(heard.lines(project.id)).toBe('')
  })

  test('is said again when it is blocked again after it was built', async () => {
    await openedWith({ lid: ['box'] }, 'box')
    const all = [...listed]
    await switchOff()
    heard.lines(project.id)
    away.delete('box')
    listed = all
    for (const listener of itemListeners) listener()
    for (let i = 0; i < 5; i++) {
      await flush(SETTLE_MS)
      for (const call of calls.splice(0)) await call.end()
    }
    heard.lines(project.id)
    await switchOff()
    expect(heard.lines(project.id)).toBe(WORDS)
  })

  test(`at most ${MOST_LINES} are named, and the longest lines there can be fit the limit with all the rest`, async () => {
    const long = (letter: string, i: number): string => `${letter.repeat(37)}-${String(i).padStart(2, '0')}`
    const sources = Array.from({ length: 12 }, (_, i) => long('x', i))
    const readers = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [long('r', i), [long('z', i)]]))
    await openedWith({}, ...sources)
    const problems = Array.from({ length: 100 }, () => ({ message: 'm'.repeat(2000), ref: `${sources[6]}/${'r'.repeat(150)}` }))
    for (const id of sources.slice(0, 7)) await (await save(id)).end({ verdict: 'v'.repeat(500), problems })
    for (const id of sources) write(id)
    await flush(SETTLE_MS)
    for (let i = 0; i < 7; i++) away.set(long('z', i), 'off')
    const reader = readerKind(readers)
    for (const id of Object.keys(readers)) disk.set(id, { 'note.md': 'x' })
    listed = [...listed, ...Object.keys(readers).map((id) => ({ item: { id, toolkit: 'kit', kind: 'reading', dir: join(project.dir, id) }, kind: reader }))]
    for (const listener of itemListeners) listener()
    await flush()
    const text = heard.lines(project.id)
    expect(text.split('\n').filter((line) => line.includes('Not built:'))).toHaveLength(MOST_LINES)
    expect(text.split('\n').at(-1)).toBe('and 2 more not built: call mcp__molda__builds')
    expect(text.length).toBeLessThanOrEqual(BUILDS_LIMIT)
  })
})

describe('the hold for a build that runs', () => {
  test('a turn that built nothing is let go at once', async () => {
    await opened('box')
    await turn()
    const hold = asked()
    await flush(WATCH_GRACE_MS)
    expect(hold.said()).toBeNull()
  })

  test('before any prompt, and with no item that builds, no time is taken', async () => {
    await opened()
    const early = asked()
    await flush()
    expect(early.said()).toBeNull()
    await turn()
    const hold = asked()
    await flush()
    expect(hold.said()).toBeNull()
  })

  test('one that ends within the wait ends it, and the turn ends', async () => {
    await opened('box')
    await turn()
    const call = await save('box')
    const hold = asked()
    await flush(HOLD_WAIT_MS - 1000)
    expect(hold.said()).toBe('nothing yet')
    await call.end()
    await flush(500)
    expect(hold.said()).toBeNull()
  })

  test('one that runs on holds the turn after 15 s, with words that name it', async () => {
    expect(HOLD_WAIT_MS).toBe(15_000)
    await opened('box')
    await turn()
    await save('box')
    const hold = asked()
    await flush(HOLD_WAIT_MS - 1)
    expect(hold.said()).toBe('nothing yet')
    await flush(200)
    expect(hold.said()).toBe('A build of box (#2) is running: call mcp__molda__build_wait.')
  })

  test('a save that has not settled yet is waited for', async () => {
    await opened('box')
    await turn()
    write('box')
    const hold = asked()
    await flush(SETTLE_MS + 100)
    expect(hold.said()).toBe('nothing yet')
    await calls[0].end()
    await flush(500)
    expect(hold.said()).toBeNull()
  })

  test('a save the watcher tells of just after the Stop is seen', async () => {
    await opened('box')
    await turn()
    const hold = asked()
    await flush(WATCH_GRACE_MS - 50)
    write('box')
    await flush(HOLD_WAIT_MS)
    expect(hold.said()).toMatch(/A build of box \(#2\) is running/)
  })

  test('each one that runs on is named', async () => {
    await opened('box', 'lid')
    await turn()
    await save('box')
    await save('lid')
    expect(await held()).toBe(
      'A build of box (#2) is running: call mcp__molda__build_wait.\nA build of lid (#2) is running: call mcp__molda__build_wait.'
    )
  })

  test('one started before the turn does not hold it', async () => {
    await opened('box')
    await save('box')
    await turn()
    const hold = asked()
    await flush(WATCH_GRACE_MS)
    expect(hold.said()).toBeNull()
  })

  test('a toolkit switched off while it is waited for: the wait is over', async () => {
    await opened('box')
    await turn()
    await save('box')
    const hold = asked()
    await flush(1000)
    await list()
    await flush(200)
    expect(hold.said()).toBeNull()
  })
})

describe('a long build', () => {
  /** What each long build is handed to say what it is doing, by item. */
  let says: Map<string, (line: string, fraction?: number) => void>

  beforeEach(() => void (says = new Map()))

  /** Of the items named, these are of a kind whose builds are long; the rest are as ever. Each is built at open. */
  async function openedLong(long: string[], ...short: string[]): Promise<void> {
    const longKind: KindDef = {
      ...fakeKind(),
      kind: 'solve',
      long: true,
      build: (item, ctx) => {
        says.set(item.id, ctx.progress)
        return fakeKind().build!(item, ctx)
      }
    }
    await list(...long, ...short)
    listed = listed.map((one) => (long.includes(one.item.id) ? { item: { ...one.item, kind: 'solve' }, kind: longKind } : one))
    for (const listener of itemListeners) listener()
    await builds.start(project)
    await flush(SETTLE_MS)
    for (const call of calls.splice(0)) await call.end()
    heard.lines(project.id)
  }

  const WAIT = 'It is a long build: call mcp__molda__build_wait again to keep waiting (120 s each), or go on; the next prompt says how it ended.'

  test('running past 15 s holds no turn: the turn may end', async () => {
    await openedLong(['s1'])
    await turn()
    await save('s1')
    const hold = asked()
    await flush(HOLD_WAIT_MS - 1000)
    // It is waited for as any build is, for as long.
    expect(hold.said()).toBe('nothing yet')
    await flush(1000)
    expect(hold.said()).toBeNull()
  })

  test('that ends within the 15 s is waited for, and one that failed then holds the turn', async () => {
    await openedLong(['s1'])
    await turn()
    const call = await save('s1')
    const hold = asked()
    await flush(5000)
    await call.end({ ok: false, verdict: 'No mesh.' })
    await flush(500)
    expect(hold.said()).toBe('s1 #2 failed: No mesh. Fix it, or say why it stays failed.')
  })

  test('beside one that is not long, the turn is held with the words of the one that is not', async () => {
    await openedLong(['s1'], 'box')
    await turn()
    await save('s1')
    await save('box')
    expect(await held()).toBe('A build of box (#2) is running: call mcp__molda__build_wait.')
  })

  test('the next prompt names it with how long it has run, its progress and that build_wait may be called again, and then how it ended', async () => {
    await openedLong(['s1'])
    await turn()
    const call = await save('s1')
    await held()
    await flush(110_000)
    says.get('s1')!('solving', 0.5)
    expect(heard.lines(project.id)).toBe(`Building: s1 #2, 2 min in: solving (50%). ${WAIT}`)
    await call.end({ verdict: 'Solved.' })
    expect(heard.lines(project.id)).toBe('Build s1 #2 ok: Solved.')
    expect(heard.lines(project.id)).toBe('')
  })

  test("that fails after its turn was let go holds the next turn's Stop, once", async () => {
    await openedLong(['s1'], 'box')
    await turn()
    const call = await save('s1')
    expect(await held()).toBeNull()
    await flush(60_000)
    await call.end({ ok: false, verdict: 'The run went past its time.' })
    await turn()
    expect(await held()).toBe('s1 #2 failed: The run went past its time. Fix it, or say why it stays failed.')
    expect(await held()).toBeNull()
    await turn()
    // Another build of the turn is what has it look at all.
    await (await save('box')).end()
    expect(await held()).toBeNull()
  })

  test('that fails while a later turn works holds that turn, though it did not start it', async () => {
    await openedLong(['s1'])
    await turn()
    const call = await save('s1')
    await held()
    await turn()
    await call.end({ ok: false, verdict: 'broke' })
    expect(await held()).toBe('s1 #2 failed: broke. Fix it, or say why it stays failed.')
  })

  test('that ends well after its turn was let go holds nothing, nor does a later failure of before a turn', async () => {
    await openedLong(['s1'])
    await turn()
    const call = await save('s1')
    await held()
    await call.end()
    // Built again between the turns, and that one fails: no turn started it.
    await (await save('s1')).end({ ok: false, verdict: 'broke' })
    await turn()
    expect(await held()).toBeNull()
  })

  test('that was let go and then changed holds the next turn for the build that took its place', async () => {
    await openedLong(['s1'])
    await turn()
    await save('s1')
    await held()
    write('s1')
    await calls.at(-1)!.end()
    await flush(SETTLE_MS)
    await calls.at(-1)!.end({ ok: false, verdict: 'still broke' })
    await turn()
    expect(await held()).toBe('s1 #2 failed: still broke. Fix it, or say why it stays failed.')
  })

  test('that the person cancels is said to the next prompt, once, and holds nothing', async () => {
    await openedLong(['s1'])
    await turn()
    await save('s1')
    await held()
    builds.cancel(project.id, 's1')
    expect(heard.lines(project.id)).toBe('Build s1 #2 was cancelled by the person: it left no record, and is not built again until something it is built from changes.')
    expect(heard.lines(project.id)).toBe('')
    await calls.at(-1)!.end()
    await turn()
    expect(await held()).toBeNull()
  })

  test('that the person cancels while a Stop waits for it lets the turn go at once', async () => {
    await openedLong(['s1'])
    await turn()
    await save('s1')
    const hold = asked()
    await flush(2000)
    builds.cancel(project.id, 's1')
    await flush(500)
    expect(hold.said()).toBeNull()
  })

  test('the longest lines there can be with long builds fit the limit, their progress cut', async () => {
    const named = (letter: string, i: number): string => `${letter.repeat(37)}-${String(i).padStart(2, '0')}`
    const long = Array.from({ length: 10 }, (_, i) => named('x', i))
    const short = Array.from({ length: 7 }, (_, i) => named('y', i))
    await openedLong(long, ...short)
    const problems = Array.from({ length: 100 }, () => ({ message: 'm'.repeat(2000), ref: `${short[6]}/${'r'.repeat(150)}` }))
    for (const id of short) await (await save(id)).end({ verdict: 'v'.repeat(500), problems })
    for (const id of long) write(id)
    await flush(SETTLE_MS)
    for (const id of long) says.get(id)!('p'.repeat(500), 0.5)
    for (const id of long.slice(7)) builds.cancel(project.id, id)
    await flush(11 * 60_000 - SETTLE_MS - 60_000)
    const text = heard.lines(project.id)
    expect(text.split('\n').filter((line) => line.startsWith('Building: '))).toHaveLength(MOST_LINES)
    expect(text.split('\n').filter((line) => line.includes('was cancelled by the person'))).toHaveLength(3)
    expect(text).toContain(`: ${'p'.repeat(79)}… (50%). It is a long build`)
    // The blocked items' lines are said beside these, and have to fit too.
    const MOST_BLOCKED = 700
    expect(text.length).toBeLessThanOrEqual(BUILDS_LIMIT - MOST_BLOCKED)
  })

  test('build_wait, called again and again, answers that it is still building until it has the record', async () => {
    await openedLong(['s1'])
    const tools = new Map<string, RegisteredTool>()
    registerHostTools({ add: (tool: RegisteredTool) => void tools.set(tool.name, tool) } as unknown as ToolRegistry, {
      builds,
      items: { list: async () => [{ id: 's1' }] }
    } as unknown as HostToolDeps)
    const wait = async (): Promise<string> => {
      let said: string | undefined
      void Promise.resolve(tools.get('build_wait')!.run({ item: 's1', seconds: 120 }, project, {} as never)).then((answer) => (said = (answer.content[0] as { text: string }).text))
      for (let i = 0; i < 121 && said === undefined; i++) {
        await flush(1000)
        // The build ends 300 s after it started.
        if (Date.now() >= ends && calls.length > 0) await calls.pop()!.end({ verdict: 'Solved.' })
      }
      return said!
    }
    await save('s1')
    const ends = Date.now() + 300_000
    says.get('s1')!('solving', 0.5)
    expect(await wait()).toBe('Building: s1 #2, 2 min in: solving (50%).\nStill building: call mcp__molda__build_wait again to keep waiting.')
    expect(await wait()).toBe('Building: s1 #2, 4 min in: solving (50%).\nStill building: call mcp__molda__build_wait again to keep waiting.')
    expect(await wait()).toBe('Build s1 #2 ok: Solved.')
  })
})

describe('the hold for a build that failed', () => {
  const fail = async (id: string, verdict = 'Python error'): Promise<void> => (await save(id)).end({ ok: false, verdict })

  test('holds the turn with the item, the number and the verdict, with one full stop', async () => {
    await opened('box')
    await turn()
    await fail('box')
    expect(await held()).toBe('box #2 failed: Python error. Fix it, or say why it stays failed.')
    await fail('box', 'It broke.')
    expect(await held()).toBe('box #3 failed: It broke. Fix it, or say why it stays failed.')
  })

  test('is given once for a failed build: the agent was told, and its answer ends the turn', async () => {
    await opened('box')
    await turn()
    await fail('box')
    expect(await held()).toContain('box #2 failed')
    expect(await held()).toBeNull()
    // The next failure is news.
    await fail('box')
    expect(await held()).toContain('box #3 failed')
    expect(await held()).toBeNull()
  })

  test('names only the failures the agent has not been told of', async () => {
    await opened('box', 'lid')
    await turn()
    await fail('box', 'one')
    expect(await held()).toContain('box #2 failed')
    await fail('lid', 'two')
    expect(await held()).toBe('lid #2 failed: two. Fix it, or say why it stays failed.')
  })

  test('is not given for one made with errors: only ok false holds', async () => {
    await opened('box')
    await turn()
    await (await save('box')).end({ ok: true, verdict: 'made it, badly', problems: [{ message: 'broken', severity: 'error' }] })
    expect(builds.latest('box')[0]).toMatchObject({ status: 'ok', counts: { error: 1, warning: 0, info: 0 } })
    expect(await held()).toBeNull()
  })

  test('is released by a fix that builds', async () => {
    await opened('box')
    await turn()
    await fail('box')
    await (await save('box')).end()
    expect(await held()).toBeNull()
  })

  test('is not given for a source that changed since, whether or not its build is known of yet', async () => {
    await opened('box')
    await turn()
    await fail('box')
    disk.set('box', { 'note.md': 'changed, with no word from the watcher' })
    expect(await held()).toBeNull()
  })

  test('is not given for a build of before the turn', async () => {
    await opened('box')
    await fail('box')
    await turn()
    expect(await held()).toBeNull()
  })

  test('is not given for an item that nothing builds any more', async () => {
    await opened('box')
    await turn()
    await fail('box')
    await list()
    expect(await held()).toBeNull()
  })

  test('each item that stays failed is named', async () => {
    await opened('box', 'lid')
    await turn()
    await fail('box', 'one')
    await fail('lid', 'two')
    expect(await held()).toBe(
      'box #2 failed: one. Fix it, or say why it stays failed.\nlid #2 failed: two. Fix it, or say why it stays failed.'
    )
  })

  test('one that fails while it is waited for holds the turn with the failure', async () => {
    await opened('box')
    await turn()
    const call = await save('box')
    const hold = asked()
    await flush(1000)
    await call.end({ ok: false, verdict: 'No' })
    await flush(500)
    expect(hold.said()).toBe('box #2 failed: No. Fix it, or say why it stays failed.')
  })
})

describe("the host's hold in a turn", () => {
  const stop = async (domain: HostDomain, prompts: string[]): Promise<unknown> => {
    let answer: unknown = 'nothing yet'
    void domain.stopAnswer(project, prompts).then((a) => (answer = a))
    await flush(STOP_TIMEOUT_MS)
    return answer
  }

  test(`holds at most ${MOST_HOLDS} times, whatever is folded into the turn`, async () => {
    const domain = new HostDomain({ builds: heard })
    await opened('box')
    await flush(10)
    await domain.promptContext(project, 'one')
    await (await save('box')).end({ ok: false, verdict: 'No' })
    expect(await stop(domain, ['i1'])).toEqual({ decision: 'block', reason: 'box #2 failed: No. Fix it, or say why it stays failed.' })
    await domain.promptContext(project, 'folded', true)
    await (await save('box')).end({ ok: false, verdict: 'Still no' })
    expect(await stop(domain, ['i1', 'i2'])).toMatchObject({ reason: expect.stringContaining('box #3 failed') })
    await (await save('box')).end({ ok: false, verdict: 'No' })
    expect(await stop(domain, ['i1', 'i2'])).toBeNull()
  })

  test('the next turn is not held by what this one left failed', async () => {
    const domain = new HostDomain({ builds: heard })
    await opened('box')
    await flush(10)
    await domain.promptContext(project, 'one')
    await (await save('box')).end({ ok: false, verdict: 'No' })
    await flush(10)
    await domain.promptContext(project, 'two')
    expect(await stop(domain, ['i2'])).toBeNull()
  })

  test("the prompt carries the lines, after the host's own and before the marks, with a limit of their own", async () => {
    const domain = new HostDomain({ builds: heard, own: () => 'o'.repeat(5000), marks: () => ({ text: 'Marks', ids: [] }) })
    domain.set('a', 'Alpha', { promptContext: () => 'a here' })
    await opened('box')
    await (await save('box')).end()
    const { text } = await domain.promptContext(project, 'p')
    expect(text).toContain('\nBuild box #2 ok: made it\nMarks\nAlpha:\na here')
  })

  test('a hold that fails costs the turn nothing but itself', async () => {
    const logged: string[] = []
    const domain = new HostDomain({
      log: (id, message) => logged.push(`${id}: ${message}`),
      builds: {
        turnBegins: () => {},
        lines: () => { throw new Error('no lines') },
        hold: () => Promise.reject(new Error('no hold')),
        turnBuilds: () => { throw new Error('no builds') }
      }
    })
    expect((await domain.promptContext(project, 'p')).text).toBe('')
    expect(await domain.stopAnswer(project, ['i1'])).toBeNull()
    expect(domain.turnBuilds(project, 0)).toBeUndefined()
    expect(logged).toEqual(['molda: builds failed: no lines', 'molda: stopHold failed: no hold', 'molda: builds failed: no builds'])
  })
})

describe('the builds of a turn', () => {
  /** The turn begins now, as its `init` says it, a moment after what came before. */
  async function begins(): Promise<number> {
    await turn()
    return Date.now()
  }

  async function build(id: string, answer: Partial<BuildAnswer> = {}): Promise<void> {
    await (await save(id)).end(answer)
  }

  test('are told for each item built during it: from what was on show, to the last that drew something, and how many ran', async () => {
    await opened('box', 'lid', 'pin')
    const since = await begins()
    await build('box')
    await build('box', { ok: false, verdict: 'No' })
    await build('lid', { ok: false, verdict: 'No' })
    expect(heard.turnBuilds(project.id, since)).toEqual([
      { item: 'box', count: 2, from: 1, to: 2 },
      { item: 'lid', count: 1, from: 1 }
    ])
  })

  test('say no build was on show for an item first built in the turn', async () => {
    await opened()
    const since = await begins()
    await list('box')
    await flush(10)
    await calls.at(-1)!.end()
    expect(heard.turnBuilds(project.id, since)).toEqual([{ item: 'box', count: 1, to: 1 }])
  })

  test('look past however many failed for what was on show when it began', async () => {
    await opened('box')
    await flush(10)
    for (let n = 0; n < 12; n++) await build('box', { ok: false, verdict: 'No' })
    const since = await begins()
    for (let n = 0; n < 12; n++) await build('box', { ok: false, verdict: 'No' })
    expect(heard.turnBuilds(project.id, since)).toEqual([{ item: 'box', count: 12, from: 1 }])
  })

  test('are none for a turn that built nothing, or whose build still runs', async () => {
    await opened('box')
    const since = await begins()
    expect(heard.turnBuilds(project.id, since)).toBeUndefined()
    await save('box')
    expect(heard.turnBuilds(project.id, since)).toBeUndefined()
  })

  test('are still told for an item deleted before the turn ends', async () => {
    await opened('box', 'lid')
    const since = await begins()
    await build('box')
    await list('lid')
    expect(heard.turnBuilds(project.id, since)).toEqual([{ item: 'box', count: 1, from: 1, to: 2 }])
  })

  test('are none for another project', async () => {
    await opened('box')
    const since = await begins()
    await build('box')
    expect(heard.turnBuilds('p1', since)).toBeUndefined()
  })

  test('are what the host answers a session with', async () => {
    const domain = new HostDomain({ builds: heard })
    await opened('box')
    const since = await begins()
    await build('box')
    expect(domain.turnBuilds(project, since)).toEqual([{ item: 'box', count: 1, from: 1, to: 2 }])
  })
})

describe('waiting for the builds that run', () => {
  const waiting = (item: string | undefined, ms: number) => {
    let answer: Awaited<ReturnType<typeof waitForBuilds>> | undefined
    void waitForBuilds(builds, project.id, { item, ms }).then((a) => (answer = a))
    return { answer: () => answer }
  }

  test('answers once they have ended, with what ended', async () => {
    await opened('box', 'lid')
    const box = await save('box')
    const lid = await save('lid')
    const wait = waiting(undefined, 60_000)
    await box.end({ verdict: 'one' })
    await flush(500)
    expect(wait.answer()).toBeUndefined()
    await lid.end({ ok: false, verdict: 'two' })
    await flush(500)
    expect(wait.answer()!.ended.map((r) => `${r.item} #${r.number} ${r.verdict}`)).toEqual(['box #2 one', 'lid #2 two'])
    expect(wait.answer()!.running).toEqual([])
  })

  test('for one item it waits for that one alone', async () => {
    await opened('box', 'lid')
    const box = await save('box')
    await save('lid')
    const wait = waiting('box', 60_000)
    await box.end()
    await flush(500)
    expect(wait.answer()!.ended.map((r) => r.item)).toEqual(['box'])
    expect(wait.answer()!.running).toEqual([])
  })

  test('when its time is up it says what still runs', async () => {
    await opened('box')
    await save('box')
    const wait = waiting(undefined, 2000)
    await flush(1900)
    expect(wait.answer()).toBeUndefined()
    await flush(200)
    expect(wait.answer()).toMatchObject({ ended: [], running: [{ item: 'box', number: 2 }] })
  })

  test('a save the watcher tells of just after it was asked is waited for', async () => {
    await opened('box')
    const wait = waiting(undefined, 60_000)
    await flush(WATCH_GRACE_MS - 50)
    const box = await save('box')
    expect(wait.answer()).toBeUndefined()
    await box.end()
    await flush(500)
    expect(wait.answer()!.ended.map((r) => r.number)).toEqual([2])
  })

  test('with nothing running it answers once the watcher has had its moment, and listens no more', async () => {
    await opened('box')
    const wait = waiting(undefined, 60_000)
    await flush(WATCH_GRACE_MS)
    expect(wait.answer()).toEqual({ ended: [], running: [] })
    await (await save('box')).end()
    expect(wait.answer()!.ended).toEqual([])
  })
})
