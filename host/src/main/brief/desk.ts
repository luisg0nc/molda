// What the window asks of the brief and the links (`ipc.ts`). Whatever it asks is the person's, whatever it says of
// itself: who wrote an entry, its id and its prompt are never taken from it, and each call takes only the fields that
// are the window's to give.

import { lstat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { EntryCheck, EntryKind, EntryScope } from '@molda/sdk'
import { z } from 'zod'
import { APP_TITLE } from '../../shared/app'
import { type Entry, MAX_DROP_BYTES, MAX_ENTRY_TEXT, type Who } from '../../shared/brief'
import { linkCheckProblem, type LinkState } from '../../shared/links'
import type { ProjectInfo } from '../../shared/project'
import type { LinkEntry } from '../../shared/projectFile'
import { said } from '../../shared/within'
import type { Items } from '../items'
import type { Links } from '../links'
import type { OfferedCheck } from '../mcp/briefTools'
import type { Checker } from './checks'
import { addReference, deleteReference } from './files'
import type { AnswerResult, Questions } from './questions'
import type { BriefStore } from './store'

export interface BriefDeskDeps {
  /** The open project of this id. */
  project(id: string): ProjectInfo | undefined
  openProject(): ProjectInfo | null
  /** The folders of the projects opened before. */
  knownDirs(): string[]
  brief: BriefStore
  links: Links
  /** The links as `molda.json` lists them. */
  linkList(project: ProjectInfo): ReadonlyArray<Pick<LinkEntry, 'id' | 'a' | 'b'>>
  scopes(project: ProjectInfo): { items: ReadonlySet<string>; links: ReadonlySet<string> }
  checker: Pick<Checker, 'soon' | 'run'>
  /** The toolkit and kind of an item the project lists. */
  itemKind(project: ProjectInfo, item: string): { toolkit: string; kind: string } | undefined
  /** The requirement checks of the toolkits switched on in the project. */
  checks(project: ProjectInfo): ReadonlyArray<OfferedCheck>
  questions: Pick<Questions, 'answer' | 'chosen'>
  items: Pick<Items, 'onChange'>
}

/** A new entry as the window gives it. */
export interface NewOfPerson {
  kind: 'words' | 'requirement' | 'decision'
  scope: EntryScope
  text: string
  check?: EntryCheck
}

export type BriefDesk = ReturnType<typeof briefDesk>

const PERSON: Who = { by: 'person' }
const ADDS: ReadonlyArray<EntryKind> = ['words', 'requirement', 'decision']
/** How long "Check again" is waited for. */
const CHECK_WAIT_MS = 60_000

export function briefDesk(deps: BriefDeskDeps) {
  const { brief, checker } = deps
  const mustBeOpen = (id: string): ProjectInfo => {
    const project = deps.project(id)
    if (!project) throw new Error('That project is not open')
    return project
  }
  /** Refuses a check of a link's entry whose refs are not the link's. */
  const heldToLink = (project: ProjectInfo, check: EntryCheck | undefined, scope: EntryScope | undefined): void => {
    const wrong = scope ? linkCheckProblem(check, scope, deps.linkList(project)) : null
    if (wrong !== null) throw new Error(wrong)
  }

  /**
   * Refuses a toolkit's check, as a toolkit's UI asks for one, that is not of the item's toolkit and kind or whose
   * params do not fit. On what is no item the brief itself says that such a check does not go there.
   */
  const heldToItem = async (project: ProjectInfo, check: EntryCheck | undefined, scope: EntryScope | undefined): Promise<void> => {
    if (check?.test !== 'toolkit' || scope?.on !== 'item') return
    const item = deps.itemKind(project, scope.item)
    const found = deps
      .checks(project)
      .find(({ toolkit, def }) => toolkit === check.toolkit && toolkit === item?.toolkit && def.id === check.check && def.kind === item.kind)
    if (!found) throw new Error(`There is no check ${JSON.stringify(String(check.check).slice(0, 100))} for ${scope.item}.`)
    // It takes no other param than its input names, as a tool takes no other argument.
    const read = await z.strictObject(found.def.input).safeParseAsync(structuredClone(check.params))
    if (!read.success) {
      const [{ path, message }] = read.error.issues
      throw new Error(`The params of ${check.check} do not fit: ${path.length ? `${path.join('.')}: ` : ''}${message}`)
    }
  }

  /** Why nothing can be dropped on this scope, before any file is copied. */
  const dropProblem = (project: ProjectInfo, scope: EntryScope): string | null => {
    const { refusal } = brief.state(project.id)
    if (refusal !== null) return refusal
    if (scope?.on === 'project') return null
    if (scope?.on !== 'item' && scope?.on !== 'link') return 'An entry is on the project, on an item or on a link.'
    const { items, links } = deps.scopes(project)
    const [id, there] = scope.on === 'item' ? [scope.item, items] : [scope.link, links]
    return there.has(id) ? null : `There is no ${scope.on} ${JSON.stringify(String(id).slice(0, 60))} in this project.`
  }

  const linkListeners = new Set<(m: { projectId: string; links: LinkState[] }) => void>()
  let telling = false
  let again = false
  /** Tells the links as they stand. One reading at a time: what changes meanwhile is read once more after it. */
  const tellLinks = async (): Promise<void> => {
    again = true
    if (telling) return
    telling = true
    try {
      while (again) {
        again = false
        const project = deps.openProject()
        if (!project) continue
        const links = await deps.links.list(project)
        // It may have been left while the items were looked at.
        if (deps.openProject()?.id === project.id) for (const listener of linkListeners) listener({ projectId: project.id, links })
      }
    } catch (e) {
      console.error(`the links could not be told: ${said(e)}`)
    } finally {
      telling = false
    }
  }
  let following = false

  return {
    list: (id: string): Entry[] => (deps.project(id) ? brief.list(id) : []),
    state: (id: string): ReturnType<BriefStore['state']> => brief.state(id),

    async add(id: string, entry: NewOfPerson): Promise<Entry> {
      const project = mustBeOpen(id)
      const { kind, scope, text, check } = (entry ?? {}) as NewOfPerson
      if (!ADDS.includes(kind)) throw new Error('The window adds your words, a requirement or a decision.')
      heldToLink(project, check, scope)
      await heldToItem(project, check, scope)
      const added = await brief.add(id, { kind, scope, text, ...(check ? { check } : {}) }, PERSON)
      if (check) checker.soon(project, { entry: added.id })
      return added
    },

    async edit(id: string, entryId: string, change: { text?: string; check?: EntryCheck | null }): Promise<Entry> {
      const project = mustBeOpen(id)
      const { text, check } = change ?? {}
      if (check) {
        const scope = brief.list(id).find((one) => one.id === entryId)?.scope
        heldToLink(project, check, scope)
        await heldToItem(project, check, scope)
      }
      const edited = await brief.edit(id, entryId, { ...(text === undefined ? {} : { text }), ...(check === undefined ? {} : { check }) }, PERSON)
      if (check) checker.soon(project, { entry: entryId })
      return edited
    },

    async remove(id: string, entryId: string): Promise<void> {
      mustBeOpen(id)
      await brief.remove(id, entryId, PERSON)
    },

    async adopt(id: string, entryId: string): Promise<Entry> {
      mustBeOpen(id)
      return brief.adopt(id, entryId)
    },

    async move(id: string, entryId: string, scope: EntryScope): Promise<Entry> {
      mustBeOpen(id)
      return brief.move(id, entryId, scope, PERSON)
    },

    /** By the project's folder: the open one or one opened before, and no other, since an answer writes into it. */
    async answer(dir: string, entryId: string, answer: string): Promise<AnswerResult> {
      if (deps.openProject()?.dir !== dir && !deps.knownDirs().includes(dir)) return { ok: false, refusal: `${APP_TITLE} knows no project in that folder.` }
      if (typeof answer !== 'string') return { ok: false, refusal: 'An answer says something.' }
      return deps.questions.answer(dir, String(entryId), answer)
    },

    /** The answers a list has given to a request that still waits, by question text. */
    chosen: (sessionId: string, requestId: string): Record<string, string> => deps.questions.chosen(sessionId, requestId),

    /** Each file that can be is copied and gets an entry. Then it rejects with why the others did not. */
    async addReferences(id: string, scope: EntryScope, paths: string[]): Promise<Entry[]> {
      const project = mustBeOpen(id)
      if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string' && isAbsolute(path))) throw new Error('A drop is a list of files.')
      const wrong = dropProblem(project, scope)
      if (wrong !== null) throw new Error(wrong)
      let bytes = 0
      // One that cannot be looked at is refused by name below.
      for (const path of paths) bytes += await lstat(path).then((what) => (what.isFile() ? what.size : 0), () => 0)
      if (bytes > MAX_DROP_BYTES) throw new Error(`The files of one drop are at most ${MAX_DROP_BYTES / 1024 / 1024} MB together.`)
      const added: Entry[] = []
      const refusals = new Set<string>()
      for (const path of paths) {
        try {
          const reference = await addReference(project, path, (file) => brief.referenceNamed(id, file))
          try {
            added.push(await brief.add(id, { kind: 'reference', scope, text: reference.name.slice(0, MAX_ENTRY_TEXT), reference }, PERSON))
          } catch (e) {
            // A copy that no entry names would stay for ever.
            if (brief.referenceNamed(id, reference.file) === null) await deleteReference(project, reference.file)
            throw e
          }
        } catch (e) {
          refusals.add(said(e))
        }
      }
      if (refusals.size) throw new Error([...refusals].join(' '))
      return added
    },

    async checkAgain(id: string): Promise<void> {
      await checker.run(mustBeOpen(id), { ms: CHECK_WAIT_MS })
    },

    onChange: (fn: (m: { projectId: string; entries: Entry[] }) => void): (() => void) => brief.onChange((projectId, entries) => fn({ projectId, entries })),

    links: async (id: string): Promise<LinkState[]> => {
      const project = deps.project(id)
      return project ? deps.links.list(project) : []
    },
    // The id is made of the two items': the window names none.
    async addLink(id: string, spec: { a: string; b: string; says: string }): Promise<LinkState> {
      const { a, b, says } = (spec ?? {}) as { a: string; b: string; says: string }
      return deps.links.add(mustBeOpen(id), { a: String(a), b: String(b), says }, PERSON)
    },
    async editLink(id: string, linkId: string, says: string): Promise<LinkState> {
      return deps.links.edit(mustBeOpen(id), String(linkId), says, PERSON)
    },
    removal: (id: string, linkId: string): { entries: number; claudes: number } => deps.links.removal(mustBeOpen(id), String(linkId)),
    async removeLink(id: string, linkId: string): Promise<void> {
      await deps.links.remove(mustBeOpen(id), String(linkId), PERSON)
    },

    /** The links as they stand, after each change of `molda.json`, of an item or of an entry. */
    onLinks(fn: (m: { projectId: string; links: LinkState[] }) => void): () => void {
      if (!following) {
        following = true
        deps.items.onChange(() => void tellLinks())
        brief.onChange(() => void tellLinks())
      }
      linkListeners.add(fn)
      return () => void linkListeners.delete(fn)
    }
  }
}
