import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Picture } from '@molda/sdk/ui'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { LookRequest } from '../shared/look'
import type { ProjectInfo } from '../shared/project'
import { MAX_PROJECT_PICTURE_BYTES } from '../shared/projectSummary'
import { LEAVE_MS, PICTURE_EVERY_MS, Pictures, type PictureTaken } from './pictures'

let dir: string
let open: ProjectInfo | null
let up: boolean
let clock: number
let asked: LookRequest[]
let logged: string[]
let look: (request: LookRequest) => Promise<Picture>
/** The items whose kind draws nothing. */
let drawsNothing: Set<string>

/** A PNG's first bytes, which say its size. */
function png({ width, height }: { width: number; height: number }, last = 0): Uint8Array {
  const bytes = Buffer.alloc(25)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  bytes.write('IHDR', 12, 'latin1')
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  bytes[24] = last
  return new Uint8Array(bytes)
}
const good = async ({ size }: LookRequest): Promise<Picture> => ({ data: png(size), mimeType: 'image/png', ...size })

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'molda-pictures-')))
  open = { id: 'p1', dir, name: 'lamp' }
  up = true
  clock = 1_000_000
  asked = []
  logged = []
  timers = []
  look = good
  drawsNothing = new Set()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const made = (): Pictures =>
  new Pictures({
    look: (request) => {
      asked.push(request)
      return look(request)
    },
    open: () => open,
    up: (projectId) => up && open?.id === projectId,
    draws: (_projectId, item) => !drawsNothing.has(item),
    now: () => clock,
    later: (fn, ms) => {
      const timer = { fn, ms }
      timers.push(timer)
      return () => void (timers = timers.filter((one) => one !== timer))
    },
    log: (line) => logged.push(line)
  })

/** What waits to be done later. */
let timers: Array<{ fn: () => void; ms: number }> = []
/** Its time comes. */
const fire = (): void => {
  const due = timers
  timers = []
  for (const one of due) one.fn()
}

/** Once nothing more is being taken. */
const rest = (pictures: Pictures): Promise<void> => pictures.settled()

describe('the pictures of a project', () => {
  test("after a good build are the item's 3D view and the Assembly, small, under .molda/pictures, which git passes over", async () => {
    const pictures = made()
    const told: unknown[] = []
    pictures.onChange((m) => told.push(m))
    pictures.after('p1', 'a')
    await rest(pictures)

    expect(asked.map(({ projectId, view, size, ref, camera, bare }) => ({ projectId, view, size, ref, camera, bare }))).toEqual([
      { projectId: 'p1', view: 'a/scene', size: { width: 320, height: 200 }, ref: null, camera: null, bare: true },
      { projectId: 'p1', view: 'assembly', size: { width: 480, height: 300 }, ref: null, camera: null, bare: true }
    ])
    expect(readFileSync(join(dir, '.molda', 'pictures', 'a.png'))).toEqual(Buffer.from(png({ width: 320, height: 200 })))
    expect(readFileSync(join(dir, '.molda', 'pictures', 'project.png'))).toEqual(Buffer.from(png({ width: 480, height: 300 })))
    expect(readFileSync(join(dir, '.molda', '.gitignore'), 'utf8')).toContain('pictures/\n')
    expect(told).toEqual([
      { projectId: 'p1', item: 'a', version: expect.stringMatching(/^[0-9a-f]{12}$/) },
      { projectId: 'p1', item: null, version: expect.stringMatching(/^[0-9a-f]{12}$/) }
    ])
    expect(logged).toEqual([])
  })

  test("of an item whose kind draws nothing are never taken, nor is the Assembly's for it, and a good build of another is", async () => {
    drawsNothing = new Set(['sum'])
    const pictures = made()
    pictures.after('p1', 'sum')
    await rest(pictures)
    expect(asked).toEqual([])
    pictures.after('p1', 'a')
    await rest(pictures)
    expect(asked.map(({ view }) => view)).toEqual(['a/scene', 'assembly'])
    expect(existsSync(join(dir, '.molda', 'pictures', 'sum.png'))).toBe(false)
  })

  test("of builds that landed before the window showed the project are taken once it does, of every item", async () => {
    const pictures = made()
    up = false
    pictures.after('p1', 'a')
    pictures.after('p1', 'b')
    pictures.shown('p1')
    await rest(pictures)
    // A request sent to a window that does not listen yet is lost, and would be waited for.
    expect(asked).toEqual([])
    up = true
    pictures.shown('p1')
    await rest(pictures)
    pictures.shown('p1')
    await rest(pictures)
    expect(asked.map((one) => one.view)).toEqual(['a/scene', 'b/scene', 'assembly'])
    // Nothing is asked for a leaving while no screen is up.
    up = false
    await pictures.leaving('p1')
    expect(asked).toHaveLength(3)
  })

  test('are taken at most once a minute for a project: what is asked sooner waits for the minute to be over, and none is lost', async () => {
    const pictures = made()
    pictures.after('p1', 'a')
    await rest(pictures)
    clock += 10_000
    pictures.after('p1', 'b')
    pictures.after('p1', 'c')
    pictures.after('p1', 'b')
    await rest(pictures)
    expect(asked.map((one) => one.view)).toEqual(['a/scene', 'assembly'])
    // One timer, to the end of the minute.
    expect(timers.map((one) => one.ms)).toEqual([PICTURE_EVERY_MS - 10_000])
    clock += PICTURE_EVERY_MS - 10_000
    fire()
    await rest(pictures)
    expect(asked.map((one) => one.view)).toEqual(['a/scene', 'assembly', 'b/scene', 'c/scene', 'assembly'])
    // Nothing is left: no timer, and nothing at the next.
    expect(timers).toEqual([])
    clock += PICTURE_EVERY_MS
    pictures.after('p1', 'd')
    await rest(pictures)
    expect(asked.slice(5).map((one) => one.view)).toEqual(['d/scene', 'assembly'])
    expect(PICTURE_EVERY_MS).toBe(60_000)
  })

  test('held back when the window is not up as the minute ends are taken once it is', async () => {
    const pictures = made()
    pictures.after('p1', 'a')
    pictures.after('p1', 'b')
    up = false
    clock += PICTURE_EVERY_MS
    fire()
    await rest(pictures)
    expect(asked).toHaveLength(2)
    up = true
    pictures.shown('p1')
    await rest(pictures)
    expect(asked.slice(2).map((one) => one.view)).toEqual(['b/scene', 'assembly'])
  })

  test('held back are taken as the project is left, after its own, and their timer goes with it', async () => {
    const pictures = made()
    pictures.after('p1', 'a')
    pictures.after('p1', 'b')
    pictures.after('p1', 'c')
    await pictures.leaving('p1')
    await rest(pictures)
    expect(asked.map((one) => one.view)).toEqual(['a/scene', 'assembly', 'assembly', 'b/scene', 'c/scene'])
    expect(existsSync(join(dir, '.molda', 'pictures', 'c.png'))).toBe(true)
    expect(timers).toEqual([])
  })

  test('one that fails is passed over and logged, and the other is taken', async () => {
    const pictures = made()
    look = async (request) => {
      if (request.view === 'a/scene') throw new Error('there is no window')
      return good(request)
    }
    pictures.after('p1', 'a')
    await rest(pictures)
    expect(readdirSync(join(dir, '.molda', 'pictures'))).toEqual(['project.png'])
    expect(logged).toHaveLength(1)
    expect(logged[0]).toContain('there is no window')
  })

  test('what is no picture of that size is not written', async () => {
    const pictures = made()
    look = async () => ({ data: png({ width: 9, height: 9 }), mimeType: 'image/png', width: 9, height: 9 })
    pictures.after('p1', 'a')
    await rest(pictures)
    expect(existsSync(join(dir, '.molda', 'pictures'))).toBe(false)
    expect(logged).toHaveLength(2)
  })

  test('of a project that is not the open one none is asked, and one taken as it was left is not written', async () => {
    const pictures = made()
    pictures.after('p2', 'a')
    await rest(pictures)
    expect(asked).toEqual([])
    look = async (request) => {
      open = null
      return good(request)
    }
    pictures.after('p1', 'a')
    await rest(pictures)
    expect(asked).toHaveLength(1)
    expect(existsSync(join(dir, '.molda', 'pictures'))).toBe(false)
  })

  test('are written through no link', async () => {
    const elsewhere = join(dir, 'elsewhere')
    mkdirSync(elsewhere)
    mkdirSync(join(dir, '.molda'))
    symlinkSync(elsewhere, join(dir, '.molda', 'pictures'))
    const pictures = made()
    pictures.after('p1', 'a')
    await rest(pictures)
    expect(readdirSync(elsewhere)).toEqual([])
    expect(logged).toHaveLength(2)
  })

  test('those of items that are on disk are told when the window asks, each by the version it was told with when taken', async () => {
    const pictures = made()
    expect(await pictures.list('p1')).toEqual({})
    const told: PictureTaken[] = []
    pictures.onChange((m) => told.push(m))
    pictures.after('p1', 'a')
    await rest(pictures)
    // Another run's, which has told of none: the project was opened again.
    expect(await made().list('p1')).toEqual({ a: told[0]!.version })
    expect(await made().list('p2')).toEqual({})
  })

  test('are told through no link, and not of what is no picture of an item', async () => {
    const folder = join(dir, '.molda', 'pictures')
    mkdirSync(join(folder, 'folder.png'), { recursive: true })
    writeFileSync(join(dir, 'elsewhere.png'), png({ width: 320, height: 200 }))
    symlinkSync(join(dir, 'elsewhere.png'), join(folder, 'linked.png'))
    for (const name of ['project.png', 'b.png.0a1b.tmp', 'Not An Id.png', 'notes.txt']) writeFileSync(join(folder, name), 'x')
    writeFileSync(join(folder, 'huge.png'), Buffer.alloc(MAX_PROJECT_PICTURE_BYTES + 1))
    expect(await made().list('p1')).toEqual({})
    rmSync(folder, { recursive: true })
    mkdirSync(join(dir, 'other'))
    writeFileSync(join(dir, 'other', 'a.png'), 'x')
    symlinkSync(join(dir, 'other'), folder)
    expect(await made().list('p1')).toEqual({})
  })

  test("of an item called project none is kept: its name is the project's own picture's", async () => {
    const pictures = made()
    pictures.after('p1', 'project')
    await rest(pictures)
    expect(asked.map((one) => one.view)).toEqual(['assembly'])
  })

  test('as the project is left the Assembly is taken again, whenever the last was', async () => {
    const pictures = made()
    pictures.after('p1', 'a')
    await pictures.leaving('p1')
    expect(asked.map((one) => one.view)).toEqual(['a/scene', 'assembly', 'assembly'])
    expect(asked[2]!.timeoutMs).toBe(LEAVE_MS)
  })

  test('the leaving of a project waits no longer than its limit for a window that does not answer', async () => {
    vi.useFakeTimers()
    try {
      const pictures = made()
      look = () => new Promise<Picture>(() => {})
      let left = false
      void pictures.leaving('p1').then(() => (left = true))
      await vi.advanceTimersByTimeAsync(LEAVE_MS - 1)
      expect(left).toBe(false)
      await vi.advanceTimersByTimeAsync(2)
      expect(left).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  test('nothing is asked for the leaving of a project that is not the open one', async () => {
    await made().leaving('p2')
    expect(asked).toEqual([])
  })
})
