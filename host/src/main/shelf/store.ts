// The shelf: what the person keeps to use again, across projects. An entry is a folder of files put from an item's
// folder and copied back into one. What an entry is, and where a copy of it goes, its toolkit's shelf kind says: its
// code is its own, and one that throws or is slow costs its own entry alone. Every write is `copy.ts`'s, one change at
// a time.

import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rmdir } from 'node:fs/promises'
import { constants, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ItemInfo, ShelfEntry, ShelfKindDef } from '@molda/sdk'
import { sameFile } from '../../shared/fileNames'
import { APP_TITLE, toolName } from '../../shared/app'
import { ITEM_ID } from '../../shared/ref'
import { everyMode, type ShelfCard } from '../sessions/itemNew'
import type { PreviewPicture } from '../../shared/preview'
import type { KnownProject, ProjectInfo } from '../../shared/project'
import {
  COPY_FILE,
  type CopyFile,
  innerFolder,
  cutWords,
  MAX_SHELF_LINE,
  MAX_SHELF_LINE_KEPT,
  MAX_SHELF_NAME,
  MOST_SHELF_ENTRIES,
  readCopyFile,
  readShelfFile,
  SHELF_ENTRY_ID,
  SHELF_FILE,
  SHELF_FILES,
  SHELF_FORMAT,
  SHELF_READ_TIMEOUT_MS,
  type ShelfFile,
  type ShelfListing,
  type ShelfRow,
  type ShelfUses,
  writeCopyFile,
  writeShelfFile
} from '../../shared/shelf'
import { said, within } from '../../shared/within'
import type { Items } from '../items'
import type { Previews } from '../previews/queue'
import { fingerprint, noteIsFree, removeWhole, stage, standing, walkDown, writeBeside } from './copy'
import { type Sought, usesAmong } from './uses'

export interface ShelfDeps {
  /** The shelf's folder as it is now (`paths.ts`, `shelfDir`). */
  dir(): string
  items: Pick<Items, 'all' | 'find' | 'list'>
  /** The shelf kinds the toolkit of this id has registered. */
  kinds(toolkit: string): ReadonlyMap<string, ShelfKindDef>
  toolkitName(id: string): string
  /** The dialog for the shelf's folder; null when none is chosen. */
  pickFolder(): Promise<string | null>
  /** Keeps the folder chosen, as this computer's. */
  keepFolder(dir: string): void | Promise<void>
  log?(id: string, message: string): void
  /** The version of the toolkit that is loaded under this id: a preview is kept by it. */
  toolkitVersion?(id: string): string | undefined
  /** The one queue of previews over the app. Without it no entry has a preview. */
  previews?: Pick<Previews, 'ask'> & Partial<Pick<Previews, 'onAgain'>>
}

type Read = { name: string; line: string; problems: string[] }

/** The most items a card names. */
const MOST_ITEMS_SAID = 3

/** What a card says of the copies that a put leaves at the version that goes. */
function stayWords(items: readonly string[], held: string): string {
  if (items.length === 0) return ''
  if (items.length === 1) return ` The copy in ${items[0]} stays at ${held}.`
  const more = items.length - MOST_ITEMS_SAID
  const named = more > 0 ? `${items.slice(0, MOST_ITEMS_SAID).join(', ')} and ${more} more items` : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
  return ` The copies in ${named} stay at ${held}.`
}

/** The most characters of a folder a card names. */
const MAX_SHELF_PATH_SAID = 200
/** What would break a card's sentence into lines. */
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]/gu

export interface PutSpec {
  item: string
  folder: string
  id: string
  name: string
  /** What `folder` is measured from: the item's folder, unless it says `project`. */
  from?: 'item' | 'project'
  /**
   * The version of the entry that the person's yes replaces, said in words on their card ("replaces g27_pedal v2"). It
   * is how an entry is updated from a folder that is no copy of it; from a copy of it, none is needed.
   */
  replaces?: number
}

export interface Put {
  id: string
  version: number
  kindName: string
  problems: string[]
  /** Whether it was the next version of an entry that was there. */
  updated: boolean
  /** Whether the folder it was put from is now marked as a copy of that version: only an update marks one. */
  marked: boolean
}

export interface UseSpec {
  entry: string
  item: string
  /** Over a copy that has changes of its own too: they are lost. */
  replace?: boolean
  /** The version the person was asked about: with another on the shelf by now, nothing is written. */
  version?: number
}

/** `use` refused a copy whose files are not those of the version it names: the one refusal the person may overrule. */
export class CopyHasChanges extends Error {
  constructor(
    message: string,
    /** The copy's folder, from the project's: `<item>/<place>`. */
    readonly folder: string,
    /** The version the copy would become. */
    readonly version: number
  ) {
    super(message)
  }
}

export interface Used {
  entry: string
  item: string
  /** The copy's folder, from the project's: `<item>/<place>`. */
  folder: string
  version: number
  /** The version of the copy that was there; null for none. */
  replaced: number | null
}

const oneLine = (value: string, most: number): string => value.replace(/\s+/g, ' ').trim().slice(0, most)

const isRead = (value: unknown): value is Read => {
  const { name, line, problems } = (value ?? {}) as Partial<Read>
  return typeof name === 'string' && typeof line === 'string' && Array.isArray(problems) && problems.every((one) => typeof one === 'string')
}

/** The text of a plain file, never through a link; null for none that can be read. */
async function textOf(path: string): Promise<string | null> {
  try {
    if (!(await standing(path))?.isFile()) return null
    return await readFile(path, { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW })
  } catch {
    return null
  }
}

export class ShelfStore {
  private readonly listeners = new Set<() => void>()
  /** One change of the shelf, or of a copy of it, at a time. */
  private turn: Promise<unknown> = Promise.resolve()

  constructor(private readonly deps: ShelfDeps) {}

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** Every entry on the shelf, by id; with a project, which of its items each can be put into and what they hold. */
  async list(project: ProjectInfo | null, on?: ReadonlySet<string>): Promise<ShelfListing> {
    const dir = this.deps.dir()
    const entries = await this.entriesIn(dir)
    const ready = project ? new Set((await this.deps.items.list(project, on)).filter((one) => one.state === 'ready').map((one) => one.id)) : new Set<string>()
    const items = project ? this.deps.items.all(project).filter((item) => ready.has(item.id)) : []
    return { dir, entries: await Promise.all(entries.map((entry) => this.rowOf(dir, entry, items))) }
  }

  /** Where each entry is used among these projects (`uses.ts`). Nothing is written. */
  async uses(known: readonly KnownProject[]): Promise<ShelfUses> {
    const dir = this.deps.dir()
    const sought: Sought[] = []
    for (const file of await this.entriesIn(dir)) {
      const kind = this.deps.kinds(file.toolkit).get(file.kind)
      if (!kind) continue
      const entry = this.entryOf(dir, file)
      sought.push({
        entry: file.id,
        toolkit: file.toolkit,
        into: kind.into,
        placeIn: (item) => {
          try {
            return this.placeOf(kind, entry, item)
          } catch (e) {
            this.deps.log?.(file.toolkit, said(e))
            return null
          }
        }
      })
    }
    return usesAmong(known, sought)
  }

  /**
   * Copies `<item>/<folder>/` to the shelf as `id`: a new entry, or the next version of the one of that id, which is
   * made only from a copy of it (a folder whose `.shelf.json` names it, at the version the shelf has) or with `replaces`.
   * With `from` `project`, the folder is the project's own, such as one that several items share, and the item still says
   * whose kinds read it.
   */
  put(project: ProjectInfo, spec: PutSpec, on?: ReadonlySet<string>): Promise<Put> {
    return this.inTurn(() => this.putNow(project, spec, on))
  }

  /** Copies an entry's files into `<item>/<place>/`, where its kind says, over an older copy of the same entry only. */
  use(project: ProjectInfo, spec: UseSpec, on?: ReadonlySet<string>): Promise<Used> {
    return this.inTurn(() => this.useNow(project, spec, on))
  }

  /**
   * What the shelf says of a call of `shelf_put` or `shelf_use` before the person's card: what a yes does, and whether a
   * put is of a new entry, which alone follows the chat's mode (`sessions/itemNew.ts`). It is asked before the call
   * runs, so its arguments are not yet checked. Undefined for another tool, and where it cannot tell. It reads at once,
   * following no link, and writes nothing; what the call then does is the call's to check.
   */
  card(project: ProjectInfo, tool: string, input: unknown): ShelfCard | undefined {
    const args = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
    if (tool === toolName('shelf_put')) return this.putCard(project, args)
    if (tool === toolName('shelf_use')) {
      const words = this.useCard(project, args)
      return words === undefined ? undefined : { words }
    }
    return undefined
  }

  private putCard(project: ProjectInfo, { id, item: itemId, folder, from, replaces }: Record<string, unknown>): ShelfCard | undefined {
    if (typeof id !== 'string' || !SHELF_ENTRY_ID.test(id) || typeof itemId !== 'string' || !ITEM_ID.test(itemId)) return undefined
    const there = this.heldNow(id)
    if (there === 'unreadable') return undefined
    const names = typeof folder === 'string' ? innerFolder(folder) : null
    // Said on one line and cut: it is the agent's own words in MOLDA's sentence.
    const inner = names ? cutWords((folder as string).replace(BREAKS, ' '), MAX_SHELF_PATH_SAID) : null
    const named = inner === null ? 'a folder' : from === 'project' ? inner : `${itemId}/${inner}`
    if (!there) {
      return { words: replaces === undefined ? `A yes puts ${named} on the shelf as a new entry, ${id}.` : `There is no ${id} on the shelf to replace, so a yes changes nothing.`, newEntry: true }
    }
    const held = `v${there.version}`
    if (replaces !== undefined && replaces !== there.version) return { words: `This put names v${Number(replaces)}, and the shelf has ${id} ${held}, so a yes changes nothing.` }
    const items = this.deps.items.all(project)
    const item = items.find((one) => one.id === itemId)
    if (!item) return undefined
    const base = from === 'project' ? project.dir : item.dir
    if (replaces === undefined) {
      // As `put` will have it: without `replaces` an entry is updated from a copy of its version alone.
      const copy = names && this.copyNow(base, names)
      if (copy?.entry !== id) return { words: `This put is from ${named}, which is no copy of ${id}, so a yes changes nothing.` }
      if (copy.version !== there.version) return { words: `This put is from ${named}, a copy of v${copy.version}, and the shelf has ${id} ${held}, so a yes changes nothing.` }
    }
    const staying = this.holders(there, items, names && join(base, ...names))
    return { words: `A yes replaces ${id} ${held} on the shelf with ${named}, which becomes v${there.version + 1}. ${everyMode(held)}${stayWords(staying, held)}` }
  }

  /** The items of the project with a copy of the entry at its version, but for the folder at `from`, which a put marks as the new one. */
  private holders(file: ShelfFile, items: ItemInfo[], from: string | null): string[] {
    const kind = this.deps.kinds(file.toolkit).get(file.kind)
    if (!kind) return []
    const entry = this.entryOf(this.deps.dir(), file)
    return items.flatMap((item) => {
      if (item.toolkit !== file.toolkit || !kind.into.includes(item.kind)) return []
      try {
        const names = this.placeOf(kind, entry, item)
        if (from !== null && sameFile(join(item.dir, ...names), from)) return []
        const copy = this.copyNow(item.dir, names)
        return copy?.entry === file.id && copy.version === file.version ? [item.id] : []
      } catch {
        return []
      }
    })
  }

  /** The `.shelf.json` of the folder `names` below `base` as it is this moment, through real folders alone; null for none. */
  private copyNow(base: string, names: readonly string[]): CopyFile | null {
    try {
      let at = base
      for (const name of names) {
        at = join(at, name)
        if (!lstatSync(at).isDirectory()) return null
      }
      const path = join(at, COPY_FILE)
      if (!lstatSync(path).isFile()) return null
      return readCopyFile(readFileSync(path, { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW }))
    } catch {
      return null
    }
  }

  private useCard(project: ProjectInfo, { entry: id, item: itemId, replace }: Record<string, unknown>): string | undefined {
    if (typeof id !== 'string' || !SHELF_ENTRY_ID.test(id)) return undefined
    const file = this.heldNow(id)
    const item = this.deps.items.all(project).find((one) => one.id === itemId)
    if (!file || file === 'unreadable' || !item) return undefined
    const kind = this.deps.kinds(file.toolkit).get(file.kind)
    if (!kind || item.toolkit !== file.toolkit || !kind.into.includes(item.kind)) return undefined
    let folder: string
    try {
      folder = `${item.id}/${this.placeOf(kind, this.entryOf(this.deps.dir(), file), item).join('/')}`.replace(BREAKS, ' ')
    } catch {
      return undefined
    }
    const copies = `A yes copies ${id} v${file.version} into ${folder}`
    return replace === true ? `${copies}, and any changes made in ${folder} are lost. ${everyMode('them')}` : `${copies}.`
  }

  /** The `shelf.json` of an entry as it is this moment; null for no entry of the id, `unreadable` for one that cannot be read. */
  private heldNow(id: string): ShelfFile | 'unreadable' | null {
    const at = join(this.deps.dir(), id)
    try {
      if (!lstatSync(at).isDirectory()) return 'unreadable'
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : 'unreadable'
    }
    try {
      const path = join(at, SHELF_FILE)
      if (!lstatSync(path).isFile()) return 'unreadable'
      const file = readShelfFile(readFileSync(path, { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW }))
      return file && file.id === id ? file : 'unreadable'
    } catch {
      return 'unreadable'
    }
  }

  /** Takes an entry off the shelf. The copies in projects stay. */
  remove(id: string): Promise<void> {
    return this.inTurn(async () => {
      const dir = this.deps.dir()
      // Only what its shelf.json says is an entry: the folder chosen for the shelf may hold anything else.
      if (!SHELF_ENTRY_ID.test(id) || 'problem' in (await this.fileOf(dir, id))) throw new Error(`There is no entry ${JSON.stringify(id)} on the shelf.`)
      await removeWhole(join(dir, id))
      this.changed()
    })
  }

  /**
   * The picture of an entry its kind makes, from the entry's copy, when the queue's turn comes (`previews`): null for an
   * entry with none, to be shown by its toolkit's logo. `wanted` aborts when the entry is no longer on screen. Only a
   * folder this reads is handed to the kind, which only reads it.
   */
  async preview(id: string, wanted?: AbortSignal): Promise<PreviewPicture | null> {
    const { previews, toolkitVersion } = this.deps
    if (!previews || !SHELF_ENTRY_ID.test(id)) return null
    const dir = this.deps.dir()
    const file = await this.fileOf(dir, id)
    if ('problem' in file) return null
    const kind = this.deps.kinds(file.toolkit).get(file.kind)
    const version = toolkitVersion?.(file.toolkit)
    if (!kind?.preview || version === undefined) return null
    const entry = this.entryOf(dir, file)
    // An entry put again, or removed and put again, is another picture: its version and the time it was made say which.
    const hash = createHash('sha256').update(JSON.stringify([file.id, file.version, file.madeAt])).digest('hex').slice(0, 24)
    return previews.ask({ toolkit: file.toolkit, version, entry: hash }, (out, signal) => kind.preview!(entry.dir, out, signal), wanted)
  }

  /** Told which toolkit's pictures, of entries and of libraries, are worth asking for again (`Previews.forget`). */
  onPreviewsAgain(cb: (toolkit: string) => void): () => void {
    return this.deps.previews?.onAgain?.(cb) ?? (() => {})
  }

  /** Another folder to read and put entries in, which the person chooses. Nothing is copied there. */
  async changeFolder(): Promise<boolean> {
    const chosen = await this.deps.pickFolder()
    if (chosen === null) return false
    await this.inTurn(async () => {
      await this.deps.keepFolder(chosen)
      this.changed()
    })
    return true
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.turn.then(work)
    this.turn = done.catch(() => {})
    return done
  }

  private changed(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch (e) {
        console.error(e)
      }
    }
  }

  /** The `shelf.json` of the entry of this id in `dir`, or why there is none to take. */
  private async fileOf(dir: string, id: string): Promise<ShelfFile | { problem: string }> {
    if (!(await standing(join(dir, id)))?.isDirectory()) return { problem: 'it is not a folder' }
    const text = await textOf(join(dir, id, SHELF_FILE))
    const file = text === null ? null : readShelfFile(text)
    if (!file) return { problem: `its ${SHELF_FILE} cannot be read` }
    if (file.id !== id) return { problem: `its ${SHELF_FILE} names ${file.id}` }
    if (!(await standing(join(dir, id, SHELF_FILES)))?.isDirectory()) return { problem: `it has no folder ${SHELF_FILES}` }
    return file
  }

  private async idsIn(dir: string): Promise<string[]> {
    const names = await readdir(dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return []
      throw new Error(`The shelf at ${dir} cannot be read: ${said(e)}`)
    })
    return names.filter((name) => SHELF_ENTRY_ID.test(name)).sort()
  }

  private async entriesIn(dir: string): Promise<ShelfFile[]> {
    const found: ShelfFile[] = []
    for (const id of await this.idsIn(dir)) {
      if (found.length === MOST_SHELF_ENTRIES) break
      const file = await this.fileOf(dir, id)
      if ('problem' in file) this.deps.log?.('shelf', `${join(dir, id)} is no entry that can be read: ${file.problem}`)
      else found.push(file)
    }
    return found
  }

  /** What a kind says the folder `dir` is: its answer, null for none of its kind, or why it gave none. */
  private async ask(toolkit: string, kind: ShelfKindDef, dir: string): Promise<Read | null | { failed: string }> {
    const stop = new AbortController()
    const failed = (why: string): { failed: string } => {
      this.deps.log?.(toolkit, `the shelf kind ${kind.kind} ${why}`)
      return { failed: `${kind.name} ${why}` }
    }
    try {
      const done = await within((async () => kind.read(dir, { signal: stop.signal }))(), SHELF_READ_TIMEOUT_MS)
      if (!done) {
        stop.abort()
        return failed(`did not answer in ${SHELF_READ_TIMEOUT_MS / 1000} s`)
      }
      const answer: unknown = done.value
      if (answer === null) return null
      if (!isRead(answer)) return failed('gave an answer that is not { name, line, problems }')
      return {
        name: oneLine(answer.name, MAX_SHELF_NAME),
        line: cutWords(answer.line.replace(/\s+/g, ' ').trim(), MAX_SHELF_LINE_KEPT),
        problems: answer.problems.slice(0, 10).map((one) => oneLine(one, MAX_SHELF_LINE))
      }
    } catch (e) {
      return failed(`could not read it: ${said(e)}`)
    }
  }

  private entryOf(dir: string, { id, toolkit, kind, name, version }: ShelfFile): ShelfEntry {
    return { id, toolkit, kind, name, version, dir: join(dir, id, SHELF_FILES) }
  }

  /** The folder inside the item where a copy of the entry goes, as names; it rejects with why there is none. */
  private placeOf(kind: ShelfKindDef, entry: ShelfEntry, item: ItemInfo): string[] {
    const named = this.deps.toolkitName(entry.toolkit)
    let place: unknown
    try {
      place = kind.place({ ...entry }, { ...item })
    } catch (e) {
      throw new Error(`${named} could not say where ${entry.id} goes in ${item.id}: ${said(e)}`)
    }
    const names = innerFolder(place)
    if (!names) throw new Error(`${named} puts ${entry.id} in ${JSON.stringify(place)}, which is not a folder inside the item.`)
    return names
  }

  /** What the copy at `path` is: its `.shelf.json`, if it is a real folder that has one. */
  private async copyAt(path: string): Promise<CopyFile | null> {
    const text = await textOf(join(path, COPY_FILE))
    return text === null ? null : readCopyFile(text)
  }

  private async rowOf(dir: string, file: ShelfFile, items: ItemInfo[]): Promise<ShelfRow> {
    const { id, toolkit, version, name, madeAt } = file
    const toolkitName = this.deps.toolkitName(toolkit)
    const kind = this.deps.kinds(toolkit).get(file.kind)
    const row: ShelfRow = { id, name, toolkit, toolkitName, kind: file.kind, kindName: kind?.name ?? file.kind, version, madeAt, line: '', problems: [], items: [] }
    if (!kind) return { ...row, problems: [`${toolkitName} is not here to read this entry.`] }
    const entry = this.entryOf(dir, file)
    const read = await this.ask(toolkit, kind, entry.dir)
    if (read === null) row.problems = [`${kind.name} of ${toolkitName} does not know these files.`]
    else if ('failed' in read) row.problems = [`${read.failed}.`]
    else {
      row.line = read.line
      row.problems = read.problems
    }
    for (const item of items) {
      if (item.toolkit !== toolkit || !kind.into.includes(item.kind)) continue
      try {
        const copy = await walkDown(item.dir, this.placeOf(kind, entry, item))
        const held = copy.there ? await this.copyAt(copy.path) : null
        // A folder that is there and is no copy of this entry would refuse it: it is not offered.
        if (copy.there && held?.entry !== id) continue
        row.items.push({ item: item.id, has: held?.version ?? null })
      } catch (e) {
        this.deps.log?.(toolkit, `${id} cannot be put into ${item.id}: ${said(e)}`)
      }
    }
    return row
  }

  /** The item, which has to be one a toolkit can be asked about. */
  private async itemOf(project: ProjectInfo, id: string, on?: ReadonlySet<string>): Promise<ItemInfo> {
    const found = await this.deps.items.find(project, id, on)
    if ('problem' in found) throw new Error(`${found.problem}.`)
    return found.item
  }

  private async putNow(project: ProjectInfo, { item: itemId, folder, id, name, from, replaces }: PutSpec, on?: ReadonlySet<string>): Promise<Put> {
    if (!SHELF_ENTRY_ID.test(id)) throw new Error(`${JSON.stringify(id)} is no id of a shelf entry: small letters, digits and _, a letter first, 2 to 48 characters.`)
    if (!name.trim()) throw new Error('A shelf entry has a name.')
    if (name.trim().length > MAX_SHELF_NAME) throw new Error(`A shelf entry's name is at most ${MAX_SHELF_NAME} characters.`)
    const names = innerFolder(folder)
    const ofProject = from === 'project'
    if (!names) throw new Error(`${JSON.stringify(folder)} is not a folder inside the ${ofProject ? 'project' : 'item'}, such as "box/shelf".`)
    /** The folder as it is said to the agent. */
    const named = ofProject ? folder : `${itemId}/${folder}`
    const item = await this.itemOf(project, itemId, on)
    const toolkit = this.deps.toolkitName(item.toolkit)
    const kinds = [...this.deps.kinds(item.toolkit).values()]
    if (kinds.length === 0) throw new Error(`${toolkit} keeps nothing on the shelf.`)
    const source = await walkDown(ofProject ? project.dir : item.dir, names)
    if (!source.there) throw new Error(`${named} is not there.`)

    const dir = this.deps.dir()
    const target = join(dir, id)
    const there = (await standing(target)) ? await this.fileOf(dir, id) : null
    if (there && 'problem' in there) throw new Error(`${id} is on the shelf already and cannot be read (${there.problem}), so it is not written over. Choose another id, or remove it.`)
    if (!there && (await this.idsIn(dir)).length >= MOST_SHELF_ENTRIES) {
      throw new Error(`The shelf holds at most ${MOST_SHELF_ENTRIES} entries, and it has that many. Remove one to make room.`)
    }
    const taken = (): Error => {
      const { kind, toolkit: owner } = there as ShelfFile
      const kindName = this.deps.kinds(owner).get(kind)?.name.toLowerCase() ?? kind
      return new Error(`${id} is on the shelf already, as a ${kindName} of ${this.deps.toolkitName(owner)}: choose another id.`)
    }
    if (there && there.toolkit !== item.toolkit) throw taken()
    if (!there && replaces !== undefined) throw new Error(`There is no ${id} on the shelf to replace.`)

    // An entry is updated from a copy of it, or by what the person said yes to in words (`replaces`), never by a folder
    // that merely has its id.
    if (there) {
      const held = await this.copyAt(source.path)
      if (replaces !== undefined) {
        if (replaces !== there.version) throw new Error(`This put replaces v${replaces}, but the shelf has ${id} v${there.version}: if v${there.version} is to be replaced, put again with replaces: ${there.version}.`)
      } else if (held?.entry !== id) {
        throw new Error(
          `${id} is on the shelf already, as v${there.version}. An entry is updated from a copy of it: edit the copy that shelf_use made (its ${COPY_FILE} names ${id}) and put that folder. ` +
            `To replace it from ${named} instead, say so in the chat and put again with replaces: ${there.version}, which ${APP_TITLE} asks the person about.`
        )
      } else if (held.version !== there.version) {
        throw new Error(
          `${named} is a copy of v${held.version}, and the shelf has v${there.version}: putting it would lose what v${there.version} has. ` +
            `Use ${id} again (shelf_use) to bring the copy up to date, or put again with replaces: ${there.version}, which ${APP_TITLE} asks the person about.`
        )
      }
    }

    // An update marks the folder it was put from: where that would write over a file of the person's, nothing is put.
    if (there) await noteIsFree(source.path, COPY_FILE)

    await mkdir(dir, { recursive: true })
    const staged = await stage(source.path, dir, { under: SHELF_FILES, skip: [COPY_FILE] })
    try {
      // The kinds read the copy: what they see is what the shelf will hold.
      let kind: ShelfKindDef | undefined
      let read: Read | undefined
      const failures: string[] = []
      for (const one of kinds) {
        const answer = await this.ask(item.toolkit, one, staged.files)
        if (answer === null) continue
        if ('failed' in answer) failures.push(answer.failed)
        else {
          kind = one
          read = answer
          break
        }
      }
      if (!kind || !read) {
        const known = `Its kinds are ${kinds.map((one) => one.name).join(', ')}.`
        throw new Error([`No kind of shelf entry of ${toolkit} reads ${named}. ${known}`, ...failures.map((one) => `${one}.`)].join(' '))
      }
      if (there && there.kind !== kind.kind) throw taken()
      const version = (there?.version ?? 0) + 1
      const hash = there ? await fingerprint(staged.files) : null
      await staged.write(
        SHELF_FILE,
        writeShelfFile({ format: SHELF_FORMAT, id, toolkit: item.toolkit, kind: kind.kind, name: name.trim(), version, madeAt: new Date().toISOString(), from: { project: project.name, item: itemId } })
      )
      await staged.commit(target, { replace: there !== null })
      // The folder it was put from is now a copy of that version, so that it is where the next one is put from.
      const marked = hash !== null && (await writeBeside(source.path, COPY_FILE, writeCopyFile({ entry: id, version, copiedAt: new Date().toISOString(), hash })))
      this.changed()
      return { id, version, kindName: kind.name, problems: read.problems, updated: there !== null, marked }
    } finally {
      await staged.drop()
    }
  }

  private async useNow(project: ProjectInfo, { entry: id, item: itemId, replace, version }: UseSpec, on?: ReadonlySet<string>): Promise<Used> {
    const dir = this.deps.dir()
    const missing = new Error(`There is no entry ${SHELF_ENTRY_ID.test(id) ? id : JSON.stringify(id)} on the shelf.`)
    if (!SHELF_ENTRY_ID.test(id) || !(await standing(join(dir, id)))) throw missing
    const file = await this.fileOf(dir, id)
    if ('problem' in file) throw new Error(`The entry ${id} cannot be used: ${file.problem}.`)
    if (version !== undefined && file.version !== version) throw new Error(`The shelf has ${id} v${file.version} now, not the v${version} you were asked about. Nothing was written.`)
    const item = await this.itemOf(project, itemId, on)
    const kind = this.deps.kinds(file.toolkit).get(file.kind)
    if (!kind) throw new Error(`${this.deps.toolkitName(file.toolkit)} is not here to say where ${id} goes.`)
    if (item.toolkit !== file.toolkit || !kind.into.includes(item.kind)) {
      throw new Error(`${id} does not go into ${itemId}: it goes into ${kind.into.join(' or ')} items of ${this.deps.toolkitName(file.toolkit)}.`)
    }
    const entry = this.entryOf(dir, file)
    const names = this.placeOf(kind, entry, item)
    const folder = `${itemId}/${names.join('/')}`
    const notACopy = new Error(`${folder} is there and is not a copy of ${id}`)

    // Looked at before anything is made. The last name may be a file, which is no copy either.
    const parent = await walkDown(item.dir, names.slice(0, -1))
    const target = join(parent.path, names[names.length - 1]!)
    const was = parent.there ? await standing(target) : null
    const held = was?.isDirectory() ? await this.copyAt(target) : null
    if (was && held?.entry !== id) throw notACopy

    const hash = await fingerprint(entry.dir)
    if (was && held && !replace) {
      // What the copy was made with, or for one made before that was kept, the entry itself when it is of that version.
      const expected = held.hash ?? (held.version === file.version ? hash : null)
      if (expected !== null && (await fingerprint(target, [COPY_FILE]).catch(() => null)) !== expected) {
        throw new CopyHasChanges(
          `${folder} has changes of its own: it is a copy of ${id} v${held.version}, and its files are not those of v${held.version}. Using ${id} would lose them. ` +
            `Put them on the shelf first (shelf_put, with the id ${id}), or, to lose them, use it again with replace: true, which ${APP_TITLE} asks the person about.`,
          folder,
          file.version
        )
      }
    }

    const { path: beside, made } = await walkDown(item.dir, names.slice(0, -1), true)
    try {
      const staged = await stage(entry.dir, beside)
      try {
        await staged.write(COPY_FILE, writeCopyFile({ entry: id, version: file.version, copiedAt: new Date().toISOString(), hash }))
        await staged.commit(target, { replace: was !== null })
      } finally {
        await staged.drop()
      }
    } catch (e) {
      // Only what was made for this copy, and only while it is empty.
      for (const one of made.reverse()) await rmdir(one).catch(() => {})
      throw new Error(`${APP_TITLE} could not put ${id} into ${itemId}: ${said(e)}`)
    }
    this.changed()
    return { entry: id, item: itemId, folder, version: file.version, replaced: held?.version ?? null }
  }
}
