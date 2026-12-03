// The open project's `molda.json`, as main holds it: read when the project opens, written only over what was read
// last. A file MOLDA cannot read whole is never written: it is the person's, and a write would lose what MOLDA did
// not make of it. It is read again at the next change, which goes on once it reads whole. What the text means is
// `shared/projectFile.ts`; the write itself is `own.ts`.

import { constants } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { APP_TITLE } from '../shared/app'
import { folderName, shownName } from '../shared/projectName'
import type { ProjectInfo } from '../shared/project'
import { PROJECT_FILE, PROJECT_FORMAT, type ProjectFile, readProjectFile, writeProjectFile as projectText } from '../shared/projectFile'
import type { Notices } from './notices'
import { writeProjectFile } from './own'

export interface ProjectBookDeps {
  notices: Notices
  /** The ids of the toolkits that are loaded: what a project with no file of its own has switched on. */
  loadedToolkits(): string[]
}

/** What is where the file goes: nothing, a file's bytes, or something that is not read, and why. */
type Found = { bytes: Buffer | null } | { why: string }

/** What was made of it. */
interface Taken {
  file: ProjectFile
  /** The bytes that were read; null for no file. */
  bytes: Buffer | null
  /** Why the file is not to be written, in the words the person was told; null when it may be. */
  refusal: string | null
}

const reasonOf = (e: unknown): string => {
  const { code, message } = e as NodeJS.ErrnoException
  if (code === 'ELOOP') return 'it is a link, not a file'
  if (code === 'EACCES' || code === 'EPERM') return `${APP_TITLE} is not allowed to read it`
  return message
}

async function look(path: string): Promise<Found> {
  try {
    // A link is not followed (a cloned project may hold one that leads anywhere), and a pipe is not waited on.
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      if (!(await handle.stat()).isFile()) return { why: 'it is not a file' }
      return { bytes: await handle.readFile() }
    } finally {
      await handle.close()
    }
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { bytes: null } : { why: reasonOf(e) }
  }
}

const sameAs = (found: Found, bytes: Buffer | null): boolean =>
  'bytes' in found && (found.bytes === null || bytes === null ? found.bytes === bytes : found.bytes.equals(bytes))

/** The window shows an id once, so each time something is said it has an id of its own. */
let saidSoFar = 0

export class ProjectBook {
  private readonly listeners = new Set<(file: ProjectFile) => void>()
  /** One change at a time. */
  private turn: Promise<unknown> = Promise.resolve()

  /** What was made of the file last. */
  private held!: Taken

  private constructor(
    private readonly project: ProjectInfo,
    private readonly notices: Notices,
    /** The toolkits loaded when the project opened. */
    private readonly openedWith: readonly string[],
    first: Taken
  ) {
    this.taken = first
  }

  private get taken(): Taken {
    return this.held
  }

  /** The one place the open project is named: it is called what its file says from then on. */
  private set taken(next: Taken) {
    this.held = next
    this.project.name = shownName(next.file.name, this.project.dir)
  }

  /** Reads the project's file. It does not reject: a file that cannot be read is told of, and left as it is. */
  static async open(project: ProjectInfo, deps: ProjectBookDeps): Promise<ProjectBook> {
    const openedWith = deps.loadedToolkits()
    const none: Taken = { file: emptyFile(project, openedWith), bytes: null, refusal: null }
    const book = new ProjectBook(project, deps.notices, openedWith, none)
    book.taken = book.take(await look(join(project.dir, PROJECT_FILE)))
    return book
  }

  /** The project as its file has it. A copy: only `change` changes it. */
  get(): ProjectFile {
    return structuredClone(this.taken.file)
  }

  get writable(): boolean {
    return this.taken.refusal === null
  }

  /** Told of the file each time it is another: written by `change`, or found changed outside. */
  onChange(fn: (file: ProjectFile) => void): () => void {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /**
   * Makes `fn` of the file and writes it, one change at a time. It rejects, with the file on disk as it was, when
   * the file is not one MOLDA may write, was changed outside since it was read (the book then takes it as it is),
   * could not be read back whole, or cannot be written. `fn` is called only when the change can be made. A file
   * that was refused is read again first, so that one fixed since is changed as it is now.
   */
  change(fn: (file: ProjectFile) => ProjectFile): Promise<void> {
    return this.inTurn(() => this.write(fn))
  }

  /**
   * Reads a refused file again and takes what is there now; with a file MOLDA may write it does nothing. `change`
   * does this itself: it is for whoever looks at the file before changing it. It rejects only when the file was
   * removed, as a change that finds it gone does.
   */
  readAgain(): Promise<void> {
    return this.inTurn(() => this.lookAgain())
  }

  private inTurn(run: () => Promise<void>): Promise<void> {
    const done = this.turn.then(run)
    this.turn = done.catch(() => {})
    return done
  }

  private async lookAgain(): Promise<void> {
    const held = this.taken
    // In a folder that is gone there is nothing to read: the file would only look removed.
    if (held.refusal === null || !(await this.folderThere())) return
    const found = await look(join(this.project.dir, PROJECT_FILE))
    if ('bytes' in found && found.bytes === null) this.takeChanged(found)
    const now = this.read(found)
    this.taken = now
    if (now.refusal === null) this.say(`${PROJECT_FILE} in ${this.project.name} reads again.`)
    // The same words were said when they were first true.
    else if (now.refusal !== held.refusal) this.say(now.refusal)
    if (now.refusal === null || JSON.stringify(now.file) !== JSON.stringify(held.file)) this.tell()
  }

  private folderThere(): Promise<boolean> {
    return stat(this.project.dir).then(
      (s) => s.isDirectory(),
      () => false
    )
  }

  private async write(fn: (file: ProjectFile) => ProjectFile): Promise<void> {
    await this.lookAgain()
    if (this.taken.refusal !== null) throw new Error(this.taken.refusal)
    const notWritten = (why: string): Error => new Error(`${PROJECT_FILE} in ${this.project.name} was not written: ${why}.`)
    // First: in a folder that is gone the file would only read as removed.
    if (!(await this.folderThere())) throw notWritten(`${this.project.dir} is not there`)
    await this.holdToWhatWasRead()

    const text = projectText(fn(this.get()))
    // What is written is what the next open must read whole.
    const read = readProjectFile(text)
    if (!read.ok) throw notWritten(read.problem)
    if (read.problems.length > 0) throw notWritten(read.problems.join(' ').replace(/\.$/, ''))
    await writeProjectFile(this.project.dir, text).catch((e: Error) => {
      throw notWritten(e.message)
    })
    this.taken = { file: read.file, bytes: Buffer.from(text), refusal: null }
    this.tell()
  }

  /** Looks at the file again, just before a write: one that is not what was read last is taken, and nothing is written. */
  private async holdToWhatWasRead(): Promise<void> {
    const found = await look(join(this.project.dir, PROJECT_FILE))
    if (!sameAs(found, this.taken.bytes)) this.takeChanged(found)
  }

  /** Takes a file that is not what was read last, and rejects, so that nothing is made of it unseen. */
  private takeChanged(found: Found): never {
    const words = `${PROJECT_FILE} in ${this.project.name} was changed outside ${APP_TITLE}, so ${APP_TITLE} did not write over it. It now shows the file as it is: make the change again.`
    this.say(words)
    this.taken = this.take(found)
    this.tell()
    throw new Error(words)
  }

  /** What the book makes of what was found. A file it will not write is told of here, once. */
  private take(found: Found): Taken {
    const taken = this.read(found)
    if (taken.refusal !== null) this.say(taken.refusal)
    return taken
  }

  private read(found: Found): Taken {
    const empty = emptyFile(this.project, this.openedWith)
    const unreadable = (why: string): Taken => {
      const refusal = `${PROJECT_FILE} in ${this.project.name} cannot be read: ${why.replace(/\.$/, '')}. ${APP_TITLE} will not change it until it can.`
      return { file: empty, bytes: null, refusal }
    }
    if ('why' in found) return unreadable(found.why)
    const { bytes } = found
    if (bytes === null) return { file: empty, bytes, refusal: null }
    let text: string
    try {
      // Bytes that are not UTF-8 would not come through a write as they are.
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      return unreadable('it is not UTF-8 text')
    }
    const read = readProjectFile(text)
    if (!read.ok) return unreadable(read.problem)
    if (read.problems.length === 0) return { file: read.file, bytes, refusal: null }
    // An item or a link that was left out is not in `file`, so a write would drop it.
    const refusal = `${PROJECT_FILE} in ${this.project.name} has problems ${APP_TITLE} will not write over: ${read.problems.join(' ').replace(/\.$/, '')}. Fix them, then make the change again.`
    return { file: read.file, bytes, refusal }
  }

  private say(words: string): void {
    this.notices.notify(`project-file:${this.project.dir}:${++saidSoFar}`, words)
  }

  private tell(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.get())
      } catch (e) {
        // The file is as it is whatever a listener makes of it.
        console.error(e)
      }
    }
  }
}

/** A project with no file, and what is shown of one that cannot be read. */
const emptyFile = (project: ProjectInfo, toolkits: readonly string[]): ProjectFile => ({
  format: PROJECT_FORMAT,
  name: folderName(project.dir),
  toolkits: [...toolkits],
  items: [],
  links: [],
  extra: {}
})
