// The items of the open project: how each stands, a new one made, one placed, and what a ref of one is. The list is
// `molda.json`'s (`ProjectBook`, asked for anew each time); what a kind does is its toolkit's, and its faults are its
// own: one that throws, is slow or answers nonsense costs its own call alone.

import { lstat, mkdir, open, readdir, rmdir, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { CheckBuild, Description, Feature, Frame, ItemInfo, KindDef, ToolkitManifest, Vec3 } from '@molda/sdk'
import { z, type ZodRawShape } from 'zod'
import { isFinderFile } from '../shared/finderFiles'
import { APP_TITLE } from '../shared/app'
import type { ItemSpec, ItemState, KindInput, MakeableKind } from '../shared/items'
import { featuresProblem } from '../shared/linkChecks'
import type { FilePick } from '../shared/pick'
import type { ProjectInfo } from '../shared/project'
import { type ItemEntry, PROJECT_FILE, type ProjectFile } from '../shared/projectFile'
import { itemIdProblem, notRef, parseRef } from '../shared/ref'
import type { ToolkitFace } from '../shared/toolkits'
import { parseView } from '../shared/views'
import { spelled, spelledWords } from './exactName'
import type { ReadStanding } from './builds/reads'
import { standingFrame, standsOn } from './frame'
import type { ProjectBook } from './projectFile'
import type { FindItem } from './sceneContent'
import type { Loader } from './toolkits/loader'
import { said, within } from '../shared/within'

export const CREATE_TIMEOUT_MS = 30_000
export const DESCRIBE_TIMEOUT_MS = 10_000
export const FEATURES_TIMEOUT_MS = 10_000
/** The most characters of a description's label and of its line. */
const LABEL_LIMIT = 200
const LINE_LIMIT = 500

export interface ItemsDeps {
  /** The file of this project, if it is the one open. */
  book(project: Pick<ProjectInfo, 'id'>): ProjectBook | null
  toolkits: Pick<Loader, 'states' | 'loaded'>
  /** The kinds the toolkit of this id has registered. */
  kinds(toolkit: string): ReadonlyMap<string, KindDef>
  /**
   * The item this one's kind says it is placed with (`Reads.placedWith`), as last asked; null or no function for none.
   * Whoever answers it calls `changed` when it would answer another.
   */
  placedWith?(projectId: string, itemId: string): string | null
  /** The items this one's kind says it reads, as last asked, under the same rule as `placedWith`. */
  reads?(projectId: string, itemId: string): string[]
  /** The line this item's kind said for its card, as last asked (`CardLines`); undefined for none. Told only for a listed, ready item. */
  cardLine?(projectId: string, itemId: string): string | undefined
  log?(id: string, message: string): void
}

/** What is at a path, a link not followed; null for nothing. */
const standing = (path: string) =>
  lstat(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null
    throw e
  })

/** Whether this is the path of a file inside a folder, written with `/`: no step of it leads anywhere but down. */
const isInside = (path: string): boolean => !/[\\\0]/.test(path) && path.split('/').every((name) => name !== '' && name !== '.' && name !== '..')

const FRAME_MUST = 'A position and a rotation are each three numbers.'
const isTriple = (value: unknown): boolean => Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n))

/** Why a new item of this file cannot have the id: items and links share them. */
const idProblem = (id: string, { items, links }: ProjectFile): string | null =>
  itemIdProblem(id, items.map((item) => item.id), links.map((link) => link.id))

const oneLine =(value: string, limit: number): string => value.replace(/\s+/g, ' ').trim().slice(0, limit)

const copyOf = ([x, y, z]: Vec3): Vec3 => [x, y, z]

/** What the contract names of a feature, and no more, as a copy: what a toolkit keeps hold of stays its own. */
function featureOf(feature: Feature): Feature {
  if (feature.type === 'point') return { type: 'point', at: copyOf(feature.at) }
  if (feature.type === 'axis') return { type: 'axis', at: copyOf(feature.at), direction: copyOf(feature.direction) }
  if (feature.type === 'box') return { type: 'box', min: copyOf(feature.min), max: copyOf(feature.max) }
  return { type: 'outline', points: feature.points.map(copyOf), normal: copyOf(feature.normal) }
}

/** What a create wrote, so that one that fails leaves nothing of it: files, then the folders made for them. */
interface Made {
  files: string[]
  folders: string[]
}

/** Removes what was made and nothing else: a folder goes only when it is empty. */
async function takeBack({ files, folders }: Made): Promise<void> {
  for (const file of files.reverse()) await unlink(file).catch(() => {})
  for (const folder of folders.reverse()) await rmdir(folder).catch(() => {})
}

/** Makes this folder, never with its parents. One that is there is taken as it is, if it is a real folder. */
async function folderAt(path: string, made: Made): Promise<void> {
  try {
    await mkdir(path)
    made.folders.push(path)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || !(await standing(path))?.isDirectory()) throw e
  }
}

/** Writes the first files of an item into its folder, none over one that is there. */
async function writeFiles(dir: string, files: Array<[string, string | Uint8Array]>, made: Made): Promise<void> {
  for (const [path, content] of files) {
    const names = path.split('/')
    let at = dir
    for (const name of names.slice(0, -1)) await folderAt((at = join(at, name)), made)
    const file = join(at, names[names.length - 1])
    const handle = await open(file, 'wx')
    made.files.push(file)
    try {
      await handle.writeFile(content)
    } finally {
      await handle.close()
    }
  }
}

/** An item asked for: `input` is held to the kind's `createInput`, `{}` for none. */
export type NewItem = ItemSpec & {
  input?: Record<string, unknown>
  /** Handed to the kind's `create` as `picked`. Only `createFor` says it, once the person has chosen the file and said yes. */
  picked?: true
  /** Makes the item a reference or not, over the kind's `startsAsReference`; absent leaves it to the kind. */
  reference?: boolean
}

/** What is to be said of an item before it is made, or why it would not be. */
export interface Prepared {
  /** The id asked for, or the next free one of the kind. */
  id: string
  toolkitName: string
  kindName: string
  /** The names of the fields of the input the kind takes. */
  takes: string[]
  /** Whether it will be a reference: the argument if one was given, else where the kind says a new item starts. */
  reference: boolean
}

/** The most characters of an item's id (`ITEM_ID`). */
const ID_LIMIT = 40
/** The most characters of what a field of an input is said to be. */
const FIELD_LIMIT = 300

/**
 * How the New item form makes a kind: with a press when the shape requires nothing, after a file when the one thing it
 * requires is the pick's key, and else not at all. What a field is said to be comes from the schema's JSON form, since
 * the toolkit's zod may be a copy of its own; a shape that cannot be read that way is one to ask Claude for.
 */
export function howNew({ createInput, createPick }: KindDef): MakeableKind['how'] {
  if (!createInput) return createPick ? 'claude' : 'plain'
  let required: string[]
  try {
    required = (z.toJSONSchema(z.strictObject(createInput), { io: 'input', unrepresentable: 'any' }).required as string[] | undefined) ?? []
  } catch {
    return 'claude'
  }
  if (createPick) return required.every((name) => name === createPick.key) ? 'pick' : 'claude'
  return required.length === 0 ? 'plain' : 'claude'
}
/** The folders with something in them that a next free id is looked for past. */
const MOST_FOLDERS_PASSED = 1000

/**
 * `on`, where a method takes it, is what the project's running session was given of the toolkits (`SessionSwitches`):
 * whoever answers the session passes it, and it holds over what `molda.json` says. Without it the file's list holds.
 */
export class Items {
  private readonly listeners = new Set<() => void>()
  private readonly shownListeners = new Set<() => void>()
  /** One create at a time, so that two never share a folder. */
  private turn: Promise<unknown> = Promise.resolve()

  constructor(private readonly deps: ItemsDeps) {}

  /** The items as `molda.json` lists them, each as it stands now. */
  async list(project: ProjectInfo, on?: ReadonlySet<string>): Promise<ItemState[]> {
    const file = this.fileOf(project, on)
    return Promise.all(file.items.map((item) => this.stateOf(project, file, item)))
  }

  /** Whether `molda.json` of this project, which must be the one open, lists the item. */
  has(project: ProjectInfo, id: string): boolean {
    return this.deps.book(project)?.get().items.some((item) => item.id === id) ?? false
  }

  /** Every item `molda.json` lists, however it stands; none for a project that is not open. */
  all(project: ProjectInfo): ItemInfo[] {
    return this.deps.book(project)?.get().items.map((entry) => this.infoOf(project, entry)) ?? []
  }

  /**
   * The ids of the items that are not placed; none for a project that is not open. One that stands on another is never
   * among them, since it is not placed by itself: the one it stands on is. Nor is one whose kind draws nothing.
   */
  unplaced(project: ProjectInfo): string[] {
    return (
      this.deps.book(project)?.get().items.flatMap((entry) => (this.drawsNothing(entry) || standingFrame(this, project.id, entry.id) || standsOn(this, project.id, entry.id) ? [] : [entry.id])) ?? []
    )
  }

  /** The item and its kind, for whoever asks the kind something of it; or why there is none to ask, as the scene says it. */
  async find(project: ProjectInfo, id: string, on?: ReadonlySet<string>): ReturnType<FindItem> {
    const file = this.fileOf(project, on)
    const entry = file.items.find((item) => item.id === id)
    if (!entry) return { problem: `there is no item ${JSON.stringify(id)}` }
    const { state, problem, kindName } = await this.stateOf(project, file, entry)
    if (state !== 'ready') return { problem: (problem ?? state).replace(/\.$/, '') }
    // A kind the manifest lists and the toolkit never registered has nothing to be asked.
    const kind = this.deps.kinds(entry.toolkit).get(entry.kind) ?? { kind: entry.kind, name: kindName }
    return { item: this.infoOf(project, entry), kind }
  }

  /** The listed items whose kind builds, of those `withKinds` lists. */
  builders(project: ProjectInfo): Array<{ item: ItemInfo; kind: KindDef }> {
    return this.withKinds(project).filter(({ kind }) => kind.build && kind.sources)
  }

  /**
   * The listed items of toolkits that are loaded and switched on by `molda.json`, each with the kind registered for it,
   * whether or not its folder is there. None for a project that is not open.
   */
  withKinds(project: ProjectInfo): Array<{ item: ItemInfo; kind: KindDef }> {
    const file = this.deps.book(project)?.get()
    if (!file) return []
    const loaded = new Map(this.deps.toolkits.loaded().map(({ manifest }) => [manifest.id, manifest]))
    return file.items.flatMap((entry) => {
      const { toolkit } = entry
      if (!file.toolkits.includes(toolkit) || !loaded.get(toolkit)?.items.some((one) => one.kind === entry.kind)) return []
      const kind = this.deps.kinds(toolkit).get(entry.kind)
      return kind ? [{ item: this.infoOf(project, entry), kind }] : []
    })
  }

  /**
   * How an item stands for one that reads it: whether `molda.json` lists it, whether its toolkit is switched on there
   * and loaded, and whether its kind builds. `gone` for every item of a project that is not open.
   */
  standingOf(project: ProjectInfo, id: string): ReadStanding {
    const file = this.deps.book(project)?.get()
    const entry = file?.items.find((item) => item.id === id)
    if (!file || !entry) return 'gone'
    if (!file.toolkits.includes(entry.toolkit)) return 'off'
    if (!this.deps.toolkits.loaded().some(({ manifest }) => manifest.id === entry.toolkit)) return 'not-loaded'
    const kind = this.deps.kinds(entry.toolkit).get(entry.kind)
    return kind?.build && kind.sources ? 'builds' : 'no-build'
  }

  /**
   * Why an item is the project's no more: it left `molda.json`, or its toolkit is switched off there. Null for neither,
   * and for a project that is not open.
   */
  whyGone(project: ProjectInfo, { id, toolkit, kind }: ItemInfo): 'removed' | 'off' | null {
    const file = this.deps.book(project)?.get()
    if (!file) return null
    if (!file.items.some((item) => item.id === id && item.toolkit === toolkit && item.kind === kind)) return 'removed'
    return file.toolkits.includes(toolkit) ? null : 'off'
  }

  /** The ids of the toolkits switched on in the project. */
  switchedOn(project: ProjectInfo, on?: ReadonlySet<string>): string[] {
    return this.fileOf(project, on).toolkits
  }

  /** The kinds a new item can be made of now. */
  makeable(project: ProjectInfo, given?: ReadonlySet<string>): MakeableKind[] {
    const on = new Set(this.switchedOn(project, given))
    return this.deps.toolkits.loaded().flatMap(({ manifest }) => {
      if (!on.has(manifest.id)) return []
      const kinds = this.deps.kinds(manifest.id)
      const owner = this.faceOf(manifest.id)
      return manifest.items
        .filter(({ kind }) => kinds.get(kind)?.create)
        .map(({ kind, name }) => ({ toolkit: manifest.id, toolkitName: manifest.name, kind, name, owner, how: howNew(kinds.get(kind)!) }))
    })
  }

  /** The file a new item of the kind is made from in the New item form (`KindDef.createPick`); null for a kind with none. */
  pickOf(toolkit: string, kind: string): FilePick | null {
    const pick = this.deps.kinds(toolkit).get(kind)?.createPick
    return pick ? { key: pick.key, title: pick.title, extensions: [...pick.extensions] } : null
  }

  /** The input each kind takes that a new item can be made of now; none of a kind that takes none. */
  inputs(project: ProjectInfo, on?: ReadonlySet<string>): KindInput[] {
    return this.makeable(project, on).flatMap(({ toolkit, kind }) => {
      const shape = this.deps.kinds(toolkit).get(kind)?.createInput
      if (!shape || Object.keys(shape).length === 0) return []
      // The toolkit's zod may be a copy of its own: what a field is said to be is read from the schema's JSON form.
      let said: Record<string, { description?: unknown } | undefined> = {}
      try {
        said = (z.toJSONSchema(z.strictObject(shape), { io: 'input', unrepresentable: 'any' }).properties ?? {}) as typeof said
      } catch (e) {
        this.deps.log?.(toolkit, `the createInput of ${kind} cannot be listed: ${e instanceof Error ? e.message : String(e)}`)
      }
      const fields = Object.keys(shape).map((name) => {
        const description = said[name]?.description
        return { name, ...(typeof description === 'string' ? { description: description.slice(0, FIELD_LIMIT) } : {}) }
      })
      return [{ toolkit, kind, fields }]
    })
  }

  /**
   * Makes `<project>/<id>/` with the kind's first files, and only then lists the item in `molda.json`. It rejects in
   * words for the person, leaving nothing of what it made.
   */
  create(project: ProjectInfo, spec: NewItem, on?: ReadonlySet<string>): Promise<ItemState> {
    const done = this.turn.then(() => this.make(project, spec, on))
    this.turn = done.catch(() => {})
    return done
  }

  /**
   * What `create` would make, for whoever asks the person first: it refuses what `create` would, but for the input
   * (`checkInput`), and with no id gives the next free `<kind>-<n>`. Nothing is made.
   */
  async prepare(project: ProjectInfo, { toolkit, kind, id, reference }: { toolkit: string; kind: string; id?: string; reference?: boolean }): Promise<Prepared> {
    const file = await this.writableFile(project)
    // The kind first, so that no id is made of what is no kind.
    const { name, kindName, def } = this.kindFor(file, { toolkit, kind, id: id ?? '' })
    const found = id ?? (await this.freeId(project, file, kind))
    if (id !== undefined) {
      const wrong = idProblem(id, file)
      if (wrong !== null) throw new Error(wrong)
      await this.freeFolder(join(project.dir, id), id)
    }
    return { id: found, toolkitName: name, kindName, takes: Object.keys(def.createInput ?? {}), reference: reference ?? def.startsAsReference === true }
  }

  /** Rejects as `create` would for this input of a new item of the kind. Nothing is made. */
  async checkInput(project: ProjectInfo, spec: { toolkit: string; kind: string }, input: unknown): Promise<void> {
    const { name, kindName, def } = this.kindFor(this.fileOf(project), { ...spec, id: '' })
    await this.inputFor(def, name, kindName, input)
  }

  /** Where an item stands (`standingFrame`), as a copy; null for one that is not placed, or not there. */
  frame(project: ProjectInfo, id: string): Frame | null {
    const file = this.bookOf(project).get()
    const entry = file.items.find((item) => item.id === id)
    // A kind that draws nothing has no place, whatever `molda.json` still says of one.
    if (entry && this.drawsNothing(entry)) return null
    return standingFrame(this, project.id, id)
  }

  /**
   * The item's own frame, as `molda.json` has it, as a copy; null for none, and for a project that is not open. Where
   * the item stands is `standingFrame`'s to say.
   */
  frameOf(projectId: string, id: string): Frame | null {
    const frame = this.deps.book({ id: projectId })?.get().items.find((item) => item.id === id)?.frame
    return frame ? { position: [...frame.position], rotation: [...frame.rotation] } : null
  }

  /** The item this one is placed with, one `molda.json` lists; null for none. */
  placedWithOf(projectId: string, id: string): string | null {
    const other = this.deps.placedWith?.(projectId, id) ?? null
    if (other === null) return null
    const listed = this.deps.book({ id: projectId })?.get().items
    const mine = listed?.find((item) => item.id === id)
    const theirs = listed?.find((item) => item.id === other)
    // Nothing is placed with an item that draws nothing, and such an item is placed with nothing.
    if (!theirs || (mine && this.drawsNothing(mine)) || this.drawsNothing(theirs)) return null
    return other
  }

  /** Whether the item's kind draws nothing (`KindDef.drawsNothing`): it has no 3D view and no place in the Assembly. */
  private drawsNothing({ toolkit, kind }: Pick<ItemEntry, 'toolkit' | 'kind'>): boolean {
    return this.deps.kinds(toolkit).get(kind)?.drawsNothing === true
  }

  /**
   * With `of`, only an item of that toolkit is placed: a toolkit places its own. One that stands on another is not
   * placed (`standsOn`).
   */
  async place(project: ProjectInfo, id: string, frame: Frame, of?: string): Promise<void> {
    if (!isTriple(frame?.position) || !isTriple(frame?.rotation)) throw new Error(FRAME_MUST)
    const book = this.bookOf(project)
    // A file fixed since it was refused may be the one that lists the item.
    await book.readAgain()
    const check = (file: ProjectFile): void => {
      const entry = this.entryOf(file, id)
      if (of !== undefined && entry.toolkit !== of) throw new Error(`${id} is not an item of ${of}`)
      if (this.drawsNothing(entry)) throw new Error(`${id} draws nothing, so it has no place in the Assembly.`)
      const other = standsOn(this, project.id, id)
      if (other !== null) throw new Error(`${id} stands on ${other} and moves with it: move ${other} instead.`)
    }
    check(book.get())
    await book.change((file) => {
      check(file)
      const placed: Frame = { position: [...frame.position], rotation: [...frame.rotation] }
      return { ...file, items: file.items.map((item) => (item.id === id ? { ...item, frame: placed } : item)) }
    })
    this.changed()
  }

  /**
   * Marks an item a reference or not (`ItemInfo.reference`): the key of `molda.json` is written as true and taken out
   * for false. It changes nothing of how the item builds or where it stands.
   */
  async setReference(project: ProjectInfo, id: string, reference: boolean): Promise<void> {
    const book = this.bookOf(project)
    // A file fixed since it was refused may be the one that lists the item.
    await book.readAgain()
    this.entryOf(book.get(), id)
    await book.change((file) => {
      this.entryOf(file, id)
      return {
        ...file,
        items: file.items.map((item) => {
          if (item.id !== id) return item
          const { reference: _was, ...rest } = item
          return reference ? { ...rest, reference: true as const } : rest
        })
      }
    })
    this.changed()
  }

  /** What a ref is: the kind's answer, or the item's id with its kind's and toolkit's names. */
  async describe(project: ProjectInfo, ref: string, on?: ReadonlySet<string>): Promise<Description> {
    const { entry, kindName, toolkit, kind } = await this.referred(project, ref, on)
    const fallback = { label: entry.id, line: `${kindName} of ${toolkit}` }
    if (!kind?.describe) return fallback
    const answer = await this.asked(project, ref, entry, kind, toolkit)
    if (answer === null) return fallback
    if (typeof answer?.label !== 'string' || typeof answer.line !== 'string') {
      this.deps.log?.(entry.toolkit, `describe gave no description of ${ref}`)
      return fallback
    }
    return { label: oneLine(answer.label, LABEL_LIMIT), line: oneLine(answer.line, LINE_LIMIT) }
  }

  /**
   * Whether a ref names something. An item alone always does. A part of one does unless the item's kind has a
   * `describe` and it answers null; an item whose kind cannot be asked has none that is called unknown. It rejects as
   * `describe` does.
   */
  async knows(project: ProjectInfo, ref: string, on?: ReadonlySet<string>): Promise<boolean> {
    const { entry, toolkit, kind, rest } = await this.referred(project, ref, on)
    if (rest === null || !kind?.describe) return true
    return (await this.asked(project, ref, entry, kind, toolkit)) !== null
  }

  /**
   * What a ref has for the host's checks, as its kind says it from this build, which the host picked: null for a kind
   * with no `features`. It rejects with why there are none to use, as the end of "Not checked: ". The kind is given
   * `FEATURES_TIMEOUT_MS`; its signal aborts then, and with the one handed here, after which it is waited for no more.
   */
  async features(project: ProjectInfo, ref: string, build: CheckBuild, signal?: AbortSignal): Promise<Feature[] | null> {
    const { entry, toolkit, kind, problem } = await this.referred(project, ref)
    if (!kind) throw new Error((problem ?? `${toolkit} has nothing to ask of ${entry.id}`).replace(/\.$/, ''))
    if (!kind.features) return null
    const cancelled = new Error('the check was cancelled')
    if (signal?.aborted) throw cancelled
    const stop = new AbortController()
    let abort = (): void => {}
    const aborted = new Promise<never>((_done, fail) => {
      abort = () => {
        stop.abort()
        fail(cancelled)
      }
    })
    signal?.addEventListener('abort', abort, { once: true })
    let done: { value: unknown } | null
    try {
      const asked = (async () => kind.features!(ref, this.infoOf(project, entry), { project: { ...project }, build: { ...build }, signal: stop.signal }))()
      done = await within(Promise.race([asked, aborted]), FEATURES_TIMEOUT_MS)
    } catch (e) {
      if (e === cancelled) throw e
      throw new Error(`${toolkit} could not give the features of ${ref}: ${said(e)}`)
    } finally {
      signal?.removeEventListener('abort', abort)
    }
    if (!done) {
      stop.abort()
      throw new Error(`${toolkit} did not answer in ${FEATURES_TIMEOUT_MS / 1000} s`)
    }
    if (done.value === null) throw new Error(`${toolkit} does not know ${ref}`)
    const wrong = featuresProblem(done.value)
    if (wrong !== null) throw new Error(`${ref}'s features are not usable: ${wrong}`)
    return (done.value as Feature[]).map(featureOf)
  }

  /** Told whenever the list, or how one in it stands, may be another. */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /**
   * Told when what the window shows of the items may be another though the list and how an item stands are not (a
   * card's line): the window lists them again, and nothing else follows.
   */
  onShown(fn: () => void): () => void {
    this.shownListeners.add(fn)
    return () => void this.shownListeners.delete(fn)
  }

  /** What the window shows of the items may be another, and the list is not. */
  shown(): void {
    for (const listener of this.shownListeners) {
      try {
        listener()
      } catch (e) {
        console.error(e)
      }
    }
  }

  /** The list may be another: `molda.json` or the toolkits have changed. */
  changed(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch (e) {
        console.error(e)
      }
    }
  }

  /** The item a ref is of, and the kind to ask about it, if it can be asked; or why it is no ref of the project. */
  private async referred(
    project: ProjectInfo,
    ref: string,
    on?: ReadonlySet<string>
  ): Promise<{ entry: ItemEntry; rest: string | null; kindName: string; toolkit: string; kind: KindDef | undefined; problem?: string }> {
    const parsed = parseRef(ref)
    if (!parsed) throw new Error(notRef(ref))
    const file = this.fileOf(project, on)
    const entry = this.entryOf(file, parsed.item)
    const state = await this.stateOf(project, file, entry)
    // The toolkit is asked only of an item it can answer for.
    const kind = state.state === 'ready' ? this.deps.kinds(entry.toolkit).get(entry.kind) : undefined
    return { entry, rest: parsed.rest, kindName: state.kindName, toolkit: this.nameOf(entry.toolkit), kind, problem: state.problem }
  }

  /** What the kind's `describe` answers, or a refusal in words when it throws or is too slow. */
  private async asked(project: ProjectInfo, ref: string, entry: ItemEntry, kind: KindDef, toolkit: string): Promise<Description | null> {
    let done: { value: Description | null } | null
    try {
      done = await within(Promise.resolve(kind.describe!(ref, this.infoOf(project, entry), { project: { ...project } })), DESCRIBE_TIMEOUT_MS)
    } catch (e) {
      throw new Error(`${toolkit} could not describe ${ref}: ${said(e)}`)
    }
    if (!done) throw new Error(`${toolkit} did not describe ${ref} in ${DESCRIBE_TIMEOUT_MS / 1000} s.`)
    return done.value
  }

  private bookOf(project: ProjectInfo): ProjectBook {
    const book = this.deps.book(project)
    if (!book) throw new Error(`The project ${project.name} is not open.`)
    return book
  }

  /** A copy of the project's file, with the toolkits that hold for whoever asks. */
  private fileOf(project: ProjectInfo, on?: ReadonlySet<string>): ProjectFile {
    const file = this.bookOf(project).get()
    return on ? { ...file, toolkits: [...on] } : file
  }

  private entryOf(file: ProjectFile, id: string): ItemEntry {
    const entry = file.items.find((item) => item.id === id)
    if (entry) return entry
    const there = parseView(id, file.items.map((item) => ({ id: item.id, views: [] })))
    // `parseView` takes `map` and `assembly` as views, and neither is an item.
    throw new Error('problem' in there ? there.problem : `There is no item ${JSON.stringify(id)}.`)
  }

  /** A toolkit as the window draws it; one that is not here goes by its id. */
  private faceOf(toolkit: string): ToolkitFace {
    const found = this.deps.toolkits.states().find((one) => one.id === toolkit)
    return { name: found?.name ?? toolkit, ...(found?.icon ? { icon: found.icon } : {}) }
  }

  private nameOf(toolkit: string): string {
    return this.deps.toolkits.states().find((one) => one.id === toolkit)?.name ?? toolkit
  }

  private infoOf(project: ProjectInfo, { id, toolkit, kind, folder, reference }: ItemEntry): ItemInfo {
    return { id, toolkit, kind, dir: join(project.dir, folder), ...(reference ? { reference: true as const } : {}) }
  }

  private async stateOf(project: ProjectInfo, file: ProjectFile, entry: ItemEntry): Promise<ItemState> {
    const { id, toolkit, kind } = entry
    // One whose kind draws nothing has no place in the Assembly, whatever `molda.json` holds.
    const drawsNothing = this.drawsNothing(entry)
    const frame = drawsNothing ? null : standingFrame(this, project.id, id)
    // What it is placed with, which the window lists it under; none for one that stands by itself.
    const placedWith = drawsNothing || standsOn(this, project.id, id) === null ? null : this.placedWithOf(project.id, id)
    const reads = (this.deps.reads?.(project.id, id) ?? []).filter((read) => file.items.some((one) => one.id === read))
    const found = this.deps.toolkits.states().find((one) => one.id === toolkit)
    const kindName = found?.items.find((one) => one.kind === kind)?.name
    // The views are the manifest's, so there are none to name of a toolkit that is not loaded.
    const manifest = found?.status === 'loaded' ? this.deps.toolkits.loaded().find((one) => one.manifest.id === toolkit)?.manifest : undefined
    const stands = (state: ItemState['state'], problem?: string, cardLine?: string): ItemState => ({
      id, toolkit, kind, kindName: kindName ?? kind, frame, placedWith, state,
      ...(drawsNothing ? { drawsNothing: true as const } : {}),
      ...(cardLine === undefined ? {} : { cardLine }),
      ...(entry.reference ? { reference: true as const } : {}),
      ...(reads.length > 0 ? { reads } : {}),
      owner: this.faceOf(toolkit),
      ...(problem === undefined ? {} : { problem }),
      views: this.viewsOf(kind, manifest, drawsNothing),
      ...this.panelsOf(kind, manifest)
    })
    if (!found) return stands('toolkit-missing', `The toolkit ${JSON.stringify(toolkit)} is not here.`)
    if (!manifest) return stands('toolkit-failed', `${found.name} did not load: ${found.problem ?? 'no reason was given'}`)
    if (kindName === undefined) return stands('toolkit-failed', `${found.name} has no item kind ${JSON.stringify(kind)}.`)
    if (!file.toolkits.includes(toolkit)) return stands('toolkit-off', `${found.name} is switched off in this project.`)
    const name = await spelled(project.dir, entry.folder).catch(() => null)
    if (name && !name.exact && name.other !== null) return stands('folder-missing', spelledWords(entry.folder, name.other))
    const folder = name?.exact ? await standing(join(project.dir, entry.folder)).catch(() => null) : null
    if (!folder?.isDirectory()) return stands('folder-missing', `The folder ${entry.folder} is not there.`)
    const cardLine = this.deps.cardLine?.(project.id, id)
    return stands('ready', undefined, cardLine)
  }

  private viewsOf(kind: string, manifest: ToolkitManifest | undefined, drawsNothing: boolean): ItemState['views'] {
    if (!manifest?.items.some((one) => one.kind === kind)) return []
    const def = this.deps.kinds(manifest.id).get(kind)
    // A kind that builds is drawn by what its builds answer.
    const scene = !drawsNothing && (def?.scene || def?.build) ? [{ id: 'scene', name: '3D' }] : []
    return [...scene, ...manifest.views.filter((view) => view.kind === kind).map(({ id, name }) => ({ id, name }))]
  }

  private panelsOf(kind: string, manifest: ToolkitManifest | undefined): Pick<ItemState, 'panels'> {
    if (!manifest?.items.some((one) => one.kind === kind)) return {}
    const panels = manifest.panels.filter((panel) => panel.kind === kind).map(({ id, name }) => ({ id, name }))
    return panels.length ? { panels } : {}
  }

  /** The kind a new item is asked for with, or why none is made. */
  private kindFor(file: ProjectFile, { toolkit, kind }: ItemSpec): { name: string; kindName: string; def: KindDef & Required<Pick<KindDef, 'create'>> } {
    const found = this.deps.toolkits.states().find((one) => one.id === toolkit)
    if (!found) throw new Error(`There is no toolkit ${JSON.stringify(toolkit)}.`)
    if (!file.toolkits.includes(toolkit)) throw new Error(`${found.name} is switched off in this project.`)
    const manifest = this.deps.toolkits.loaded().find((one) => one.manifest.id === toolkit)?.manifest
    if (found.status !== 'loaded' || !manifest) throw new Error(`${found.name} did not load, so it makes no item.`)
    const listed = manifest.items.find((one) => one.kind === kind)
    if (!listed) {
      const kinds = manifest.items.map((one) => one.kind).join(', ')
      throw new Error(`${found.name} has no item kind ${JSON.stringify(kind)}. ${kinds ? `Its kinds are ${kinds}.` : 'It has no kinds.'}`)
    }
    const def = this.deps.kinds(toolkit).get(kind)
    if (!def?.create) throw new Error(`${found.name} cannot make a new ${listed.name}.`)
    return { name: found.name, kindName: listed.name, def: def as KindDef & Required<Pick<KindDef, 'create'>> }
  }

  /** The project's file as it now stands, once an item could be listed in it: before the toolkit does any work. */
  private async writableFile(project: ProjectInfo, on?: ReadonlySet<string>): Promise<ProjectFile> {
    const book = this.bookOf(project)
    await book.readAgain()
    if (!book.writable) throw new Error(`${PROJECT_FILE} in ${project.name} cannot be changed, so no item is made: ${APP_TITLE} said why when it read it.`)
    return this.fileOf(project, on)
  }

  /** Refuses a new item's folder that is there with something in it, that is no folder, or that is spelled otherwise. */
  private async freeFolder(dir: string, id: string): Promise<void> {
    const { other } = await spelled(dirname(dir), id)
    if (other !== null) throw new Error(`${other} is there already, and some computers take that name for ${id}: a new item's folder is spelled exactly as its id. Rename ${other}, or choose another id.`)
    const there = await standing(dir)
    if (there && !there.isDirectory()) throw new Error(`${id} is there already and is not a folder.`)
    if (there && (await readdir(dir)).some((name) => !isFinderFile(name))) throw new Error(`The folder ${id} is there already and is not empty.`)
  }

  /** The first `<kind>-<n>` that no item or link has, and whose folder is not there or is empty. */
  private async freeId(project: ProjectInfo, file: ProjectFile, kind: string): Promise<string> {
    // So many past what the file lists that only a project built to be in the way has them all taken.
    const most = file.items.length + file.links.length + MOST_FOLDERS_PASSED
    for (let n = 1; n <= most; n++) {
      const number = `-${n}`
      const id = `${kind.slice(0, ID_LIMIT - number.length).replace(/-+$/, '')}${number}`
      if (idProblem(id, file) === null && (await this.freeFolder(join(project.dir, id), id).then(() => true, () => false))) return id
    }
    throw new Error(`There is no free id for a new ${kind}.`)
  }

  /** The input as the kind's `createInput` reads it, or why it is refused, in the words of the shape. */
  private async inputFor(def: KindDef, name: string, kindName: string, input: unknown): Promise<Record<string, unknown>> {
    const shape: ZodRawShape = def.createInput ?? {}
    let done: { value: z.ZodSafeParseResult<unknown> } | null
    try {
      // Its checks and transforms are the toolkit's own code.
      done = await within(z.strictObject(shape).safeParseAsync(input ?? {}), CREATE_TIMEOUT_MS)
    } catch (e) {
      throw new Error(`${name} could not read the input of a new ${kindName}: ${said(e)}`)
    }
    if (!done) throw new Error(`${name} did not read the input of a new ${kindName} in ${CREATE_TIMEOUT_MS / 1000} s.`)
    const read = done.value
    if (!read.success) throw new Error(`The input of a new ${kindName} of ${name} is wrong:\n${z.prettifyError(read.error)}`)
    return read.data as Record<string, unknown>
  }

  private async make(project: ProjectInfo, spec: NewItem, on?: ReadonlySet<string>): Promise<ItemState> {
    const { toolkit, kind, id } = spec
    const file = await this.writableFile(project, on)
    const wrong = idProblem(id, file)
    if (wrong !== null) throw new Error(wrong)
    const { name, kindName, def } = this.kindFor(file, spec)
    const input = await this.inputFor(def, name, kindName, spec.input)

    // Not placed: the Assembly draws it once the person or the agent places it. The argument, where there is one,
    // is over the kind's say of where a new item starts.
    const reference = spec.reference ?? def.startsAsReference === true
    const entry: ItemEntry = { id, toolkit, kind, folder: id, frame: null, ...(reference ? { reference: true as const } : {}), extra: {} }
    const dir = join(project.dir, id)
    await this.freeFolder(dir, id)

    const made: Made = { files: [], folders: [] }
    try {
      await folderAt(dir, made)
      const files = await this.firstFiles(project, entry, def, name, kindName, input, spec.picked === true)
      // The toolkit may have taken a while: the project is held to be open still, here and by the book it has now.
      this.bookOf(project)
      await writeFiles(dir, files, made).catch((e: unknown) => {
        throw new Error(`${name} could not make ${id}: ${said(e)}`)
      })
      await this.bookOf(project).change((now) => {
        const since = idProblem(id, now)
        if (since !== null) throw new Error(since)
        return { ...now, items: [...now.items, entry] }
      })
    } catch (e) {
      await takeBack(made)
      throw e
    }
    this.changed()
    return this.stateOf(project, this.fileOf(project, on), entry)
  }

  /** What the kind answers a new item with, once it is files that can all be written inside its folder. */
  private async firstFiles(
    project: ProjectInfo,
    entry: ItemEntry,
    def: Required<Pick<KindDef, 'create'>>,
    name: string,
    kindName: string,
    input: Record<string, unknown>,
    picked: boolean
  ): Promise<Array<[string, string | Uint8Array]>> {
    let done: { value: unknown } | null
    try {
      done = await within(
        Promise.resolve(def.create(this.infoOf(project, entry), { project: { ...project }, input, ...(picked ? { picked: true as const } : {}) })),
        CREATE_TIMEOUT_MS
      )
    } catch (e) {
      throw new Error(`${name} could not make ${entry.id}: ${said(e)}`)
    }
    if (!done) throw new Error(`${name} did not make ${entry.id} in ${CREATE_TIMEOUT_MS / 1000} s.`)
    const answer = done.value
    const files = typeof answer === 'object' && answer !== null && !Array.isArray(answer) ? Object.entries(answer) : []
    if (files.length === 0) throw new Error(`${name} gave no files for a new ${kindName}.`)
    // All of them before any is written.
    for (const [path, content] of files) {
      if (!isInside(path)) throw new Error(`${name} could not make ${entry.id}: ${JSON.stringify(path)} is not a path inside the item's folder.`)
      if (typeof content !== 'string' && !(content instanceof Uint8Array)) {
        throw new Error(`${name} could not make ${entry.id}: ${JSON.stringify(path)} is neither text nor bytes.`)
      }
    }
    return files as Array<[string, string | Uint8Array]>
  }
}
