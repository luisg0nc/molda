import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Preview } from '@molda/sdk'
import { MAX_PREVIEW_IMAGE_BYTES, type PreviewKey } from '../../shared/preview'
import { Previews } from './queue'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)])
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>')
const GLB = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(40, 1)])

const key = (entry: string, over: Partial<PreviewKey> = {}): PreviewKey => ({ toolkit: 'alpha', version: '1.0.0', entry, ...over })

let root: string
let logs: string[]
let busy: Set<string>
let drawn: number

const make = (): Previews =>
  new Previews({
    root: () => root,
    busy: (toolkit) => busy.has(toolkit),
    draw: async () => {
      drawn++
      return new Uint8Array(PNG)
    },
    log: (toolkit, line) => void logs.push(`${toolkit}: ${line}`),
    timeoutMs: 150
  })

/** A promise that is settled from outside. */
function later<T = void>(): { promise: Promise<T>; done(value: T): void } {
  let done!: (value: T) => void
  const promise = new Promise<T>((resolve) => (done = resolve))
  return { promise, done }
}

const tick = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda previews-')))
  logs = []
  busy = new Set()
  drawn = 0
})
afterEach(() => rm(root, { recursive: true, force: true }))

/** A `make` that writes `bytes` to `name` in `out` and answers it as an image. */
const writes = (bytes: Uint8Array, name = 'p.png') => async (out: string): Promise<Preview> => {
  await writeFile(join(out, name), bytes)
  return { image: join(out, name) }
}

describe('previews', () => {
  it('keeps what a toolkit made by its key and makes it once', async () => {
    const previews = make()
    let calls = 0
    const one = async (out: string): Promise<Preview> => {
      calls++
      return writes(PNG)(out)
    }
    const first = await previews.ask(key('a'), one)
    const second = await previews.ask(key('a'), one)
    expect(calls).toBe(1)
    expect(first?.type).toBe('image/png')
    expect(second?.file).toBe(first?.file)
    expect(await readFile(first!.file)).toEqual(PNG)
    expect(logs).toEqual([])
  })

  it('takes an SVG, told by its first bytes', async () => {
    const got = await make().ask(key('a'), writes(SVG, 'name-says-png.png'))
    expect(got?.type).toBe('image/svg+xml')
  })

  it('deletes the folder it hands out afterwards, and the one it handed to a failure too', async () => {
    const previews = make()
    const seen: string[] = []
    await previews.ask(key('a'), async (out) => {
      seen.push(out)
      expect((await stat(out)).isDirectory()).toBe(true)
      expect(await readdir(out)).toEqual([])
      return writes(PNG)(out)
    })
    await previews.ask(key('b'), async (out) => {
      seen.push(out)
      throw new Error('no')
    })
    for (const out of seen) await expect(stat(out)).rejects.toThrow()
  })

  it('runs one at a time over the whole app', async () => {
    const previews = make()
    const gate = later()
    const order: string[] = []
    const slow = previews.ask(key('a'), async (out) => {
      order.push('a start')
      await gate.promise
      order.push('a end')
      return writes(PNG)(out)
    })
    // A job joins the line once the cache has answered for it, so b is asked only once a runs: else b's answer may come
    // first (it did on a Mac), and b then runs first, still one at a time.
    await vi.waitFor(() => expect(order).toEqual(['a start']))
    const next = previews.ask(key('b', { toolkit: 'beta' }), async (out) => {
      order.push('b start')
      return writes(PNG)(out)
    })
    await tick()
    expect(order).toEqual(['a start'])
    gate.done()
    await Promise.all([slow, next])
    expect(order).toEqual(['a start', 'a end', 'b start'])
  })

  it('starts none while a build of that toolkit runs or waits, and starts one of another toolkit', async () => {
    const previews = make()
    busy.add('alpha')
    const started: string[] = []
    const held = previews.ask(key('a'), async (out) => {
      started.push('alpha')
      return writes(PNG)(out)
    })
    const other = previews.ask(key('b', { toolkit: 'beta' }), async (out) => {
      started.push('beta')
      return writes(PNG)(out)
    })
    expect(await other).not.toBeNull()
    await tick()
    expect(started).toEqual(['beta'])
    busy.delete('alpha')
    previews.check()
    expect(await held).not.toBeNull()
    expect(started).toEqual(['beta', 'alpha'])
  })

  it('is not asked for what is no longer on screen', async () => {
    const previews = make()
    busy.add('alpha')
    const gone = new AbortController()
    let calls = 0
    const asked = previews.ask(
      key('a'),
      async (out) => {
        calls++
        return writes(PNG)(out)
      },
      gone.signal
    )
    gone.abort()
    expect(await asked).toBeNull()
    busy.clear()
    previews.check()
    await tick()
    expect(calls).toBe(0)
    expect(logs).toEqual([])
  })

  it('aborts the signal of one that is running when its entry leaves the screen', async () => {
    const previews = make()
    const gone = new AbortController()
    const seen = later<AbortSignal>()
    const asked = previews.ask(
      key('a'),
      async (_out, signal) => {
        seen.done(signal)
        await new Promise((resolve) => signal.addEventListener('abort', resolve))
        return null
      },
      gone.signal
    )
    const signal = await seen.promise
    expect(signal.aborted).toBe(false)
    gone.abort()
    expect(await asked).toBeNull()
    expect(signal.aborted).toBe(true)
  })

  it('makes it afresh for an entry that is back on screen while the one told to stop still runs', async () => {
    const previews = make()
    const gate = later()
    const gone = new AbortController()
    const started = later()
    const first = previews.ask(
      key('a'),
      async () => {
        started.done()
        await gate.promise
        return null
      },
      gone.signal
    )
    await started.promise
    gone.abort()
    const again = previews.ask(key('a'), writes(PNG))
    gate.done()
    expect(await first).toBeNull()
    expect((await again)?.type).toBe('image/png')
  })

  it('may be asked again for one that was told to stop and then did not answer in time, and keeps the job that took its place', async () => {
    const previews = make()
    const gone = new AbortController()
    const started = later()
    let calls = 0
    const never = (): Promise<null> => new Promise(() => {})
    const first = previews.ask(
      key('a'),
      () => {
        started.done()
        return never()
      },
      gone.signal
    )
    await started.promise
    gone.abort()
    const counted = async (out: string): Promise<Preview> => {
      calls++
      return writes(PNG)(out)
    }
    // The second and third ask while the first runs out its time: they share the job that took its place.
    const second = previews.ask(key('a'), counted)
    expect(await first).toBeNull()
    const third = previews.ask(key('a'), counted)
    expect((await second)?.type).toBe('image/png')
    expect((await third)?.type).toBe('image/png')
    expect(calls).toBe(1)
  })

  it('sweeps, as it is built, the folders a run that was cut short left, and keeps the pictures', async () => {
    const kept = await make().ask(key('a'), writes(PNG))
    const left = join(root, 'previews', '.working', '0011223344556677')
    await mkdir(left, { recursive: true })
    await writeFile(join(left, 'half.png'), PNG)
    const previews = make()
    // One asked at once is handed a folder the sweep leaves alone.
    const got = await previews.ask(key('b'), async (out) => {
      await tick()
      return writes(PNG)(out)
    })
    expect(got).not.toBeNull()
    await expect(stat(left)).rejects.toThrow()
    expect((await stat(kept!.file)).isFile()).toBe(true)
  })

  it('shows the logo, logged, for a null, a throw, a slow one, a big one and a file that is not what it says', async () => {
    const previews = make()
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_PREVIEW_IMAGE_BYTES)])
    const cases: Array<[string, (out: string, signal: AbortSignal) => Promise<Preview | null>]> = [
      ['null', async () => null],
      ['throw', async () => Promise.reject(new Error('boom'))],
      ['slow', (_out, signal) => new Promise((resolve) => signal.addEventListener('abort', () => resolve(null)))],
      ['big', writes(big)],
      ['wrong', writes(Buffer.from('MZ not a picture at all, just text'))],
      ['missing', async (out) => ({ image: join(out, 'nothing.png') })],
      ['outside', async (out) => {
        await writeFile(join(root, 'outside.png'), PNG)
        return { image: join(out, '..', 'outside.png') }
      }],
      ['not a glb', async (out) => {
        await writeFile(join(out, 'x.glb'), Buffer.from('not a binary glTF, whatever its name'))
        return { glb: join(out, 'x.glb') }
      }]
    ]
    for (const [name, one] of cases) {
      const got = await previews.ask(key(name), one)
      expect(got, name).toBeNull()
    }
    expect(logs).toHaveLength(cases.length)
    expect(logs.every((line) => line.startsWith('alpha: '))).toBe(true)
  })

  it('does not ask again, in this run, for one that failed', async () => {
    const previews = make()
    let calls = 0
    const bad = async (): Promise<null> => {
      calls++
      return null
    }
    await previews.ask(key('a'), bad)
    await previews.ask(key('a'), bad)
    expect(calls).toBe(1)
    expect(logs).toHaveLength(1)
  })

  it('asks again for what failed once its toolkit may make it now, and tells who is listening which toolkit', async () => {
    const previews = make()
    const told: string[] = []
    const off = previews.onAgain((toolkit) => told.push(toolkit))
    let calls = 0
    let ready = false
    const one = async (out: string): Promise<Preview | null> => {
      calls++
      return ready ? writes(PNG)(out) : null
    }
    expect(await previews.ask(key('a'), one)).toBeNull()
    expect(await previews.ask(key('b', { toolkit: 'beta' }), async () => null)).toBeNull()
    ready = true
    previews.forget('alpha')
    expect(told).toEqual(['alpha'])
    expect(await previews.ask(key('a'), one)).not.toBeNull()
    expect(calls).toBe(2)
    // Beta's own stays failed.
    expect(await previews.ask(key('b', { toolkit: 'beta' }), writes(PNG))).toBeNull()
    off()
    previews.forget('beta')
    expect(told).toEqual(['alpha'])
  })

  it('tells nobody where nothing of the toolkit had failed or ran', async () => {
    const previews = make()
    const told: string[] = []
    previews.onAgain((toolkit) => told.push(toolkit))
    await previews.ask(key('a'), writes(PNG))
    previews.forget('alpha')
    expect(told).toEqual([])
  })

  it('does not hold against an entry a failure of a run that began before the toolkit changed, and says to ask again after it', async () => {
    const previews = make()
    const gate = later()
    const told: string[] = []
    previews.onAgain((toolkit) => told.push(toolkit))
    const first = previews.ask(key('a'), async () => {
      await gate.promise
      return null
    })
    await tick()
    previews.forget('alpha')
    told.length = 0
    gate.done()
    expect(await first).toBeNull()
    expect(told).toEqual(['alpha'])
    expect(await previews.ask(key('a'), writes(PNG))).not.toBeNull()
  })

  it('makes the same entry again at a new version of its toolkit, and forgets the old one', async () => {
    const previews = make()
    let calls = 0
    const one = async (out: string): Promise<Preview> => {
      calls++
      return writes(PNG)(out)
    }
    const old = await previews.ask(key('a', { version: '1.0.0' }), one)
    const fresh = await previews.ask(key('a', { version: '1.1.0' }), one)
    expect(calls).toBe(2)
    expect(fresh?.file).not.toBe(old?.file)
    await expect(stat(old!.file)).rejects.toThrow()
    await previews.ask(key('a', { version: '1.1.0' }), one)
    expect(calls).toBe(2)
  })

  it('keeps a library entry apart from a shelf entry of the same name', async () => {
    const previews = make()
    const a = await previews.ask(key('x'), writes(PNG))
    const b = await previews.ask(key('x', { library: 'bolts' }), writes(SVG))
    expect(a?.file).not.toBe(b?.file)
    expect(b?.type).toBe('image/svg+xml')
  })

  it('has the window draw a glb, and keeps the picture it drew', async () => {
    const previews = make()
    let calls = 0
    const one = async (out: string): Promise<Preview> => {
      calls++
      await writeFile(join(out, 'm.glb'), GLB)
      return { glb: join(out, 'm.glb'), space: 'gltf' }
    }
    const got = await previews.ask(key('g'), one)
    expect(got?.type).toBe('image/png')
    expect(drawn).toBe(1)
    await previews.ask(key('g'), one)
    expect(calls).toBe(1)
    expect(drawn).toBe(1)
  })

  it('shows the logo when the window cannot draw it', async () => {
    const previews = new Previews({
      root: () => root,
      busy: () => false,
      draw: async () => {
        throw new Error('there is no window')
      },
      log: (toolkit, line) => void logs.push(`${toolkit}: ${line}`),
      timeoutMs: 150
    })
    const got = await previews.ask(key('g'), async (out) => {
      await writeFile(join(out, 'm.glb'), GLB)
      return { glb: join(out, 'm.glb') }
    })
    expect(got).toBeNull()
    expect(logs).toHaveLength(1)
  })
})
