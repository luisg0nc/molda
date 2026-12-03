// The one queue of previews over the whole app: what a toolkit makes of a shelf entry or a library entry as a picture.
// One at a time, never while a build of that toolkit runs or waits, and only for what a person's window shows now. A
// toolkit's `preview` is its own code, so what it answers is never taken at its word: a null, a throw, a slow answer or
// a file that is not what it says leaves the entry with its toolkit's logo, logged and not told to the person.

import { randomBytes } from 'node:crypto'
import { mkdir, realpath, rm } from 'node:fs/promises'
import { isAbsolute, join, sep } from 'node:path'
import type { Preview } from '@molda/sdk'
import {
  DRAW_TIMEOUT_MS,
  isGlb,
  isPng,
  MAX_DRAWN_BYTES,
  MAX_PREVIEW_GLB_BYTES,
  MAX_PREVIEW_IMAGE_BYTES,
  PREVIEW_SIZE,
  PREVIEW_TIMEOUT_MS,
  type PreviewKey,
  type PreviewPicture,
  pictureType
} from '../../shared/preview'
import { isSpace, type Space } from '../../shared/space'
import { said, within } from '../../shared/within'
import { PREVIEWS, PreviewCache, plainBytes, WORKING } from './cache'

export interface PreviewsDeps {
  /** MOLDA's cache folder, as it is now. */
  root(): string
  /** Whether a build of this toolkit runs or waits. */
  busy(toolkit: string): boolean
  /** Draws a binary glTF as a PNG, in the window. It rejects where there is none to draw it. */
  draw(glb: Uint8Array, space: Space | undefined, signal: AbortSignal): Promise<Uint8Array>
  log(toolkit: string, line: string): void
  /** For a toolkit's whole preview, from when it starts: `PREVIEW_TIMEOUT_MS`. */
  timeoutMs?: number
}

/** What makes one preview: a toolkit's `preview`, handed the folder it writes in and the signal it is held to. */
export type Make = (out: string, signal: AbortSignal) => Promise<Preview | null>

interface Job {
  key: PreviewKey
  name: string
  make: Make
  stop: AbortController
  /** How many askers still want it. */
  wanted: number
  done(picture: PreviewPicture | null): void
  picture: Promise<PreviewPicture | null>
  started: boolean
}

const nameOf = ({ toolkit, version, library, entry }: PreviewKey): string => JSON.stringify([toolkit, version, library ?? null, entry])

export class Previews {
  private readonly cache: PreviewCache
  private readonly jobs = new Map<string, Job>()
  private readonly line: Job[] = []
  /** Those that gave no picture in this run, by name: they are not asked again until their toolkit is released or `forget`. */
  private readonly failed = new Set<string>()
  /** How many times each toolkit's failures were forgotten: a run that began before the last of them is not held to it. */
  private readonly forgotten = new Map<string, number>()
  private readonly listeners = new Set<(toolkit: string) => void>()
  private running = false
  /** Ends when the folders a run that was cut short left in `.working` are gone: none is made before. */
  private readonly swept: Promise<void>

  constructor(private readonly deps: PreviewsDeps) {
    this.cache = new PreviewCache(deps.root)
    this.swept = rm(join(deps.root(), PREVIEWS, WORKING), { recursive: true, force: true }).catch(() => {})
  }

  /**
   * The picture of an entry: the one kept for this key, else what `make` makes when its turn comes. Null for none, with
   * the reason logged. `wanted` is the entry's being on screen: once it aborts, a preview not yet started is dropped and
   * one that runs is told to stop, when no one else asks for it.
   */
  async ask(key: PreviewKey, make: Make, wanted?: AbortSignal): Promise<PreviewPicture | null> {
    const name = nameOf(key)
    if (wanted?.aborted) return null
    const kept = await this.cache.get(key).catch(() => null)
    if (kept) return kept
    // It may have left the screen while the cache was read.
    if (wanted?.aborted || this.failed.has(name)) return null
    let job = this.jobs.get(name)
    // One told to stop gives no picture, though it may still run: it is not joined.
    if (!job || job.stop.signal.aborted) {
      let done!: (picture: PreviewPicture | null) => void
      const picture = new Promise<PreviewPicture | null>((resolve) => (done = resolve))
      job = { key, name, make, stop: new AbortController(), wanted: 0, done, picture, started: false }
      this.jobs.set(name, job)
      this.line.push(job)
    }
    const mine = job
    mine.wanted++
    const leave = (): void => {
      if (--mine.wanted > 0) return
      mine.stop.abort()
      // Not started: it is dropped, and never made.
      if (!mine.started) this.finish(mine, null)
    }
    wanted?.addEventListener('abort', leave, { once: true })
    this.pump()
    try {
      return await mine.picture
    } finally {
      wanted?.removeEventListener('abort', leave)
    }
  }

  /** A toolkit is released: what waits for it is dropped, what runs is told to stop, and what failed may be asked again. */
  release(toolkit: string): void {
    for (const job of [...this.jobs.values()]) {
      if (job.key.toolkit !== toolkit) continue
      job.stop.abort()
      if (!job.started) this.finish(job, null)
    }
    this.unfail(toolkit)
  }

  /**
   * What a toolkit gave no picture of may be made now: its readiness changed, or its environment was synced. What failed
   * may be asked again, and whoever is listening is told, so that what is on screen asks.
   */
  forget(toolkit: string): void {
    this.forgotten.set(toolkit, (this.forgotten.get(toolkit) ?? 0) + 1)
    if (this.unfail(toolkit)) this.tellAgain(toolkit)
  }

  /** Told when a toolkit's entries that have no picture are worth asking for again. */
  onAgain(cb: (toolkit: string) => void): () => void {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }

  /** Whether any of the toolkit's was held as failed. */
  private unfail(toolkit: string): boolean {
    let any = false
    for (const name of [...this.failed]) {
      if ((JSON.parse(name) as string[])[0] !== toolkit) continue
      this.failed.delete(name)
      any = true
    }
    return any
  }

  private tellAgain(toolkit: string): void {
    for (const listener of this.listeners) {
      try {
        listener(toolkit)
      } catch (e) {
        console.error(e)
      }
    }
  }

  /** A build began or ended: what waited for its toolkit may start now. */
  check(): void {
    this.pump()
  }

  private finish(job: Job, picture: PreviewPicture | null): void {
    // Another may have its name by now (`ask`).
    if (this.jobs.get(job.name) === job) this.jobs.delete(job.name)
    const at = this.line.indexOf(job)
    if (at >= 0) this.line.splice(at, 1)
    job.done(picture)
  }

  /** Starts the first in the line whose toolkit builds nothing, if none runs. */
  private pump(): void {
    if (this.running) return
    const next = this.line.find((job) => !this.deps.busy(job.key.toolkit))
    if (!next) return
    this.line.splice(this.line.indexOf(next), 1)
    next.started = true
    this.running = true
    void this.run(next).finally(() => {
      this.running = false
      this.pump()
    })
  }

  private async run(job: Job): Promise<void> {
    const { key } = job
    const since = this.forgotten.get(key.toolkit)
    /** It failed, but of what its toolkit no longer is: it is not held to it, and is asked for again. */
    let stale = false
    const fail = (why: string): null => {
      // One that was told to stop says nothing of the next to be asked.
      if (!job.stop.signal.aborted) {
        if (this.forgotten.get(key.toolkit) === since) this.failed.add(job.name)
        else stale = true
      }
      this.deps.log(key.toolkit, `the preview of ${key.library ? `${key.library}/` : ''}${key.entry} gave no picture: ${why}`)
      return null
    }
    const out = join(this.deps.root(), PREVIEWS, WORKING, randomBytes(8).toString('hex'))
    let picture: PreviewPicture | null = null
    try {
      await this.swept
      await mkdir(out, { recursive: true })
      const limit = this.deps.timeoutMs ?? PREVIEW_TIMEOUT_MS
      const time = new AbortController()
      const signal = AbortSignal.any([job.stop.signal, time.signal])
      let answer: Preview | null
      try {
        const done = await within((async () => job.make(out, signal))(), limit)
        if (!done) {
          time.abort()
          picture = fail(`it did not answer in ${limit / 1000} s`)
          return
        }
        answer = done.value
      } catch (e) {
        picture = job.stop.signal.aborted ? null : fail(`it threw: ${said(e)}`)
        return
      }
      // Gone from the screen, or its toolkit released, while it ran: what it made is of no use.
      if (job.stop.signal.aborted) return
      if (answer === null) {
        picture = fail('it answered none')
        return
      }
      const why = await this.keep(job, out, answer)
      picture = typeof why === 'string' ? fail(why) : why
    } catch (e) {
      picture = fail(said(e))
    } finally {
      await rm(out, { recursive: true, force: true }).catch(() => {})
      this.finish(job, picture)
      if (stale) this.tellAgain(key.toolkit)
    }
  }

  /** Checks what a toolkit answered and keeps the picture it comes to; or says why it is none. */
  private async keep(job: Job, out: string, answer: unknown): Promise<PreviewPicture | string> {
    const { key } = job
    const given = (typeof answer === 'object' && answer !== null ? answer : {}) as Partial<Record<'image' | 'glb' | 'space', unknown>>
    const { image, glb, space } = given
    if ((image === undefined) === (glb === undefined)) return 'it must answer an image or a glb, and not both'
    const path = (image ?? glb) as unknown
    const inside = await insideOut(out, path)
    if (inside === null) return 'its file is not a plain file inside the folder it was given'
    if (image !== undefined) {
      const bytes = await plainBytes(inside, MAX_PREVIEW_IMAGE_BYTES)
      if (!bytes) return `its image is over ${MAX_PREVIEW_IMAGE_BYTES / 1024 / 1024} MiB, or no plain file`
      const type = pictureType(bytes)
      if (type === null) return 'its image is neither a PNG nor an SVG by its first bytes'
      return this.cache.put(key, bytes, type)
    }
    if (space !== undefined && !isSpace(space)) return `its space ${JSON.stringify(space)} is not one there is`
    const bytes = await plainBytes(inside, MAX_PREVIEW_GLB_BYTES)
    if (!bytes) return `its glb is over ${MAX_PREVIEW_GLB_BYTES / 1024 / 1024} MiB, or no plain file`
    if (!isGlb(bytes)) return 'its glb is not a binary glTF by its first bytes'
    // The window draws it, and is held to the same time as the toolkit was.
    const time = new AbortController()
    try {
      const drawn = await within(this.deps.draw(new Uint8Array(bytes), space as Space | undefined, time.signal), DRAW_TIMEOUT_MS)
      if (!drawn) {
        time.abort()
        return `the window did not draw it in ${DRAW_TIMEOUT_MS / 1000} s`
      }
      const png = drawn.value
      if (!(png instanceof Uint8Array) || !isPng(png) || png.length > MAX_DRAWN_BYTES) return 'the window gave no picture that is passed on'
      return this.cache.put(key, png, 'image/png')
    } catch (e) {
      return `the window could not draw it: ${said(e)}`
    }
  }
}

/** The real path of `path` when it is inside `out`, which is where a toolkit writes; null for any other. */
async function insideOut(out: string, path: unknown): Promise<string | null> {
  if (typeof path !== 'string' || path === '' || path.includes('\0') || !isAbsolute(path)) return null
  try {
    const base = await realpath(out)
    const real = await realpath(path)
    return real.startsWith(base + sep) ? real : null
  } catch {
    return null
  }
}

export { PREVIEW_SIZE }
