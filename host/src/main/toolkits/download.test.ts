import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MAX_ARCHIVE_BYTES } from './archive'
import { download, electronFetch } from './download'

let root: string
let to: string

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda download-')))
  to = join(root, 'kit.tgz')
})
afterEach(async () => {
  vi.useRealTimers()
  await rm(root, { recursive: true, force: true })
})

const none = (): AbortSignal => new AbortController().signal
const left = (): Promise<string[]> => readdir(root)

/** A fetcher that answers each address from a table, and keeps what it was asked. */
function server(answers: Record<string, () => Response | Promise<Response>>): { fetcher: typeof fetch; asked: string[]; inits: RequestInit[] } {
  const asked: string[] = []
  const inits: RequestInit[] = []
  const fetcher: typeof fetch = async (address, init) => {
    asked.push(String(address))
    inits.push(init ?? {})
    const answer = answers[String(address)]
    if (!answer) throw new TypeError('fetch failed')
    return answer()
  }
  return { fetcher, asked, inits }
}

const hop = (location: string, status = 302) => () => new Response(null, { status, headers: { location } })

/** A body the test feeds by hand: what it is asked for, and whether it was given up on. */
function fed() {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const seen = { pulls: 0, cancelled: false }
  const body = new ReadableStream<Uint8Array>(
    {
      start: (c) => {
        controller = c
      },
      pull: () => {
        seen.pulls++
      },
      cancel: () => {
        seen.cancelled = true
      }
    },
    { highWaterMark: 0 }
  )
  return { body, seen, push: (bytes: Uint8Array) => controller.enqueue(bytes), close: () => controller.close(), fail: (e: Error) => controller.error(e) }
}

/** Waits, in real time, for what the files and the streams do. */
async function until(what: () => boolean): Promise<void> {
  for (let i = 0; !what(); i++) {
    if (i > 100_000) throw new Error('it never happened')
    await new Promise((next) => setImmediate(next))
  }
}

/** The words a download is refused with, and nothing left behind. */
async function refused(answers: Parameters<typeof server>[0], address = 'https://a.test/kit.tgz'): Promise<string> {
  const why = await download(address, to, none(), server(answers).fetcher).then(
    () => 'it was saved',
    (e: Error) => e.message
  )
  expect(await left()).toEqual([])
  return why
}

test('saves what an address answers, with its size and hash', async () => {
  const bytes = Buffer.alloc(300_000, 'archive')
  const { fetcher } = server({ 'https://a.test/kit.tgz': () => new Response(bytes) })
  expect(await download('https://a.test/kit.tgz', to, none(), fetcher)).toEqual({ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
  expect(await readFile(to)).toEqual(bytes)
})

test.each<[string, Record<string, string>, Array<number | undefined>]>([
  ['with the whole, where the answer says its length', { 'content-length': '6' }, [6, 6]],
  ['with no whole, where it says none', {}, [undefined, undefined]],
  // An answer that is compressed on its way says the length of what is sent, not of what comes out.
  ['with no whole once more has come than the answer said', { 'content-length': '4' }, [4, undefined]]
])('tells how much has come, piece by piece, %s', async (_what, headers, totals) => {
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const piece of ['abc', 'def']) controller.enqueue(new TextEncoder().encode(piece))
      controller.close()
    }
  })
  const { fetcher } = server({ 'https://a.test/kit.tgz': () => new Response(body, { headers }) })
  const heard: unknown[] = []
  await download('https://a.test/kit.tgz', to, none(), fetcher, (bytes, total) => heard.push([bytes, total]))
  expect(heard).toEqual([
    [3, totals[0]],
    [6, totals[1]]
  ])
})

test('refuses http', async () => {
  const { fetcher, asked } = server({})
  await expect(download('http://a.test/kit.tgz', to, none(), fetcher)).rejects.toThrow(/https/)
  expect(asked).toEqual([])
  expect(await left()).toEqual([])
})

test.each(['file:///etc/passwd', 'ftp://a.test/kit.tgz', 'data:text/plain,x', 'a.test/kit.tgz', ''])('refuses %j', async (address) => {
  const { fetcher, asked } = server({})
  await expect(download(address, to, none(), fetcher)).rejects.toThrow(/https/)
  expect(asked).toEqual([])
})

test('refuses a redirect to http', async () => {
  const { fetcher, asked } = server({ 'https://a.test/kit.tgz': hop('http://b.test/kit.tgz') })
  await expect(download('https://a.test/kit.tgz', to, none(), fetcher)).rejects.toThrow(/redirect.*https/i)
  expect(asked).toEqual(['https://a.test/kit.tgz'])
  expect(await left()).toEqual([])
})

test('follows three https redirects', async () => {
  const { fetcher, asked, inits } = server({
    'https://a.test/kit.tgz': hop('https://b.test/one', 301),
    'https://b.test/one': hop('/two', 307),
    'https://b.test/two': hop('three?sig=1', 308),
    'https://b.test/three?sig=1': () => new Response('the bytes')
  })
  expect(await download('https://a.test/kit.tgz', to, none(), fetcher)).toMatchObject({ bytes: 9 })
  expect(asked).toEqual(['https://a.test/kit.tgz', 'https://b.test/one', 'https://b.test/two', 'https://b.test/three?sig=1'])
  // Each hop is the downloader's own to look at: a fetcher is never let follow one.
  expect(inits.map((init) => init.redirect)).toEqual(['manual', 'manual', 'manual', 'manual'])
})

const chain = (length: number): Parameters<typeof server>[0] => ({
  ...Object.fromEntries(Array.from({ length }, (_, i) => [`https://a.test/${i}`, hop(`https://a.test/${i + 1}`)])),
  [`https://a.test/${length}`]: () => new Response('end')
})

test('follows five redirects', async () => {
  expect(await download('https://a.test/0', to, none(), server(chain(5)).fetcher)).toMatchObject({ bytes: 3 })
})

test('refuses a sixth', async () => {
  const { fetcher, asked } = server(chain(6))
  await expect(download('https://a.test/0', to, none(), fetcher)).rejects.toThrow(/more than 5 times/)
  expect(asked).toHaveLength(6)
  expect(await left()).toEqual([])
})

test('refuses a redirect with no address, and an answer that is not the file', async () => {
  expect(await refused({ 'https://a.test/kit.tgz': () => new Response(null, { status: 302 }) })).toMatch(/without saying where/)
  expect(await refused({ 'https://a.test/kit.tgz': () => new Response('no', { status: 404 }) })).toMatch(/404/)
  expect(await refused({ 'https://a.test/kit.tgz': () => new Response('part', { status: 206 }) })).toMatch(/206/)
  expect(await refused({ 'https://a.test/kit.tgz': () => new Response(null, { status: 204 }) })).toMatch(/204/)
})

test("no refusal says the address, whose query may be a key, nor the fetcher's own mention of it", async () => {
  const address = 'https://a.test/kit.tgz?token=hunter2'
  const tables: Parameters<typeof server>[0][] = [
    {},
    { [address]: () => new Response('no', { status: 403 }) },
    { [address]: hop('http://a.test/other?token=hunter2') },
    { [address]: () => Promise.reject(new TypeError(`Failed to fetch ${address}`)) }
  ]
  for (const answers of tables) {
    const why = await refused(answers, address)
    expect(why).not.toContain('hunter2')
    expect(why).not.toContain('a.test')
  }
})

test('says why the network failed', async () => {
  const fail = () => Promise.reject(new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND') }))
  expect(await refused({ 'https://a.test/kit.tgz': fail })).toMatch(/fetch failed.*ENOTFOUND/)
})

test('a Content-Length over 200 MB is refused before a byte is read', async () => {
  const { body, seen } = fed()
  const why = await refused({ 'https://a.test/kit.tgz': () => new Response(body, { headers: { 'content-length': String(MAX_ARCHIVE_BYTES + 1) } }) })
  expect(why).toMatch(/more than 200 MB/)
  expect(seen).toEqual({ pulls: 0, cancelled: true })
})

test('stops at 200 MB', async () => {
  const { body, seen, push } = fed()
  const answer = () => {
    push(new Uint8Array(10))
    // No length said, and more than there may be. The zeros are never touched, so they cost no memory to speak of.
    push(new Uint8Array(MAX_ARCHIVE_BYTES - 9))
    return new Response(body)
  }
  expect(await refused({ 'https://a.test/kit.tgz': answer })).toMatch(/more than 200 MB/)
  expect(seen.cancelled).toBe(true)
})

test('a body that fails leaves no file', async () => {
  const { body, seen, push, fail } = fed()
  const done = refused({ 'https://a.test/kit.tgz': () => new Response(body) })
  await until(() => seen.pulls > 0)
  push(Buffer.from('half'))
  await until(() => seen.pulls > 1)
  fail(new Error('net::ERR_CONNECTION_RESET'))
  expect(await done).toMatch(/ERR_CONNECTION_RESET/)
})

describe('the times', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  /** The words it fails with, or null while it runs. */
  function watched(done: Promise<unknown>): { why: string | null } {
    const seen: { why: string | null } = { why: null }
    done.then(
      () => (seen.why = 'it was saved'),
      (e: Error) => (seen.why = e.message)
    )
    return seen
  }

  test('stalls fail after 30 s', async () => {
    const { body, seen, push } = fed()
    const state = watched(download('https://a.test/kit.tgz', to, none(), server({ 'https://a.test/kit.tgz': () => new Response(body) }).fetcher))
    await until(() => seen.pulls === 1)
    await vi.advanceTimersByTimeAsync(29_000)
    push(Buffer.from('a'))
    await until(() => seen.pulls === 2)
    // Each byte starts the 30 s again.
    await vi.advanceTimersByTimeAsync(29_999)
    expect(state.why).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    await until(() => state.why !== null)
    expect(state.why).toMatch(/30 s/)
    expect(seen.cancelled).toBe(true)
    expect(await left()).toEqual([])
  })

  test('an answer that does not come fails after 30 s, even from a fetcher that hears no signal', async () => {
    let signal: AbortSignal | undefined
    const fetcher: typeof fetch = (_, init) => {
      signal = init?.signal ?? undefined
      return new Promise(() => {})
    }
    const state = watched(download('https://a.test/kit.tgz', to, none(), fetcher))
    await until(() => signal !== undefined)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(state.why).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    await until(() => state.why !== null)
    expect(state.why).toMatch(/30 s/)
    expect(signal?.aborted).toBe(true)
    expect(await left()).toEqual([])
  })

  test('the whole of it fails after 10 min, however steadily the bytes come', async () => {
    const { body, seen, push } = fed()
    const state = watched(download('https://a.test/kit.tgz', to, none(), server({ 'https://a.test/kit.tgz': () => new Response(body) }).fetcher))
    for (let i = 1; i <= 30; i++) {
      await until(() => seen.pulls === i)
      expect(state.why).toBeNull()
      await vi.advanceTimersByTimeAsync(20_000)
      if (i < 30) push(Buffer.from('a'))
    }
    await until(() => state.why !== null)
    expect(state.why).toMatch(/10 min/)
    expect(await left()).toEqual([])
  })

  test('nothing is left waiting once it is saved or refused', async () => {
    await download('https://a.test/kit.tgz', to, none(), server({ 'https://a.test/kit.tgz': () => new Response('x') }).fetcher)
    expect(vi.getTimerCount()).toBe(0)
    await expect(download('https://a.test/no', to, none(), server({}).fetcher)).rejects.toThrow()
    expect(vi.getTimerCount()).toBe(0)
  })
})

test('an abort leaves no file', async () => {
  const { body, seen, push } = fed()
  const stop = new AbortController()
  const done = download('https://a.test/kit.tgz', to, stop.signal, server({ 'https://a.test/kit.tgz': () => new Response(body) }).fetcher)
  const why = expect(done).rejects.toThrow(/cancelled/)
  await until(() => seen.pulls === 1)
  push(Buffer.from('half'))
  await until(() => seen.pulls === 2 && existsSync(to))
  stop.abort()
  await why
  expect(seen.cancelled).toBe(true)
  expect(await left()).toEqual([])
})

test('a signal aborted beforehand asks nothing', async () => {
  const { fetcher, asked } = server({})
  await expect(download('https://a.test/kit.tgz', to, AbortSignal.abort(), fetcher)).rejects.toThrow(/cancelled/)
  expect(asked).toEqual([])
})

test('what is already at the place is not written over or removed, nor a link followed', async () => {
  const { fetcher } = server({ 'https://a.test/kit.tgz': () => new Response('new') })
  await writeFile(to, 'old')
  await expect(download('https://a.test/kit.tgz', to, none(), fetcher)).rejects.toThrow(/EEXIST/)
  expect(await readFile(to, 'utf8')).toBe('old')
  await rm(to)
  await symlink(join(root, 'elsewhere'), to)
  await expect(download('https://a.test/kit.tgz', to, none(), fetcher)).rejects.toThrow(/EEXIST/)
  expect(await left()).toEqual(['kit.tgz'])
})

// What the app fetches with. Electron's own `fetch` cannot be used: asked not to follow a redirect, it rejects without
// saying where to, and let follow, it does not say where it went. Its `request` says both.
describe("the app's fetcher, on a stand-in for Electron's net", () => {
  function net() {
    const request = Object.assign(new EventEmitter(), { end: vi.fn(), abort: vi.fn(), setHeader: vi.fn() })
    const options: unknown[] = []
    return {
      request,
      options,
      fetcher: electronFetch({
        request: (asked) => {
          options.push(asked)
          return request
        }
      })
    }
  }

  const response = (statusCode: number, headers: Record<string, string | string[]>) => Object.assign(new Readable({ read() {} }), { statusCode, headers })

  test('a redirect is an answer with its status and where to, and is not followed', async () => {
    const { fetcher, request, options } = net()
    const got = fetcher('https://a.test/kit.tgz', { redirect: 'manual', signal: none() })
    expect(options).toEqual([{ url: 'https://a.test/kit.tgz', redirect: 'manual' }])
    expect(request.end).toHaveBeenCalled()
    request.emit('redirect', 302, 'GET', 'http://b.test/kit.tgz', {})
    const answer = await got
    expect([answer.status, answer.headers.get('location'), answer.body]).toEqual([302, 'http://b.test/kit.tgz', null])
    expect(request.abort).toHaveBeenCalled()
    // What the request says of its own end after that is nobody's.
    request.emit('error', new Error('Redirect was cancelled'))
  })

  test("a response is its status, headers and body, which download saves", async () => {
    const { fetcher, request } = net()
    const done = download('https://a.test/kit.tgz', to, none(), fetcher)
    await until(() => request.end.mock.calls.length > 0)
    const body = response(200, { 'content-length': '6', 'set-cookie': ['a=1', 'b=2'] })
    request.emit('response', body)
    body.push('abc')
    body.push('def')
    body.push(null)
    expect(await done).toMatchObject({ bytes: 6 })
    expect(await readFile(to, 'utf8')).toBe('abcdef')
  })

  test('a header that cannot be carried, and that download does not read, is not a failure', async () => {
    const { fetcher, request } = net()
    const done = download('https://a.test/kit.tgz', to, none(), fetcher)
    await until(() => request.end.mock.calls.length > 0)
    const body = response(200, { 'content-length': '3', 'content-disposition': 'attachment; filename="peça-€.tgz"' })
    request.emit('response', body)
    body.push('abc')
    body.push(null)
    expect(await done).toMatchObject({ bytes: 3 })
  })

  test.each<[string, number, Record<string, string>]>([
    ['a status under 200', 101, {}],
    ['a status over 599', 999, {}],
    ['a length that cannot be carried', 200, { 'content-length': '€' }],
    ['a location that cannot be carried', 302, { location: 'https://b.test/€' }]
  ])('%s rejects and ends the request, and nothing is thrown at the one who tells of it', async (_what, status, headers) => {
    const { fetcher, request } = net()
    const got = fetcher('https://a.test/kit.tgz', { signal: none() })
    const why = expect(got).rejects.toThrow(/answer that cannot be read/)
    // A throw in a listener of Electron's is an uncaught exception in main.
    expect(() => request.emit('response', response(status, headers))).not.toThrow()
    await why
    expect(request.abort).toHaveBeenCalled()
  })

  test.each<[string, number, string]>([
    ['whose address cannot be carried', 302, 'https://b.test/€'],
    ['with a status over 599', 999, 'https://b.test/kit.tgz']
  ])('a redirect %s rejects the same way', async (_what, status, where) => {
    const { fetcher, request } = net()
    const got = fetcher('https://a.test/kit.tgz', { redirect: 'manual', signal: none() })
    const why = expect(got).rejects.toThrow(/answer that cannot be read/)
    expect(() => request.emit('redirect', status, 'GET', where, {})).not.toThrow()
    await why
    expect(request.abort).toHaveBeenCalled()
  })

  test('a failed request rejects', async () => {
    const { fetcher, request } = net()
    const got = fetcher('https://a.test/kit.tgz', { signal: none() })
    request.emit('error', new Error('net::ERR_NAME_NOT_RESOLVED'))
    await expect(got).rejects.toThrow('net::ERR_NAME_NOT_RESOLVED')
  })

  test('a response that fails fails the download', async () => {
    const { fetcher, request } = net()
    const done = download('https://a.test/kit.tgz', to, none(), fetcher)
    const why = expect(done).rejects.toThrow(/ERR_CONNECTION_RESET/)
    await until(() => request.end.mock.calls.length > 0)
    const body = response(200, {})
    request.emit('response', body)
    body.push('abc')
    await until(() => existsSync(to))
    body.destroy(new Error('net::ERR_CONNECTION_RESET'))
    await why
    expect(await left()).toEqual([])
  })

  // Destroying Electron's response leaves its connection open and the bytes coming: only the request's abort ends it.
  test('giving up on a body ends the request: one too large, by what it says and by what comes', async () => {
    for (const headers of [{ 'content-length': String(MAX_ARCHIVE_BYTES + 1) }, {}] as Record<string, string>[]) {
      const { fetcher, request } = net()
      const done = download('https://a.test/kit.tgz', to, none(), fetcher)
      const why = expect(done).rejects.toThrow(/more than 200 MB/)
      await until(() => request.end.mock.calls.length > 0)
      const body = response(200, headers)
      request.emit('response', body)
      if (!headers['content-length']) body.push(Buffer.alloc(MAX_ARCHIVE_BYTES + 1))
      await why
      expect(request.abort).toHaveBeenCalled()
      expect(await left()).toEqual([])
    }
  })

  test('an abort ends the request, before the answer and during the body', async () => {
    for (const during of ['before', 'body']) {
      const { fetcher, request } = net()
      const stop = new AbortController()
      const done = download('https://a.test/kit.tgz', to, stop.signal, fetcher)
      const why = expect(done).rejects.toThrow(/cancelled/)
      await until(() => request.end.mock.calls.length > 0)
      if (during === 'body') {
        const body = response(200, {})
        request.emit('response', body)
        body.push('abc')
        await until(() => existsSync(to))
      }
      stop.abort()
      await why
      expect(request.abort).toHaveBeenCalled()
      expect(await left()).toEqual([])
    }
  })
})
