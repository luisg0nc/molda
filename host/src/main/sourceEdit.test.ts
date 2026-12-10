// The person's change to a source in a toolkit's panel, over real files: the builds are the host's own, with a kind that
// builds at once and no watcher, so that each change is the test's to tell of.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BuildRecord, ItemInfo, KindDef } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import { Builds } from './builds'
import { keepBytes, readSource } from './builds/history'
import { MAX_SOURCE_BYTES, sharedRead } from './builds/sources'
import { MOST_TOLD } from './goBack'
import { MOST_PATH_SAID, readItemSource, SourceEdits, type SourceEditsDeps } from './sourceEdit'
import { type Asker, asker, asking, pressedIn } from './toolkits/asker'

let temp: string
let project: ProjectInfo
let item: ItemInfo
let kind: KindDef
let builds: Builds
let edits: SourceEdits
let built: number[]
let turn: boolean
let job: string | null
let closing: boolean
let gone: boolean
let on: boolean
/** Whether the person's press is still under way, as the window still waits for its answer. */
let pressing: boolean
/** While set, a build waits for it. */
let held: Promise<void> | null

const sha = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex')
const file = (path: string): string => join(item.dir, path)
const put = (path: string, text: string | Uint8Array): void => {
  mkdirSync(join(file(path), '..'), { recursive: true })
  writeFileSync(file(path), text)
}
const text = (path: string): string => readFileSync(file(path), 'utf8')
const records = (): BuildRecord[] => builds.latest('box', 100).reverse()
const numbers = (): number[] => records().map((record) => record.number)
const landed = (number: number): Promise<void> => vi.waitFor(() => expect(numbers()).toContain(number), { timeout: 5000, interval: 10 })
const stillPressed = (): boolean => pressing
const write = (edit: unknown) => edits.write(project, item, kind, 'Kit', edit, stillPressed)
const read = (path: unknown) => readItemSource(item, kind, path)
const deps = (): SourceEditsDeps => ({
  builds,
  item: () => (gone ? null : item),
  switchedOn: () => on,
  turn: () => turn,
  job: () => job,
  closing: () => closing,
  shared: (open, of) => sharedRead(open.dir, of, [item])
})

beforeEach(async () => {
  temp = mkdtempSync(join(realpathSync(tmpdir()), 'molda-source-edit-'))
  project = { id: 'p0123456789ab', dir: join(temp, 'lamp'), name: 'lamp' }
  item = { id: 'box', toolkit: 'kit', kind: 'note', dir: join(project.dir, 'box') }
  mkdirSync(item.dir, { recursive: true })
  built = []
  turn = false
  job = null
  closing = false
  gone = false
  on = true
  pressing = true
  held = null
  kind = {
    kind: 'note',
    name: 'Note',
    sources: ['*.json', 'lib/**/*.json'],
    shared: ['common/*.json'],
    build: async (_item, ctx) => {
      built.push(ctx.number)
      if (held) await held
      return { ok: true, verdict: `made ${ctx.number}` }
    }
  }
  builds = new Builds({
    items: { all: () => [item], builders: () => [{ item, kind }], withKinds: () => [{ item, kind }], whyGone: () => null, standingOf: () => 'builds', onChange: () => () => {} },
    toolkitName: () => 'Kit',
    log: () => {},
    watch: () => ({ set: () => {}, ready: async () => {}, close: async () => {} })
  })
  edits = new SourceEdits(deps())
  put('setup.json', '{ "speed": 10 }\n')
  put('lib/part.json', '{ "a": 1 }\n')
  put('notes.txt', 'mine\n')
  mkdirSync(join(project.dir, 'common'), { recursive: true })
  writeFileSync(join(project.dir, 'common', 'units.json'), '{ "mm": 1 }\n')
  await builds.start(project)
  await landed(1)
})

afterEach(async () => {
  await builds.stop()
  rmSync(temp, { recursive: true, force: true })
})

describe('readSource', () => {
  test('answers a source as text with the SHA-256 of its bytes, a BOM kept, and one deeper in the item', async () => {
    expect(await read('setup.json')).toEqual({ text: '{ "speed": 10 }\n', sha256: sha('{ "speed": 10 }\n') })
    put('setup.json', '﻿{}')
    expect((await read('setup.json')).text).toBe('﻿{}')
    expect((await read('lib/part.json')).sha256).toBe(sha('{ "a": 1 }\n'))
  })

  test('refuses what is no source of the item, in words', async () => {
    await expect(read('notes.txt')).rejects.toThrow('notes.txt is no source of box')
    await expect(read('../common/units.json')).rejects.toThrow('is not the path of a file in box')
    await expect(read('common/units.json')).rejects.toThrow('is no source of box')
    await expect(read('/etc/passwd')).rejects.toThrow('is not the path of a file in box')
    await expect(read(7)).rejects.toThrow('is not the path of a file in box')
    await expect(read('other.json')).rejects.toThrow('box has no other.json')
    await expect(readItemSource(item, { ...kind, sources: undefined }, 'setup.json')).rejects.toThrow('box is not built from sources')
  })

  test('refuses a link, one behind a linked folder, a file over 2 MiB, and bytes that are not UTF-8', async () => {
    symlinkSync(file('setup.json'), file('linked.json'))
    await expect(read('linked.json')).rejects.toThrow('linked.json is a link, or is behind one')
    mkdirSync(join(temp, 'elsewhere'))
    writeFileSync(join(temp, 'elsewhere', 'deep.json'), '{}')
    symlinkSync(join(temp, 'elsewhere'), file('lib/out'))
    await expect(read('lib/out/deep.json')).rejects.toThrow('is a link, or is behind one')
    put('big.json', Buffer.alloc(MAX_SOURCE_BYTES + 1, 0x20))
    await expect(read('big.json')).rejects.toThrow("big.json is left out of box's sources: larger than 2 MiB, not kept")
    put('bad.json', Buffer.from([0x7b, 0xff, 0x7d]))
    await expect(read('bad.json')).rejects.toThrow('bad.json is not UTF-8 text')
  })
})

describe('writeSource', () => {
  test('writes the file whole over the bytes read, keeps those bytes in the history first, and answers the new hash', async () => {
    // Saved by hand after the last build, so that no build has kept them.
    put('setup.json', '{ "speed": 15 }\n')
    const before = await read('setup.json')
    expect(await readSource(project, before.sha256)).toBeNull()
    const answer = await write({ path: 'setup.json', text: '{ "speed": 30 }\n', was: before.sha256 })
    expect(answer).toEqual({ sha256: sha('{ "speed": 30 }\n') })
    expect(text('setup.json')).toBe('{ "speed": 30 }\n')
    expect((await readSource(project, before.sha256))?.toString()).toBe('{ "speed": 15 }\n')
    // No other file is touched, and nothing is left beside it.
    expect(readdirSync(item.dir).sort()).toEqual(['lib', 'notes.txt', 'setup.json'])
    expect(text('lib/part.json')).toBe('{ "a": 1 }\n')
  })

  test('the build that follows is the person\'s, and the next prompt says the change once', async () => {
    const { sha256 } = await read('setup.json')
    await write({ path: 'setup.json', text: '{ "speed": 30 }\n', was: sha256 })
    await landed(2)
    expect(records().at(-1)).toMatchObject({ number: 2, cause: { by: 'person' }, changed: ['setup.json'] })
    expect(records().at(-1)).not.toHaveProperty('backTo')
    // No build's number: one that began before the write may end after it.
    expect(edits.takeLines(project.id)).toBe("The person changed box/setup.json in Kit's panel. Read it again before you change it.")
    expect(edits.takeLines(project.id)).toBe('')
    expect(edits.takeLines('another')).toBe('')
  })

  test('the same text again writes nothing and builds nothing', async () => {
    const { sha256 } = await read('setup.json')
    expect(await write({ path: 'setup.json', text: '{ "speed": 10 }\n', was: sha256 })).toEqual({ sha256 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(numbers()).toEqual([1])
    expect(edits.takeLines(project.id)).toBe('')
  })

  test('refuses, writing nothing, when the file is no longer what was read', async () => {
    const { sha256 } = await read('setup.json')
    put('setup.json', '{ "speed": 11 }\n')
    await expect(write({ path: 'setup.json', text: '{ "speed": 30 }\n', was: sha256 })).rejects.toThrow(
      'setup.json changed since it was read: nothing is written. Read it again, and show what it says now'
    )
    expect(text('setup.json')).toBe('{ "speed": 11 }\n')
  })

  test('a save that lands while the history keeps the bytes is found before the write, and is not written over', async () => {
    const { sha256 } = await read('setup.json')
    const racing = new SourceEdits({
      ...deps(),
      keep: async (open, bytes) => {
        const hash = await keepBytes(open, bytes)
        put('setup.json', '{ "speed": 12 }\n')
        return hash
      }
    })
    await expect(racing.write(project, item, kind, 'Kit', { path: 'setup.json', text: '{ "speed": 30 }\n', was: sha256 }, stillPressed)).rejects.toThrow(
      'setup.json changed since it was read'
    )
    expect(text('setup.json')).toBe('{ "speed": 12 }\n')
    expect(racing.takeLines(project.id)).toBe('')
  })

  test('a turn that begins while the history keeps the bytes refuses the write', async () => {
    const { sha256 } = await read('setup.json')
    const racing = new SourceEdits({
      ...deps(),
      keep: async (open, bytes) => {
        turn = true
        return keepBytes(open, bytes)
      }
    })
    await expect(racing.write(project, item, kind, 'Kit', { path: 'setup.json', text: 'x', was: sha256 }, stillPressed)).rejects.toThrow('Claude is working')
    expect(text('setup.json')).toBe('{ "speed": 10 }\n')
  })

  test('a press that ends while the write waits, as when the window stops waiting for its answer, writes nothing', async () => {
    const { sha256 } = await read('setup.json')
    const late = new SourceEdits({
      ...deps(),
      keep: async (open, bytes) => {
        pressing = false
        return keepBytes(open, bytes)
      }
    })
    await expect(late.write(project, item, kind, 'Kit', { path: 'setup.json', text: 'x', was: sha256 }, stillPressed)).rejects.toThrow(
      "The press in Kit's panel has ended, and the window no longer waits for its answer: nothing is written"
    )
    expect(text('setup.json')).toBe('{ "speed": 10 }\n')
    expect(late.takeLines(project.id)).toBe('')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(numbers()).toEqual([1])
  })

  test("the build the write lets go of runs outside the press: no mark of the person's, and no press to write with", async () => {
    const seen: Array<{ who: Asker | null; pressed: boolean }> = []
    const build = kind.build!
    kind.build = async (one, ctx) => {
      seen.push({ who: asker(), pressed: pressedIn('kit') })
      return build(one, ctx)
    }
    const { sha256 } = await read('setup.json')
    // The handler is still under way while the build runs, as one that awaits more after the write is.
    await asking({ by: 'person', toolkit: 'kit', pressed: true }, async () => {
      await write({ path: 'setup.json', text: '{ "speed": 30 }\n', was: sha256 })
      await landed(2)
    })
    expect(seen).toEqual([{ who: null, pressed: false }])
    expect(records().at(-1)?.cause).toEqual({ by: 'person' })
  })

  test('two writes over one read: the second is refused, since the first changed the file', async () => {
    const { sha256 } = await read('setup.json')
    const [first, second] = await Promise.allSettled([
      write({ path: 'setup.json', text: 'one', was: sha256 }),
      write({ path: 'setup.json', text: 'two', was: sha256 })
    ])
    expect(first.status).toBe('fulfilled')
    expect(second.status).toBe('rejected')
    expect((second as PromiseRejectedResult).reason.message).toContain('setup.json changed since it was read')
    expect(text('setup.json')).toBe('one')
  })

  test('refuses what is no source of the item, a link and a shared file, and writes nothing', async () => {
    const was = sha('mine\n')
    await expect(write({ path: 'notes.txt', text: 'x', was })).rejects.toThrow('notes.txt is no source of box')
    await expect(write({ path: '../common/units.json', text: 'x', was })).rejects.toThrow('writeSource takes the path of a source of box')
    await expect(write({ path: 'new.json', text: '{}', was })).rejects.toThrow('box has no new.json: MOLDA changes a file that is there, and makes none')
    symlinkSync(join(project.dir, 'common', 'units.json'), file('units.json'))
    await expect(write({ path: 'units.json', text: 'x', was: sha('{ "mm": 1 }\n') })).rejects.toThrow('units.json is a link, or is behind one')
    expect(readFileSync(join(project.dir, 'common', 'units.json'), 'utf8')).toBe('{ "mm": 1 }\n')
    expect(existsSync(file('new.json'))).toBe(false)
    expect(text('notes.txt')).toBe('mine\n')
  })

  test('refuses a file over 2 MiB, either as it is or as it would be', async () => {
    put('big.json', Buffer.alloc(MAX_SOURCE_BYTES + 1, 0x20))
    const big = sha(readFileSync(file('big.json')))
    await expect(write({ path: 'big.json', text: '{}', was: big })).rejects.toThrow("big.json is left out of box's sources: larger than 2 MiB")
    const { sha256 } = await read('setup.json')
    // Each of these is three bytes of UTF-8.
    await expect(write({ path: 'setup.json', text: '€'.repeat(MAX_SOURCE_BYTES / 3 + 1), was: sha256 })).rejects.toThrow(
      'The text for setup.json is over 2 MiB as UTF-8: nothing is written'
    )
    expect(text('setup.json')).toBe('{ "speed": 10 }\n')
  })

  test('refuses text UTF-8 cannot hold, and a was that is no SHA-256', async () => {
    const { sha256 } = await read('setup.json')
    await expect(write({ path: 'setup.json', text: 'a\uD800b', was: sha256 })).rejects.toThrow('has a lone surrogate')
    await expect(write({ path: 'setup.json', text: '\uDC00', was: sha256 })).rejects.toThrow('has a lone surrogate')
    await expect(write({ path: 'setup.json', text: 7, was: sha256 })).rejects.toThrow('writeSource takes the text setup.json is to have')
    await expect(write({ path: 'setup.json', text: 'x', was: 'abc' })).rejects.toThrow('writeSource takes was')
    await expect(write({ path: 'setup.json', text: 'x', was: sha256.toUpperCase() })).rejects.toThrow('writeSource takes was')
    await expect(write(null)).rejects.toThrow('writeSource takes the path')
    // A pair is no lone surrogate.
    await write({ path: 'setup.json', text: '😀', was: sha256 })
    expect(text('setup.json')).toBe('😀')
  })

  test('refuses while the turn runs or waits, a job of the item runs, its toolkit is off, it is gone, or the project closes', async () => {
    const { sha256 } = await read('setup.json')
    const edit = { path: 'setup.json', text: 'x', was: sha256 }
    turn = true
    await expect(write(edit)).rejects.toThrow('Claude is working, or waits for you in the chat: change it when its turn has ended')
    turn = false
    job = 'Export'
    await expect(write(edit)).rejects.toThrow('Export is running for box: cancel it, or wait for it to end')
    job = null
    on = false
    await expect(write(edit)).rejects.toThrow('Kit is switched off in this project: nothing is written')
    on = true
    gone = true
    await expect(write(edit)).rejects.toThrow('box is no longer in lamp: nothing is written')
    gone = false
    closing = true
    await expect(write(edit)).rejects.toThrow('lamp is closing: nothing is written')
    closing = false
    expect(text('setup.json')).toBe('{ "speed": 10 }\n')
    expect(numbers()).toEqual([1])
  })

  test('waits for a Go back of the item to end, and refuses what came in the way meanwhile', async () => {
    const { sha256 } = await read('setup.json')
    let let1: () => void = () => {}
    const goingBack = builds.personWrites('box', () => new Promise<void>((resolve) => (let1 = resolve)), () => false)
    const writing = write({ path: 'setup.json', text: 'x', was: sha256 })
    let settledYet = false
    void writing.catch(() => {}).finally(() => (settledYet = true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settledYet).toBe(false)
    turn = true
    let1()
    await goingBack
    await expect(writing).rejects.toThrow('Claude is working')
    expect(text('setup.json')).toBe('{ "speed": 10 }\n')
  })

  test('a short build that runs is cancelled by the change, and the next is the person\'s', async () => {
    const { sha256 } = await read('setup.json')
    let let1: () => void = () => {}
    held = new Promise<void>((resolve) => (let1 = resolve))
    builds.request('box', 'request')
    await vi.waitFor(() => expect(builds.standing('box').status).toBe('building'), { timeout: 5000, interval: 10 })
    await write({ path: 'setup.json', text: '{ "speed": 40 }\n', was: sha256 })
    held = null
    let1()
    await vi.waitFor(() => expect(records().at(-1)?.cause).toEqual({ by: 'person' }), { timeout: 5000, interval: 10 })
    // The one that ran read the file before the change: it was cancelled, and took no number.
    expect(numbers()).toEqual([1, 2])
    expect(built).toEqual([1, 2, 2])
  })

  test("refuses while a long build of the item runs, which the change would lose; a short one is the change's to cancel", async () => {
    const { sha256 } = await read('setup.json')
    let let1: () => void = () => {}
    held = new Promise<void>((resolve) => (let1 = resolve))
    builds.request('box', 'request')
    await vi.waitFor(() => expect(builds.standing('box').status).toBe('building'), { timeout: 5000, interval: 10 })
    await expect(edits.write(project, item, { ...kind, long: true }, 'Kit', { path: 'setup.json', text: 'x', was: sha256 }, stillPressed)).rejects.toThrow(
      'box is being built, and a change would lose that build: cancel it first, or wait for it to end'
    )
    expect(text('setup.json')).toBe('{ "speed": 10 }\n')
    held = null
    let1()
    await landed(2)
  })

  test('refuses, writing nothing, where the bytes there cannot be kept in the history', async () => {
    const { sha256 } = await read('setup.json')
    // A file where the history's folder would be.
    rmSync(join(project.dir, '.molda', 'history'), { recursive: true, force: true })
    writeFileSync(join(project.dir, '.molda', 'history'), 'no folder')
    await expect(write({ path: 'setup.json', text: 'x', was: sha256 })).rejects.toThrow(
      'setup.json as it is now could not be kept in the history, so MOLDA could not give it back: nothing is written'
    )
    expect(text('setup.json')).toBe('{ "speed": 10 }\n')
  })

  test('removes what a write cut short left beside the file, as Go back does', async () => {
    const { sha256 } = await read('setup.json')
    put('.setup.json.molda-back-a1b2c3', 'left')
    await write({ path: 'setup.json', text: 'x', was: sha256 })
    expect(readdirSync(item.dir).filter((name) => name.includes('molda-back'))).toEqual([])
  })
})

describe('the lines a prompt is told', () => {
  test('one for each file, the newest change of it, the newest five of all, and a long path cut', async () => {
    for (let n = 0; n < MOST_TOLD + 1; n++) put(`f${n}.json`, '0')
    for (let n = 0; n < MOST_TOLD + 1; n++) await write({ path: `f${n}.json`, text: '1', was: sha('0') })
    await write({ path: 'f5.json', text: '2', was: sha('1') })
    const lines = edits.takeLines(project.id).split('\n')
    expect(lines).toHaveLength(MOST_TOLD)
    expect(lines.map((line) => line.match(/box\/(f\d)\.json/)![1])).toEqual(['f1', 'f2', 'f3', 'f4', 'f5'])

    const long = `lib/${'a'.repeat(MOST_PATH_SAID)}.json`
    put(long, '0')
    await write({ path: long, text: '1', was: sha('0') })
    const line = edits.takeLines(project.id)
    expect(line).toContain(`box/${long.slice(0, MOST_PATH_SAID - 1)}… in Kit's panel`)
    expect(line.length).toBeLessThan(MOST_PATH_SAID + 120)
  })
})
