// A project is a folder, any folder. Opening one writes nothing in it: `.molda/` is made by whoever first has
// something to keep there. Every refusal is a `ProjectRefused`, whose message is for the person.

import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, mkdir, readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { isFinderFile } from '../shared/finderFiles'
import { APP_TITLE } from '../shared/app'
import type { StartResult } from '../shared/bridge'
import { MAX_ENTRY_TEXT } from '../shared/brief'
import type { NewProjectSpec } from '../shared/newProject'
import type { ProjectInfo } from '../shared/project'
import { folderName, projectNameProblem } from '../shared/projectName'
import { said } from '../shared/within'
import type { Opened } from './opened'

/** Why a folder is not opened, or a project not made, in a sentence the person can act on. */
export class ProjectRefused extends Error {
  override name = 'ProjectRefused'
}

/** `p` and the first 12 hex characters of the sha256 of the folder's real path: one URL segment, whatever the path holds. */
export const idOf = (realDir: string): string => `p${createHash('sha256').update(realDir).digest('hex').slice(0, 12)}`

/** What the disk said, in words. */
function reasonOf(e: unknown): string {
  const { code, message } = e as NodeJS.ErrnoException
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'it is not there'
  if (code === 'EACCES' || code === 'EPERM') return 'it cannot be read'
  if (code === 'ELOOP') return 'it is a link that leads round in a circle'
  return message
}

/**
 * The real path of a folder MOLDA may work in: it is there, it is a folder, and it can be read and written in.
 * Nothing is written to find that out. `cannot` is the start of the refusal.
 */
async function usableFolder(dir: string, cannot: string): Promise<string> {
  const refused = (reason: string): ProjectRefused => new ProjectRefused(`${cannot}: ${reason}.`)
  // A relative path would be read from wherever MOLDA itself was started.
  if (!isAbsolute(dir)) throw refused('it is not a whole path')
  let real: string
  let isFolder: boolean
  try {
    real = await realpath(dir)
    isFolder = (await stat(real)).isDirectory()
    if (isFolder) await access(real, constants.R_OK | constants.X_OK)
  } catch (e) {
    throw refused(reasonOf(e))
  }
  if (!isFolder) throw refused('it is a file, not a folder')
  await access(real, constants.W_OK).catch(() => {
    throw refused('it cannot be written in')
  })
  return real
}

/** A folder opened as a project, by its real path. */
export async function projectOf(dir: string): Promise<ProjectInfo> {
  const real = await usableFolder(dir, `${APP_TITLE} cannot open ${dir} as a project`)
  return { id: idOf(real), dir: real, name: folderName(real) }
}

/** Whether a path leads to a project's folder, through a link or not. One that cannot be opened is no project's. */
export function isFolderOf(project: Pick<ProjectInfo, 'id'>, path: string): Promise<boolean> {
  return projectOf(path).then(
    (other) => other.id === project.id,
    () => false
  )
}

/**
 * Why `<parent>/<name>` cannot become a new project when something is there by that name, or null: nothing is, or an
 * empty folder is. A folder is only taken by its own name, never through a link.
 */
async function whyTaken(parent: string, name: string): Promise<string | null> {
  const names = await readdir(parent)
  // A name that differs only in case is taken too.
  const other = projectNameProblem(
    name,
    names.filter((one) => one !== name)
  )
  if (other !== null) return other
  if (!names.includes(name)) return null
  const path = join(parent, name)
  const there = await lstat(path)
  if (!there.isDirectory()) return `A ${there.isSymbolicLink() ? 'link' : 'file'} \`${name}\` is there already.`
  return (await readdir(path)).every(isFinderFile) ? null : `A folder \`${name}\` is there already, and it is not empty.`
}

/** Makes the folder `<parent>/<name>`, or takes the empty one that is there, and answers with the project it is. */
export async function createProject(parent: string, name: string): Promise<ProjectInfo> {
  // The name first: only one that is a single folder's is ever joined to the parent.
  const problem = projectNameProblem(name, [])
  if (problem !== null) throw new ProjectRefused(problem)
  const cannot = `${APP_TITLE} cannot make a project in ${parent}`
  const into = await usableFolder(parent, cannot)
  const dir = join(into, name)
  try {
    const taken = await whyTaken(into, name)
    if (taken !== null) throw new ProjectRefused(taken)
    // Without `recursive`: a parent that is gone by now is not brought back.
    await mkdir(dir).catch(async (e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e
      // The empty folder that was found, or one made since the look.
      const since = await whyTaken(into, name)
      if (since !== null) throw new ProjectRefused(since)
    })
  } catch (e) {
    if (e instanceof ProjectRefused) throw e
    throw new ProjectRefused(`${cannot}: ${reasonOf(e)}.`)
  }
  return projectOf(dir)
}

export interface NewProjectDeps {
  opened: Pick<Opened, 'open' | 'book'>
  /** The words as an entry of the person's on the whole project. */
  addWords(projectId: string, words: string): Promise<{ id: string }>
  /** That entry's text is about to be sent as a prompt: no prompt names it as new. Answers what takes that back. */
  asPrompt(projectId: string, entryId: string): () => void
  /** A reference on the whole project for each file that can be one; then it rejects with why the others are none. */
  addReferences(projectId: string, paths: string[]): Promise<unknown>
  startSession(project: ProjectInfo): Promise<StartResult>
  send(sessionId: string, text: string): Promise<unknown>
  /** Tells the person what did not go as asked, of a project that is made all the same. */
  say(project: ProjectInfo, words: string): void
}

/** A sentence of its own, to put another after. */
const sentence = (words: string): string => (/[.?!]$/.test(words) ? words : `${words}.`)

const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === 'string')

/** What is asked for, held to its rules before anything is made. */
function readSpec(asked: unknown): NewProjectSpec {
  const { parent, name, words, toolkits, files } = (typeof asked === 'object' && asked !== null ? asked : {}) as Record<string, unknown>
  if (typeof words !== 'string' || !words.trim()) throw new ProjectRefused('Say what you are making.')
  const text = words.trim()
  if (text.length > MAX_ENTRY_TEXT) throw new ProjectRefused(`What you are making is at most ${MAX_ENTRY_TEXT} characters, and this has ${text.length}.`)
  if (!isTextList(toolkits)) throw new ProjectRefused('The toolkits of a new project are a list of ids.')
  if (!isTextList(files) || !files.every((file) => isAbsolute(file))) throw new ProjectRefused('The files of a new project are a list of files.')
  return { parent: String(parent), name: String(name), words: text, toolkits: [...new Set(toolkits)], files }
}

/**
 * The one way a project starts: its folder, the toolkits switched on in its file, the words as the brief's first entry,
 * a reference for each file, then its chat, whose first prompt the words are. It rejects only while no project is made;
 * what goes wrong after that is said, and the rest goes on.
 */
export async function createWith(asked: NewProjectSpec, deps: NewProjectDeps): Promise<ProjectInfo> {
  const { parent, name, words, toolkits, files } = readSpec(asked)
  const made = await createProject(parent, name)
  // A folder just made, or empty: no toolkit is asked what it knows of it.
  const project = await deps.opened.open(made.dir, { made: true })
  const tried = async (work: () => Promise<unknown>, failed: (why: string) => string): Promise<void> => {
    try {
      await work()
    } catch (e) {
      deps.say(project, failed(said(e)))
    }
  }
  // Before the chat starts: it is given what the file says then.
  await tried(
    async () => deps.opened.book()?.change((file) => ({ ...file, toolkits })),
    (why) => why
  )
  let entry: string | undefined
  await tried(
    async () => (entry = (await deps.addWords(project.id, words)).id),
    (why) => `Your words were not kept in the brief: ${why}`
  )
  if (files.length) await tried(() => deps.addReferences(project.id, files), (why) => why)
  await tried(
    async () => {
      const started = await deps.startSession(project)
      if ('refused' in started) {
        deps.say(project, `The chat did not start: ${sentence(started.refused)} Your words are in the project's brief.`)
        return
      }
      // Before the send: the prompt's line is written while it is under way.
      const notSent = entry === undefined ? undefined : deps.asPrompt(project.id, entry)
      try {
        await deps.send(started.sessionId, words)
      } catch (e) {
        notSent?.()
        throw e
      }
    },
    (why) => `The chat did not take your words: ${sentence(why)} They are in the project's brief.`
  )
  return project
}
