// The builds of a project, with a fake kind and fake timers. The watcher and the hashing of sources are stood in for,
// so that each step is the test's to take; the records are real files in a temporary folder.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { BuildAnswer, BuildRecord, Frame, ItemInfo, KindDef, SceneContent } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { BuildState } from '../../shared/builds'
import type { ProjectInfo } from '../../shared/project'
import { type BuildMark, buildMark } from '../toolkits/asker'
import { BUILD_TIMEOUT_MS, Builds, type BuildsDeps, FORGET_TIMEOUT_MS, SETTLE_MS, TURN_HOLD_MS } from './index'
import { isHeld } from './outs'
import type { SourceFolder } from './watch'

/** While it is set, a write of a file waits for it. */
const disk_ = vi.hoisted(() => ({ held: null as Promise<void> | null }))
vi.mock('../own', async (original) => {
  const own = await original<typeof import('../own')>()
  const writeOwn: typeof own.writeOwn = async (...args) => {
    await disk_.held
    return own.writeOwn(...args)
  }
  return { ...own, writeOwn }
})

/** One call of the kind's `build`, which ends when the test says. */
interface Call {
  item: ItemInfo
  project: ProjectInfo
  number: number
  signal: AbortSignal
  out: string
  /** What the folder held when `build` was called; null when there was no folder. */
  found: string[] | null
  /** What `build` was handed of the items its item reads. */
  reads: Record<string, { number: number; out: string }>
  end(answer?: unknown): Promise<void>
  fail(error: unknown): Promise<void>
}

let temp: string
let project: ProjectInfo
let calls: Call[]
let listed: Array<{ item: ItemInfo; kind: KindDef }>
let itemListeners: Set<() => void>
/** Why an item that is listed no more has gone; one with no word here is gone for neither reason. */
let gone: Map<string, 'removed' | 'off'>
/** The sources of each item as they stand; null for a folder that is not there. */
let disk: Map<string, Record<string, string> | null>
/** The shared files of the project as they stand, by path from its folder; read by a kind that says it shares some. */
let sharedDisk: Record<string, string>
/** What is wrong with the files of a scene, by its `.glb`. */
let badScenes: Map<string, string>
/** Of an item that is listed no more but is in the project still: its toolkit is off, or not loaded. */
let away: Map<string, 'off' | 'not-loaded'>
let watched: SourceFolder[]
let hear: ((item: string, path?: string) => void) | null
let closed: number
let states: BuildState[]
let logged: string[]
let made: Builds[]
let builds: Builds
let kind: KindDef

const flush = (ms = 0): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

const fakeKind = (): KindDef => ({
  kind: 'note',
  name: 'Note',
  sources: ['*.md'],
  build: (item, ctx) =>
    new Promise<BuildAnswer>((resolve, reject) => {
      calls.push({
        item,
        project: ctx.project as ProjectInfo,
        number: ctx.number,
        signal: ctx.signal,
        out: ctx.out,
        found: existsSync(ctx.out) ? readdirSync(ctx.out) : null,
        reads: ctx.reads,
        end: async (answer = good()) => {
          resolve(inside(ctx.out, answer) as BuildAnswer)
          await flush()
        },
        fail: async (error) => {
          reject(error)
          await flush()
        }
      })
    })
})

/** The names a scene's files have in a build's folder: `inside` puts them there, as a kind would. */
const scene = (name = 'a'): SceneContent => ({ glb: `${name}.glb`, refs: `${name}.json`, version: name })
/** The answer with the names of its scene's files made paths in the build's folder; paths that are whole stay. */
function inside(out: string, answer: unknown): unknown {
  const made = (answer as BuildAnswer | null)?.scene
  if (!made || typeof made.glb !== 'string' || typeof made.refs !== 'string') return answer
  const whole = (path: string): string => (isAbsolute(path) || path === '' ? path : join(out, path))
  return { ...(answer as BuildAnswer), scene: { ...made, glb: whole(made.glb), refs: whole(made.refs) } }
}
const folderOf = (number: number, id = 'todo'): string => join(project.dir, '.molda', 'kit', 'builds', id, String(number))
/** The scene `scene(name)` as the record of this build holds it. */
const sceneAt = (number: number, name = 'a', id = 'todo'): SceneContent => (inside(folderOf(number, id), { scene: scene(name) }) as BuildAnswer).scene!
/** The numbers of the item's builds that have a folder, once what is deleted is gone. */
const folders = async (id = 'todo'): Promise<number[]> => {
  await builds.writing()
  const names = readdirSync(join(project.dir, '.molda', 'kit', 'builds', id))
  // What was left by a run that was killed is emptied in its own time.
  return names.filter((name) => !name.startsWith('.gone-')).map(Number).sort((a, b) => a - b)
}
const good = (more: Partial<BuildAnswer> = {}): BuildAnswer => ({ ok: true, verdict: 'made it', scene: scene(), ...more })

const infoOf = (id: string): ItemInfo => ({ id, toolkit: 'kit', kind: 'note', dir: join(project.dir, id) })
/** Lists these items as ones that build, and says the list may be another. */
async function list(...ids: string[]): Promise<void> {
  listed = ids.map((id) => ({ item: infoOf(id), kind }))
  for (const id of ids) if (!disk.has(id)) disk.set(id, { 'note.md': `${id} 1` })
  for (const listener of itemListeners) listener()
  await flush()
}

const readDisk: NonNullable<BuildsDeps['sources']> = async (dir, _globs, _keep, shared) => {
  const files = disk.get(dir.slice(project.dir.length + 1))
  return files === null || files === undefined ? null : { sources: { ...files }, shared: shared ? { ...sharedDisk } : {}, skipped: [] }
}

const makeBuilds = (more: Partial<BuildsDeps> = {}): Builds => {
  const one = new Builds({
    items: {
      all: (p) => (p.id === project.id ? listed.map((one) => one.item) : []),
      builders: (p) => (p.id === project.id ? listed.filter((one) => one.kind.build) : []),
      withKinds: (p) => (p.id === project.id ? [...listed] : []),
      whyGone: (_p, item) => gone.get(item.id) ?? null,
      standingOf: (_p, id) => {
        const found = listed.find((one) => one.item.id === id)
        if (found) return found.kind.build ? 'builds' : 'no-build'
        const why = away.get(id)
        return why ?? 'gone'
      },
      onChange: (fn) => {
        itemListeners.add(fn)
        return () => void itemListeners.delete(fn)
      }
    },
    toolkitName: () => 'Kit',
    log: (line) => logged.push(line),
    sources: readDisk,
    keep: (_project, item, globs, shared) => readDisk(item.dir, globs, undefined, shared),
    sceneProblem: async (_project, _item, content) => badScenes.get(basename(content.glb)) ?? null,
    watch: (_root, onChange) => {
      hear = (item, path = join(project.dir, item, 'note.md')) => onChange(item, path)
      return { set: (folders) => void (watched = folders), ready: async () => {}, close: async () => void closed++ }
    },
    ...more
  })
  one.onChange((state) => states.push(state))
  made.push(one)
  return one
}

/** The project opened with these items, and each of its open builds ended well. */
async function opened(...ids: string[]): Promise<void> {
  await list(...ids)
  await builds.start(project)
  await flush()
  for (const call of calls.splice(0)) await call.end()
  states.length = 0
}

/** A source of the item is saved. */
async function save(id: string, text = String(Math.random())): Promise<void> {
  disk.set(id, { 'note.md': text })
  hear!(id)
  await flush()
}

const records = (id = 'todo'): BuildRecord[] => builds.latest(id, 1000).reverse()
const numbers = (id = 'todo'): number[] => records(id).map((r) => r.number)
const onDisk = async (id = 'todo'): Promise<number[]> => {
  await builds.writing()
  return readFileSync(join(project.dir, '.molda', 'builds', `${id}.jsonl`), 'utf8').trim().split('\n').map((line) => (JSON.parse(line) as BuildRecord).number)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'))
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'molda-builds-')))
  project = { id: 'p0', dir: join(temp, 'lamp'), name: 'lamp' }
  mkdirSync(project.dir)
  calls = []
  listed = []
  itemListeners = new Set()
  gone = new Map()
  disk = new Map()
  sharedDisk = {}
  badScenes = new Map()
  away = new Map()
  watched = []
  hear = null
  closed = 0
  states = []
  logged = []
  made = []
  kind = fakeKind()
  builds = makeBuilds()
})
afterEach(async () => {
  for (const one of made) await one.stop()
  vi.useRealTimers()
  rmSync(temp, { recursive: true, force: true })
})

describe("the toolkit's version", () => {
  test("is written on each record's line: the one that was loaded when the build began", async () => {
    let version = '1.0.0'
    builds = makeBuilds({ toolkitVersion: (id) => (id === 'kit' ? version : undefined) })
    await list('todo')
    await builds.start(project)
    await flush()
    // Another is loaded while it runs: what it made is the old one's.
    version = '1.1.0'
    await calls.splice(0)[0]!.end()
    await save('todo')
    await flush(SETTLE_MS)
    await calls.splice(0)[0]!.end({ ok: false, verdict: 'no' })
    await builds.writing()
    const lines = readFileSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'), 'utf8').trim().split('\n')
    expect(lines.map((line) => (JSON.parse(line) as { version?: string }).version)).toEqual(['1.0.0', '1.1.0'])
    expect([builds.versionOf('todo', 1), builds.versionOf('todo', 2)]).toEqual(['1.0.0', '1.1.0'])
    for (const one of records()) expect(one).not.toHaveProperty('version')
  })
})

describe('where its engines ran', () => {
  test("is written on each record's line as the build began, and read back by number", async () => {
    let where = 'native'
    builds = makeBuilds({ toolkitWhere: (id) => (id === 'kit' ? where : undefined) })
    await list('todo')
    await builds.start(project)
    await flush()
    // The person moves it while the build runs: that build ran where it began.
    where = 'container:0123456789ab'
    await calls.splice(0)[0]!.end()
    await save('todo')
    await flush(SETTLE_MS)
    await calls.splice(0)[0]!.end()
    await builds.writing()
    const lines = readFileSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'), 'utf8').trim().split('\n')
    expect(lines.map((line) => (JSON.parse(line) as { where?: string }).where)).toEqual(['native', 'container:0123456789ab'])
    expect([builds.whereOf('todo', 1), builds.whereOf('todo', 2), builds.whereOf('../x', 1)]).toEqual(['native', 'container:0123456789ab', undefined])
    for (const one of records()) expect(one).not.toHaveProperty('where')
  })
})

describe('a newest good build of another version of the toolkit', () => {
  let version: string | undefined

  beforeEach(() => {
    version = '1.0.0'
    builds = makeBuilds({ toolkitVersion: () => version })
  })

  /** The items are listed anew, as when a toolkit is added in place of another: the kind is the same one here. */
  const listedAnew = async (): Promise<void> => {
    for (const listener of itemListeners) listener()
    await flush()
  }
  const told = (): Array<string | undefined> => [builds.state('todo').builtWith, builds.states(project.id)[0]!.builtWith]
  const rebuilt = async (answer: unknown = good()): Promise<void> => {
    builds.request('todo', 'request')
    await flush(SETTLE_MS)
    await calls.splice(0).at(-1)!.end(answer)
  }

  test('is said in the state, told as soon as the other is loaded, with no build started', async () => {
    await opened('todo')
    expect(told()).toEqual([undefined, undefined])
    version = '1.1.0'
    await listedAnew()
    expect(states.at(-1)).toMatchObject({ item: 'todo', status: 'ok', number: 1, builtWith: '1.0.0' })
    expect(told()).toEqual(['1.0.0', '1.0.0'])
    await flush(SETTLE_MS * 2)
    expect(calls).toEqual([])

    // One that fails leaves the good one as it was; a good one is of the version loaded.
    await rebuilt({ ok: false, verdict: 'no' })
    expect(told()).toEqual(['1.0.0', '1.0.0'])
    await rebuilt()
    expect(told()).toEqual([undefined, undefined])
    expect(states.at(-1)).not.toHaveProperty('builtWith')
  })

  test('says nothing of a record with no version, or with no toolkit loaded', async () => {
    version = undefined
    await opened('todo')
    version = '1.1.0'
    await listedAnew()
    expect(told()).toEqual([undefined, undefined])
    await rebuilt()
    version = undefined
    await listedAnew()
    expect(told()).toEqual([undefined, undefined])
  })
})

describe('why a record says its build was made', () => {
  /** The prompt the project's turn answers now, and by path the prompt whose Write or Edit named it. */
  let turn: string | undefined
  let named: Map<string, string | undefined>

  beforeEach(async () => {
    turn = undefined
    named = new Map()
    builds = makeBuilds({
      turnNow: (id) => (id === project.id ? turn : undefined),
      namedBy: (id, path) => (id === project.id && named.has(path) ? { ...(named.get(path) ? { turn: { prompt: named.get(path)!, conversation: 'c1' } } : {}) } : undefined)
    })
  })

  const source = (id = 'todo'): string => join(project.dir, id, 'note.md')
  /** The build that is due is run to its end, and its record's cause answered. */
  const ended = async (answer: unknown = good()): Promise<BuildRecord['cause']> => {
    await flush(SETTLE_MS)
    await calls.splice(0).at(-1)!.end(answer)
    return records().at(-1)!.cause
  }

  test('`open` for the build made as the project is opened', async () => {
    await list('todo')
    await builds.start(project)
    expect(await ended()).toEqual({ by: 'open' })
  })

  test('`outside` for a change no write of the agent named', async () => {
    await opened('todo')
    await save('todo')
    expect(await ended()).toEqual({ by: 'outside' })
  })

  test('`outside` with the turn for one seen while the agent worked, though the turn is over when it is built', async () => {
    await opened('todo')
    turn = 'u12'
    await save('todo')
    turn = undefined
    expect(await ended()).toEqual({ by: 'outside', turn: { prompt: 'u12' } })
  })

  test('`agent` for a source a write of the running turn named, with the prompt id alone', async () => {
    await opened('todo')
    turn = 'u12'
    named.set(source(), 'u12')
    await save('todo')
    expect(await ended()).toEqual({ by: 'agent', turn: { prompt: 'u12' } })
  })

  test('`agent` with the turn of the write for one heard after that turn ended', async () => {
    await opened('todo')
    named.set(source(), 'u12')
    await save('todo')
    expect(await ended()).toEqual({ by: 'agent', turn: { prompt: 'u12' } })
  })

  test('`outside` when what was named was named by another turn than the one running', async () => {
    await opened('todo')
    named.set(source(), 'u11')
    turn = 'u12'
    await save('todo')
    expect(await ended()).toEqual({ by: 'outside', turn: { prompt: 'u12' } })
  })

  test('`toolkit` for a request that names nobody, `person` for one that does, each with the running turn', async () => {
    await opened('todo')
    builds.request('todo', 'request')
    expect(await ended()).toEqual({ by: 'toolkit' })
    turn = 'u3'
    builds.request('todo', 'request', { by: 'person' })
    expect(await ended()).toEqual({ by: 'person', turn: { prompt: 'u3' } })
  })

  test('the turn of the one that asked is kept over the one running, and its note with it', async () => {
    await opened('todo')
    turn = 'u4'
    builds.request('todo', 'request', { by: 'agent', turn: { prompt: 'u3' }, note: 'corner_r set to 4' })
    expect(await ended()).toEqual({ by: 'agent', turn: { prompt: 'u3' }, note: 'corner_r set to 4' })
  })

  test('a build that gathers several changes has the cause of the newest, and names what they changed', async () => {
    await opened('todo')
    await save('todo')
    builds.request('todo', 'request', { by: 'person', note: 'asked' })
    expect(await ended()).toEqual({ by: 'person', note: 'asked' })
    expect(records().at(-1)!.changed).toEqual(['note.md'])
    builds.request('todo', 'request', { by: 'person' })
    await save('todo')
    expect(await ended()).toEqual({ by: 'outside' })
  })

  test('a build cancelled by a newer change leaves nothing: the next has the newer cause', async () => {
    await opened('todo')
    builds.request('todo', 'request', { by: 'person', note: 'first' })
    await flush(SETTLE_MS)
    const first = calls.splice(0)[0]
    await save('todo')
    await first.end()
    expect(await ended()).toEqual({ by: 'outside' })
    expect(numbers()).toEqual([1, 2])
  })

  test('a change nothing told of, found as a build returns, is judged as one that was told of', async () => {
    await opened('todo')
    builds.request('todo', 'request', { by: 'person' })
    await flush(SETTLE_MS)
    turn = 'u5'
    named.set(source(), 'u5')
    disk.set('todo', { 'note.md': 'unheard' })
    await calls.splice(0)[0].end()
    expect(await ended()).toEqual({ by: 'agent', turn: { prompt: 'u5' } })
  })

  test("the build after a Go back is the person's, though the watcher hears the files after it was asked for", async () => {
    await opened('todo')
    await save('todo', 'newer')
    await ended()
    await builds.personWrites(
      'todo',
      async (kept) => {
        disk.set('todo', { 'note.md': 'todo 1' })
        kept.wentBack('todo', 1, { 'note.md': 'todo 1' })
      },
      () => true
    )
    hear!('todo', source())
    await flush()
    expect(await ended()).toEqual({ by: 'person' })
    expect(records().at(-1)).toMatchObject({ backTo: 1 })
  })

  test("the build after the person's change in a toolkit's panel is the person's, with no backTo, though the watcher hears it after", async () => {
    await opened('todo')
    turn = 'u7'
    await builds.personWrites(
      'todo',
      async (kept) => {
        disk.set('todo', { 'note.md': 'set in the panel' })
        kept.personWrote('todo', { 'note.md': 'set in the panel' })
      },
      () => true
    )
    hear!('todo', source())
    await flush()
    expect(await ended()).toEqual({ by: 'person', turn: { prompt: 'u7' } })
    expect(records().at(-1)).not.toHaveProperty('backTo')
    expect(records().at(-1)!.changed).toEqual(['note.md'])
    // Said once: the next save is the outside's.
    turn = undefined
    await save('todo')
    expect(await ended()).toEqual({ by: 'outside' })
  })

  test("a build that read other sources than the person's change left is not theirs, nor is one after a cancel", async () => {
    await opened('todo')
    await builds.personWrites(
      'todo',
      async (kept) => {
        disk.set('todo', { 'note.md': 'set in the panel' })
        kept.personWrote('todo', { 'note.md': 'set in the panel' })
      },
      () => true
    )
    // An editor's save before the build reads them.
    disk.set('todo', { 'note.md': 'saved by an editor' })
    hear!('todo', source())
    expect(await ended()).toEqual({ by: 'outside' })

    await builds.personWrites(
      'todo',
      async (kept) => {
        disk.set('todo', { 'note.md': 'again in the panel' })
        kept.personWrote('todo', { 'note.md': 'again in the panel' })
      },
      () => true
    )
    await flush(SETTLE_MS)
    // That build is cancelled by a change, which writes the same bytes back: it took the person's change with it.
    const first = calls.splice(0)[0]
    hear!('todo', source())
    await first.end()
    expect(await ended()).toEqual({ by: 'outside' })
  })

  test('nothing builds in the folder while the person writes, and one write waits for the one before', async () => {
    await opened('todo')
    const order: string[] = []
    let let1: () => void = () => {}
    const one = builds.personWrites(
      'todo',
      async () => {
        order.push('one begins')
        await new Promise<void>((resolve) => (let1 = resolve))
        order.push('one ends')
      },
      () => false
    )
    const two = builds.personWrites('todo', async () => void order.push('two'), () => false)
    builds.request('todo', 'request')
    await flush(SETTLE_MS * 2)
    expect(calls).toHaveLength(0)
    expect(order).toEqual(['one begins'])
    let1()
    await Promise.all([one, two])
    expect(order).toEqual(['one begins', 'one ends', 'two'])
    await flush()
    expect(calls).toHaveLength(1)
  })

  test('what a build answers as its cause is dropped', async () => {
    await opened('todo')
    await save('todo')
    expect(await ended({ ...good(), cause: { by: 'person' } })).toEqual({ by: 'outside' })
  })
})

describe('what a record says changed', () => {
  /** The item's sources are these, and it is built. */
  const built = async (files: Record<string, string>, answer: unknown = good()): Promise<BuildRecord> => {
    disk.set('todo', files)
    hear!('todo')
    await flush(SETTLE_MS)
    await calls.at(-1)!.end(answer)
    return records().at(-1)!
  }

  test('nothing on a first record', async () => {
    await list('todo')
    await builds.start(project)
    await flush()
    await calls[0].end()
    expect(records()[0]).not.toHaveProperty('changed')
    expect(records()[0]).not.toHaveProperty('changedMore')
  })

  test('the sources added, removed and changed since the record before, in order', async () => {
    await opened('todo')
    await built({ 'note.md': 'a', 'gone.md': 'b', 'same.md': 'c' })
    expect((await built({ 'note.md': 'A', 'same.md': 'c', 'sub/new.md': 'd' })).changed).toEqual(['gone.md', 'note.md', 'sub/new.md'])
  })

  test('against the record before, whatever its status', async () => {
    await opened('todo')
    await built({ 'note.md': 'broken', 'other.md': 'o' }, { ok: false, verdict: 'No' })
    expect((await built({ 'note.md': 'mended', 'other.md': 'o' })).changed).toEqual(['note.md'])
  })

  test('none, as an empty list, for a build asked for with nothing changed', async () => {
    await opened('todo')
    builds.request('todo', 'request')
    await flush(SETTLE_MS)
    await calls[0].end()
    expect(records().at(-1)!.changed).toEqual([])
    expect(records().at(-1)!).not.toHaveProperty('changedMore')
  })

  test('at most 50, with how many more', async () => {
    await opened('todo')
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`${String(i).padStart(2, '0')}.md`, 'x']))
    const record = await built(many)
    // The 60 added and the one removed.
    expect(record.changed).toHaveLength(50)
    expect(record.changed![0]).toBe('00.md')
    expect(record.changedMore).toBe(11)
  })

  test('what a build answers as changed is dropped', async () => {
    await opened('todo')
    expect((await built({ 'note.md': 'z' }, { ...good(), changed: ['x'], changedMore: 4 })).changed).toEqual(['note.md'])
  })
})

describe('files a kind shares across its items', () => {
  const common = (name = 'p1s.py'): string => `common/${name}`
  /** A shared file is saved, and each watched item hears of it, as the watcher says it does. */
  const saveShared = async (text: string, path = common()): Promise<void> => {
    sharedDisk[path] = text
    for (const { item } of listed) hear!(item.id, join(project.dir, path))
    await flush()
  }

  beforeEach(() => {
    kind.shared = ['common/**/*.py']
    sharedDisk = { [common()]: 'v1' }
  })

  test('a change builds every item of the kind, each once, and the record says what changed', async () => {
    await opened('a', 'b')
    expect(records('a')[0].shared).toEqual({ [common()]: 'v1' })
    await saveShared('v2')
    await flush(SETTLE_MS)
    expect(calls.map((call) => call.item.id).sort()).toEqual(['a', 'b'])
    for (const call of calls.splice(0)) await call.end()
    for (const id of ['a', 'b']) {
      expect(numbers(id)).toEqual([1, 2])
      expect(records(id)[1]).toMatchObject({ shared: { [common()]: 'v2' }, changedShared: [common()] })
      // No source of the item changed.
      expect(records(id)[1].changed).toEqual([])
    }
  })

  test('several changes in one debounce make one build for each item', async () => {
    await opened('a', 'b')
    await saveShared('v2')
    await flush(100)
    await saveShared('v3', common('other.py'))
    await flush(SETTLE_MS)
    expect(calls).toHaveLength(2)
    for (const call of calls.splice(0)) await call.end()
    expect(records('a')[1].changedShared).toEqual([common('other.py'), common()])
  })

  test('build is handed the shared files, and its own copy of them', async () => {
    let handed: unknown
    kind.build = async (_item, ctx) => {
      handed = structuredClone(ctx.shared)
      Object.assign(ctx.shared, { 'changed.py': 'x' })
      return { ok: true, verdict: 'made it' }
    }
    await opened('a')
    expect(handed).toEqual({ [common()]: 'v1' })
    expect(records('a')[0].shared).toEqual({ [common()]: 'v1' })
  })

  test('a kind that shares nothing is handed none and its records say none', async () => {
    kind.shared = undefined
    await opened('a')
    expect(records('a')[0]).not.toHaveProperty('shared')
    expect(watched[0]).not.toHaveProperty('shared')
  })

  test('the item is looked at for its shared files too: the folder of each is the watcher\'s, with the globs', async () => {
    await opened('a')
    expect(watched).toEqual([expect.objectContaining({ item: 'a', shared: ['common/**/*.py'] })])
  })

  test('`current` is false while a shared file differs from the record, and true when it is as it was', async () => {
    await opened('a')
    const [record] = builds.latest('a')
    expect(await builds.current('a', record)).toBe(true)
    sharedDisk[common()] = 'v2'
    expect(await builds.current('a', record)).toBe(false)
    sharedDisk[common('new.py')] = 'n'
    sharedDisk[common()] = 'v1'
    expect(await builds.current('a', record)).toBe(false)
    delete sharedDisk[common('new.py')]
    expect(await builds.current('a', record)).toBe(true)
  })

  test('when the project opens, an item last built from other shared files is built once', async () => {
    await opened('a')
    await builds.stop()
    builds = makeBuilds()
    sharedDisk[common()] = 'changed while closed'
    await builds.start(project)
    await flush(1000)
    expect(calls).toHaveLength(1)
    await calls[0].end()
    await flush(1000)
    expect(calls).toHaveLength(1)
  })

  test('a record from before the kind shared anything is built once, and says all its shared files as added', async () => {
    kind.shared = undefined
    await opened('a')
    await builds.stop()
    builds = makeBuilds()
    kind.shared = ['common/**/*.py']
    await builds.start(project)
    await flush(1000)
    expect(calls).toHaveLength(1)
    await calls[0].end()
    expect(records('a')[1]).toMatchObject({ shared: { [common()]: 'v1' }, changedShared: [common()] })
  })

  test('a record with no shared files is current for a kind that matches none', async () => {
    sharedDisk = {}
    await opened('a')
    expect(records('a')[0]).not.toHaveProperty('shared')
    await builds.stop()
    builds = makeBuilds()
    await builds.start(project)
    await flush(1000)
    expect(calls).toHaveLength(0)
  })

  test('at most 50 are named, and changedMore counts the rest of both lists', async () => {
    await opened('a')
    sharedDisk = Object.fromEntries(Array.from({ length: 55 }, (_, i) => [common(`${String(i).padStart(2, '0')}.py`), 'x']))
    disk.set('a', Object.fromEntries(Array.from({ length: 52 }, (_, i) => [`${String(i).padStart(2, '0')}.md`, 'x'])))
    hear!('a')
    await flush(SETTLE_MS)
    await calls[0].end()
    const record = records('a')[1]
    expect(record.changedShared).toHaveLength(50)
    expect(record.changed).toHaveLength(50)
    // 55 added and 1 removed, which is 6 past the first 50 of the shared; 52 added and 1 removed, which is 3.
    expect(record.changedMore).toBe(6 + 3)
  })

  test('what a build answers as shared or changedShared is dropped', async () => {
    await opened('a')
    await saveShared('v2')
    await flush(SETTLE_MS)
    await calls[0].end({ ...good(), shared: { 'x.py': 'y' }, changedShared: ['x.py'] })
    expect(records('a')[1]).toMatchObject({ shared: { [common()]: 'v2' }, changedShared: [common()] })
  })

  describe('the cause', () => {
    let named: Map<string, string>
    beforeEach(async () => {
      named = new Map()
      builds = makeBuilds({ turnNow: () => 'u3', namedBy: (_id, path) => (named.has(path) ? { turn: { prompt: named.get(path)!, conversation: 'c1' } } : undefined) })
    })

    test("a shared file the agent's own write named is the agent's change", async () => {
      await opened('a')
      named.set(join(project.dir, common()), 'u3')
      await saveShared('v2')
      await flush(SETTLE_MS)
      await calls[0].end()
      expect(records('a')[1].cause).toEqual({ by: 'agent', turn: { prompt: 'u3' } })
    })

    test('one nothing named is outside', async () => {
      await opened('a')
      await saveShared('v2')
      await flush(SETTLE_MS)
      await calls[0].end()
      expect(records('a')[1].cause).toEqual({ by: 'outside', turn: { prompt: 'u3' } })
    })
  })

  test('a shared file that changes while a build ran cancels it, though no source did', async () => {
    await opened('a')
    builds.request('a', 'request')
    await flush(SETTLE_MS)
    sharedDisk[common()] = 'changed while it ran'
    await calls.splice(0)[0].end()
    expect(numbers('a')).toEqual([1])
    await flush(SETTLE_MS)
    expect(calls).toHaveLength(1)
    expect(calls[0].number).toBe(2)
  })
})

describe('a save', () => {
  test('builds once, 300 ms after it', async () => {
    await opened('todo')
    await save('todo')
    await flush(299)
    expect(calls).toHaveLength(0)
    await flush(1)
    expect(SETTLE_MS).toBe(300)
    expect(calls).toHaveLength(1)
    expect([calls[0].item, calls[0].project, calls[0].number]).toEqual([infoOf('todo'), project, 2])
    await calls[0].end()
    await flush(10_000)
    expect(calls).toHaveLength(1)
    expect(numbers()).toEqual([1, 2])
  })

  test('ten of them in 200 ms build once', async () => {
    await opened('todo')
    for (let i = 0; i < 10; i++) {
      await save('todo', `save ${i}`)
      await flush(20)
    }
    await flush(279)
    expect(calls).toHaveLength(0)
    await flush(1)
    expect(calls).toHaveLength(1)
    await calls[0].end()
    expect(records().at(-1)!.sources).toEqual({ 'note.md': 'save 9' })
    await flush(10_000)
    expect(calls).toHaveLength(1)
  })

  test('of an item that is not built starts nothing', async () => {
    await opened('todo')
    hear!('other')
    await flush(1000)
    expect(calls).toHaveLength(0)
  })

  test('during a build cancels it: no record, and one more build with the same number once it has ended', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    const first = calls[0]
    await save('todo', 'newer')
    expect(first.signal.aborted).toBe(true)
    expect(builds.state('todo')).toMatchObject({ status: 'cancelled', number: 2 })
    await flush(5000)
    // Not before the cancelled one has ended: one build per item.
    expect(calls).toHaveLength(1)
    await first.end(good({ verdict: 'too late' }))
    expect(calls).toHaveLength(2)
    expect(calls[1].number).toBe(2)
    await calls[1].end(good({ verdict: 'the newer one' }))
    expect(records().map((r) => [r.number, r.verdict])).toEqual([[1, 'made it'], [2, 'the newer one']])
    expect(await onDisk()).toEqual([1, 2])
  })

  test('several during one build make one more build, 300 ms after the last', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    for (let i = 0; i < 4; i++) {
      await save('todo')
      await flush(50)
    }
    // The cancelled build ends before the last save has settled.
    await calls[0].fail(new Error('aborted'))
    expect(calls).toHaveLength(1)
    expect(builds.state('todo')).toMatchObject({ status: 'cancelled', number: 2 })
    await flush(249)
    expect(calls).toHaveLength(1)
    await flush(1)
    expect(calls).toHaveLength(2)
    await calls[1].end()
    await flush(10_000)
    expect(calls).toHaveLength(2)
    expect(numbers()).toEqual([1, 2])
  })

  test('a build cancelled while its sources are read is never called', async () => {
    let release!: () => void
    let hold = false
    const read = async () => ({ sources: { 'note.md': 'x' }, shared: {}, skipped: [] })
    builds = makeBuilds({
      sources: read,
      keep: async () => {
        if (hold) await new Promise<void>((done) => (release = done))
        return read()
      }
    })
    await opened('todo')
    hold = true
    await save('todo')
    await flush(300)
    expect(builds.state('todo').status).toBe('building')
    hear!('todo')
    hold = false
    release()
    await flush(300)
    expect(calls.map((c) => [c.number, c.signal.aborted])).toEqual([[2, false]])
  })

  test('two items build side by side', async () => {
    await opened('todo', 'other')
    await save('todo')
    await save('other')
    await flush(300)
    expect(calls.map((c) => [c.item.id, c.number])).toEqual([['todo', 2], ['other', 2]])
    await calls[1].end()
    expect([builds.state('todo').status, builds.state('other').status]).toEqual(['building', 'ok'])
    await calls[0].end()
    expect([numbers('todo'), numbers('other')]).toEqual([[1, 2], [1, 2]])
  })

  test('request builds as a save does', async () => {
    await opened('todo')
    builds.request('todo', 'request')
    await flush(300)
    expect(calls).toHaveLength(1)
    builds.request('todo', 'request')
    expect(calls[0].signal.aborted).toBe(true)
    await calls[0].end()
    await flush(300)
    expect(calls.map((c) => c.number)).toEqual([2, 2])
  })

  test("request with 'open' builds at once, and neither cancels nor adds to a build that runs or is about to", async () => {
    await opened('todo')
    builds.request('todo', 'open')
    await flush()
    expect(calls).toHaveLength(1)
    builds.request('todo', 'open')
    expect(calls[0].signal.aborted).toBe(false)
    await calls[0].end()
    await flush(1000)
    expect(calls).toHaveLength(1)
  })
})

describe('what a build comes to', () => {
  const building = async (): Promise<Call> => {
    await opened('todo')
    await save('todo', 'new')
    await flush(300)
    return calls[0]
  }

  test('an ok answer is recorded with its sources, its times, its problems and its scene', async () => {
    const call = await building()
    expect(builds.state('todo')).toEqual({ item: 'todo', status: 'building', number: 2, startedAt: '2026-03-01T10:00:00.300Z', stale: true })
    await flush(2500)
    await call.end(good({ scene: scene('b'), problems: [{ message: 'thin wall', ref: 'todo/body' }, { message: 'noted' }] }))
    expect(records().at(-1)).toEqual({
      item: 'todo', number: 2, status: 'ok', startedAt: '2026-03-01T10:00:00.300Z', endedAt: '2026-03-01T10:00:02.800Z',
      verdict: 'made it', problems: [{ message: 'thin wall', ref: 'todo/body' }, { message: 'noted' }], sources: { 'note.md': 'new' }, scene: sceneAt(2, 'b'),
      kept: true, counts: { error: 2, warning: 0, info: 0 }, cause: { by: 'outside' }, changed: ['note.md']
    })
    expect(builds.state('todo')).toEqual({ item: 'todo', status: 'ok', number: 2, startedAt: '2026-03-01T10:00:00.300Z', seconds: 2.5, verdict: 'made it', stale: false, counts: { error: 2, warning: 0, info: 0 } })
  })

  test('a failed answer is failed, and the last good build is stale', async () => {
    const call = await building()
    await call.end({ ok: false, verdict: 'no model' })
    expect(records().at(-1)).toMatchObject({ number: 2, status: 'failed', verdict: 'no model', problems: [] })
    expect(records().at(-1)).not.toHaveProperty('scene')
    expect(builds.state('todo')).toMatchObject({ status: 'failed', number: 2, verdict: 'no model', stale: true })
  })

  test('an ok build with no scene leaves nothing drawn, so nothing is stale', async () => {
    const call = await building()
    await call.end({ ok: true, verdict: 'nothing to draw', scene: null })
    expect(records().at(-1)).toMatchObject({ status: 'ok', scene: null })
    await save('todo')
    await flush(300)
    expect(builds.state('todo').stale).toBe(false)
    await calls[1].end({ ok: false, verdict: 'broke' })
    expect(builds.state('todo').stale).toBe(false)
  })

  test('a record counts its problems', async () => {
    await opened('todo')
    await save('todo')
    await vi.advanceTimersByTimeAsync(300)
    await calls[0].end({ ok: false, verdict: 'no', problems: [{ message: 'a' }, { message: 'b' }] })
    expect(records().at(-1)).toMatchObject({ counts: { error: 2, warning: 0, info: 0 } })
  })

  test('the skipped sources go in the record', async () => {
    const read = async () => ({ sources: {}, shared: {}, skipped: [{ path: 'big.md', why: 'too large' }] })
    builds = makeBuilds({ keep: read, sources: read })
    await opened('todo')
    expect(records()[0].skipped).toEqual([{ path: 'big.md', why: 'too large' }])
  })

  test('build is handed what it reads, which is nothing yet, and may say how far it is', async () => {
    let handed: unknown
    kind.build = async (_item, ctx) => {
      handed = ctx.reads
      ctx.progress('working', 0.5)
      return { ok: true, verdict: 'made it' }
    }
    await opened('todo')
    expect(handed).toEqual({})
    expect(records().at(-1)).toMatchObject({ status: 'ok' })
    expect(records().at(-1)).not.toHaveProperty('reads')
  })

  const legend = { label: 'Height', unit: 'mm', min: 0, max: 42, ramp: [{ at: 0, colour: '#000000' }, { at: 1, colour: '#ffffff' }] }

  /** Ends the first build of an item with this legend on its scene. */
  async function builtWith(given: typeof legend): Promise<void> {
    await opened()
    await list('todo')
    await builds.start(project)
    await flush()
    await calls[0].end(good({ scene: { ...scene(), legend: given } }))
  }

  test('a scene with a legend that breaks a rule fails the build with the words', async () => {
    await builtWith({ ...legend, ramp: [legend.ramp[0]!] })
    expect(records().at(-1)).toMatchObject({ status: 'failed', verdict: "The scene's legend has 1 stop; it needs 2 to 16" })
  })

  test("a good legend is kept in the build's record whole", async () => {
    const whole = { ...legend, marks: [{ value: 30, label: 'Limit' }], note: 'Estimate: from a coarse sample' }
    await builtWith(whole)
    expect(records().at(-1)).toMatchObject({ status: 'ok' })
    expect(records().at(-1)!.scene!.legend).toStrictEqual(whole)
  })

  describe('alternates', () => {
    /** Ends the first build of an item with this answer, its files named as its build's folder has them. */
    async function answered(answer: (out: string) => unknown): Promise<void> {
      await opened()
      await list('todo')
      await builds.start(project)
      await flush()
      await calls[0].end(answer(calls[0].out) as BuildAnswer)
    }
    const alternate = (out: string, name = 'flat', more: Record<string, unknown> = {}) => ({
      name,
      label: 'As printed',
      content: { glb: join(out, `${name}.glb`), version: name, ...more }
    })

    test("are kept in the build's record, and the window is told their names and labels with the build that is drawn", async () => {
      await answered((out) => good({ alternates: [alternate(out), alternate(out, 'open')] }))
      const folder = folderOf(1)
      expect(records().at(-1)).toMatchObject({ status: 'ok', alternates: [alternate(folder), alternate(folder, 'open')] })
      expect(builds.states(project.id)[0]).toMatchObject({ good: 1, alternates: [{ name: 'flat', label: 'As printed' }, { name: 'open', label: 'As printed' }] })
      expect(builds.drawn(project.id, 'todo')).toMatchObject({ number: 1, alternates: [alternate(folder), alternate(folder, 'open')] })
    })

    test('an empty list is none', async () => {
      await answered(() => good({ alternates: [] }))
      expect(records().at(-1)).toMatchObject({ status: 'ok' })
      expect(records().at(-1)).not.toHaveProperty('alternates')
      expect(builds.states(project.id)[0]).not.toHaveProperty('alternates')
    })

    test.each<[string, (out: string) => unknown, string]>([
      ['a ninth', (out) => good({ alternates: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((name) => alternate(out, name)) }), 'Kit answered 9 alternates; a build has at most 8'],
      ['two of one name', (out) => good({ alternates: [alternate(out), alternate(out)] }), 'Kit answered two alternates named "flat"'],
      [
        'a bad name',
        (out) => good({ alternates: [{ ...alternate(out), name: 'As printed' }] }),
        `Kit answered an alternate whose name is not written as a panel's id (small letters, digits or hyphens, a letter first, and not "scene"): "As printed"`
      ],
      ['a bad label', (out) => good({ alternates: [{ ...alternate(out), label: '' }] }), 'Kit answered the alternate "flat" with a label that is not 1 to 40 characters on one line'],
      [
        'a bad legend',
        (out) => good({ alternates: [alternate(out, 'flat', { legend: { label: 'H', unit: 'mm', min: 0, max: 1, ramp: [{ at: 0, colour: '#000000' }] } })] }),
        'The legend of the alternate "flat" has 1 stop; it needs 2 to 16'
      ],
      ['a glb outside the folder', (out) => good({ alternates: [alternate(out, 'flat', { glb: join(out, '..', 'a.glb') })] }), "Kit named a file of the alternate \"flat\" outside the build's folder."],
      ['a content with refs', (out) => good({ alternates: [alternate(out, 'flat', { refs: join(out, 'a.json') })] }), 'Kit answered the alternate "flat" with a content that has refs, which an alternate has none of'],
      ['a content with covers', (out) => good({ alternates: [alternate(out, 'flat', { covers: true })] }), 'Kit answered the alternate "flat" with a content that has covers, which an alternate has none of'],
      ['alternates with no scene', (out) => ({ ok: true, verdict: 'made it', alternates: [alternate(out)] }), 'Kit answered alternates with no scene'],
      ['a content with no version', (out) => good({ alternates: [{ name: 'flat', label: 'Flat', content: { glb: join(out, 'a.glb') } as SceneContent }] }), 'Kit answered the alternate "flat" with no content of a glb and a version']
    ])('%s fails the build, with why', async (_what, answer, verdict) => {
      await answered(answer)
      expect(records().at(-1)).toMatchObject({ status: 'failed', verdict })
      expect(records().at(-1)).not.toHaveProperty('alternates')
      expect(records().at(-1)).not.toHaveProperty('scene')
    })
  })

  test("a skipped shared file is told as shared to the build and in its record", async () => {
    const skipped = [{ path: 'common/a.md', why: 'too large' }, { path: 'common/a.md', why: 'too large', shared: true as const }]
    const read = async () => ({ sources: {}, shared: {}, skipped })
    let handed: unknown
    kind.build = async (_item, ctx) => {
      handed = structuredClone(ctx.skipped)
      return { ok: true, verdict: 'made it' }
    }
    builds = makeBuilds({ keep: read, sources: read })
    await opened('todo')
    expect(handed).toStrictEqual(skipped)
    expect(records()[0].skipped).toStrictEqual(skipped)
  })

  test("build is handed this build's sources and skipped ones, its own copy of what goes in the record", async () => {
    const read = async () => ({ sources: { 'note.md': 'x' }, shared: {}, skipped: [{ path: 'big.md', why: 'too large' }] })
    let handed: unknown
    kind.build = async (_item, ctx) => {
      const { sources, skipped } = ctx
      handed = structuredClone({ sources, skipped })
      Object.assign(sources, { 'note.md': 'changed', 'more.md': 'y' })
      ;(skipped as Array<unknown>).splice(0)
      return { ok: true, verdict: 'made it' }
    }
    builds = makeBuilds({ keep: read, sources: read })
    await opened('todo')
    expect(handed).toEqual({ sources: { 'note.md': 'x' }, skipped: [{ path: 'big.md', why: 'too large' }] })
    expect(records()).toHaveLength(1)
    expect(records()[0]).toMatchObject({ status: 'ok', sources: { 'note.md': 'x' }, skipped: [{ path: 'big.md', why: 'too large' }] })
  })

  test('a build that throws is failed with its message', async () => {
    const call = await building()
    await call.fail(new Error('line 3: no such thing'))
    expect(records().at(-1)).toMatchObject({ number: 2, status: 'failed', verdict: 'line 3: no such thing', sources: { 'note.md': 'new' } })
  })

  test('so is one that throws before it answers a promise', async () => {
    kind.build = () => {
      throw new Error('at once')
    }
    await list('todo')
    await builds.start(project)
    await flush()
    expect(records()).toMatchObject([{ number: 1, status: 'failed', verdict: 'at once' }])
  })

  test.each([
    ['nothing', undefined],
    ['text', 'done'],
    ['no ok', { verdict: 'v' }],
    ['no verdict', { ok: true }],
    ['problems that are no list', { ok: true, verdict: 'v', problems: 'none' }],
    ['a problem with no message', { ok: true, verdict: 'v', problems: [{ ref: 'todo' }] }],
    ['a ref that is no string', { ok: true, verdict: 'v', problems: [{ message: 'm', ref: 3 }] }],
    ['a scene with no version', { ok: true, verdict: 'v', scene: { glb: 'a', refs: 'b' } }],
    ['output that is no text', { ok: true, verdict: 'v', output: 7 }]
  ])('an answer with %s is no answer', async (_what, answer) => {
    const call = await building()
    // `end()` has an answer of its own when it is given none.
    await call.end(answer === undefined ? null : answer)
    expect(records().at(-1)).toMatchObject({ number: 2, status: 'failed', verdict: 'Kit gave no answer MOLDA could read.', problems: [] })
  })

  test('only what the contract names is kept of an answer, the verdict as one line', async () => {
    const call = await building()
    await call.end({ ...good(), verdict: 'made\n  two lines', scene: { ...scene(), more: 1 }, problems: [{ message: 'm', extra: 2 }], other: true })
    expect(records().at(-1)).toMatchObject({ verdict: 'made two lines', problems: [{ message: 'm' }] })
    expect(records().at(-1)!.scene).toEqual(sceneAt(2))
    expect(records().at(-1)!.problems).toEqual([{ message: 'm' }])
  })

  test('the tail of what the latest build printed is kept, 8 KB at most', async () => {
    const call = await building()
    expect(builds.output('todo')).toBeUndefined()
    await call.end(good({ output: `${'x'.repeat(9000)}the end` }))
    expect(builds.output('todo')).toHaveLength(8192)
    expect(builds.output('todo')!.endsWith('the end')).toBe(true)
    await save('todo')
    await flush(300)
    await calls[1].end()
    expect(builds.output('todo')).toBeUndefined()
  })

  test('a build that does not finish in 10 minutes is aborted, failed and recorded, whatever it answers after', async () => {
    const call = await building()
    await flush(BUILD_TIMEOUT_MS - 1)
    expect([call.signal.aborted, numbers()]).toEqual([false, [1]])
    await flush(1)
    expect(BUILD_TIMEOUT_MS).toBe(600_000)
    expect(call.signal.aborted).toBe(true)
    expect(records().at(-1)).toMatchObject({ number: 2, status: 'failed', verdict: 'The build did not finish in 10 minutes.', sources: { 'note.md': 'new' } })
    expect(builds.state('todo').status).toBe('failed')
    await call.end(good())
    expect(numbers()).toEqual([1, 2])
    // It is not in the way of the next one.
    await save('todo')
    await flush(300)
    expect(calls[1].number).toBe(3)
  })

  test('a cancelled build that never ends is given up on when its time is over, with no record', async () => {
    const call = await building()
    await save('todo')
    await flush(BUILD_TIMEOUT_MS - 300 - 1)
    expect(calls).toHaveLength(1)
    await flush(301)
    expect(calls.map((c) => c.number)).toEqual([2, 2])
    expect(numbers()).toEqual([1])
    await call.end()
    expect(numbers()).toEqual([1])
  })

  test.each([
    ['answers', (call: Call) => call.end()],
    ['answers that it failed', (call: Call) => call.end({ ok: false, verdict: 'stopped' })],
    ['answers nonsense', (call: Call) => call.end('nonsense')],
    ['throws', (call: Call) => call.fail(new Error('aborted'))]
  ])('a cancelled build that %s leaves no record', async (_what, end) => {
    const call = await building()
    await save('todo')
    await end(call)
    expect(numbers()).toEqual([1])
  })

  test('no two records of an item have one number, however builds are cancelled and end together', async () => {
    await opened('todo', 'other')
    for (let round = 0; round < 6; round++) {
      await save('todo')
      await save('other')
      await flush(300)
      if (round % 2) await save('todo')
      const running = calls.splice(0)
      await Promise.all(running.map((call) => call.end()))
      await flush(300)
      for (const call of calls.splice(0)) await call.end()
    }
    expect(numbers('todo')).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(numbers('other')).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(await onDisk('todo')).toEqual(numbers('todo'))
  })

  test('the state is told of each change', async () => {
    const call = await building()
    await save('todo')
    await call.end()
    await flush(300)
    await calls[1].end()
    // The first is the last record's state again: the save is settling, so the item stands pending.
    expect(states.map((s) => `${s.status} ${s.number} ${s.standing!.status}`)).toEqual([
      'ok 1 pending', 'building 2 building', 'cancelled 2 pending', 'building 2 building', 'ok 2 ok'
    ])
  })

  test('a listener that throws costs no build', async () => {
    builds.onChange(() => {
      throw new Error('listener')
    })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const call = await building()
    await call.end()
    expect(numbers()).toEqual([1, 2])
    spy.mockRestore()
  })
})

describe('numbers across runs', () => {
  test('a new Builds on the same folder goes on from the file', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await calls.splice(0)[0].end()
    await builds.stop()
    builds = makeBuilds()
    await builds.start(project)
    await flush()
    expect(calls).toHaveLength(0)
    expect(builds.state('todo')).toMatchObject({ status: 'ok', number: 2, verdict: 'made it', stale: false })
    await save('todo')
    await flush(300)
    expect(calls[0].number).toBe(3)
    await calls[0].end()
    expect(await onDisk()).toEqual([1, 2, 3])
  })

  test('stop resolves when the records are written', async () => {
    await opened('todo')
    await builds.stop()
    expect(readFileSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'), 'utf8')).toContain('"number":1')
  })

  test('another project has records of its own', async () => {
    await opened('todo')
    const first = project
    project = { id: 'p1', dir: join(temp, 'desk'), name: 'desk' }
    mkdirSync(project.dir)
    await list('todo')
    await builds.start(project)
    await flush()
    expect(calls.map((c) => [c.project.id, c.number])).toEqual([['p1', 1]])
    await builds.writing()
    expect(readFileSync(join(first.dir, '.molda', 'builds', 'todo.jsonl'), 'utf8')).toContain('"number":1')
  })
})

describe('when the project opens', () => {
  /** A run in which the item was built once, to `answer`; then it is closed. */
  const ranOnce = async (answer: BuildAnswer = good()): Promise<void> => {
    await list('todo')
    await builds.start(project)
    await flush()
    await calls.splice(0)[0].end(answer)
    await builds.stop()
    builds = makeBuilds()
  }
  const reopen = async (): Promise<number> => {
    await builds.start(project)
    await flush(1000)
    return calls.length
  }

  test('an item never built is built, at once', async () => {
    await list('todo')
    await builds.start(project)
    await flush()
    expect(calls.map((c) => c.number)).toEqual([1])
  })

  test('one whose sources and files are as the last build left them is not', async () => {
    await ranOnce()
    expect(await reopen()).toBe(0)
    expect(builds.state('todo')).toMatchObject({ status: 'ok', number: 1 })
  })

  test.each([
    ['changed', { 'note.md': 'other' }],
    ['gained a file', { 'note.md': 'todo 1', 'more.md': 'x' }],
    ['lost a file', {}]
  ])('one whose sources have %s is built once', async (_what, sources) => {
    await ranOnce()
    disk.set('todo', sources as Record<string, string>)
    expect(await reopen()).toBe(1)
    await calls[0].end()
    await flush(1000)
    expect(calls).toHaveLength(1)
  })

  test('one whose last good scene has files that are gone or refused is built once', async () => {
    await ranOnce()
    badScenes.set('a.glb', 'the .glb is not there')
    expect(await reopen()).toBe(1)
    await calls[0].end()
    await flush(1000)
    expect(calls).toHaveLength(1)
  })

  test('both at once make one build', async () => {
    await ranOnce()
    badScenes.set('a.glb', 'the .glb is not there')
    disk.set('todo', { 'note.md': 'other' })
    expect(await reopen()).toBe(1)
    await calls[0].end()
    await flush(1000)
    expect(calls).toHaveLength(1)
  })

  test('a failed last build of the same sources is not tried again', async () => {
    await ranOnce({ ok: false, verdict: 'broke' })
    expect(await reopen()).toBe(0)
    expect(builds.state('todo')).toMatchObject({ status: 'failed', stale: false })
  })

  test('the scene looked at is the newest good one, behind a later failure too', async () => {
    await list('todo')
    await builds.start(project)
    await flush()
    await calls.splice(0)[0].end()
    await save('todo', 'broken')
    await flush(300)
    await calls.splice(0)[0].end({ ok: false, verdict: 'broke', scene: scene('never') })
    await builds.stop()
    badScenes.set('never.glb', 'gone')
    builds = makeBuilds()
    expect(await reopen()).toBe(0)
    await builds.stop()
    badScenes.set('a.glb', 'gone')
    builds = makeBuilds()
    expect(await reopen()).toBe(1)
  })

  test.each([null, undefined])('an ok record with the scene %s starts no build', async (none) => {
    await ranOnce({ ok: true, verdict: 'nothing to draw', scene: none })
    const looked = vi.fn(async () => 'would be refused')
    builds = makeBuilds({ sceneProblem: looked })
    expect(await reopen()).toBe(0)
    expect(looked).not.toHaveBeenCalled()
  })

  test('a save while the item is looked at makes the one build', async () => {
    await ranOnce()
    disk.set('todo', { 'note.md': 'other' })
    let release!: () => void
    builds = makeBuilds({
      sources: async () => {
        await new Promise<void>((done) => (release = done))
        return { sources: { 'note.md': 'other' }, shared: {}, skipped: [] }
      }
    })
    const started = builds.start(project)
    await flush()
    const look = release
    hear!('todo')
    await flush(300)
    release()
    await flush()
    look()
    await started
    await flush()
    expect(calls).toHaveLength(1)
    expect(calls[0].signal.aborted).toBe(false)
  })

  test('an item whose folder is not there is not built, until a source of it appears', async () => {
    await list('todo')
    disk.set('todo', null)
    await builds.start(project)
    await flush(1000)
    expect(calls).toHaveLength(0)
    expect(builds.state('todo')).toEqual({ item: 'todo', status: 'idle', number: null, stale: false })
    await save('todo')
    await flush(300)
    expect(calls.map((c) => c.number)).toEqual([1])
  })

  test('a save that finds the folder gone leaves no record', async () => {
    await opened('todo')
    disk.set('todo', null)
    hear!('todo')
    await flush(1000)
    expect(calls).toHaveLength(0)
    expect(numbers()).toEqual([1])
    expect(builds.state('todo')).toMatchObject({ status: 'ok', number: 1 })
  })
})

describe('the items that build', () => {
  const running = async (): Promise<Call> => {
    await opened('todo', 'other')
    await save('todo')
    await flush(300)
    return calls.splice(0)[0]
  }

  test('their folders are the ones watched', async () => {
    await opened('todo', 'other')
    expect(watched).toEqual([
      { item: 'todo', dir: join(project.dir, 'todo'), globs: ['*.md'] },
      { item: 'other', dir: join(project.dir, 'other'), globs: ['*.md'] }
    ])
    await list('other')
    expect(watched.map((f) => f.item)).toEqual(['other'])
  })

  test('one that is new is built', async () => {
    await opened('todo')
    await list('todo', 'other')
    expect(calls.map((c) => [c.item.id, c.number])).toEqual([['other', 1]])
  })

  test('a change of the list that leaves an item as it was does nothing to its build', async () => {
    const call = await running()
    await list('todo', 'other')
    expect([call.signal.aborted, calls.length]).toEqual([false, 0])
  })

  test.each([
    // Deleted, or its toolkit switched off or unloaded: either way it is no longer one that builds.
    ['is no longer listed as one that builds', () => list('other')],
    ['goes with all the rest', () => list()]
  ])('a build is aborted when its item %s: no record, and nothing further', async (_what, remove) => {
    const call = await running()
    await save('todo')
    await call.end()
    await flush(300)
    const next = calls.splice(0)[0]
    await save('todo')
    await remove()
    expect(next.signal.aborted).toBe(true)
    expect(builds.state('todo').status).not.toBe('building')
    await next.end()
    await flush(1000)
    expect(calls).toHaveLength(0)
    expect(numbers()).toEqual([1])
    hear!('todo')
    builds.request('todo', 'request')
    await flush(1000)
    expect(calls).toHaveLength(0)
  })

  test('a build that ends before the change of the list is heard leaves no record', async () => {
    const call = await running()
    listed = listed.filter((one) => one.item.id !== 'todo')
    await call.end()
    expect(numbers()).toEqual([1])
    expect(watched.map((f) => f.item)).toEqual(['other'])
  })

  test('one that comes back while its aborted build still runs is built when that one has ended', async () => {
    const call = await running()
    await list('other')
    disk.set('todo', { 'note.md': 'changed while off' })
    await list('todo', 'other')
    await flush(1000)
    expect(calls).toHaveLength(0)
    await call.end()
    expect(calls.map((c) => [c.item.id, c.number])).toEqual([['todo', 2]])
  })

  test('a kind registered anew, as by a toolkit loaded again, aborts the build and looks at the item again', async () => {
    const call = await running()
    kind = fakeKind()
    await list('todo', 'other')
    expect(call.signal.aborted).toBe(true)
    await call.end()
    expect(calls.map((c) => [c.item.id, c.number])).toEqual([['todo', 2]])
  })

  test('stop aborts what runs, with no record, and starts nothing further', async () => {
    const call = await running()
    await save('other')
    const stopped = builds.stop()
    expect(call.signal.aborted).toBe(true)
    await call.end()
    await stopped
    await flush(1000)
    expect([calls.length, closed]).toEqual([0, 1])
    expect(itemListeners.size).toBe(1)
    builds.request('todo', 'request')
    await list('todo', 'other')
    await flush(1000)
    expect(calls).toHaveLength(0)
    await builds.start(project)
    expect(numbers()).toEqual([1])
  })

  test('before a project is opened, and after it is closed, there is nothing to say', async () => {
    expect(builds.state('todo')).toEqual({ item: 'todo', status: 'idle', number: null, stale: false })
    expect(builds.latest('todo', 1)).toEqual([])
    expect(builds.writing()).toBeNull()
    await opened('todo')
    await builds.stop()
    expect(builds.latest('todo', 1)).toEqual([])
  })
})

describe('what the window is told of builds', () => {
  test('is the state of each item that builds, of the project that is asked for', async () => {
    await opened('todo', 'other')
    expect(builds.states(project.id).map((s) => [s.item, s.status, s.number])).toEqual([['todo', 'ok', 1], ['other', 'ok', 1]])
    expect(builds.states('another')).toEqual([])
    await list('todo')
    expect(builds.states(project.id).map((s) => s.item)).toEqual(['todo'])
    await builds.stop()
    expect(builds.states(project.id)).toEqual([])
  })

  test("gives the scene of the item's newest ok record, whatever has failed since, and from the records on disk when the project opens", async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await calls[0].end(good({ scene: scene('b') }))
    await save('todo')
    await flush(300)
    await calls[1].end({ ok: false, verdict: 'broke' })
    expect(builds.scene(project.id, 'todo')).toEqual(sceneAt(2, 'b'))
    expect(builds.scene('another', 'todo')).toBeNull()
    expect(builds.scene(project.id, 'nothing')).toBeNull()
    await builds.stop()
    expect(builds.scene(project.id, 'todo')).toBeNull()
    builds = makeBuilds()
    await builds.start(project)
    expect(builds.scene(project.id, 'todo')).toEqual(sceneAt(2, 'b'))
  })

  test('an ok record with no scene draws nothing', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await calls[0].end({ ok: true, verdict: 'nothing to draw' })
    expect(builds.scene(project.id, 'todo')).toBeNull()
  })
})

describe("a toolkit's builds stopped, as a change of where its engines run does", () => {
  test('one that runs, of a kind that is not long, leaves no record, and nothing builds until a change', async () => {
    await opened('todo')
    await save('todo')
    await flush(SETTLE_MS)
    const call = calls.shift()!
    builds.stopToolkit(project.id, 'kit')
    expect(call.signal.aborted).toBe(true)
    expect(builds.underWay(project.id)).toEqual([])
    await call.end()
    await flush(60_000)
    expect(calls).toEqual([])
    expect(numbers()).toEqual([1])
    await save('todo')
    await flush(SETTLE_MS)
    expect(calls.map((one) => one.number)).toEqual([2])
  })

  test('one on its way does not start, and another toolkit or project is not touched', async () => {
    await opened('todo')
    await save('todo')
    builds.stopToolkit(project.id, 'other')
    builds.stopToolkit('another-project', 'kit')
    builds.stopToolkit(project.id, 'kit')
    await flush(60_000)
    expect(calls).toEqual([])
    expect(numbers()).toEqual([1])
  })
})

describe("a long build's progress and the person's Cancel", () => {
  let say: (line: string, fraction?: number) => void

  beforeEach(() => {
    const plain = fakeKind()
    kind = {
      ...plain,
      long: true,
      build: (item, ctx) => {
        say = ctx.progress
        return plain.build!(item, ctx)
      }
    }
  })

  /** The item opened and built, and a second build of it under way. */
  async function running(): Promise<Call> {
    await opened('todo')
    await save('todo')
    await flush(SETTLE_MS)
    return calls.shift()!
  }
  const told = (): Array<string | undefined> => states.map((one) => one.progress?.line)

  test('the state says it is long and what it is doing, as the window and a toolkit are told', async () => {
    await running()
    expect(builds.state('todo')).toMatchObject({ status: 'building', long: true })
    expect(builds.state('todo')).not.toHaveProperty('progress')
    expect(builds.underWay(project.id)).toEqual([expect.objectContaining({ item: 'todo', number: 2, long: true })])
    states.length = 0
    say('solving', 0.5)
    const progress = { line: 'solving', fraction: 0.5, since: new Date().toISOString() }
    expect(states).toEqual([expect.objectContaining({ item: 'todo', status: 'building', progress })])
    expect(builds.states(project.id)[0].progress).toEqual(progress)
    expect(builds.standing('todo').progress).toEqual(progress)
    expect(builds.underWay(project.id)[0].progress).toEqual(progress)
  })

  test('is sent to the window at most 4 times a second, and is gone once the build has ended', async () => {
    const call = await running()
    states.length = 0
    for (let i = 0; i < 100; i++) {
      say(`step ${i}`)
      await flush(10)
    }
    expect(told()).toEqual(['step 0', 'step 24', 'step 49', 'step 74', 'step 99'])
    states.length = 0
    say('last')
    say('very last')
    await call.end()
    expect(builds.state('todo')).not.toHaveProperty('progress')
    expect(builds.state('todo')).not.toHaveProperty('long')
    states.length = 0
    say('after the end')
    await flush(1000)
    expect(states).toEqual([])
    expect(builds.standing('todo')).not.toHaveProperty('progress')
  })

  test("a cancelled build's progress is gone at once, and what it says then is not the next one's", async () => {
    const first = await running()
    const sayOfFirst = say
    sayOfFirst('first')
    await save('todo')
    expect(builds.state('todo')).not.toHaveProperty('progress')
    await first.end()
    await flush(SETTLE_MS)
    sayOfFirst('late')
    expect(builds.state('todo')).toMatchObject({ status: 'building', number: 2 })
    expect(builds.state('todo')).not.toHaveProperty('progress')
  })

  test('Cancel leaves no record, and the item is not built again until a source changes: the number is used then', async () => {
    const call = await running()
    say('solving')
    states.length = 0
    builds.cancel(project.id, 'todo')
    expect(call.signal.aborted).toBe(true)
    // Told at once, before the kind has returned.
    expect(states).toEqual([expect.objectContaining({ item: 'todo', status: 'ok', number: 1 })])
    expect(builds.underWay(project.id)).toEqual([])
    await call.end()
    await flush(60_000)
    expect(calls).toEqual([])
    expect(numbers()).toEqual([1])
    expect(await folders()).toEqual([1])
    for (const listener of itemListeners) listener()
    await flush(1000)
    expect(calls).toEqual([])
    await save('todo')
    await flush(SETTLE_MS)
    expect(calls.map((one) => one.number)).toEqual([2])
  })

  test('a request builds it after a Cancel, as the person or a toolkit asks', async () => {
    const call = await running()
    builds.cancel(project.id, 'todo')
    await call.end()
    builds.request('todo', 'request')
    await flush(SETTLE_MS)
    expect(calls.map((one) => one.number)).toEqual([2])
  })

  test('who is told of a Cancel is told the item and the number', async () => {
    await running()
    const cancelled: unknown[] = []
    builds.onCancel((projectId, item, number) => void cancelled.push([projectId, item, number]))
    builds.cancel(project.id, 'todo')
    expect(cancelled).toEqual([[project.id, 'todo', 2]])
  })

  test('is refused in words for a build that is not long, for one that does not run, and for another project', async () => {
    await opened('todo')
    expect(() => builds.cancel(project.id, 'todo')).toThrow('No build of todo is running.')
    expect(() => builds.cancel(project.id, 'gone')).toThrow('No build of gone is running.')
    await save('todo')
    // Its changes settle: nothing runs yet.
    expect(() => builds.cancel(project.id, 'todo')).toThrow('No build of todo is running.')
    await flush(SETTLE_MS)
    expect(() => builds.cancel('p999', 'todo')).toThrow('No build of todo is running.')
    await calls.at(-1)!.end()
    disk.set('todo', { 'note.md': 'another' })
    kind = fakeKind()
    await list('todo')
    await flush(SETTLE_MS)
    const one = calls.at(-1)!
    expect(() => builds.cancel(project.id, 'todo')).toThrow('Only a long build can be cancelled, and this build of todo is not one.')
    expect(one.signal.aborted).toBe(false)
  })

  test('of a reader of other items: nothing but a new build of what it reads, a change of its own or a request builds it', async () => {
    const reader: KindDef = { ...kind, kind: 'reading', reads: async () => ({ items: ['a'] }) }
    const lists = async (): Promise<void> => {
      listed = [{ item: infoOf('a'), kind: fakeKind() }, { item: { ...infoOf('s1'), kind: 'reading' }, kind: reader }]
      for (const id of ['a', 's1']) if (!disk.has(id)) disk.set(id, { 'note.md': `${id} 1` })
      for (const listener of itemListeners) listener()
      await flush()
    }
    const finish = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) {
        await flush(SETTLE_MS)
        for (const call of calls.splice(0)) await call.end()
      }
    }
    await lists()
    await builds.start(project)
    await finish()
    // A new build of what it reads starts one, which the person cancels.
    await save('a')
    await flush(SETTLE_MS)
    await calls.shift()!.end()
    await flush(SETTLE_MS)
    const call = calls.shift()!
    expect(call.item.id).toBe('s1')
    builds.cancel(project.id, 's1')
    await call.end()
    // The items change, which asks every reader what it reads; its last record read the build before.
    await lists()
    await flush(1000)
    expect(calls).toEqual([])
    await save('a')
    await flush(SETTLE_MS)
    await calls.shift()!.end()
    await flush(SETTLE_MS)
    expect(calls.map((one) => [one.item.id, one.number])).toEqual([['s1', 2]])
  })

  test('the reader fixture: a slow item says what it is doing and ends when it is cancelled', async () => {
    const fixture = (await import(pathToFileURL(join(__dirname, '../../../test/fixtures/toolkits/reader/main.mjs')).href)) as { activate(host: unknown): void }
    const kinds: KindDef[] = []
    fixture.activate({ items: { registerKind: (def: KindDef) => void kinds.push(def) } })
    const slow = kinds.find((one) => one.kind === 'slow')!
    expect(slow.long).toBe(true)
    const controller = new AbortController()
    const said: unknown[] = []
    const built = slow.build!(infoOf('s1'), { signal: controller.signal, progress: (...line: unknown[]) => void said.push(line) } as never)
    expect(said).toEqual([['solving', 0.5]])
    controller.abort()
    await expect(built).rejects.toThrow()
  })

  test('the reader fixture: a slow item builds one at a time, and ends well once a file finish is in its folder', async () => {
    const fixture = (await import(pathToFileURL(join(__dirname, '../../../test/fixtures/toolkits/reader/main.mjs')).href)) as { activate(host: unknown): void }
    const kinds: KindDef[] = []
    fixture.activate({ items: { registerKind: (def: KindDef) => void kinds.push(def) } })
    const slow = kinds.find((one) => one.kind === 'slow')!
    expect(slow.atOnce).toBe(1)
    const dir = join(project.dir, 's1')
    mkdirSync(dir)
    const built = slow.build!({ ...infoOf('s1'), dir }, { signal: new AbortController().signal, progress: () => {} } as never)
    writeFileSync(join(dir, 'finish'), '')
    await flush(200)
    await expect(built).resolves.toEqual({ ok: true, verdict: 'Solved.' })
  })
})

describe("a long kind's own limit", () => {
  /** The item opened and built, and a second build of it under way. */
  async function running(): Promise<Call> {
    await opened('todo')
    await save('todo')
    await flush(SETTLE_MS)
    return calls.shift()!
  }

  test("a long kind's build runs past ten minutes to its own limit", async () => {
    kind = { ...fakeKind(), long: true, limitMinutes: 30 }
    const call = await running()
    await flush(BUILD_TIMEOUT_MS + 1)
    expect([call.signal.aborted, numbers(), builds.state('todo').status]).toEqual([false, [1], 'building'])
    await flush(30 * 60_000 - BUILD_TIMEOUT_MS - 2)
    expect(call.signal.aborted).toBe(false)
    await flush(1)
    expect(call.signal.aborted).toBe(true)
    expect(records().at(-1)).toMatchObject({ number: 2, status: 'failed', verdict: 'The build did not finish in 30 minutes.' })
  })

  test('a kind with no limit keeps ten minutes', async () => {
    kind = { ...fakeKind(), long: true }
    const call = await running()
    await flush(BUILD_TIMEOUT_MS - 1)
    expect(call.signal.aborted).toBe(false)
    await flush(1)
    expect(call.signal.aborted).toBe(true)
    expect(records().at(-1)).toMatchObject({ number: 2, status: 'failed', verdict: 'The build did not finish in 10 minutes.' })
  })
})

describe('a kind that builds one at a time', () => {
  /** The three opened and built, and from now on built one at a time. */
  async function capped(...ids: string[]): Promise<void> {
    await opened(...ids)
    kind.atOnce = 1
  }
  const running = (): string[] => calls.filter((call) => !ended.has(call)).map((call) => call.item.id)
  let ended: Set<Call>
  const end = async (call: Call, answer?: unknown): Promise<void> => {
    ended.add(call)
    await call.end(answer)
  }
  beforeEach(() => void (ended = new Set()))

  test('builds three items saved at once one after another', async () => {
    await capped('a', 'b', 'c')
    for (const id of ['a', 'b', 'c']) await save(id)
    await flush(300)
    expect(running()).toEqual(['a'])
    await flush(60_000)
    expect(running()).toEqual(['a'])
    await end(calls[0])
    expect(running()).toEqual(['b'])
    await end(calls[1])
    expect(running()).toEqual(['c'])
    await end(calls[2])
    await flush(1000)
    expect(calls).toHaveLength(3)
    expect(['a', 'b', 'c'].map((id) => numbers(id))).toEqual([[1, 2], [1, 2], [1, 2]])
  })

  test('takes them in the order their changes settled: one saved again goes behind', async () => {
    await capped('a', 'b', 'c')
    await save('a')
    await flush(300)
    await save('b')
    await flush(300)
    await save('c')
    await flush(300)
    await save('b')
    await flush(300)
    for (let i = 0; i < 3; i++) await end(calls[i])
    expect(calls.map((c) => c.item.id)).toEqual(['a', 'c', 'b'])
  })

  test('opens a project one build at a time', async () => {
    kind.atOnce = 1
    await list('a', 'b', 'c')
    await builds.start(project)
    await flush()
    expect(running()).toEqual(['a'])
    await end(calls[0])
    expect(running()).toEqual(['b'])
    await end(calls[1])
    expect(running()).toEqual(['c'])
  })

  test('runs two of three where it says two', async () => {
    await opened('a', 'b', 'c')
    kind.atOnce = 2
    for (const id of ['a', 'b', 'c']) await save(id)
    await flush(300)
    expect(running()).toEqual(['a', 'b'])
    await end(calls[1])
    expect(running()).toEqual(['a', 'c'])
  })

  test('caps each kind by itself', async () => {
    const other = { ...fakeKind(), kind: 'sketch', atOnce: 1 }
    kind.atOnce = 1
    listed = ['a', 'b'].map((id) => ({ item: infoOf(id), kind }))
    listed.push(...['c', 'd'].map((id) => ({ item: { ...infoOf(id), kind: 'sketch' }, kind: other })))
    for (const id of ['a', 'b', 'c', 'd']) disk.set(id, { 'note.md': id })
    await builds.start(project)
    await flush()
    expect(running()).toEqual(['a', 'c'])
  })

  test('a build that waits is on its way', async () => {
    await capped('a', 'b')
    await save('a')
    await save('b')
    await flush(300)
    expect(builds.underWay(project.id)).toEqual([
      { item: 'a', number: 2, startedAt: '2026-03-01T10:00:00.300Z' },
      { item: 'b', number: 2, startedAt: null }
    ])
    expect(builds.state('b')).toMatchObject({ status: 'ok', number: 1 })
  })

  test('a cancelled build keeps its turn until it ends, and its item, which came due first, goes first', async () => {
    await capped('a', 'b')
    await save('a')
    await flush(300)
    await save('a', 'newer')
    await flush(300)
    await save('b')
    await flush(300)
    expect(calls.map((c) => [c.item.id, c.signal.aborted])).toEqual([['a', true]])
    await end(calls[0])
    expect(running()).toEqual(['a'])
    await end(calls[1])
    expect(running()).toEqual(['b'])
  })

  test('an item that waits for its own cancelled build holds no other kind of turn back', async () => {
    await opened('a', 'b', 'c')
    kind.atOnce = 2
    await save('a')
    await flush(300)
    await save('a', 'newer')
    await flush(300)
    await save('b')
    await flush(300)
    // `a` is first in line, but cannot start beside itself.
    expect(calls.map((c) => c.item.id)).toEqual(['a', 'b'])
  })

  test('a queued item that is removed never builds, and the one behind it does', async () => {
    await capped('a', 'b', 'c')
    for (const id of ['a', 'b', 'c']) await save(id)
    await flush(300)
    await list('a', 'c')
    await end(calls[0])
    expect(running()).toEqual(['c'])
    await end(calls[1])
    await flush(1000)
    expect(calls.map((c) => c.item.id)).toEqual(['a', 'c'])
  })

  test('a build out of time gives up its turn', async () => {
    await capped('a', 'b')
    await save('a')
    await save('b')
    await flush(300)
    await flush(BUILD_TIMEOUT_MS)
    expect(calls.map((c) => c.item.id)).toEqual(['a', 'b'])
  })

  test('a build with no folder to read gives up its turn', async () => {
    await capped('a', 'b')
    disk.set('a', null)
    hear!('a')
    await save('b')
    await flush(300)
    expect(calls.map((c) => c.item.id)).toEqual(['b'])
  })

  test('a build left running by a project that was closed holds its turn still', async () => {
    await capped('a')
    await save('a')
    await flush(300)
    const left = calls[0]
    await builds.stop()
    project = { id: 'p1', dir: join(temp, 'desk'), name: 'desk' }
    mkdirSync(project.dir)
    await list('b')
    await builds.start(project)
    await flush(1000)
    expect(calls).toHaveLength(1)
    await end(left)
    expect(running()).toEqual(['b'])
  })

  test('through many saves of many items, one runs at a time and none is built twice over the same sources', async () => {
    const ids = ['a', 'b', 'c', 'd']
    await capped(...ids)
    const built: string[] = []
    for (let round = 0; round < 20; round++) {
      await save(ids[round % 4], `save ${round}`)
      if (round % 3 === 0) await save(ids[(round + 1) % 4], `save ${round} too`)
      await flush((round % 5) * 150)
      expect(running().length).toBeLessThanOrEqual(1)
      const now = calls.find((call) => !ended.has(call))
      if (now && round % 2) await end(now)
    }
    for (let i = 0; i < 50; i++) {
      await flush(300)
      expect(running().length).toBeLessThanOrEqual(1)
      const now = calls.find((call) => !ended.has(call))
      if (now) await end(now)
    }
    expect(builds.underWay(project.id)).toEqual([])
    for (const id of ids) {
      for (const record of records(id)) built.push(`${id} ${record.sources['note.md']}`)
      expect(records(id).at(-1)!.sources).toEqual(disk.get(id))
    }
    expect(new Set(built).size).toBe(built.length)
  })
})

describe('a kind is told when an item goes', () => {
  let told: Array<[string, string]>
  beforeEach(() => {
    told = []
    kind.forget = (item, why) => void told.push([item.id, why])
  })
  /** The item is listed no more, for this reason. */
  async function leave(why: 'removed' | 'off', ...ids: string[]): Promise<void> {
    for (const id of ids) gone.set(id, why)
    await list(...listed.map((one) => one.item.id).filter((id) => !ids.includes(id)))
  }

  test.each(['removed', 'off'] as const)('%s: once, with the item', async (why) => {
    const seen: ItemInfo[] = []
    kind.forget = (item, cause) => void (seen.push(item), told.push([item.id, cause]))
    await opened('todo', 'other')
    await leave(why, 'todo')
    await list('other')
    await builds.stop()
    expect(told).toEqual([['todo', why], ['other', 'closed']])
    expect(seen[0]).toEqual(infoOf('todo'))
  })

  test('closed: once for each item, however often the builds are stopped', async () => {
    await opened('todo', 'other')
    await builds.stop()
    await builds.stop()
    await flush()
    expect(told).toEqual([['todo', 'closed'], ['other', 'closed']])
  })

  test('closed, when another project is started over the one that is open', async () => {
    await opened('todo')
    const next = { id: 'p1', dir: join(temp, 'desk'), name: 'desk' }
    mkdirSync(next.dir)
    await builds.start(next)
    await flush()
    expect(told).toEqual([['todo', 'closed']])
  })

  test("a quit waits for the records of every project it has left, not of the last one alone", async () => {
    let write!: () => void
    await list('todo')
    await builds.start(project)
    await flush()
    disk_.held = new Promise<void>((done) => (write = done))
    // The build ends, and its record's write waits.
    await calls.splice(0)[0]!.end()
    const next = { id: 'p1', dir: join(temp, 'desk'), name: 'desk' }
    mkdirSync(next.dir)
    // Each leaves a project behind: the second leaves one that wrote nothing.
    const another = builds.start(next)
    let stopped = false
    const quit = builds.stop().then(() => (stopped = true))
    await flush()
    const early = stopped
    disk_.held = null
    write()
    await Promise.all([another, quit])
    expect(early).toBe(false)
    expect(builds.writing()).toBeNull()
    expect(existsSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'))).toBe(true)
  })

  test('not for a toolkit that is unloaded, then or later', async () => {
    await opened('todo')
    await list()
    gone.set('todo', 'removed')
    await list()
    await builds.stop()
    await flush()
    expect(told).toEqual([])
  })

  test('again when an item that came back goes again', async () => {
    await opened('todo')
    await leave('off', 'todo')
    await list('todo')
    gone.clear()
    await leave('removed', 'todo')
    expect(told).toEqual([['todo', 'off'], ['todo', 'removed']])
  })

  test('of an item whose kind does not build', async () => {
    delete kind.build
    delete kind.sources
    await list('todo')
    await builds.start(project)
    await flush()
    await leave('removed', 'todo')
    expect(told).toEqual([['todo', 'removed']])
  })

  test.each([
    ['removed', () => leave('removed', 'todo')],
    ['off', () => leave('off', 'todo')],
    ['closed', async () => (void builds.stop(), void (await flush()))]
  ])('%s: only after its build has ended', async (why, go) => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await go()
    await flush(60_000)
    expect([calls[0].signal.aborted, told]).toEqual([true, []])
    await calls[0].end()
    expect(told).toEqual([['todo', why]])
  })

  test('after a build that never ends is given up on', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await leave('removed', 'todo')
    await flush(BUILD_TIMEOUT_MS)
    expect(told).toEqual([['todo', 'removed']])
  })

  test('a project is closed without waiting for the build that is still running', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    let done = false
    void builds.stop().then(() => (done = true))
    await builds.writing()
    await flush()
    expect(done).toBe(true)
    await calls[0].end()
  })

  test.each([
    ['throws at once', () => { throw new Error('no') }, 'Kit could not let todo go: no'],
    ['rejects', async () => { throw new Error('no') }, 'Kit could not let todo go: no']
  ])('one that %s is logged', async (_what, forget, line) => {
    kind.forget = forget
    await opened('todo')
    await leave('removed', 'todo')
    expect(logged).toContain(line)
  })

  test('one that takes over 5 s is logged', async () => {
    kind.forget = () => new Promise<void>(() => {})
    await opened('todo')
    await leave('removed', 'todo')
    await flush(FORGET_TIMEOUT_MS - 1)
    expect(logged).toEqual([])
    await flush(1)
    expect(FORGET_TIMEOUT_MS).toBe(5000)
    expect(logged).toEqual(['Kit did not let todo go in 5 s.'])
  })

  /** A `forget` that ends when the test says. */
  function slowForget(): () => Promise<void> {
    let release!: () => void
    kind.forget = (item, why) => {
      told.push([item.id, why])
      return new Promise<void>((done) => (release = done))
    }
    return async () => {
      release()
      await flush()
    }
  }

  test('an item that is back is not built before the kind has let it go', async () => {
    await opened('todo')
    const release = slowForget()
    await leave('off', 'todo')
    gone.clear()
    disk.set('todo', { 'note.md': 'changed while off' })
    await list('todo')
    await flush(1000)
    expect(calls).toHaveLength(0)
    await release()
    expect(calls.map((c) => c.item.id)).toEqual(['todo'])
  })

  test('nor is it when the project is opened again, and a forget that hangs holds it 5 s', async () => {
    await opened('todo')
    slowForget()
    await builds.stop()
    disk.set('todo', { 'note.md': 'changed while closed' })
    await builds.start(project)
    await flush(FORGET_TIMEOUT_MS - 1)
    expect(calls).toHaveLength(0)
    await flush(1)
    expect(calls).toHaveLength(1)
  })

  test('one that goes again before the first has been told is told of each in turn', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await leave('off', 'todo')
    gone.clear()
    await list('todo')
    await leave('removed', 'todo')
    expect(told).toEqual([])
    await calls[0].end()
    expect(told).toEqual([['todo', 'off'], ['todo', 'removed']])
    await flush(1000)
    expect(calls).toHaveLength(1)
  })

  test('a list that cannot be read tells no kind anything', async () => {
    let broken = false
    builds = makeBuilds({
      items: {
        all: () => listed.map((one) => one.item),
        builders: () => listed,
        withKinds: () => {
          if (broken) throw new Error('unreadable')
          return [...listed]
        },
        whyGone: () => 'removed',
        standingOf: () => 'gone',
        onChange: (fn) => {
          itemListeners.add(fn)
          return () => void itemListeners.delete(fn)
        }
      }
    })
    await opened('todo')
    broken = true
    await list('todo')
    expect(told).toEqual([])
    expect(logged.some((line) => line.includes('unreadable'))).toBe(true)
  })
})

describe('the builds a view and Compare draw', () => {
  const toldGood = (): Array<number | undefined> => states.map((one) => one.good)

  test('an ok build with no scene is told as one with nothing built, and nothing older is drawn in its place', async () => {
    await opened('todo')
    expect(builds.states(project.id)[0].empty).toBeUndefined()
    expect(builds.scene(project.id, 'todo')).not.toBeNull()
    await save('todo')
    await flush(300)
    await calls[0].end({ ok: true, verdict: 'Nothing to show yet' })
    expect(states.at(-1)).toMatchObject({ status: 'ok', number: 2, empty: true, stale: false })
    expect(builds.states(project.id)[0].empty).toBe(true)
    expect(builds.scene(project.id, 'todo')).toBeNull()
    // A build that fails after it says its own, and still draws nothing.
    await save('todo')
    await flush(300)
    await calls[1].end({ ok: false, verdict: 'broke' })
    expect(states.at(-1)).toMatchObject({ status: 'failed', stale: false })
    expect(states.at(-1)!.empty).toBeUndefined()
  })

  test('the window is told the newest good build whose folder is there, whatever has failed since', async () => {
    await opened('todo')
    expect(builds.states(project.id)[0].good).toBe(1)
    states.length = 0
    await save('todo')
    await flush(300)
    await calls[0].end({ ok: false, verdict: 'broke' })
    expect(toldGood()).not.toHaveLength(0)
    expect(toldGood().every((good) => good === 1)).toBe(true)
    await save('todo')
    await flush(300)
    await calls[1].end()
    expect(states.at(-1)!.good).toBe(3)
    rmSync(folderOf(3), { recursive: true })
    expect(builds.states(project.id)[0].good).toBeUndefined()
  })

  test('the scene of a build that is named is its own, and none once its folder is gone', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await calls[0].end(good({ scene: scene('b') }))
    await save('todo')
    await flush(300)
    await calls[1].end(good({ scene: scene('c') }))
    expect(builds.scene(project.id, 'todo', 2)).toEqual(sceneAt(2, 'b'))
    expect(builds.scene(project.id, 'todo', 3)).toEqual(sceneAt(3, 'c'))
    expect(builds.scene(project.id, 'todo', 9)).toBeNull()
    expect(builds.scene('another', 'todo', 2)).toBeNull()
    rmSync(folderOf(2), { recursive: true })
    expect(builds.scene(project.id, 'todo', 2)).toBeNull()
  })
})

describe('how an item stands, as a toolkit asks', () => {
  const counts = { error: 0, warning: 0, info: 0 }

  test('is idle for an item with no build, and for one that is not there', async () => {
    disk.set('todo', null)
    await list('todo')
    await builds.start(project)
    await flush()
    for (const id of ['todo', 'nothing', '../x']) expect(builds.standing(id)).toEqual({ item: id, status: 'idle', number: null, stale: false })
  })

  test('is the last record, with its counts', async () => {
    await opened('todo')
    expect(builds.standing('todo')).toEqual({ item: 'todo', status: 'ok', number: 1, stale: false, counts })
    await save('todo')
    await flush(300)
    await calls[0].end({ ok: false, verdict: 'no', problems: [{ message: 'broken' }] })
    expect(builds.standing('todo')).toEqual({ item: 'todo', status: 'failed', number: 2, stale: true, counts: { ...counts, error: 1 }, failed: { number: 2, verdict: 'no' } })
  })

  test('says the newest record that failed while the next build is on its way, until a good one', async () => {
    await opened('todo')
    expect(builds.standing('todo')).not.toHaveProperty('failed')
    await save('todo')
    await flush(300)
    await calls[0].end({ ok: false, verdict: 'no hole fits' })
    const failed = { number: 2, verdict: 'no hole fits' }
    await save('todo')
    expect(builds.standing('todo')).toMatchObject({ status: 'pending', number: 3, failed })
    await flush(300)
    expect(builds.standing('todo')).toMatchObject({ status: 'building', number: 3, failed })
    expect(states.at(-1)!.standing).toMatchObject({ status: 'building', failed })
    await calls[1].end()
    expect(builds.standing('todo')).toEqual({ item: 'todo', status: 'ok', number: 3, stale: false, counts })
    expect(states.at(-1)!.standing).not.toHaveProperty('failed')
  })

  test('is pending while a save settles, and building once the build runs', async () => {
    await opened('todo')
    await save('todo')
    expect(builds.standing('todo')).toEqual({ item: 'todo', status: 'pending', number: 2, stale: true })
    await flush(299)
    expect(builds.standing('todo').status).toBe('pending')
    await flush(1)
    expect(builds.standing('todo')).toEqual({ item: 'todo', status: 'building', number: 2, stale: true })
    await calls[0].end()
    expect(builds.standing('todo').status).toBe('ok')
  })

  test('is pending while a build waits its turn', async () => {
    await opened('a', 'b')
    kind.atOnce = 1
    await save('a')
    await save('b')
    await flush(300)
    expect(builds.standing('b')).toEqual({ item: 'b', status: 'pending', number: 2, stale: true })
  })

  test('is pending once a save has cancelled the build that runs, until the next one starts', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await save('todo')
    expect(builds.standing('todo')).toMatchObject({ status: 'pending', number: 2 })
    await flush(300)
    expect(builds.standing('todo')).toMatchObject({ status: 'pending', number: 2 })
    await calls[0].end()
    expect(builds.standing('todo')).toMatchObject({ status: 'building', number: 2 })
  })
})

describe('how an item stands, as the window is told it for a toolkit UI', () => {
  test('goes with each state, as a toolkit’s main side would be answered it', async () => {
    await opened('todo')
    expect(builds.states(project.id)[0].standing).toEqual(builds.standing('todo'))
    await save('todo')
    await flush(300)
    await calls[0].end()
    expect(states.at(-1)!.standing).toEqual(builds.standing('todo'))
    expect(states.at(-1)!.standing).toMatchObject({ status: 'ok', number: 2 })
  })

  test('is told when it alone changes: a save settling is pending before any build runs', async () => {
    await opened('todo')
    await save('todo')
    expect(states.at(-1)).toMatchObject({ item: 'todo', standing: { status: 'pending', number: 2 } })
    await flush(300)
    expect(states.at(-1)).toMatchObject({ status: 'building', standing: { status: 'building', number: 2 } })
  })

  test('is told when a build takes its place in the line behind another', async () => {
    await opened('a', 'b')
    kind.atOnce = 1
    await save('a')
    await flush(300)
    await save('b')
    await flush(300)
    expect(states.filter((one) => one.item === 'b').at(-1)!.standing).toMatchObject({ status: 'pending', number: 2 })
  })
})

describe('whether a record is of the sources as they are', () => {
  test('is true until a source changes, whether or not the change has been heard', async () => {
    await opened('todo')
    const [record] = builds.latest('todo')
    expect(await builds.current('todo', record)).toBe(true)
    disk.set('todo', { 'note.md': 'other' })
    expect(await builds.current('todo', record)).toBe(false)
    disk.set('todo', { ...record.sources, 'more.md': 'one more' })
    expect(await builds.current('todo', record)).toBe(false)
    disk.set('todo', { ...record.sources })
    expect(await builds.current('todo', record)).toBe(true)
  })

  test("reads by the item's kind", async () => {
    const asked: Array<[string, readonly string[]]> = []
    builds = makeBuilds({ sources: async (dir, globs) => (asked.push([dir, globs]), readDisk(dir, globs)) })
    await opened('todo')
    asked.length = 0
    await builds.current('todo', builds.latest('todo')[0])
    expect(asked).toEqual([[infoOf('todo').dir, ['*.md']]])
  })

  test('is false where it cannot be told: no folder, no read, an item nothing builds', async () => {
    let broken = false
    builds = makeBuilds({
      sources: async (dir, globs) => {
        if (broken) throw new Error('unreadable')
        return readDisk(dir, globs)
      }
    })
    await opened('todo')
    const [record] = builds.latest('todo')
    broken = true
    expect(await builds.current('todo', record)).toBe(false)
    expect(logged.some((line) => line.includes('unreadable'))).toBe(true)
    broken = false
    disk.set('todo', null)
    expect(await builds.current('todo', record)).toBe(false)
    disk.set('todo', { ...record.sources })
    expect(await builds.current('other', record)).toBe(false)
    await list()
    expect(await builds.current('todo', record)).toBe(false)
  })
})

describe("a hold of an item's turn", () => {
  /** A `fn` for a hold that ends when the test says. */
  function held(): { fn: (signal: AbortSignal) => Promise<string>; ran: number; signal?: AbortSignal; end(value?: string): Promise<void>; fail(e: Error): Promise<void> } {
    let resolve!: (value: string) => void
    let reject!: (e: Error) => void
    const one = {
      ran: 0,
      signal: undefined as AbortSignal | undefined,
      fn: (signal: AbortSignal) => {
        one.ran++
        one.signal = signal
        return new Promise<string>((yes, no) => ((resolve = yes), (reject = no)))
      },
      end: async (value = 'done') => {
        resolve(value)
        await flush()
      },
      fail: async (e: Error) => {
        reject(e)
        await flush()
      }
    }
    return one
  }
  /** How a promise has ended, if it has. */
  function ending(promise: Promise<unknown>): { said?: string } {
    const how: { said?: string } = {}
    void promise.then(
      (value) => (how.said = `resolved ${String(value)}`),
      (e: Error) => (how.said = `rejected ${e.message}`)
    )
    return how
  }

  test('runs at once where nothing runs, answers what fn answers, and takes no number and leaves no record', async () => {
    await opened('todo')
    const one = held()
    const how = ending(builds.hold('todo', one.fn))
    await flush()
    expect(one.ran).toBe(1)
    expect(builds.standing('todo')).toMatchObject({ status: 'ok', number: 1 })
    expect(builds.underWay(project.id)).toEqual([])
    await one.end('measured')
    expect(how.said).toBe('resolved measured')
    expect(numbers()).toEqual([1])
    expect(states).toEqual([])
  })

  test('rejects as fn does, thrown or rejected, and gives the turn up', async () => {
    await opened('todo')
    await expect(builds.hold('todo', () => { throw new Error('at once') })).rejects.toThrow('at once')
    const one = held()
    const how = ending(builds.hold('todo', one.fn))
    await flush()
    await one.fail(new Error('later'))
    expect(how.said).toBe('rejected later')
    await save('todo')
    await flush(300)
    expect(calls).toHaveLength(1)
  })

  test('has a build that comes meanwhile wait, which is on its way until then', async () => {
    await opened('todo')
    const one = held()
    void builds.hold('todo', one.fn)
    await flush()
    await save('todo')
    await flush(60_000)
    expect(calls).toHaveLength(0)
    expect(one.signal!.aborted).toBe(false)
    expect(builds.standing('todo')).toMatchObject({ status: 'pending', number: 2 })
    expect(builds.underWay(project.id)).toEqual([{ item: 'todo', number: 2, startedAt: null }])
    await one.end()
    expect(calls.map((c) => c.number)).toEqual([2])
  })

  test('waits for the build that runs', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    const one = held()
    void builds.hold('todo', one.fn)
    await flush(60_000)
    expect(one.ran).toBe(0)
    await calls[0].end()
    expect(one.ran).toBe(1)
    expect(numbers()).toEqual([1, 2])
  })

  test('waits for a cancelled build to end, and goes before the build that settles after it was asked for', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    const one = held()
    void builds.hold('todo', one.fn)
    await save('todo')
    await flush(300)
    expect(one.ran).toBe(0)
    await calls[0].end()
    expect([one.ran, calls.length]).toEqual([1, 1])
    await one.end()
    expect(calls).toHaveLength(2)
  })

  test('goes behind a build that waited before it was asked for', async () => {
    await opened('todo')
    const first = held()
    void builds.hold('todo', first.fn)
    await flush()
    await save('todo')
    await flush(300)
    const second = held()
    void builds.hold('todo', second.fn)
    await first.end()
    expect([calls.length, second.ran]).toEqual([1, 0])
    await calls[0].end()
    expect(second.ran).toBe(1)
  })

  test('two of one item run one after another', async () => {
    await opened('todo')
    const [first, second] = [held(), held()]
    void builds.hold('todo', first.fn)
    void builds.hold('todo', second.fn)
    await flush()
    expect([first.ran, second.ran]).toEqual([1, 0])
    await first.end()
    expect(second.ran).toBe(1)
  })

  test("counts against the kind's atOnce, as a build does", async () => {
    await opened('a', 'b')
    kind.atOnce = 1
    const one = held()
    void builds.hold('a', one.fn)
    await save('b')
    await flush(300)
    expect(calls).toHaveLength(0)
    await one.end()
    expect(calls.map((c) => c.item.id)).toEqual(['b'])
    const next = held()
    void builds.hold('a', next.fn)
    await flush()
    expect(next.ran).toBe(0)
    await calls[0].end()
    expect(next.ran).toBe(1)
  })

  test('leaves the others to build where the kind has no atOnce', async () => {
    await opened('a', 'b')
    void builds.hold('a', held().fn)
    await save('b')
    await flush(300)
    expect(calls.map((c) => c.item.id)).toEqual(['b'])
  })

  test('is ended at 2 minutes: its signal aborts, it rejects in words, and the turn is free', async () => {
    await opened('todo')
    const one = held()
    const how = ending(builds.hold('todo', one.fn))
    await flush()
    await save('todo')
    await flush(TURN_HOLD_MS - 1)
    expect([TURN_HOLD_MS, how.said, one.signal!.aborted, calls.length]).toEqual([120_000, undefined, false, 0])
    await flush(1)
    expect([how.said, one.signal!.aborted, calls.length]).toEqual(["rejected todo's hold took more than 2 minutes.", true, 1])
    // What fn comes to after that changes nothing.
    await one.end()
    await calls[0].end()
    expect(numbers()).toEqual([1, 2])
  })

  test('has its 2 minutes from when it starts, not from when it is asked for', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    const one = held()
    const how = ending(builds.hold('todo', one.fn))
    await flush(TURN_HOLD_MS + 1000)
    expect(how.said).toBeUndefined()
    await calls[0].end()
    await flush(TURN_HOLD_MS - 1)
    expect(how.said).toBeUndefined()
  })

  test('is refused for an item that is not built, and with no project open', async () => {
    const one = held()
    await expect(builds.hold('todo', one.fn)).rejects.toThrow('todo is not built, so it has no turn to hold.')
    await opened('todo')
    await expect(builds.hold('other', one.fn)).rejects.toThrow('other is not built, so it has no turn to hold.')
    expect(one.ran).toBe(0)
  })

  test.each([
    ['is removed', () => list()],
    ['project is closed', async () => (void builds.stop(), void (await flush()))]
  ])('that waits when its item %s is refused, and never runs', async (_what, go) => {
    await opened('todo')
    await save('todo')
    await flush(300)
    const one = held()
    const how = ending(builds.hold('todo', one.fn))
    await go()
    expect(how.said).toBe('rejected todo is not built any more, so its turn was not held.')
    await calls[0].end()
    expect(one.ran).toBe(0)
  })

  test('that runs when its item is removed has its signal aborted, and the kind is told once it has ended', async () => {
    const told: string[] = []
    kind.forget = (item) => void told.push(item.id)
    await opened('todo')
    const one = held()
    const how = ending(builds.hold('todo', one.fn))
    await flush()
    gone.set('todo', 'removed')
    await list()
    expect([one.signal!.aborted, how.said, told]).toEqual([true, undefined, []])
    await one.end('left')
    expect([how.said, told]).toEqual(['resolved left', ['todo']])
  })
})

describe('the folder of a build', () => {
  const building = async (): Promise<Call> => {
    await opened('todo')
    await save('todo', 'new')
    await flush(300)
    return calls[0]
  }

  test("is the build's own under its toolkit's storage, there and empty before `build` runs, and kept by its record", async () => {
    mkdirSync(folderOf(1), { recursive: true })
    writeFileSync(join(folderOf(1), 'left'), 'by a run that was killed')
    await list('todo')
    await builds.start(project)
    await flush()
    expect([calls[0].out, calls[0].found]).toEqual([folderOf(1), []])
    writeFileSync(join(calls[0].out, 'made'), 'x')
    await calls[0].end()
    expect(records()).toMatchObject([{ number: 1, kept: true }])
    expect(builds.out('todo', 1)).toBe(folderOf(1))
    expect(await folders()).toEqual([1])
    expect(readdirSync(folderOf(1))).toEqual(['made'])
  })

  test('a failed build has one too, and so has one that threw and one that did not end in time', async () => {
    const call = await building()
    await call.end({ ok: false, verdict: 'no' })
    await save('todo')
    await flush(300)
    await calls[1].fail(new Error('boom'))
    await save('todo')
    await flush(300)
    await flush(BUILD_TIMEOUT_MS)
    expect(records().map((r) => [r.number, r.status, r.kept])).toEqual([[1, 'ok', true], [2, 'failed', true], [3, 'failed', true], [4, 'failed', true]])
  })

  test('that of a cancelled build is deleted, and the next of its number finds an empty one', async () => {
    const first = await building()
    writeFileSync(join(first.out, 'half'), 'x')
    await save('todo', 'newer')
    await first.end()
    expect(existsSync(first.out)).toBe(false)
    await flush(300)
    expect([calls[1].out, calls[1].found]).toEqual([first.out, []])
    await calls[1].end()
    expect(await folders()).toEqual([1, 2])
  })

  test('that of a build whose item goes while it runs is deleted', async () => {
    const call = await building()
    await list()
    await call.end()
    expect(await folders()).toEqual([1])
  })

  test('that of a build whose item has gone before the list was heard is deleted', async () => {
    const call = await building()
    listed = []
    await call.end()
    expect(await folders()).toEqual([1])
  })

  test('a build of a closed project that ends late does not delete the folder of the one that took its number', async () => {
    const left = await building()
    await builds.stop()
    await builds.start(project)
    await flush()
    expect(calls.map((c) => c.number)).toEqual([2, 2])
    writeFileSync(join(calls[1].out, 'mine'), 'x')
    await left.end()
    await builds.writing()
    expect(readdirSync(calls[1].out)).toEqual(['mine'])
    await calls[1].end()
    expect(records().at(-1)).toMatchObject({ number: 2, kept: true })
  })

  test('where it cannot be made the build fails with why, and the kind is not called', async () => {
    mkdirSync(join(temp, 'elsewhere'))
    mkdirSync(join(project.dir, '.molda'))
    symlinkSync(join(temp, 'elsewhere'), join(project.dir, '.molda', 'kit'))
    await list('todo')
    await builds.start(project)
    await flush()
    expect(calls).toHaveLength(0)
    expect(records()).toMatchObject([{ number: 1, status: 'failed', kept: false }])
    expect(records()[0].verdict).toContain('is a link')
    expect(readdirSync(join(temp, 'elsewhere'))).toEqual([])
  })

  test('the folders past the newest 5 records go as builds land, but the newest good one', async () => {
    await opened('todo')
    for (let n = 2; n <= 9; n++) {
      await save('todo')
      await flush(300)
      await calls.splice(0)[0].end({ ok: false, verdict: 'no' })
    }
    expect(await folders()).toEqual([1, 5, 6, 7, 8, 9])
    expect(records().map((r) => r.kept)).toEqual([true, false, false, false, true, true, true, true, true])
    expect([builds.out('todo', 1), builds.out('todo', 2), builds.out('todo', 99)]).toEqual([folderOf(1), null, null])
  })

  test('a scene is drawn only while the folder of its build is there', async () => {
    await opened('todo')
    expect(builds.scene(project.id, 'todo')).toEqual(sceneAt(1))
    await save('todo')
    await flush(300)
    await calls[0].end({ ok: false, verdict: 'no' })
    expect(builds.state('todo').stale).toBe(true)
    rmSync(folderOf(1), { recursive: true })
    expect(builds.scene(project.id, 'todo')).toBeNull()
    expect(builds.state('todo').stale).toBe(false)
    expect(builds.standing('todo').stale).toBe(false)
    expect(records()[0]).toMatchObject({ kept: false })
  })

  test.each([
    ['with a scene', good()],
    ['with nothing to draw', good({ scene: null })]
  ])('one deleted by hand, of the newest good build %s, is built once when the project opens', async (_what, answer) => {
    await list('todo')
    await builds.start(project)
    await flush()
    await calls.splice(0)[0].end(answer)
    await builds.stop()
    rmSync(folderOf(1), { recursive: true })
    builds = makeBuilds()
    await builds.start(project)
    await flush()
    expect(calls.map((c) => c.number)).toEqual([2])
    await calls[0].end(answer)
    await flush(10_000)
    expect(calls).toHaveLength(1)
  })

  test('a record from before builds had folders is built once when the project opens', async () => {
    mkdirSync(join(project.dir, '.molda', 'builds'), { recursive: true })
    const old = { item: 'todo', number: 4, status: 'ok', startedAt: '', endedAt: '', verdict: 'old', problems: [], sources: { 'note.md': 'todo 1' }, scene: null }
    writeFileSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'), `${JSON.stringify(old)}\n`)
    await list('todo')
    await builds.start(project)
    await flush()
    expect(calls.map((c) => c.number)).toEqual([5])
  })
})

describe('the sources are hashed again when `build` returns', () => {
  const building = async (): Promise<Call> => {
    await opened('todo')
    await save('todo', 'new')
    await flush(300)
    return calls[0]
  }
  /** A source changes and no watcher has said so yet. */
  const unheard = (text: string): void => void disk.set('todo', { 'note.md': text })

  test.each([
    ['an answer', (call: Call) => call.end()],
    ['a failed answer', (call: Call) => call.end({ ok: false, verdict: 'half a file' })],
    ['an error', (call: Call) => call.fail(new Error('half a file'))]
  ])('after %s, a difference is a cancel: no record, the folder deleted, and built again', async (_what, ends) => {
    const call = await building()
    unheard('newer')
    await ends(call)
    expect(numbers()).toEqual([1])
    // Told as of any cancelled build, so that a toolkit that holds what it made can let it go.
    expect(call.signal.aborted).toBe(true)
    expect(existsSync(call.out)).toBe(false)
    expect(builds.state('todo')).toMatchObject({ status: 'cancelled', number: 2 })
    await flush(299)
    expect(calls).toHaveLength(1)
    await flush(1)
    expect(calls.map((c) => c.number)).toEqual([2, 2])
    await calls[1].end()
    expect(records().at(-1)).toMatchObject({ number: 2, sources: { 'note.md': 'newer' } })
    await flush(10_000)
    expect(calls).toHaveLength(2)
  })

  test('the watcher that hears of it later makes no second build', async () => {
    const call = await building()
    unheard('newer')
    await call.end()
    await flush(100)
    hear!('todo')
    await flush(300)
    expect(calls).toHaveLength(2)
  })

  test('a folder that has gone is a difference, and nothing is built of what is not there', async () => {
    const call = await building()
    disk.set('todo', null)
    await call.end()
    await flush(1000)
    expect([numbers(), calls.length]).toEqual([[1], 1])
  })

  test('where they cannot be read again, the build is recorded', async () => {
    let broken = false
    builds = makeBuilds({
      sources: async (dir, globs) => {
        if (broken) throw new Error('no')
        return readDisk(dir, globs)
      }
    })
    const call = await building()
    broken = true
    await call.end()
    expect(numbers()).toEqual([1, 2])
  })

  test('a save heard while they are read again cancels the build', async () => {
    let release: (() => void) | null = null
    let gated = false
    builds = makeBuilds({
      sources: async (dir, globs) => {
        const read = await readDisk(dir, globs)
        if (gated) await new Promise<void>((done) => (release = done))
        return read
      }
    })
    const call = await building()
    gated = true
    await call.end()
    expect(numbers()).toEqual([1])
    gated = false
    await save('todo', 'newer')
    release!()
    await flush(300)
    expect([numbers(), calls.map((c) => c.number)]).toEqual([[1], [2, 2]])
  })

  test('a build out of time is recorded, whatever its sources are by then', async () => {
    await building()
    unheard('newer')
    await flush(BUILD_TIMEOUT_MS)
    expect(numbers()).toEqual([1, 2])
  })
})

describe("a build's problems", () => {
  const ended = async (answer: Partial<BuildAnswer>): Promise<BuildRecord> => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await calls[0].end(good(answer))
    return records().at(-1)!
  }
  const placed = (data: unknown) => [{ message: 'here', at: { view: 'todo/text', data } }]

  test('are kept whole, with severity, code, ref and place, and counted', async () => {
    const problems = [
      { message: 'a', severity: 'warning' as const, code: 'W1', ref: 'todo/line' },
      { message: 'b', at: { view: 'todo/text', data: { line: 3, gone: undefined } } },
      { message: 'c', severity: 'info' as const }
    ]
    const record = await ended({ problems })
    expect(record.problems).toStrictEqual([problems[0], { message: 'b', at: { view: 'todo/text', data: { line: 3 } } }, problems[2]])
    expect(record).toMatchObject({ status: 'ok', counts: { error: 1, warning: 1, info: 1 } })
    await builds.writing()
    const line = readFileSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'), 'utf8').trim().split('\n').at(-1)!
    expect((JSON.parse(line) as BuildRecord).problems).toStrictEqual(record.problems)
  })

  test('a severity the contract has none of is an error', async () => {
    const record = await ended({ problems: [{ message: 'a', severity: 'fatal' as 'error' }] })
    expect(record.problems).toStrictEqual([{ message: 'a' }])
    expect(record.counts).toEqual({ error: 1, warning: 0, info: 0 })
  })

  test('are counted before the record is cut to 100 of them', async () => {
    const of = (count: number, severity?: 'warning' | 'info') =>
      Array.from({ length: count }, (_, i) => ({ message: `${severity ?? 'error'} ${i}`, ...(severity ? { severity } : {}) }))
    const record = await ended({ problems: [...of(3), ...of(110, 'warning'), ...of(7, 'info')] })
    expect(record.problems).toHaveLength(100)
    expect(record.counts).toEqual({ error: 3, warning: 110, info: 7 })
    expect(builds.state('todo')).toMatchObject({ counts: { error: 3, warning: 110, info: 7 } })
    await builds.writing()
    const line = readFileSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'), 'utf8').trim().split('\n').at(-1)!
    expect((JSON.parse(line) as BuildRecord).counts).toEqual(record.counts)
  })

  test('are none for an answer that cannot be kept, however many it had', async () => {
    const record = await ended({ problems: Array.from({ length: 120 }, () => ({ message: 'a' })), data: 'x'.repeat(70_000) })
    expect(record).toMatchObject({ status: 'failed', problems: [], counts: { error: 0, warning: 0, info: 0 } })
  })

  test('the counts stand in the state of the item', async () => {
    await ended({ problems: [{ message: 'a' }, { message: 'b', severity: 'warning' }] })
    expect(builds.state('todo')).toMatchObject({ status: 'ok', counts: { error: 1, warning: 1, info: 0 } })
  })

  // The two quotes of a string are two of its bytes, and `é` is two bytes.
  test.each([
    ['of 4 KB', 'x'.repeat(4 * 1024 - 2)],
    ['that is null', null]
  ])("a place's data %s is kept", async (_what, data) => {
    expect((await ended({ problems: placed(data) })).problems[0].at).toEqual({ view: 'todo/text', data })
  })

  test.each([
    ['a byte over 4 KB', 'x'.repeat(4 * 1024 - 1), 'Kit answered a problem with more than 4 KB of data in its place'],
    ['over in bytes and not in characters', 'é'.repeat(2 * 1024), 'Kit answered a problem with more than 4 KB of data in its place'],
    ['a big integer', { n: 1n }, "Kit answered a problem whose place's data is not JSON"],
    ['not there', undefined, "Kit answered a problem whose place's data is not JSON"]
  ])("a place's data %s fails the build, with words", async (_what, data, verdict) => {
    const record = await ended({ problems: placed(data) })
    expect(record).toMatchObject({ status: 'failed', verdict, problems: [] })
    expect(record).not.toHaveProperty('scene')
  })
})

describe("a build's data", () => {
  const ended = async (answer: Partial<BuildAnswer>): Promise<BuildRecord> => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await calls[0].end(good(answer))
    return records().at(-1)!
  }

  test('is kept in the record, as JSON holds it, here and in the file', async () => {
    const record = await ended({ data: { parts: ['a'], gone: undefined, at: new Date('2026-01-01T00:00:00.000Z') } })
    expect(record.data).toStrictEqual({ parts: ['a'], at: '2026-01-01T00:00:00.000Z' })
    await builds.writing()
    const line = readFileSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'), 'utf8').trim().split('\n').at(-1)!
    expect((JSON.parse(line) as BuildRecord).data).toStrictEqual(record.data)
  })

  test.each([null, 0, false, ''])('may be %j', async (data) => {
    expect((await ended({ data })).data).toBe(data)
  })

  test('a build that answers none has none', async () => {
    expect(await ended({})).not.toHaveProperty('data')
  })

  // The two quotes of a string are two of its bytes, and `é` is two bytes.
  test.each([
    ['of 64 KB', 'x'.repeat(64 * 1024 - 2)],
    ['of 64 KB in characters of two bytes', 'é'.repeat(32 * 1024 - 1)]
  ])('%s is kept', async (_what, data) => {
    expect(await ended({ data })).toMatchObject({ status: 'ok', data })
  })

  test.each([
    ['a byte over', 'x'.repeat(64 * 1024 - 1)],
    ['over in bytes and not in characters', 'é'.repeat(32 * 1024)]
  ])('%s fails the build', async (_what, data) => {
    const record = await ended({ data })
    expect(record).toMatchObject({ status: 'failed', verdict: 'Kit answered more than 64 KB of data', problems: [] })
    expect(record).not.toHaveProperty('data')
    expect(record).not.toHaveProperty('scene')
  })

  test.each([
    ['a function', () => 1],
    ['a big integer', { n: 1n }],
    ['a circle', (() => { const a: Record<string, unknown> = {}; a.a = a; return a })()]
  ])('that is no JSON, as %s, fails the build', async (_what, data) => {
    expect(await ended({ data })).toMatchObject({ status: 'failed', verdict: 'Kit answered data that is not JSON' })
  })
})

describe('the files of a scene are inside the folder of its build', () => {
  const answered = async (made: (out: string) => Partial<SceneContent>): Promise<BuildRecord> => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await calls[0].end(good({ scene: { ...scene(), ...made(calls[0].out) } }))
    return records().at(-1)!
  }

  test("and the space the build said its .glb is in is kept with them, in the record and in what is drawn", async () => {
    expect(await answered(() => ({ space: 'gltf' }))).toMatchObject({ status: 'ok', scene: { space: 'gltf' } })
    expect(builds.scene(project.id, 'todo')).toMatchObject({ space: 'gltf' })
  })

  test('anywhere inside it', async () => {
    expect(await answered((out) => ({ glb: join(out, 'a', 'b.glb') }))).toMatchObject({ status: 'ok' })
  })

  test.each<[string, (out: string) => Partial<SceneContent>]>([
    ["in the toolkit's storage", () => ({ glb: join(project.dir, '.molda', 'kit', 'todo', 'a.glb') })],
    ['in the folder of another build', () => ({ refs: join(folderOf(1), 'a.json') })],
    ['out of it by its words', (out) => ({ glb: `${out}/../1/a.glb` })],
    ['the folder itself', (out) => ({ glb: out })]
  ])('one %s fails the build, with words', async (_what, made) => {
    const record = await answered(made)
    expect(record).toMatchObject({ status: 'failed', verdict: "Kit named a scene file outside the build's folder." })
    expect(record).not.toHaveProperty('scene')
    expect(builds.scene(project.id, 'todo')).toEqual(sceneAt(1))
  })

  test('a path that is not whole is outside it', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    kind.build = async () => good()
    await calls[0].end({ ok: false, verdict: 'x' })
    await save('todo')
    await flush(300)
    expect(records().at(-1)).toMatchObject({ status: 'failed', verdict: "Kit named a scene file outside the build's folder." })
  })
})

describe("a build's card picture", () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>'
  const WORDS = 'Kit answered a card picture that is no PNG or SVG of 1 MiB or less.'
  /** The call ends with the answer; the files of its card are looked at on the disk, which no fake clock waits for. */
  const ending = async (call: Call, answer: unknown): Promise<void> => {
    const before = records().length
    await call.end(answer)
    await vi.waitFor(() => expect(records().length).toBe(before + 1))
    await builds.writing()
  }
  const answered = async (file: string | ((out: string) => string), more: Partial<BuildAnswer> = {}, text: string | null = SVG): Promise<BuildRecord> => {
    await opened('todo')
    await save('todo')
    await flush(300)
    const out = calls[0].out
    const path = typeof file === 'string' ? join(out, file) : file(out)
    if (text !== null && path.startsWith(out)) writeFileSync(path, text)
    await ending(calls[0], good({ ...more, card: path }))
    return records().at(-1)!
  }

  test('a good one is kept in the record as a path in the folder, and read again from the file', async () => {
    expect(await answered('card.svg')).toMatchObject({ status: 'ok', card: 'card.svg' })
    await builds.stop()
    builds = makeBuilds()
    await builds.start(project)
    await flush()
    expect(records().at(-1)).toMatchObject({ status: 'ok', card: 'card.svg' })
    expect(readFileSync(join(project.dir, '.molda', 'builds', 'todo.jsonl'), 'utf8')).toContain('"card":"card.svg"')
  })

  test('one in a folder of the build is written with /', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    mkdirSync(join(calls[0].out, 'pics'))
    writeFileSync(join(calls[0].out, 'pics', 'card.svg'), SVG)
    await ending(calls[0], good({ card: join(calls[0].out, 'pics', 'card.svg') }))
    expect(records().at(-1)).toMatchObject({ status: 'ok', card: 'pics/card.svg' })
  })

  test('the window is told it as a path under .molda, of the newest good build, and none for a build that answered none', async () => {
    const first = (await answered('card.svg')).number
    expect(builds.states(project.id)[0]).toMatchObject({ good: first, card: `kit/builds/todo/${first}/card.svg` })
    await save('todo')
    await flush(300)
    await ending(calls[1], good())
    expect(builds.states(project.id)[0]).toMatchObject({ good: first + 1 })
    expect(builds.states(project.id)[0]).not.toHaveProperty('card')
  })

  test('is not told when the build is not good', async () => {
    const first = (await answered('card.svg')).number
    await save('todo')
    await flush(300)
    await ending(calls[1], { ok: false, verdict: 'broke' })
    expect(builds.states(project.id)[0]).toMatchObject({ status: 'failed', good: first, card: `kit/builds/todo/${first}/card.svg` })
  })

  test.each<[string, (out: string) => string, string]>([
    ['outside the folder', (out) => join(out, '..', 'card.svg'), "Kit named a card picture outside the build's folder."],
    ['a file that is not there', (out) => join(out, 'none.svg'), WORDS],
    ['a gif', (out) => join(out, 'card.gif'), WORDS]
  ])('one that is %s fails the build with words', async (_what, path, verdict) => {
    const record = await answered(path, {}, null)
    expect(record).toMatchObject({ status: 'failed', verdict })
    expect(record).not.toHaveProperty('card')
    expect(builds.states(project.id)[0]).not.toHaveProperty('card')
  })

  test('null is no card: the build is good and has none', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await ending(calls[0], { ...good(), card: null })
    expect(records().at(-1)).toMatchObject({ status: 'ok' })
    expect(records().at(-1)).not.toHaveProperty('card')
    expect(builds.states(project.id)[0]).not.toHaveProperty('card')
  })

  test('an empty path fails the build with the card words, not as an answer that could not be read', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    await ending(calls[0], { ...good(), card: '' })
    expect(records().at(-1)).toMatchObject({ status: 'failed', verdict: WORDS })
  })

  test('a type its extension does not say fails the build', async () => {
    expect(await answered('card.png')).toMatchObject({ status: 'failed', verdict: WORDS })
  })

  test('an SVG over 1 MiB fails the build', async () => {
    expect(await answered('card.svg', {}, SVG + ' '.repeat(1024 * 1024))).toMatchObject({ status: 'failed', verdict: WORDS })
  })

  test('a failed build answering one keeps none, and its card is not looked at', async () => {
    await opened('todo')
    await save('todo')
    await flush(300)
    writeFileSync(join(calls[0].out, 'card.svg'), SVG)
    await ending(calls[0], { ok: false, verdict: 'broke', card: join(calls[0].out, 'card.svg') })
    expect(records().at(-1)).toMatchObject({ status: 'failed', verdict: 'broke' })
    expect(records().at(-1)).not.toHaveProperty('card')
  })
})

describe('a kind that draws nothing', () => {
  const WORDS = 'Kit draws nothing for note, and its build answered a scene.'
  const ended = async (answer: (out: string) => unknown): Promise<BuildRecord> => {
    kind.drawsNothing = true
    await list('todo')
    await builds.start(project)
    await flush()
    await calls[0].end(answer(calls[0].out) as BuildAnswer)
    return records().at(-1)!
  }

  test('a good build that answers no scene is good, and the window is not told it is empty', async () => {
    expect(await ended(() => ({ ok: true, verdict: 'counted' }))).toMatchObject({ status: 'ok', verdict: 'counted' })
    expect(builds.states(project.id)[0]).toMatchObject({ status: 'ok', good: 1 })
    expect(builds.states(project.id)[0]).not.toHaveProperty('empty')
    expect(states.at(-1)).not.toHaveProperty('empty')
  })

  test('a scene of null is none', async () => {
    expect(await ended(() => ({ ok: true, verdict: 'counted', scene: null }))).toMatchObject({ status: 'ok' })
  })

  test('one that answers a scene fails, in words, and keeps none', async () => {
    const record = await ended(() => good())
    expect(record).toMatchObject({ status: 'failed', verdict: WORDS })
    expect(record).not.toHaveProperty('scene')
  })

  test('one that answers alternates fails the same way', async () => {
    const record = await ended((out) => ({
      ok: true,
      verdict: 'x',
      alternates: [{ name: 'flat', label: 'As printed', content: { glb: join(out, 'flat.glb'), version: 'flat' } }]
    }))
    expect(record).toMatchObject({ status: 'failed', verdict: WORDS })
    expect(record).not.toHaveProperty('alternates')
  })

  test('a kind that draws something still has its good build told empty when it answers no scene', async () => {
    await list('todo')
    await builds.start(project)
    await flush()
    await calls[0].end({ ok: true, verdict: 'x' })
    expect(builds.states(project.id)[0]).toMatchObject({ status: 'ok', empty: true })
  })
})

describe('an item whose build reads other items', () => {
  /** What each reader reads, by its id. */
  let readsOf: Map<string, string[]>
  let reader: KindDef

  beforeEach(() => {
    readsOf = new Map()
    reader = { ...fakeKind(), reads: async (item) => ({ items: readsOf.get(item.id) ?? [] }) }
  })

  /** Lists these items: `null` is one that reads nothing, and a list is what a reader reads. */
  async function lists(spec: Record<string, string[] | null>): Promise<void> {
    listed = Object.entries(spec).map(([id, read]) => {
      if (read) readsOf.set(id, read)
      if (!disk.has(id)) disk.set(id, { 'note.md': `${id} 1` })
      // A kind of its own: its turns are counted apart.
      return { item: read ? { ...infoOf(id), kind: 'reading' } : infoOf(id), kind: read ? reader : kind }
    })
    for (const listener of itemListeners) listener()
    await flush()
  }

  /** The calls of `build` not yet ended, taken by the test that ends them. */
  const call = (id: string): Call => {
    const at = calls.findLastIndex((one) => one.item.id === id)
    if (at < 0) throw new Error(`no build of ${id} was called`)
    return calls.splice(at, 1)[0]
  }
  const ids = (): string[] => calls.map((one) => one.item.id)

  /** The project opened with these items, and every build ended well until none is on its way. */
  async function start(spec: Record<string, string[] | null>): Promise<void> {
    await lists(spec)
    await builds.start(project)
    await finish()
    states.length = 0
  }
  async function finish(): Promise<void> {
    for (let i = 0; i < 20; i++) {
      await flush(SETTLE_MS)
      for (const one of calls.splice(0)) await one.end()
    }
  }
  /** A source of the item is saved, and the build it starts ends well. */
  async function rebuilt(id: string, answer?: unknown): Promise<void> {
    await save(id)
    await flush(SETTLE_MS)
    await call(id).end(answer ?? good())
  }
  const failure = (): BuildAnswer => ({ ok: false, verdict: 'broke' })
  const standing = (id: string): ReturnType<Builds['standing']> => builds.standing(id)

  test("is built after its read item's good build, handed that build, and its record says its number", async () => {
    await lists({ a: null, s1: ['a'] })
    await builds.start(project)
    await flush()
    expect(ids()).toEqual(['a'])
    expect(builds.state('s1')).toMatchObject({ status: 'idle', waitsFor: ['a'] })
    expect(standing('s1')).toMatchObject({ status: 'pending', waitsFor: ['a'] })
    await call('a').end()
    await flush(SETTLE_MS)
    const one = call('s1')
    expect(one.reads).toEqual({ a: { number: 1, out: folderOf(1, 'a') } })
    expect(Object.isFrozen(one.reads)).toBe(true)
    await one.end()
    expect(records('s1')).toHaveLength(1)
    expect(records('s1')[0]).toMatchObject({ status: 'ok', reads: { a: 1 } })
    expect(records('a')[0]).not.toHaveProperty('reads')
    expect(builds.state('s1')).not.toHaveProperty('waitsFor')
    await flush(10_000)
    expect(calls).toEqual([])
  })

  test('is built again after each new good build of the item it reads, and one build for each', async () => {
    await start({ a: null, s1: ['a'] })
    await rebuilt('a')
    await flush(SETTLE_MS)
    const one = call('s1')
    expect(one.reads.a.number).toBe(2)
    await one.end()
    await flush(10_000)
    expect(calls).toEqual([])
    expect(numbers('s1')).toEqual([1, 2])
  })

  test('a build of it that runs is cancelled when the item it reads lands a good build, and it is built once more', async () => {
    await start({ a: null, s1: ['a'] })
    await save('s1')
    await flush(SETTLE_MS)
    const first = call('s1')
    await rebuilt('a')
    expect(first.signal.aborted).toBe(true)
    await first.end()
    await flush(SETTLE_MS)
    const second = call('s1')
    expect([second.number, second.reads.a.number]).toEqual([first.number, 2])
    await second.end()
    await flush(10_000)
    expect(calls).toEqual([])
    expect(numbers('s1')).toEqual([1, 2])
    expect(records('s1')[1].reads).toEqual({ a: 2 })
  })

  test('a failed build of the item it reads cancels nothing and builds nothing', async () => {
    await start({ a: null, s1: ['a'] })
    await save('s1')
    await flush(SETTLE_MS)
    const one = call('s1')
    await save('a')
    await flush(SETTLE_MS)
    await call('a').end(failure())
    expect(one.signal.aborted).toBe(false)
    await one.end()
    expect(records('s1').at(-1)).toMatchObject({ number: 2, status: 'ok', reads: { a: 1 } })
    await flush(10_000)
    expect(calls).toEqual([])
  })

  test('three good builds of an item it reads while it waits give one build of it, of the last', async () => {
    await start({ a: null, b: null, s1: ['a', 'b'] })
    await save('b')
    await flush(SETTLE_MS)
    const slow = call('b')
    for (let i = 0; i < 3; i++) await rebuilt('a')
    await flush(10_000)
    expect(calls).toEqual([])
    expect(builds.state('s1').waitsFor).toEqual(['b'])
    await slow.end(failure())
    await flush(SETTLE_MS)
    const one = call('s1')
    expect(one.reads).toMatchObject({ a: { number: 4 }, b: { number: 1 } })
    await one.end()
    await flush(10_000)
    expect(calls).toEqual([])
    expect(numbers('s1')).toEqual([1, 2])
  })

  test('asked resolves once the kind of an item just listed has said what it reads, so what it is placed with is known', async () => {
    await start({ a: null })
    let answer!: () => void
    const said = new Promise<void>((resolve) => (answer = resolve))
    reader.reads = async () => (await said, { items: ['a'], placedWith: 'a' })
    // As `Items.create` does: the list has changed, and the reply is made in the same turn.
    listed = [...listed, { item: { ...infoOf('s1'), kind: 'reading' }, kind: reader }]
    disk.set('s1', { 'note.md': 's1 1' })
    for (const listener of itemListeners) listener()
    let waited = false
    const asked = builds.asked(project.id, 's1').then(() => void (waited = true))
    await flush()
    expect([waited, builds.placedWith(project.id, 's1')]).toEqual([false, null])
    answer()
    await asked
    expect(builds.placedWith(project.id, 's1')).toBe('a')
  })

  test('asked resolves at once for an item that reads nothing, and for a project that is not open', async () => {
    await start({ a: null })
    await expect(builds.asked(project.id, 'a')).resolves.toBeUndefined()
    await expect(builds.asked('p9', 'a')).resolves.toBeUndefined()
  })

  test('one that waits takes no turn of its kind', async () => {
    reader.atOnce = 1
    await start({ a: null, b: null, s1: ['a'], s2: ['b'] })
    await save('a')
    await flush(SETTLE_MS)
    const slow = call('a')
    await save('s1')
    await save('s2')
    await flush(SETTLE_MS)
    expect(ids()).toEqual(['s2'])
    expect(builds.state('s1').waitsFor).toEqual(['a'])
    expect(builds.underWay(project.id).find((one) => one.item === 's1')).toMatchObject({ startedAt: null, waitsFor: ['a'] })
    await call('s2').end()
    await slow.end()
    await flush(SETTLE_MS)
    expect(ids()).toEqual(['s1'])
  })

  describe("a fault of its own is a failed build the host records, which takes a number", () => {
    const hostFailure = (verdict: string) => ({
      status: 'failed',
      verdict,
      problems: [{ message: verdict, severity: 'error', code: 'reads' }],
      counts: { error: 1, warning: 0, info: 0 },
      kept: false
    })

    test('an item it reads that is removed, and it is built again when that one is back', async () => {
      await start({ a: null, s1: ['a'] })
      disk.set('a', { 'note.md': 'a 1' })
      await lists({ s1: ['a'] })
      await flush(SETTLE_MS)
      await flush(10_000)
      expect(calls).toEqual([])
      expect(numbers('s1')).toEqual([1, 2])
      const record = records('s1')[1]
      expect(record).toMatchObject(hostFailure('Not built: it reads a, which is not in the project'))
      expect(record.sources).toEqual({ 'note.md': 's1 1' })
      expect(record).not.toHaveProperty('scene')
      expect(record).not.toHaveProperty('reads')
      expect(existsSync(folderOf(2, 's1'))).toBe(false)
      // The last good scene stays drawn.
      expect(builds.state('s1')).toMatchObject({ status: 'failed', number: 2, stale: true })
      // Another change of the list records it no more.
      for (const listener of itemListeners) listener()
      await flush(10_000)
      expect(numbers('s1')).toEqual([1, 2])
      await lists({ a: null, s1: ['a'] })
      await finish()
      expect(records('s1').at(-1)).toMatchObject({ number: 3, status: 'ok' })
    })

    test('an item of a kind that does not build', async () => {
      kind = { kind: 'note', name: 'Note' }
      await start({ a: null, s1: ['a'] })
      expect(records('s1')).toHaveLength(1)
      expect(records('s1')[0]).toMatchObject(hostFailure('Not built: it reads a, which is of a kind that does not build'))
    })

    test('a circle, which both its items say, until one of them reads out of it', async () => {
      await start({ s1: ['s2'], s2: ['s1'] })
      expect(records('s1').at(-1)).toMatchObject(hostFailure('Not built: it reads itself, through s1, s2, s1'))
      expect(records('s2').at(-1)).toMatchObject(hostFailure('Not built: it reads itself, through s2, s1, s2'))
      expect(numbers('s1')).toEqual([1])
      expect(numbers('s2')).toEqual([1])
      readsOf.set('s2', [])
      await save('s2')
      await finish()
      expect(records('s2').at(-1)).toMatchObject({ status: 'ok', number: 2 })
      expect(records('s1').at(-1)).toMatchObject({ status: 'ok', number: 2, reads: { s2: 2 } })
    })

    test('a circle made by a change of one of them is said by both, though the other did not change', async () => {
      await start({ s1: ['s2'], s2: [] })
      readsOf.set('s2', ['s1'])
      await save('s2')
      await finish()
      await flush(10_000)
      expect(records('s2').at(-1)).toMatchObject(hostFailure('Not built: it reads itself, through s2, s1, s2'))
      expect(records('s1').at(-1)).toMatchObject(hostFailure('Not built: it reads itself, through s1, s2, s1'))
      expect([numbers('s1'), numbers('s2')]).toEqual([[1, 2], [1, 2]])
      expect(calls).toEqual([])
    })

    test("a `reads` that throws or is too slow, in its words, and it is asked again at the next change", async () => {
      let answer: () => Promise<{ items: string[] }> = async () => {
        throw new Error('reads.txt is not there')
      }
      reader = { ...fakeKind(), reads: () => answer() }
      await start({ s1: [] })
      expect(records('s1')[0]).toMatchObject(hostFailure('Not built: reads.txt is not there'))
      answer = () => new Promise(() => {})
      await save('s1')
      await flush(SETTLE_MS + 3999)
      expect(numbers('s1')).toEqual([1])
      expect(builds.underWay(project.id)).toMatchObject([{ item: 's1', startedAt: null }])
      await flush(1)
      await flush(0)
      expect(records('s1')[1]).toMatchObject(hostFailure('Not built: Kit did not say what it reads in 4 s'))
      answer = async () => ({ items: [] })
      await rebuilt('s1')
      expect(records('s1')[2]).toMatchObject({ status: 'ok' })
    })

    test('opened again with the fault as it was, no new record is made', async () => {
      await start({ s1: ['nowhere'] })
      await builds.stop()
      builds = makeBuilds()
      await builds.start(project)
      await flush(10_000)
      expect(numbers('s1')).toEqual([1])
    })

    test("it takes no turn of its kind's atOnce", async () => {
      reader.atOnce = 1
      await start({ a: null, s1: ['a'] })
      await save('s1')
      await flush(SETTLE_MS)
      const slow = call('s1')
      await lists({ a: null, s1: ['a'], s2: ['nowhere'] })
      await flush(SETTLE_MS)
      expect(records('s2')).toHaveLength(1)
      expect(slow.signal.aborted).toBe(false)
      await slow.end()
    })
  })

  describe('a cause outside it leaves it blocked: no record, no number, and nothing on its way', () => {
    const isBlocked = (words: string): void => {
      expect(builds.state('s1').blocked).toBe(words)
      expect(standing('s1').blocked).toBe(words)
      expect(builds.underWay(project.id).filter((one) => one.item === 's1')).toEqual([])
      expect(builds.blocked(project.id)).toEqual([{ item: 's1', words }])
    }

    test('an item read with no good build and none on its way, whose first good build clears it and builds the reader', async () => {
      await lists({ a: null, s1: ['a'] })
      await builds.start(project)
      await flush()
      await call('a').end(failure())
      await flush(10_000)
      expect(calls).toEqual([])
      expect(records('s1')).toEqual([])
      isBlocked('Not built: a has no good build yet')
      expect(states.filter((one) => one.item === 's1').at(-1)).toMatchObject({ status: 'idle', number: null, blocked: 'Not built: a has no good build yet' })
      await save('a')
      expect(builds.state('s1')).not.toHaveProperty('blocked')
      expect(builds.state('s1').waitsFor).toEqual(['a'])
      expect(states.filter((one) => one.item === 's1').at(-1)).toMatchObject({ waitsFor: ['a'] })
      await flush(SETTLE_MS)
      await call('a').end()
      await flush(SETTLE_MS)
      await call('s1').end()
      expect(numbers('s1')).toEqual([1])
      expect(builds.state('s1')).not.toHaveProperty('blocked')
      expect(builds.blocked(project.id)).toEqual([])
    })

    test.each([
      ['off', "Not built: a's toolkit is off in this project"],
      ['not-loaded', "Not built: a's toolkit is not loaded"]
    ] as const)("the read item's toolkit %s, cleared when it is back, and the reader built then", async (why, words) => {
      await start({ a: null, s1: ['a'] })
      away.set('a', why)
      await lists({ s1: ['a'] })
      await flush(10_000)
      expect(calls).toEqual([])
      expect(numbers('s1')).toEqual([1])
      isBlocked(words)
      expect(builds.state('s1')).toMatchObject({ status: 'ok', number: 1 })
      away.delete('a')
      await lists({ a: null, s1: ['a'] })
      await flush(SETTLE_MS)
      expect(ids()).toEqual(['s1'])
      expect(builds.state('s1')).not.toHaveProperty('blocked')
      await call('s1').end()
      await flush(10_000)
      expect(calls).toEqual([])
      expect(numbers('s1')).toEqual([1, 2])
    })

    test('a save while blocked leaves it blocked, with no record', async () => {
      await start({ a: null, s1: ['a'] })
      away.set('a', 'off')
      await lists({ s1: ['a'] })
      await save('s1')
      await flush(10_000)
      expect(calls).toEqual([])
      expect(numbers('s1')).toEqual([1])
      isBlocked("Not built: a's toolkit is off in this project")
    })
  })

  test('the folder of a build it was handed stays until it has returned, and is pruned after', async () => {
    await start({ a: null, s1: ['a'] })
    await save('s1')
    await flush(SETTLE_MS)
    const one = call('s1')
    for (let i = 0; i < 6; i++) await rebuilt('a')
    // Cancelled by the first of them, and not yet returned.
    expect(one.signal.aborted).toBe(true)
    await builds.writing()
    expect(await folders('a')).toEqual([1, 3, 4, 5, 6, 7])
    await one.end()
    await flush(SETTLE_MS)
    // The build that follows it may need it still: the item has no record of a later one.
    expect(await folders('a')).toEqual([1, 3, 4, 5, 6, 7])
    await call('s1').end()
    await flush()
    expect(await folders('a')).toEqual([3, 4, 5, 6, 7])
  })

  describe('while a build of it is due, the folders its last builds read are kept', () => {
    /** `s2` has the one turn of the readers, and `s1`, which last read `a #1`, waits for it. */
    async function waiting(): Promise<Call> {
      reader.atOnce = 1
      await start({ a: null, b: null, s1: ['a'], s2: ['b'] })
      await save('s2')
      await flush(SETTLE_MS)
      return call('s2')
    }

    test('through any number of builds of what it reads, and while the build runs; then they go', async () => {
      const other = await waiting()
      for (let i = 0; i < 6; i++) await rebuilt('a')
      await flush(10_000)
      expect(ids()).toEqual([])
      expect(await folders('a')).toEqual([1, 3, 4, 5, 6, 7])
      await other.end()
      await flush(SETTLE_MS)
      const one = call('s1')
      expect(one.reads.a.number).toBe(7)
      expect(await folders('a')).toEqual([1, 3, 4, 5, 6, 7])
      await one.end()
      await flush()
      expect(await folders('a')).toEqual([3, 4, 5, 6, 7])
    })

    test('that of its newest good build too, where a later one failed', async () => {
      reader.atOnce = 1
      await start({ a: null, b: null, s1: ['a'], s2: ['b'] })
      await rebuilt('a')
      await flush(SETTLE_MS)
      await call('s1').end(failure())
      await save('s2')
      await flush(SETTLE_MS)
      call('s2')
      for (let i = 0; i < 6; i++) await rebuilt('a')
      expect(await folders('a')).toEqual([1, 2, 4, 5, 6, 7, 8])
    })

    test('that of a build that was cancelled, which left no record', async () => {
      reader.atOnce = 1
      await start({ a: null, b: null, s1: ['a'], s2: ['b'] })
      await rebuilt('a')
      await flush(SETTLE_MS)
      const first = call('s1')
      expect(first.reads.a.number).toBe(2)
      // `s2` joins the line first, so it has the turn once the cancelled one gives it up.
      await save('s2')
      await flush(SETTLE_MS)
      await rebuilt('a')
      await first.end()
      await flush(SETTLE_MS)
      call('s2')
      for (let i = 0; i < 6; i++) await rebuilt('a')
      expect((await folders('a')).slice(0, 3)).toEqual([1, 2, 5])
    })

    test('and none once nothing is due: after the person cancels it, or the item goes', async () => {
      reader.long = true
      await start({ a: null, s1: ['a'] })
      await save('s1')
      await flush(SETTLE_MS)
      const one = call('s1')
      expect(isHeld(folderOf(1, 'a'))).toBe(true)
      builds.cancel(project.id, 's1')
      await one.end()
      expect(isHeld(folderOf(1, 'a'))).toBe(false)
      await save('s1')
      expect(isHeld(folderOf(1, 'a'))).toBe(true)
      await lists({ a: null })
      expect(isHeld(folderOf(1, 'a'))).toBe(false)
    })
  })

  test('opened with a record that read an older build, it is built again, and that record is not current', async () => {
    await start({ a: null, s1: ['a'] })
    const record = records('s1')[0]
    expect(await builds.current('s1', record)).toBe(true)
    await builds.stop()
    // `a` is built with no reader there to hear of it.
    builds = makeBuilds()
    await lists({ a: null })
    await builds.start(project)
    await flush()
    await rebuilt('a')
    await builds.stop()
    builds = makeBuilds()
    reader.reads = async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      return { items: ['a'] }
    }
    await lists({ a: null, s1: ['a'] })
    // Not waited for: it resolves once the reader has said what it reads.
    void builds.start(project)
    await flush()
    expect(await builds.current('s1', record)).toBe(false)
    expect(await builds.changedSince(project.id, record)).toBe(false)
    await flush(1000)
    expect(ids()).toEqual(['s1'])
    expect(calls[0].reads.a.number).toBe(2)
  })

  test('opened with nothing changed, nothing is built', async () => {
    await start({ a: null, s1: ['a'], s2: ['s1'] })
    await builds.stop()
    builds = makeBuilds()
    await builds.start(project)
    await flush(10_000)
    expect(calls).toEqual([])
  })

  test('opened with both to build, the reader of a reader is built once each, after what it reads', async () => {
    await start({ a: null, s1: ['a'], s2: ['s1'] })
    await builds.stop()
    disk.set('a', { 'note.md': 'newer' })
    builds = makeBuilds()
    await builds.start(project)
    await flush()
    const order: string[] = []
    for (let i = 0; i < 10; i++) {
      await flush(SETTLE_MS)
      for (const one of calls.splice(0)) {
        order.push(one.item.id)
        await one.end()
      }
    }
    expect(order).toEqual(['a', 's1', 's2'])
  })

  test('says which item one is placed with, and says each time that is another', async () => {
    let on: string | undefined = 'a'
    let broken = false
    reader.reads = async () => {
      if (broken) throw new Error('no')
      return { items: ['a', 'b'], ...(on ? { placedWith: on } : {}) }
    }
    const told: Array<string | null> = []
    builds = makeBuilds({ placedWithChanged: () => void told.push(builds.placedWith(project.id, 's1')) })
    await start({ a: null, b: null, s1: ['a', 'b'] })
    expect([builds.placedWith(project.id, 's1'), builds.placedWith(project.id, 'a'), builds.placedWith('p9', 's1')]).toEqual(['a', null, null])
    expect(told).toEqual(['a'])
    // Asked again, as at each change of the items, and answering the same says nothing.
    for (const listener of itemListeners) listener()
    await rebuilt('s1')
    expect(told).toEqual(['a'])
    on = 'b'
    await save('s1')
    await finish()
    expect(told).toEqual(['a', 'b'])
    broken = true
    await save('s1')
    await finish()
    expect(told).toEqual(['a', 'b', null])
    expect(builds.placedWith(project.id, 's1')).toBeNull()
  })

  test('its build for a new good build of what it reads is by `reads`, as is the record of a fault of its own', async () => {
    await start({ a: null, s1: ['a'] })
    await rebuilt('a')
    await finish()
    expect(records('s1').at(-1)!.cause).toEqual({ by: 'reads' })
    // The item it reads goes: the failure the host records.
    await lists({ s1: ['a'] })
    await finish()
    expect(records('s1').at(-1)).toMatchObject({ status: 'failed', problems: [{ code: 'reads' }], cause: { by: 'reads' } })
  })

  test('opened with a fault of its own, the record the host makes is by `reads` too', async () => {
    await start({ s1: ['nowhere'] })
    expect(records('s1')[0]).toMatchObject({ status: 'failed', cause: { by: 'reads' } })
  })

  test('opened with a record that read an older build, it is built because the project was opened', async () => {
    await start({ a: null, s1: ['a'] })
    await rebuilt('a')
    // Before the reader is built again.
    await builds.stop()
    calls.splice(0)
    await builds.start(project)
    await finish()
    expect(records('s1').at(-1)!.cause).toEqual({ by: 'open' })
  })

  test('what the kind answers as `reads` of its record is dropped', async () => {
    await start({ a: null })
    await rebuilt('a', { ...good(), reads: { b: 4 } })
    expect(records('a').at(-1)).not.toHaveProperty('reads')
  })

  test('the reader fixture: a note is built with the numbers of the notes its `reads.txt` names', async () => {
    const fixture = (await import(pathToFileURL(join(__dirname, '../../../test/fixtures/toolkits/reader/main.mjs')).href)) as { activate(host: unknown): void }
    let note!: KindDef
    fixture.activate({ items: { registerKind: (def: KindDef) => void (note = def) } })
    vi.useRealTimers()
    for (const [id, words] of [['a', ''], ['s1', 'a\n']]) {
      mkdirSync(join(project.dir, id))
      writeFileSync(join(project.dir, id, 'reads.txt'), words)
    }
    listed = [{ item: infoOf('a'), kind: note }, { item: infoOf('s1'), kind: note }]
    builds = makeBuilds({ sources: undefined, keep: undefined })
    await builds.start(project)
    await vi.waitFor(() => expect(builds.latest('s1')[0]).toMatchObject({ status: 'ok', verdict: 'Read a #1.', reads: { a: 1 } }), { timeout: 10_000 })
    expect(JSON.parse(readFileSync(join(folderOf(1, 's1'), 'handed.json'), 'utf8'))).toEqual(['a #1'])
  })

  describe('a reader that waits to be asked (`onChange: wait`)', () => {
    /** What each reader answers as its `onChange`, by its id; none for one not named. */
    let onChange: Map<string, unknown>

    beforeEach(() => {
      onChange = new Map()
      const plain = reader
      reader = {
        ...plain,
        reads: async (item) => {
          const said = onChange.has(item.id) ? { onChange: onChange.get(item.id) as 'build' | 'wait' } : {}
          return { items: readsOf.get(item.id) ?? [], ...said }
        }
      }
    })

    /** Opens the project with `s1` reading `a`, waiting, both built. */
    async function waiting(): Promise<void> {
      onChange.set('s1', 'wait')
      await start({ a: null, s1: ['a'] })
      expect(numbers('s1')).toEqual([1])
    }

    test('a waiting reader is not built again by a good build of what it reads', async () => {
      await waiting()
      await rebuilt('a')
      await rebuilt('a')
      await flush(10_000)
      expect(calls).toEqual([])
      expect(numbers('s1')).toEqual([1])
      expect(records('s1')[0].reads).toEqual({ a: 1 })
    })

    test('its running build is not cancelled, and ends on what it read', async () => {
      await waiting()
      await save('s1')
      await flush(SETTLE_MS)
      const running = call('s1')
      expect(running.reads.a.number).toBe(1)
      for (let i = 0; i < 3; i++) await rebuilt('a')
      expect(running.signal.aborted).toBe(false)
      await running.end()
      expect(records('s1').at(-1)).toMatchObject({ number: 2, status: 'ok', reads: { a: 1 } })
      await flush(10_000)
      expect(calls).toEqual([])
      expect(builds.state('s1').behind).toEqual(['a'])
    })

    test('it is still built for its own source, a request and as a new item', async () => {
      await waiting()
      await rebuilt('a')
      await save('s1')
      await flush(SETTLE_MS)
      const own = call('s1')
      expect(own.reads.a.number).toBe(2)
      await own.end()
      await rebuilt('a')
      builds.request('s1', 'request', { by: 'person' })
      await flush(SETTLE_MS)
      const asked = call('s1')
      expect(asked.reads.a.number).toBe(3)
      await asked.end()
      expect(records('s1').at(-1)).toMatchObject({ cause: { by: 'person' } })
      onChange.set('s2', 'wait')
      await lists({ a: null, s1: ['a'], s2: ['a'] })
      await flush(SETTLE_MS)
      await call('s2').end()
      expect(records('s2')).toEqual([expect.objectContaining({ number: 1, status: 'ok', reads: { a: 3 } })])
      await flush(10_000)
      expect(calls).toEqual([])
    })

    test('a new waiting reader whose read item has no good build yet is built once that one has one', async () => {
      onChange.set('s1', 'wait')
      await lists({ a: null, s1: ['a'] })
      await builds.start(project)
      await flush()
      expect(builds.state('s1')).toMatchObject({ waitsFor: ['a'] })
      await call('a').end()
      await flush(SETTLE_MS)
      await call('s1').end()
      expect(records('s1')).toEqual([expect.objectContaining({ number: 1, reads: { a: 1 } })])
    })

    test('behind names the item until the reader builds', async () => {
      onChange.set('s1', 'wait')
      await start({ a: null, b: null, s1: ['a', 'b'] })
      expect(records('s1')[0].reads).toEqual({ a: 1, b: 1 })
      expect(builds.state('s1')).not.toHaveProperty('behind')
      expect(standing('s1')).not.toHaveProperty('behind')
      states.length = 0
      await rebuilt('a')
      await flush(10_000)
      expect(builds.state('s1').behind).toEqual(['a'])
      expect(standing('s1').behind).toEqual(['a'])
      expect(builds.states(project.id).find((one) => one.item === 's1')).toMatchObject({ behind: ['a'], standing: { behind: ['a'] } })
      expect(states.filter((one) => one.item === 's1').at(-1)).toMatchObject({ behind: ['a'] })
      // A failed build of the other names nothing more.
      await rebuilt('b', failure())
      await rebuilt('b')
      expect(builds.state('s1').behind).toEqual(['a', 'b'])
      // While the reader builds, it is behind still; once it lands, it is not.
      await save('s1')
      await flush(SETTLE_MS)
      const one = call('s1')
      expect(builds.state('s1').behind).toEqual(['a', 'b'])
      await one.end()
      expect(builds.state('s1')).not.toHaveProperty('behind')
      expect(standing('s1')).not.toHaveProperty('behind')
      expect(states.filter((one) => one.item === 's1').at(-1)).not.toHaveProperty('behind')
    })

    test('behind names too an item it reads now that its good build did not read, once that one has a good build', async () => {
      await waiting()
      await lists({ a: null, b: null, s1: ['a', 'b'] })
      await flush(SETTLE_MS)
      // b is new: until it has a good build there is nothing it is behind.
      expect(builds.state('s1')).not.toHaveProperty('behind')
      await call('b').end()
      await flush(10_000)
      expect(numbers('s1')).toEqual([1])
      expect(builds.state('s1').behind).toEqual(['b'])
      expect(standing('s1').behind).toEqual(['b'])
      expect(states.filter((one) => one.item === 's1').at(-1)).toMatchObject({ behind: ['b'] })
      // The record's first, then the new ones.
      await rebuilt('a')
      expect(builds.state('s1').behind).toEqual(['a', 'b'])
      // Read no longer, it is named no longer.
      await lists({ a: null, b: null, s1: ['a'] })
      await flush(10_000)
      expect(builds.state('s1').behind).toEqual(['a'])
    })

    test('a waiting reader that is behind is not built when the project opens again', async () => {
      await waiting()
      await rebuilt('a')
      await builds.stop()
      builds = makeBuilds()
      await builds.start(project)
      await flush(10_000)
      expect(calls).toEqual([])
      expect(numbers('s1')).toEqual([1])
      expect(builds.state('s1').behind).toEqual(['a'])
    })

    test('a waiting reader whose read item is switched off and on again is not built for it', async () => {
      await waiting()
      away.set('a', 'off')
      await lists({ s1: ['a'] })
      await flush(10_000)
      expect(builds.state('s1').blocked).toBeUndefined()
      away.delete('a')
      await lists({ a: null, s1: ['a'] })
      await flush(10_000)
      expect(calls).toEqual([])
      expect(numbers('s1')).toEqual([1])
    })

    test('a reader with no onChange, or with build, behaves as before', async () => {
      onChange.set('s2', 'build')
      await start({ a: null, s1: ['a'], s2: ['a'] })
      await save('s1')
      await flush(SETTLE_MS)
      const running = call('s1')
      await rebuilt('a')
      expect(running.signal.aborted).toBe(true)
      await running.end()
      expect(builds.state('s1')).not.toHaveProperty('behind')
      expect(builds.state('s2')).not.toHaveProperty('behind')
      await finish()
      expect(numbers('s1')).toEqual([1, 2])
      expect(numbers('s2')).toEqual([1, 2])
      expect(records('s2').at(-1)!.reads).toEqual({ a: 2 })
    })

    test("an onChange that is neither word is the reader's own fault", async () => {
      onChange.set('s1', 'later')
      await start({ a: null, s1: ['a'] })
      expect(records('s1').at(-1)).toMatchObject({
        status: 'failed',
        verdict: "Not built: Kit answered an onChange that is neither 'build' nor 'wait'",
        problems: [{ code: 'reads' }],
        kept: false
      })
    })
  })
})

describe('a long build that runs when its project is left', () => {
  let say: (line: string, fraction?: number) => void
  let told: Array<[string, string]>
  let heard: BuildRecord[]
  let marks: Array<BuildMark | null>

  beforeEach(() => {
    const plain = fakeKind()
    told = []
    heard = []
    marks = []
    kind = {
      ...plain,
      long: true,
      forget: (item, why) => void told.push([item.id, why]),
      build: (item, ctx) => {
        say = ctx.progress
        marks.push(buildMark())
        return plain.build!(item, ctx)
      }
    }
    builds.onRecord((_projectId, record) => void heard.push(record))
  })

  /** The item opened and built, and a second build of it under way, saying what it does. */
  async function running(): Promise<Call> {
    await opened('todo')
    await save('todo')
    await flush(SETTLE_MS)
    say('solving', 0.5)
    heard.length = 0
    return calls.shift()!
  }

  test('goes on to its end, and its record is written, with nobody of the window or the checks told', async () => {
    const call = await running()
    states.length = 0
    await builds.leave()
    expect(call.signal.aborted).toBe(false)
    expect(closed).toBe(1)
    expect(builds.awayBuilds()).toEqual([
      expect.objectContaining({ projectId: project.id, dir: project.dir, project: 'lamp', item: 'todo', number: 2, progress: expect.objectContaining({ line: 'solving', fraction: 0.5 }) })
    ])
    expect(builds.awayBuilds()[0]).not.toHaveProperty('ended')
    await call.end(good({ verdict: 'solved' }))
    expect(await onDisk()).toEqual([1, 2])
    expect(heard).toEqual([])
    expect(states).toEqual([])
    expect(builds.awayBuilds()).toEqual([expect.objectContaining({ item: 'todo', number: 2, ended: expect.objectContaining({ status: 'ok', verdict: 'solved' }) })])
    // Nothing more starts for it.
    await flush(60_000)
    expect(calls).toEqual([])
  })

  test('a build that is not long is aborted as before, with no record', async () => {
    const quick: KindDef = { ...fakeKind(), kind: 'sketch' }
    listed = [{ item: infoOf('todo'), kind }, { item: { ...infoOf('other'), kind: 'sketch' }, kind: quick }]
    disk.set('todo', { 'note.md': 'todo 1' })
    disk.set('other', { 'note.md': 'other 1' })
    await builds.start(project)
    await flush()
    const [long, short] = [calls.find((one) => one.item.id === 'todo')!, calls.find((one) => one.item.id === 'other')!]
    await builds.leave()
    expect([long.signal.aborted, short.signal.aborted]).toEqual([false, true])
    expect(builds.awayBuilds().map((one) => one.item)).toEqual(['todo'])
    await short.end()
    await long.end()
    expect(await onDisk('todo')).toEqual([1])
    expect(existsSync(join(project.dir, '.molda', 'builds', 'other.jsonl'))).toBe(false)
  })

  test('nothing is kept when no long build runs', async () => {
    await opened('todo')
    await builds.leave()
    expect(builds.awayBuilds()).toEqual([])
  })

  test('the kind is told to let the item go once the build has ended, not before', async () => {
    const call = await running()
    await builds.leave()
    await flush(60_000)
    expect(told).toEqual([])
    await call.end()
    await flush()
    expect(told).toEqual([['todo', 'closed']])
  })

  test('a source that changed while it was away cancels it as it returns: no record, and the mark says why', async () => {
    const call = await running()
    await builds.leave()
    disk.set('todo', { 'note.md': 'changed meanwhile' })
    await call.end()
    await flush(60_000)
    expect(await onDisk()).toEqual([1])
    expect(calls).toEqual([])
    expect(builds.awayBuilds()).toEqual([
      expect.objectContaining({ item: 'todo', number: 2, ended: expect.objectContaining({ status: 'stopped', why: 'a source changed while it built' }) })
    ])
  })

  test('the person may cancel it from the Projects room: no record, and no mark', async () => {
    const call = await running()
    await builds.leave()
    const cancelled: unknown[] = []
    builds.onCancel((projectId, item, number) => void cancelled.push([projectId, item, number]))
    builds.cancel(project.id, 'todo')
    expect(call.signal.aborted).toBe(true)
    expect(cancelled).toEqual([[project.id, 'todo', 2]])
    await call.end()
    expect(await onDisk()).toEqual([1])
    expect(builds.awayBuilds()).toEqual([])
    expect(() => builds.cancel(project.id, 'todo')).toThrow('No build of todo is running.')
  })

  test('opened again while it runs, it is the same build, shown with its progress, and is never started a second time', async () => {
    const call = await running()
    await builds.leave()
    states.length = 0
    await builds.start(project)
    await flush(60_000)
    expect(calls).toEqual([])
    expect(builds.awayBuilds()).toEqual([])
    expect(builds.state('todo')).toMatchObject({ status: 'building', number: 2, long: true, progress: expect.objectContaining({ line: 'solving' }) })
    expect(builds.underWay(project.id)).toEqual([expect.objectContaining({ item: 'todo', number: 2, long: true })])
    await call.end()
    expect(heard.map((one) => one.number)).toEqual([2])
    expect(numbers()).toEqual([1, 2])
    expect(await onDisk()).toEqual([1, 2])
    // It is the open project's again: nothing lets the item go, and a change builds it.
    expect(told).toEqual([])
    await save('todo')
    await flush(SETTLE_MS)
    expect(calls.map((one) => one.number)).toEqual([3])
  })

  test('opened again after it ended, its record is there, the mark is gone, and nothing builds that need not', async () => {
    const call = await running()
    await builds.leave()
    await call.end()
    expect(builds.awayBuilds()).toHaveLength(1)
    await builds.start(project)
    await flush(60_000)
    expect(builds.awayBuilds()).toEqual([])
    expect(calls).toEqual([])
    expect(builds.state('todo')).toMatchObject({ status: 'ok', number: 2 })
  })

  test('opened again after a change cancelled it, it is built again', async () => {
    const call = await running()
    await builds.leave()
    disk.set('todo', { 'note.md': 'changed meanwhile' })
    await call.end()
    await builds.start(project)
    await flush()
    expect(calls.map((one) => one.number)).toEqual([2])
  })

  test('left twice, it still goes on', async () => {
    const call = await running()
    await builds.leave()
    await builds.leave()
    expect(call.signal.aborted).toBe(false)
    expect(builds.awayBuilds()).toHaveLength(1)
  })

  test('a quit ends it, with no record', async () => {
    const call = await running()
    await builds.leave()
    await builds.stop()
    expect(call.signal.aborted).toBe(true)
    await call.end()
    expect(await onDisk()).toEqual([1])
    expect(builds.awayBuilds()).toEqual([])
  })

  test('its toolkit unloaded meanwhile ends it, and the mark says why', async () => {
    let registered: KindDef | undefined = kind
    builds = makeBuilds({ kindOf: () => registered })
    builds.onRecord((_projectId, record) => void heard.push(record))
    const call = await running()
    await builds.leave()
    registered = undefined
    for (const listener of itemListeners) listener()
    await flush()
    expect(call.signal.aborted).toBe(true)
    await call.end()
    expect(await onDisk()).toEqual([1])
    expect(builds.awayBuilds()).toEqual([expect.objectContaining({ ended: expect.objectContaining({ status: 'stopped', why: 'its toolkit was unloaded' }) })])
  })

  test('who listens is told as it goes away, of its progress, and as it ends', async () => {
    const call = await running()
    let changes = 0
    builds.onAway(() => void changes++)
    const ended: unknown[] = []
    builds.onAwayEnded((one) => void ended.push([one.item, one.ended?.status]))
    await builds.leave()
    expect(changes).toBe(1)
    say('meshing', 0.75)
    await flush(1000)
    expect(changes).toBe(2)
    expect(builds.awayBuilds()[0].progress).toMatchObject({ line: 'meshing', fraction: 0.75 })
    await call.end({ ok: false, verdict: 'did not converge' })
    expect(ended).toEqual([['todo', 'failed']])
    expect(changes).toBe(3)
    expect(builds.awayBuilds()[0].ended).toMatchObject({ status: 'failed', verdict: 'did not converge' })
  })

  test('a build of the same kind in the next project waits behind it, and says for what and where', async () => {
    kind.atOnce = 1
    const constant: NonNullable<BuildsDeps['sources']> = async (_dir, _globs, _keep, shared) => ({ sources: { 'note.md': 'same' }, shared: shared ? {} : {}, skipped: [] })
    builds = makeBuilds({ sources: constant, keep: (_project, item, globs, shared) => constant(item.dir, globs, undefined, shared) })
    await list('todo')
    await builds.start(project)
    await flush()
    const first = calls.shift()!
    await builds.leave()
    const lamp = project
    project = { id: 'p1', dir: join(temp, 'desk'), name: 'desk' }
    mkdirSync(project.dir)
    await list('solve')
    await builds.start(project)
    await flush()
    expect(calls).toEqual([])
    expect(builds.state('solve')).toMatchObject({ waitsAway: { item: 'todo', project: 'lamp' } })
    expect(builds.states(project.id)[0]).toMatchObject({ waitsAway: { item: 'todo', project: 'lamp' } })
    states.length = 0
    await first.end()
    expect(calls.map((one) => [one.item.id, one.project.id])).toEqual([['solve', 'p1']])
    expect(builds.state('solve')).not.toHaveProperty('waitsAway')
    expect(states.some((one) => one.item === 'solve' && one.status === 'building')).toBe(true)
    expect(builds.awayBuilds()).toEqual([expect.objectContaining({ projectId: lamp.id, ended: expect.objectContaining({ status: 'ok' }) })])
  })

  test('stopping its toolkit stops it too, as a change of where the engines run does', async () => {
    const call = await running()
    await builds.leave()
    builds.stopToolkit('another', 'kit')
    expect(call.signal.aborted).toBe(true)
    await call.end()
    expect(builds.awayBuilds()).toEqual([])
  })

  test('the project folders of builds that go on, and the long builds a quit would lose', async () => {
    await running()
    await builds.leave()
    expect(builds.awayDirs()).toEqual([project.dir])
    expect(builds.awayLost()).toEqual([expect.objectContaining({ item: 'todo', number: 2, progress: expect.objectContaining({ line: 'solving' }) })])
  })

  test('what it reads of its project is the project as it was left, its records as they are now; nothing once none goes on', async () => {
    const frame = { position: [1, 2, 3], rotation: [0, 0, 0] } as Frame
    builds = makeBuilds({ frameOf: (_project, itemId) => (itemId === 'todo' ? frame : null), kindOf: () => kind })
    const call = await running()
    expect(builds.awayView(project.id)).toBeUndefined()
    await builds.leave()
    const view = builds.awayView(project.id)!
    expect(view.project).toEqual(project)
    expect(view.items.map((one) => one.id)).toEqual(['todo'])
    expect(view.frame('todo')).toEqual(frame)
    expect(view.latest('todo').map((one) => one.number)).toEqual([1])
    expect(view.out('todo', 1)).toBe(folderOf(1))
    expect(view.standing('todo')).toEqual(expect.objectContaining({ status: 'building', number: 2, stale: false, progress: expect.objectContaining({ line: 'solving' }) }))
    expect(await view.current('todo', view.latest('todo')[0])).toBe(false)
    await call.end(good())
    expect(builds.awayView(project.id)).toBeUndefined()
  })

  test('how an item stands as it was left says its newest record that failed, while the next build goes on (SDK 1.4)', async () => {
    builds = makeBuilds({ kindOf: () => kind })
    const first = await running()
    await first.end({ ok: false, verdict: 'did not converge' })
    await save('todo')
    await flush(SETTLE_MS)
    const call = calls.shift()!
    await builds.leave()
    const failed = { number: 2, verdict: 'did not converge' }
    expect(builds.awayView(project.id)!.standing('todo')).toMatchObject({ status: 'building', number: 3, failed })
    await call.end(good())
  })

  test('the frames it reads were read while the project was open, as they stood after its last change, not at the leave', async () => {
    const at = (x: number): Frame => ({ position: [x, 0, 0], rotation: [0, 0, 0] })
    let open = true
    let x = 1
    builds = makeBuilds({
      frameOf: () => {
        // As `Items.frame` does once the project has been dropped, which it has by the leave.
        if (!open) throw new Error('no project is open')
        return at(x)
      },
      kindOf: () => kind
    })
    await running()
    // Placed again: the items' change is heard.
    x = 2
    for (const fn of itemListeners) fn()
    await flush()
    open = false
    await builds.leave()
    expect(builds.awayView(project.id)!.frame('todo')).toEqual(at(2))
  })

  test('a change of the items heard while the project closes, before the leave, loses nothing: the build goes on with its real frames', async () => {
    const at: Frame = { position: [7, 8, 9], rotation: [0, 0, 0] }
    let open = true
    builds = makeBuilds({
      isOpen: () => open,
      frameOf: () => {
        if (!open) throw new Error('no project is open')
        return at
      },
      kindOf: () => kind
    })
    const call = await running()
    // The close has begun: the project is no longer the open one, and its items are listed no more, as `Items` does.
    open = false
    const was = listed
    listed = []
    for (const fn of itemListeners) fn()
    await flush()
    expect(call.signal.aborted).toBe(false)
    await builds.leave()
    listed = was
    expect(builds.awayBuilds()).toEqual([expect.objectContaining({ item: 'todo', number: 2 })])
    expect(builds.awayView(project.id)!.items.map((item) => item.id)).toEqual(['todo'])
    expect(builds.awayView(project.id)!.frame('todo')).toEqual(at)
    await call.end()
    expect(await onDisk()).toEqual([1, 2])
  })

  test("its run carries its project's mark, which what it calls reads", async () => {
    await running()
    expect(marks.at(-1)).toEqual({ project: { id: project.id, dir: project.dir } })
  })

  test('the long builds that an open of another project would leave going, with their toolkits', async () => {
    await running()
    const other = { id: 'p9', dir: join(temp, 'desk'), name: 'desk' }
    expect(builds.goingOnWith(other.id)).toEqual([expect.objectContaining({ projectId: project.id, item: 'todo', number: 2, toolkit: 'kit', progress: expect.objectContaining({ line: 'solving' }) })])
    // Opening the open one again leaves nothing.
    expect(builds.goingOnWith(project.id)).toEqual([])
    await builds.leave()
    expect(builds.goingOnWith(other.id)).toEqual([expect.objectContaining({ projectId: project.id, item: 'todo', number: 2, toolkit: 'kit' })])
    // Opening the project it goes on in takes it back.
    expect(builds.goingOnWith(project.id)).toEqual([])
  })

  test('whether a build goes on under a mark: of a build that goes on in a project that was left, and no other', async () => {
    const call = await running()
    const mark = marks.at(-1)!
    expect(builds.goesOnUnder(mark)).toBe(false)
    await builds.leave()
    expect(builds.goesOnUnder(mark)).toBe(true)
    expect(builds.goesOnUnder(marks[0]!)).toBe(false)
    expect(builds.goesOnUnder({ project: { ...mark.project } })).toBe(false)
    await call.end(good())
    expect(builds.goesOnUnder(mark)).toBe(false)
  })

  test('a failure that is the host\'s refusal of what it asked of its closed project is a cancel: no record, and the mark says why', async () => {
    const call = await running()
    await builds.leave()
    marks.at(-1)!.refused = 'no project "p0" is open'
    await call.end({ ok: false, verdict: 'MOLDA has no items to give: no project "p0" is open.' })
    expect(await onDisk()).toEqual([1])
    expect(builds.awayBuilds()).toEqual([
      expect.objectContaining({ item: 'todo', number: 2, ended: expect.objectContaining({ status: 'stopped', why: 'it asked of the project what is given only while it is open (no project "p0" is open)' }) })
    ])
  })

  test('opened again before it returns, the item is built again after such a cancel', async () => {
    const call = await running()
    await builds.leave()
    marks.at(-1)!.refused = 'no project "p0" is open'
    await builds.start(project)
    await call.end({ ok: false, verdict: 'Solve failed: no project "p0" is open.' })
    await flush()
    expect(await onDisk()).toEqual([1])
    expect(calls.map((one) => one.number)).toEqual([2])
  })

  test('so is one that threw it, or an error caused by it, or a problem that says it', async () => {
    const refusal = new Error('MOLDA has no builds to give: no project "p0" is open.')
    const failures: Array<(call: Call) => Promise<void>> = [
      (call) => call.fail(refusal),
      (call) => call.fail(new Error('The part could not be read.', { cause: refusal })),
      (call) => call.end({ ok: false, verdict: 'The part could not be read.', problems: [{ severity: 'error', message: refusal.message }] })
    ]
    for (const fail of failures) {
      const call = calls.shift() ?? (await running())
      await builds.leave()
      marks.at(-1)!.refused = 'no project "p0" is open'
      await fail(call)
      expect(await onDisk()).toEqual([1])
      await builds.start(project)
      await flush()
    }
  })

  test('a refusal the toolkit caught, followed by a failure of its own, is a failed record as any other', async () => {
    let call = await running()
    await builds.leave()
    marks.at(-1)!.refused = 'no project "p0" is open'
    await call.end({ ok: false, verdict: 'It did not converge.' })
    expect(await onDisk()).toEqual([1, 2])
    await builds.start(project)
    await save('todo')
    await flush(SETTLE_MS)
    call = calls.shift()!
    await builds.leave()
    marks.at(-1)!.refused = 'no project "p0" is open'
    await call.fail(new Error('the solver crashed'))
    expect(await onDisk()).toEqual([1, 2, 3])
  })

  test('the project is told to be over once its last build that went on has ended, by its end or a Cancel, and not when it is opened again', async () => {
    const over: string[] = []
    builds.onAwayOver((dir) => void over.push(dir))
    let call = await running()
    await builds.leave()
    builds.cancel(project.id, 'todo')
    await call.end()
    expect(over).toEqual([project.dir])
    // Its sources are not as its last record had them: the open builds it.
    await builds.start(project)
    await flush()
    call = calls.shift()!
    await builds.leave()
    await call.end(good())
    expect(over).toEqual([project.dir, project.dir])
    await builds.start(project)
    await save('todo')
    await flush(SETTLE_MS)
    call = calls.shift()!
    await builds.leave()
    await builds.start(project)
    await call.end(good())
    expect(over).toEqual([project.dir, project.dir])
  })

  test('what was held of the project is let go once nothing of it goes on and its records are written, and its mark stays', async () => {
    const held = (): number => (builds as unknown as { away: Map<string, unknown> }).away.size
    const call = await running()
    await builds.leave()
    expect(held()).toBe(1)
    await call.end(good({ verdict: 'solved' }))
    await builds.writing()
    await flush()
    expect(held()).toBe(0)
    expect(builds.awayBuilds()).toEqual([expect.objectContaining({ item: 'todo', number: 2, ended: expect.objectContaining({ status: 'ok' }) })])
    // Opened again, its records are read again, the new one with them, and the mark has been seen.
    await builds.start(project)
    expect(numbers()).toEqual([1, 2])
    expect(builds.awayBuilds()).toEqual([])
  })

  test("a record written while the project is away prunes no folder of the item's: that waits for the open and the carry", async () => {
    const carried: Array<[string, number]> = []
    builds = makeBuilds({ carry: async (_project, item, to) => void carried.push([item, to]) })
    await opened('todo')
    for (let i = 0; i < 5; i++) {
      await save('todo')
      await flush(SETTLE_MS)
      await calls.shift()!.end(good())
      await flush()
    }
    await builds.writing()
    expect(await folders()).toEqual([2, 3, 4, 5, 6])
    await save('todo')
    await flush(SETTLE_MS)
    const call = calls.shift()!
    await builds.leave()
    carried.length = 0
    await call.end(good())
    await builds.writing()
    await flush()
    expect(await folders()).toEqual([2, 3, 4, 5, 6, 7])
    expect(carried).toEqual([])
    await builds.start(project)
    await flush()
    await builds.writing()
    expect(carried).toContainEqual(['todo', 7])
    expect(await folders()).toEqual([3, 4, 5, 6, 7])
  })
})
