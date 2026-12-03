// Saving a toolkit's archive from an https address, which the person named: the only download MOLDA makes. Each
// redirect is looked at before it is followed, since each must be https too, and the answer is held to the archive's
// size and to three times, so that nothing waits for ever. No refusal says the address, whose query may be a key.

import { createHash } from 'node:crypto'
import { open, rm, type FileHandle } from 'node:fs/promises'
import type { Readable } from 'node:stream'
import { said } from '../../shared/within'
import { MAX_ARCHIVE_BYTES } from './archive'

const MOST_REDIRECTS = 5
/** Until the head of an answer, each redirect's too. */
const HEAD_MS = 30_000
/** With no byte coming. */
const QUIET_MS = 30_000
const WHOLE_MS = 10 * 60_000

const REDIRECTS = new Set([301, 302, 303, 307, 308])
const MB = 1024 * 1024

/** Why an address is not saved, in words for the person. */
class Refused extends Error {}

const tooLarge = () => new Refused(`What the address holds is more than ${MAX_ARCHIVE_BYTES / MB} MB, the most an archive may be.`)

/** A failure of the network or the disk, in words. Neither the address nor a file's path is part of them. */
function why(e: unknown): string {
  const code = (e as NodeJS.ErrnoException).code
  if (typeof code === 'string' && /^E[A-Z]+$/.test(code)) return code
  const cause = e instanceof Error && e.cause !== undefined ? `: ${said(e.cause)}` : ''
  return `${said(e)}${cause}`.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, 'the address')
}

/** An https address, or null for anything else. */
function https(address: string, base?: URL): URL | null {
  try {
    const url = new URL(address, base)
    return url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

/** What stops a download: its signal, or a time that ran out. */
function stopper(signal: AbortSignal) {
  const stop = new AbortController()
  const cancel = (): void => stop.abort(new Refused('The download was cancelled.'))
  if (signal.aborted) cancel()
  else signal.addEventListener('abort', cancel, { once: true })
  const after = (ms: number, words: string) => setTimeout(() => stop.abort(new Refused(words)), ms)
  const whole = after(WHOLE_MS, `The download took more than ${WHOLE_MS / 60_000} min.`)
  return {
    signal: stop.signal,
    /**
     * What `work` gives, unless the download is stopped or `ms` pass first. The stop does not wait for the work,
     * so a fetcher or a body that hears no signal holds nothing up.
     */
    async within<T>(work: () => Promise<T>, ms: number, words: string): Promise<T> {
      stop.signal.throwIfAborted()
      const timer = after(ms, words)
      let heard: () => void = () => {}
      const stopped = new Promise<never>((_, reject) => {
        heard = () => reject(stop.signal.reason)
        stop.signal.addEventListener('abort', heard, { once: true })
      })
      try {
        return await Promise.race([work(), stopped])
      } finally {
        clearTimeout(timer)
        stop.signal.removeEventListener('abort', heard)
      }
    },
    end(): void {
      clearTimeout(whole)
      signal.removeEventListener('abort', cancel)
    }
  }
}

type Stopper = ReturnType<typeof stopper>

/** Lets go of an answer that is not saved. Not waited for: a body that will not end is not a reason to wait. */
const drop = (response: Response): void => void response.body?.cancel().catch(() => {})

/** The answer that holds the file: redirects followed by hand, each to https. */
async function answer(address: string, stop: Stopper, fetcher: typeof fetch): Promise<Response> {
  let url = https(address)
  if (!url) throw new Refused('Only an https address can be downloaded.')
  for (let redirects = 0; ; redirects++) {
    const at = url.href
    const response = await stop.within(
      () => fetcher(at, { redirect: 'manual', signal: stop.signal }),
      HEAD_MS,
      `The address did not answer in ${HEAD_MS / 1000} s.`
    )
    if (!REDIRECTS.has(response.status)) {
      if (response.status === 200) return response
      drop(response)
      throw new Refused(`The address answered ${response.status}, not the file.`)
    }
    drop(response)
    if (redirects === MOST_REDIRECTS) throw new Refused(`The address redirected more than ${MOST_REDIRECTS} times.`)
    const to = response.headers.get('location')
    if (to === null) throw new Refused('The address redirected without saying where to.')
    url = https(to, url)
    if (!url) throw new Refused('The address redirected to one that is not https.')
  }
}

/**
 * Saves an https address into `to`, a file that is not there yet, following at most 5 redirects, each to https.
 * Answers the bytes saved and their SHA-256. Rejects with why, in words that do not say the address, leaving no
 * file: for an address or a redirect that is not https, any answer but 200, more than 200 MB (by its
 * `Content-Length` before a byte is read, and by what comes), 30 s with no head or no byte, 10 min in all, or an
 * abort. What is already at `to` is left as it is.
 *
 * A `fetcher` is asked with `redirect: 'manual'` and answers a redirect with its status and `location`. With none
 * given it is Electron's network, which follows the system's proxy. `progress` is told after each piece how many bytes
 * have come, and the whole where the answer's `Content-Length` still holds it.
 */
export async function download(
  url: string,
  to: string,
  signal: AbortSignal,
  fetcher?: typeof fetch,
  progress?: (bytes: number, total: number | undefined) => void
): Promise<{ bytes: number; sha256: string }> {
  const stop = stopper(signal)
  /** Open once this call has made the file, which is then its own to remove. */
  let file: FileHandle | null = null
  let body: ReadableStreamDefaultReader<Uint8Array> | null = null
  try {
    stop.signal.throwIfAborted()
    // Loaded only here: under test there is no Electron, and a fetcher is given.
    // Electron types its response as an event emitter alone; it is a node stream too.
    const asked = fetcher ?? electronFetch((await import('electron')).net as unknown as Net)
    const response = await answer(url, stop, asked)
    const length = Number(response.headers.get('content-length') ?? 0)
    if (length > MAX_ARCHIVE_BYTES) {
      drop(response)
      throw tooLarge()
    }
    if (!response.body) throw new Refused('The address answered with nothing.')
    body = response.body.getReader()
    // `wx`: nothing already there is written over, and no link is followed.
    file = await open(to, 'wx')
    const hash = createHash('sha256')
    let bytes = 0
    const reading = body
    for (;;) {
      const { done, value } = await stop.within(() => reading.read(), QUIET_MS, `Nothing came from the address for ${QUIET_MS / 1000} s.`)
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_ARCHIVE_BYTES) throw tooLarge()
      hash.update(value)
      await file.writeFile(value)
      // More than the answer said, as when it is compressed on its way, and its length says nothing of the whole.
      progress?.(bytes, bytes <= length ? length : undefined)
    }
    stop.signal.throwIfAborted()
    await file.close()
    return { bytes, sha256: hash.digest('hex') }
  } catch (e) {
    void body?.cancel().catch(() => {})
    if (file) {
      await file.close().catch(() => {})
      await rm(to, { force: true })
    }
    if (stop.signal.aborted) throw stop.signal.reason
    throw e instanceof Refused ? e : new Refused(`The download failed: ${why(e)}`)
  } finally {
    stop.end()
  }
}

/** What is used here of Electron's `net`. */
export interface Net {
  request(options: { url: string; redirect: 'manual' }): {
    on(event: 'redirect', heard: (status: number, method: string, to: string) => void): unknown
    on(event: 'response', heard: (response: Readable & { statusCode: number; headers: Record<string, string | string[]> }) => void): unknown
    on(event: 'error', heard: (e: Error) => void): unknown
    abort(): void
    end(): void
  }
}

/**
 * A `fetch` for `download` alone, on Electron's `net.request`: the same network as `net.fetch`, with the system's
 * proxy. `net.fetch` itself cannot be used. Asked with `redirect: 'manual'` it rejects ("Redirect was cancelled")
 * without saying where to, and let follow, it says neither that it did nor where it ended, so a redirect to http
 * would pass. `request` tells of each redirect before it goes, and one that is not followed there ends the request.
 */
export function electronFetch(net: Net): typeof fetch {
  return (address, init) =>
    new Promise<Response>((resolve, reject) => {
      const request = net.request({ url: String(address), redirect: 'manual' })
      const signal = init?.signal
      let body: Readable | null = null
      const abort = (): void => {
        const reason = new Error('The request was aborted.')
        request.abort()
        body?.destroy(reason)
        reject(reason)
      }
      signal?.addEventListener('abort', abort, { once: true })
      // Once the promise is settled, what the request says of its own end is heard and changes nothing.
      request.on('error', (e) => {
        body?.destroy(e)
        reject(e)
      })
      // What a server says may be what no `Response` takes. A throw out of one of these listeners would be an uncaught
      // exception in main, with the promise never settled.
      const heard = (status: number, make: () => void): void => {
        try {
          if (!(status >= 200 && status <= 599)) throw new Error(`its status is ${status}`)
          make()
        } catch (e) {
          request.abort()
          reject(new Error(`The address sent an answer that cannot be read: ${said(e)}`))
        }
      }
      request.on('redirect', (status, _, to) =>
        heard(status, () => {
          resolve(new Response(null, { status, headers: { location: to } }))
          request.abort()
        })
      )
      request.on('response', (response) =>
        heard(response.statusCode, () => {
          body = response
          // Only what `download` reads: another header may hold what `Headers` refuses, as a file's name may.
          const headers = new Headers()
          for (const name of ['content-length', 'location']) for (const one of [response.headers[name] ?? []].flat()) headers.append(name, one)
          // `download` wants only a 200's body (and some statuses take none), so any other's request ends here.
          const ok = response.statusCode === 200
          resolve(new Response(ok ? stream(response, () => request.abort()) : null, { status: response.statusCode, headers }))
          if (!ok) request.abort()
        })
      )
      request.end()
    })
}

/**
 * A node stream as a web one, read only as it is asked for. Given up on, it is destroyed and `end` is called: for
 * Electron's response, destroying it alone leaves the connection open.
 */
function stream(from: Readable, end: () => void): ReadableStream<Uint8Array> {
  const pieces = from[Symbol.asyncIterator]() as AsyncIterator<Buffer>
  // Heard from the start: a failure before the first read must not be one that nothing catches.
  from.on('error', () => {})
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const { done, value } = await pieces.next()
        if (done) controller.close()
        else controller.enqueue(new Uint8Array(value))
      },
      cancel() {
        end()
        from.destroy()
      }
    },
    { highWaterMark: 0 }
  )
}
