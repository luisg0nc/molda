// Go back, over real files: the builds are the host's own, with a kind that builds at once and no watcher, so that each
// save is the test's to tell of.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BuildRecord, ItemInfo, KindDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import { Builds } from './builds'
import { MOST_RECORDS } from './builds/records'
import { sharedRead } from './builds/sources'
import { GoBackDesk, goBack, MOST_TOLD, notKeptWords, planGoBack, WENT_BACK_TIMEOUT_MS } from './goBack'

let temp: string
let project: ProjectInfo
let item: ItemInfo
let kind: KindDef
let builds: Builds
let desk: GoBackDesk
/** What the kind was told it went back to, with what the folder held then and how many builds had run. */
let wentBack: Array<{ item: string; to: BuildRecord; folder: Record<string, string>; built: number }>
let built: number[]
let turn: boolean
let job: string | null
let logged: string[]

const file = (path: string): string => join(item.dir, path)
const put = (path: string, text: string | Uint8Array): void => {
  mkdirSync(join(file(path), '..'), { recursive: true })
  writeFileSync(file(path), text)
}
/** Every file of the item's folder, by its path, with what it holds. */
const folder = (): Record<string, string> =>
  Object.fromEntries(
    (readdirSync(item.dir, { recursive: true, withFileTypes: true }) as import('node:fs').Dirent[])
      .filter((entry) => !entry.isDirectory())
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [path.slice(item.dir.length + 1), readFileSync(path, 'utf8')])
  )
const records = (): BuildRecord[] => builds.latest('box', MOST_RECORDS + 1).reverse()
const numbers = (): number[] => records().map((record) => record.number)
const record = (number: number): BuildRecord => records().find((one) => one.number === number)!

/** Waits until build `number` has its record. */
const landed = (number: number): Promise<void> => vi.waitFor(() => expect(numbers()).toContain(number), { timeout: 5000, interval: 10 })
/** Builds the folder as it is, as a change to it does, and waits for the record. */
async function build(): Promise<number> {
  const number = (numbers().at(-1) ?? 0) + 1
  builds.request('box', 'request')
  await landed(number)
  return number
}

beforeEach(async () => {
  temp = mkdtempSync(join(realpathSync(tmpdir()), 'molda-goback-'))
  project = { id: 'p0123456789ab', dir: join(temp, 'lamp'), name: 'lamp' }
  item = { id: 'box', toolkit: 'kit', kind: 'note', dir: join(project.dir, 'box') }
  mkdirSync(item.dir, { recursive: true })
  wentBack = []
  built = []
  turn = false
  job = null
  logged = []
  kind = {
    kind: 'note',
    name: 'Note',
    sources: ['*.py', 'lib/**/*.py', '*.step'],
    build: async (_item, ctx) => {
      built.push(ctx.number)
      return { ok: true, verdict: `made ${ctx.number}` }
    },
    wentBack: async (told, { to }) => void wentBack.push({ item: told.id, to, folder: folder(), built: built.length })
  }
  builds = new Builds({
    items: { all: () => [item], builders: () => [{ item, kind }], withKinds: () => [{ item, kind }], whyGone: () => null, standingOf: () => 'builds', onChange: () => () => {} },
    toolkitName: () => 'Kit',
    log: (line) => logged.push(line),
    watch: () => ({ set: () => {}, ready: async () => {}, close: async () => {} })
  })
  desk = new GoBackDesk({
    items: { all: () => [item], find: async (_project, id) => (id === 'box' ? { item, kind } : { problem: `there is no item ${JSON.stringify(id)}` }) },
    builds,
    turn: () => turn,
    job: () => job,
    log: (line) => logged.push(line)
  })

  // #1: the model and a library. #2 changes the model. #3 adds a file.
  put('box.py', 'size = 10\n')
  put('lib/hinge.py', 'pin = 2\n')
  put('notes.txt', 'mine\n')
  await builds.start(project)
  await landed(1)
  put('box.py', 'size = 20\n')
  await build()
  put('extra.py', 'extra\n')
  await build()
})

afterEach(async () => {
  await builds.stop()
  rmSync(temp, { recursive: true, force: true })
})

const plan = (number: number) => planGoBack(project, item, kind, record(number), sharedRead(project.dir, kind, [item]))
/** `goBack` with nothing in its way, inside the item's held-back folder as the desk runs it. */
const go = async (made: Awaited<ReturnType<typeof plan>>, busy: () => string | null = () => null) =>
  builds.personWrites('box', (held) => goBack(project, item, kind, made, { busy, records: held }), (done) => 'done' in done)

describe('the plan', () => {
  test('writes what differs, removes what is new, and leaves what is no source', async () => {
    expect(await plan(1)).toMatchObject({ item: 'box', to: 1, write: ['box.py'], remove: ['extra.py'], refusal: null })
    expect(Object.keys((await plan(1)).seen).sort()).toEqual(['box.py', 'extra.py', 'lib/hinge.py'])
    expect(await plan(3)).toMatchObject({ write: [], remove: [], refusal: null })
  })

  test('writes a file the folder lost, in a folder it lost', async () => {
    rmSync(file('lib'), { recursive: true })
    await build()
    const made = await plan(3)
    expect(made).toMatchObject({ write: ['lib/hinge.py'], remove: [], refusal: null })
    expect(await go(made)).toEqual({ done: true })
    expect(folder()['lib/hinge.py']).toBe('pin = 2\n')
  })

  test('refuses a failed build', async () => {
    kind.build = async () => ({ ok: false, verdict: 'no' })
    await build()
    expect(await plan(4)).toMatchObject({ refusal: '#4 failed, so it has no sources to go back to', write: [], remove: [] })
  })

  test('refuses a file added since that was never built, and one over 2 MiB', async () => {
    put('notes.py', 'never built\n')
    expect((await plan(1)).refusal).toBe('notes.py was never in a build, so MOLDA could not give it back: move it out of box first')
    rmSync(file('notes.py'))

    put('big.step', new Uint8Array(2 * 1024 * 1024 + 1))
    await build()
    expect((await plan(1)).refusal).toBe('big.step is over 2 MiB, so the history does not keep it and MOLDA could not give it back: move it out of box first')
  })

  test('removes a file added since and built once', async () => {
    expect((await plan(2)).remove).toEqual(['extra.py'])
  })

  test('refuses to write over bytes it could not give back: a change never built, or a file over 2 MiB', async () => {
    put('box.py', 'size = 30, never built\n')
    expect((await plan(1)).refusal).toBe('box.py as it is now was never in a build, so MOLDA could not give it back: copy it out of box first')
    put('box.py', new Uint8Array(2 * 1024 * 1024 + 1))
    await build()
    expect((await plan(1)).refusal).toBe('box.py as it is now is over 2 MiB, so the history does not keep it and MOLDA could not give it back: copy it out of box first')
  })

  test("a record's file over 2 MiB that differs refuses, and one that is the same is no obstacle", async () => {
    const large = new Uint8Array(2 * 1024 * 1024 + 1)
    put('lid.step', large)
    const with_ = await build()
    put('box.py', 'size = 40\n')
    await build()
    expect(await plan(with_)).toMatchObject({ refusal: null, write: ['box.py'] })

    rmSync(file('lid.step'))
    expect((await plan(with_)).refusal).toBe(`#${with_}'s lid.step was not kept: it is over 2 MiB`)
  })

  test('says when the history has lost a file', async () => {
    rmSync(join(project.dir, '.molda', 'history'), { recursive: true })
    expect((await plan(1)).refusal).toBe("#1's box.py was not kept: the history does not have it")
  })

  test('follows no link inside the item folder', async () => {
    const outside = join(temp, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'hinge.py'), 'far\n')
    rmSync(file('lib'), { recursive: true })
    symlinkSync(outside, file('lib'))
    expect((await plan(1)).refusal).toBe('lib/hinge.py is a link, or is behind one: MOLDA writes nothing through a link')
    expect(readFileSync(join(outside, 'hinge.py'), 'utf8')).toBe('far\n')

    rmSync(file('lib'))
    put('lib/hinge.py', 'pin = 2\n')
    symlinkSync('box.py', file('alias.py'))
    await build()
    expect((await plan(1)).refusal).toBe('alias.py is a link, or is behind one: MOLDA writes nothing through a link')
  })

  test('writes nothing that a record from elsewhere names outside the sources', async () => {
    const hash = record(1).sources['box.py']!
    for (const path of ['../molda.json', 'notes.txt', '.git/hooks/x.py']) {
      const forged = { ...record(1), sources: { [path]: hash } }
      expect((await planGoBack(project, item, kind, forged)).refusal).toBe(`#1 lists ${path}, which is no source of box: nothing is written`)
    }
  })

  test('refuses when something that is no source stands where a file of the build goes', async () => {
    rmSync(file('box.py'))
    mkdirSync(file('box.py'))
    expect((await plan(1)).refusal).toBe('box.py is not a file: move it out of box first')
  })
})

describe('Review Focus 1: files that changed meanwhile', () => {
  test('a file changed after the plan refuses in words, and nothing is written', async () => {
    const made = await plan(1)
    put('box.py', 'size = 99\n')
    const before = folder()
    expect(await go(made)).toEqual({ refusal: 'box.py changed since you looked: look again' })
    expect(folder()).toEqual(before)
    expect(wentBack).toEqual([])
  })

  test('so does a file added after it, and one that has gone', async () => {
    const made = await plan(1)
    put('late.py', 'late\n')
    expect(await go(made)).toEqual({ refusal: 'late.py changed since you looked: look again' })
    rmSync(file('late.py'))
    rmSync(file('lib/hinge.py'))
    expect(await go(made)).toEqual({ refusal: 'lib/hinge.py changed since you looked: look again' })
    expect(folder()['box.py']).toBe('size = 20\n')
  })

  test('what is busy at the yes refuses, and nothing is written', async () => {
    const made = await plan(1)
    expect(await go(made, () => 'busy, in words')).toEqual({ refusal: 'busy, in words' })
    expect(folder()['box.py']).toBe('size = 20\n')
  })

  test('one that became busy while the files were read refuses too', async () => {
    const made = await plan(1)
    let asked = 0
    expect(await go(made, () => (++asked > 1 ? 'busy now' : null))).toEqual({ refusal: 'busy now' })
    expect(folder()['box.py']).toBe('size = 20\n')
  })

  test('a turn running, a job and a pending build refuse the plan and the yes', async () => {
    const asked = async () => [(await desk.plan(project, 'box', 1)).refusal, await desk.go(project, 'box', 1)]
    turn = true
    expect(await asked()).toEqual(Array.from({ length: 2 }, (_, i) => {
      const words = 'Claude is working, or waits for you in the chat: go back when its turn has ended'
      return i === 0 ? words : { ok: false, refusal: words }
    }))
    turn = false
    job = 'Importing'
    expect((await desk.plan(project, 'box', 1)).refusal).toBe('Importing is running for box: cancel it, or wait for it to end')
    job = null
    builds.request('box', 'request')
    const pending ='box is being built: go back when its build has ended'
    expect((await desk.plan(project, 'box', 1)).refusal).toBe(pending)
    expect(await desk.go(project, 'box', 1)).toEqual({ ok: false, refusal: pending })
    await landed(4)
    expect(folder()['box.py']).toBe('size = 20\n')
  })

  test('a turn that began after the plan was shown refuses the yes', async () => {
    expect((await desk.plan(project, 'box', 1)).refusal).toBeNull()
    turn = true
    expect(await desk.go(project, 'box', 1)).toMatchObject({ ok: false })
    expect(folder()['box.py']).toBe('size = 20\n')
  })

  test('the yes is for the plan that was shown: with none, or with files changed since, it is refused', async () => {
    expect(await desk.go(project, 'box', 1)).toEqual({ ok: false, refusal: 'box changed since you looked: look again' })
    await desk.plan(project, 'box', 1)
    put('box.py', 'size = 99\n')
    expect(await desk.go(project, 'box', 1)).toEqual({ ok: false, refusal: 'box.py changed since you looked: look again' })
    expect(folder()).toMatchObject({ 'box.py': 'size = 99\n', 'extra.py': 'extra\n' })
  })

  test('an item or a build that is not there is refused', async () => {
    expect((await desk.plan(project, 'nothing', 1)).refusal).toBe('There is no item "nothing".')
    expect((await desk.plan(project, 'box', 42)).refusal).toBe("#42 is not in box's records")
  })
})

describe('shared files', () => {
  const common = join('common', 'p1s.py')
  const shared = (path = common): string => join(project.dir, path)
  const putShared = (text: string, path = common): void => {
    mkdirSync(join(shared(path), '..'), { recursive: true })
    writeFileSync(shared(path), text)
  }
  // #4 was built from the shared file as `one`, #5 from `two`, and #6 has another model.
  beforeEach(async () => {
    kind.shared = ['common/**/*.py']
    putShared('one\n')
    await build()
    putShared('two\n')
    await build()
    put('box.py', 'size = 30\n')
    await build()
  })

  test('the plan lists the shared files that differ from the build, writes none of them, and keeps its other lists', async () => {
    expect(await plan(4)).toMatchObject({ write: ['box.py'], remove: [], shared: [common], refusal: null })
    expect(await plan(5)).toMatchObject({ write: ['box.py'], shared: [], refusal: null })
    // A build from before the kind shared anything has none, so every shared file now differs from it.
    expect(await plan(3)).toMatchObject({ shared: [common] })
  })

  test('the shared file stays as it is, and the build after has no backTo', async () => {
    const shown = await desk.plan(project, 'box', 4)
    expect(shown).toMatchObject({ write: ['box.py'], shared: [common], refusal: null })
    expect(await desk.go(project, 'box', 4)).toEqual({ ok: true })
    await landed(7)
    expect(readFileSync(shared(), 'utf8')).toBe('two\n')
    expect(folder()['box.py']).toBe('size = 20\n')
    expect(record(7)).toMatchObject({ status: 'ok', shared: { [common]: record(5).shared![common] } })
    expect(record(7).backTo).toBeUndefined()
    expect(desk.takeLines(project.id)).toBe(`The person went back: box to #4 (1 file written, 0 removed; 1 shared file left as it is); this is #7.`)
  })

  test('with the shared files as that build had them, the build after says backTo', async () => {
    expect(await desk.plan(project, 'box', 5)).toMatchObject({ write: ['box.py'], shared: [] })
    expect(await desk.go(project, 'box', 5)).toEqual({ ok: true })
    await landed(7)
    expect(record(7).backTo).toBe(5)
    expect(desk.takeLines(project.id)).toBe('The person went back: box to #5 (1 file written, 0 removed); this is #7.')
  })

  test('a shared file that changes between the plan and the yes does not refuse it: it is not written either way', async () => {
    await desk.plan(project, 'box', 4)
    putShared('three\n')
    expect(await desk.go(project, 'box', 4)).toEqual({ ok: true })
    expect(readFileSync(shared(), 'utf8')).toBe('three\n')
  })

  test("a shared file left out of the history says nothing of the item's file of the same path", async () => {
    kind.shared = ['lib/**/*.py']
    putShared(`${'x'.repeat(2 * 1024 * 1024)}x`, join('lib', 'big.py'))
    put('lib/big.py', 'never built\n')
    expect((await plan(4)).refusal).toBe('lib/big.py was never in a build, so MOLDA could not give it back: move it out of box first')
  })

  test('why a file was not kept goes by whether it is shared; an entry that does not say is a source', () => {
    const why = 'larger than 2 MiB, not kept'
    const of = (shared?: true) => ({ number: 4, skipped: [{ path: common, why, ...(shared ? { shared } : {}) }] })
    const large = `#4's ${common} was not kept: it is over 2 MiB`
    const lacked = `#4's ${common} was not kept: the history does not have it`
    expect(notKeptWords(of(true), common, true)).toBe(large)
    expect(notKeptWords(of(true), common)).toBe(lacked)
    expect(notKeptWords(of(), common)).toBe(large)
    expect(notKeptWords(of(), common, true)).toBe(lacked)
  })

  test('a kind that shares nothing has none listed', async () => {
    kind.shared = undefined
    expect(await plan(1)).toMatchObject({ shared: [] })
  })
})

describe('going back', () => {
  test('writes the files and builds as a new build that says where it went back to, and nothing is rewound', async () => {
    const keptApart = ['molda.json', '.molda/brief.json', '.molda/marks.json']
    for (const path of keptApart) writeFileSync(join(project.dir, path), `{"as":"${path}"}`)
    const history = () => (readdirSync(join(project.dir, '.molda', 'history'), { recursive: true }) as string[]).sort()
    const outs = () => readdirSync(join(project.dir, '.molda', 'kit', 'builds', 'box')).sort()
    const [kept, keptOuts, three] = [history(), outs(), record(3)]

    expect((await desk.plan(project, 'box', 1)).refusal).toBeNull()
    expect(await desk.go(project, 'box', 1)).toEqual({ ok: true })
    await landed(4)

    expect(folder()).toEqual({ 'box.py': 'size = 10\n', 'lib/hinge.py': 'pin = 2\n', 'notes.txt': 'mine\n' })
    expect(numbers()).toEqual([1, 2, 3, 4])
    expect(record(4)).toMatchObject({ backTo: 1, status: 'ok', sources: record(1).sources })
    expect(record(3)).toEqual(three)
    expect(records().slice(0, 3).map((one) => one.backTo)).toEqual([undefined, undefined, undefined])
    expect(history()).toEqual(kept)
    expect(outs()).toEqual([...keptOuts, '4'].sort())
    for (const path of keptApart) expect(readFileSync(join(project.dir, path), 'utf8')).toBe(`{"as":"${path}"}`)

    // The kind was told once, after the files were written and before the build.
    expect(wentBack).toHaveLength(1)
    expect(wentBack[0]).toMatchObject({ item: 'box', to: { number: 1, verdict: 'made 1' }, built: 3 })
    expect(wentBack[0]!.folder['box.py']).toBe('size = 10\n')

    // The prompt's line, once.
    expect(desk.takeLines(project.id)).toBe('The person went back: box to #1 (1 file written, 1 removed); this is #4.')
    expect(desk.takeLines(project.id)).toBe('')

    // The build after is any other.
    await build()
    expect(record(5).backTo).toBeUndefined()

    // And a project read anew still has it.
    await builds.stop()
    await builds.start(project)
    expect(record(4).backTo).toBe(1)
  })

  test('when the first build after it is cancelled, no later build says it went back', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let held = true
    kind.build = async (_item, ctx) => {
      built.push(ctx.number)
      if (held) await gate
      return { ok: true, verdict: `made ${ctx.number}` }
    }
    await desk.plan(project, 'box', 1)
    expect(await desk.go(project, 'box', 1)).toEqual({ ok: true })
    await vi.waitFor(() => expect(built).toHaveLength(4), { timeout: 5000, interval: 10 })
    held = false
    // A change cancels it; the build that follows is of what the folder holds by then, even if that is the same.
    builds.request('box', 'request')
    release()
    await landed(4)
    expect(record(4).backTo).toBeUndefined()
    await build()
    expect(record(5).backTo).toBeUndefined()
  })

  test('when the sources the first build after it reads are not what it wrote, that build does not say it went back, nor a later one', async () => {
    // Something else writes between the write and the build.
    kind.wentBack = async () => put('box.py', 'size = 99\n')
    await desk.plan(project, 'box', 1)
    expect(await desk.go(project, 'box', 1)).toEqual({ ok: true })
    await landed(4)
    expect(record(4).backTo).toBeUndefined()
    put('box.py', 'size = 10\n')
    await build()
    expect(record(5)).toMatchObject({ sources: record(1).sources })
    expect(record(5).backTo).toBeUndefined()
  })

  test('with nothing to write, the kind is told and the item is built anew', async () => {
    await desk.plan(project, 'box', 3)
    expect(await desk.go(project, 'box', 3)).toEqual({ ok: true })
    await landed(4)
    expect(record(4).backTo).toBe(3)
    expect(wentBack).toHaveLength(1)
    expect(desk.takeLines(project.id)).toBe('The person went back: box to #3 (0 files written, 0 removed); this is #4.')
  })

  test('what a write that never finished left goes at the next yes, and not before it', async () => {
    const left = ['.box.py.molda-back-0a1b2c', 'lib/.hinge.py.molda-back-9d8e7f']
    for (const path of left) put(path, 'left behind')
    await desk.plan(project, 'box', 3)
    expect(left.map((path) => existsSync(file(path)))).toEqual([true, true])
    expect(await desk.go(project, 'box', 3)).toEqual({ ok: true })
    expect(left.map((path) => existsSync(file(path)))).toEqual([false, false])
  })

  test('nothing builds while the kind restores what is its own, though a change is heard', async () => {
    let release!: () => void
    kind.wentBack = () => {
      builds.request('box', 'request')
      return new Promise<void>((resolve) => (release = resolve))
    }
    await desk.plan(project, 'box', 1)
    const going = desk.go(project, 'box', 1)
    await vi.waitFor(() => expect(release).toBeDefined())
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(built).toEqual([1, 2, 3])
    release()
    await going
    await landed(4)
    expect(record(4).backTo).toBe(1)
  })

  test("the signal of a kind that answered in time is not aborted: it is the one for its time running out", async () => {
    let signal: AbortSignal | undefined
    kind.wentBack = async (_item, ctx) => void (signal = ctx.signal)
    await desk.plan(project, 'box', 1)
    await desk.go(project, 'box', 1)
    await landed(4)
    expect(signal!.aborted).toBe(false)
  })

  test('a kind that throws, or is too slow, is logged, and nothing is undone', async () => {
    kind.wentBack = async () => {
      throw new Error('lost its overrides')
    }
    await desk.plan(project, 'box', 1)
    expect(await desk.go(project, 'box', 1)).toEqual({ ok: true })
    await landed(4)
    expect(logged.join('\n')).toContain('lost its overrides')
    expect(folder()['box.py']).toBe('size = 10\n')

    let signal: AbortSignal | undefined
    kind.wentBack = (_item, ctx) => {
      signal = ctx.signal
      return new Promise(() => {})
    }
    const made = await plan(2)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const going = go(made)
      await vi.waitFor(() => expect(signal).toBeDefined())
      await vi.advanceTimersByTimeAsync(WENT_BACK_TIMEOUT_MS)
      expect(await going).toEqual({ done: true })
      expect(signal!.aborted).toBe(true)
      // The build that follows settles on a timer made meanwhile.
      await vi.advanceTimersByTimeAsync(1000)
    } finally {
      vi.useRealTimers()
    }
    await landed(5)
    expect(record(5).backTo).toBe(2)
  })

  test('a write that fails says nothing was written, and the next build says nothing of going back', async () => {
    // The name is the longest a file may have: no temporary one can stand beside it.
    const long = `${'x'.repeat(252)}.py`
    put(long, 'long\n')
    const with_ = await build()
    rmSync(file(long))
    put('box.py', 'size = 5\n')
    await build()
    await desk.plan(project, 'box', with_)
    const answer = await desk.go(project, 'box', with_)
    expect(answer).toMatchObject({ ok: false, refusal: expect.stringMatching(/^Nothing was written: /) })
    expect(folder()['box.py']).toBe('size = 5\n')
    expect(desk.takeLines(project.id)).toBe('')
    await build()
    expect(records().at(-1)!.backTo).toBeUndefined()
  })

  test('of many before a prompt, the newest are said', async () => {
    for (let i = 0; i < MOST_TOLD + 1; i++) {
      const to = i % 2 === 0 ? 1 : 3
      await desk.plan(project, 'box', to)
      expect(await desk.go(project, 'box', to)).toEqual({ ok: true })
      await landed(4 + i)
    }
    const lines = desk.takeLines(project.id).split('\n')
    expect(lines).toHaveLength(MOST_TOLD)
    expect(lines.at(-1)).toContain(`this is #${4 + MOST_TOLD}.`)
    expect(existsSync(file('box.py'))).toBe(true)
  })
})
