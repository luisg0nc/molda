// The links of the open project: listed as they stand, made, changed and removed. They live in `molda.json`
// (`ProjectBook`, asked for anew each time), and what is said on one is the brief's. A link is its maker's, and who may
// change or remove one is held here.

import type { BriefEntry, EntryScope } from '@molda/sdk'
import { APP_TITLE } from '../shared/app'
import type { Who } from '../shared/brief'
import type { ItemState } from '../shared/items'
import { linkIdProblem, type LinkState, linkStates, MOST_LINKS, saysProblem } from '../shared/links'
import type { ProjectInfo } from '../shared/project'
import type { LinkEntry, ProjectFile } from '../shared/projectFile'
import type { BriefStore } from './brief/store'
import type { ProjectBook } from './projectFile'

export interface LinksDeps {
  /** The file of the project of this id, if it is the one open. */
  book(projectId: string): ProjectBook | undefined
  items(project: ProjectInfo): Promise<ItemState[]>
  brief: Pick<BriefStore, 'list' | 'removeScope' | 'keptNaming' | 'state'>
}

const onLink = (link: string): EntryScope => ({ on: 'link', link })

function linkOf(file: ProjectFile, id: string): LinkEntry {
  const link = file.links.find((one) => one.id === id)
  if (!link) throw new Error(`There is no link ${JSON.stringify(id)}.`)
  return link
}

/** Whether `link` is kept from `who`: the person's is neither said anew nor removed by the agent. */
export const keptFrom = (link: LinkEntry, who: Who): boolean => who.by === 'agent' && link.by === 'person'

/** What a link says, as it is to be written: trimmed, and held to its rule. */
function saying(says: string): string {
  const said = typeof says === 'string' ? says.trim() : says
  const wrong = saysProblem(said)
  if (wrong !== null) throw new Error(wrong)
  return said
}

/** `<a>-<b>`, then with `-2` and on, cut to what an id may be: the first that no link and no item has. */
function freeId(a: string, b: string, links: string[], items: string[]): string {
  for (let n = 1; ; n++) {
    const end = n === 1 ? '' : `-${n}`
    const id = `${`${a}-${b}`.slice(0, 40 - end.length).replace(/-+$/, '')}${end}`
    if (linkIdProblem(id, links, items) === null) return id
  }
}

export class Links {
  constructor(private readonly deps: LinksDeps) {}

  /** The links as `molda.json` lists them, each as it stands now. */
  async list(project: ProjectInfo): Promise<LinkState[]> {
    return this.states(project, this.bookOf(project).get().links)
  }

  /** `id` defaults to `<a>-<b>`, then `-2` and on. Both items must be in the project now. The link is `who`'s. */
  async add(project: ProjectInfo, spec: { a: string; b: string; says: string; id?: string }, who: Who): Promise<LinkState> {
    const { a, b } = spec
    const says = saying(spec.says)
    if (a === b) throw new Error(`A link is between two items, and both are ${JSON.stringify(a)}.`)
    const book = this.bookOf(project)
    // A file fixed since it was refused may be the one that lists the items.
    await book.readAgain()
    const present = await this.present(project)
    const missing = [a, b].find((item) => !present.has(item))
    if (missing !== undefined) throw new Error(`${missing} is not in this project.`)

    let link!: LinkEntry
    await book.change((file) => {
      if (file.links.length >= MOST_LINKS) throw new Error(`A project holds at most ${MOST_LINKS} links.`)
      const items = file.items.map((item) => item.id)
      // They may have left the file while the items were looked at.
      const gone = [a, b].find((item) => !items.includes(item))
      if (gone !== undefined) throw new Error(`${gone} is not in this project.`)
      const taken = file.links.map((one) => one.id)
      const id = spec.id ?? freeId(a, b, taken, items)
      const wrong = linkIdProblem(id, taken, items)
      if (wrong !== null) throw new Error(wrong)
      link = { id, a, b, says, by: who.by, extra: {} }
      return { ...file, links: [...file.links, link] }
    })
    return (await this.states(project, [link]))[0]
  }

  /**
   * Changes what a link says, and never its ends: between other items it is another link. New words make it `who`'s;
   * the words it has are no change. The agent's is refused for a link that is the person's.
   */
  async edit(project: ProjectInfo, id: string, says: string, who: Who): Promise<LinkState> {
    const said = saying(says)
    const book = this.bookOf(project)
    await book.readAgain()
    let link!: LinkEntry
    await book.change((file) => {
      const held = linkOf(file, id)
      // Looked at as the file is about to be written, so that one the person has just taken over counts.
      if (keptFrom(held, who)) throw new Error(`The link ${id} is the person's: you cannot change its words, so ask them to.`)
      link = held.says === said ? held : { ...held, says: said, by: who.by }
      return { ...file, links: file.links.map((one) => (one.id === id ? link : one)) }
    })
    return (await this.states(project, [link]))[0]
  }

  /** What a removal would take with it, for the window to say before the yes. */
  removal(project: ProjectInfo, id: string): { entries: number; claudes: number } {
    linkOf(this.bookOf(project).get(), id)
    const entries = this.entriesOn(project, id)
    return { entries: entries.length, claudes: entries.filter((entry) => entry.by === 'agent').length }
  }

  /**
   * The agent's is refused for a link that is the person's, while entries of theirs are on the link, while an entry
   * that cannot be read names it, which may be one of theirs, and, for every link, while the brief cannot be read
   * whole; it takes its own entries on the link with it. The person's removes all the link's entries with it.
   */
  async remove(project: ProjectInfo, id: string, who: Who): Promise<void> {
    const book = this.bookOf(project)
    await book.readAgain()
    await book.change((file) => {
      if (keptFrom(linkOf(file, id), who)) throw new Error(`The link ${id} is the person's: you cannot remove it, so ask them to.`)
      if (who.by === 'agent') {
        // A brief that is not read whole shows none of its entries, so none can be counted.
        const { refusal } = this.deps.brief.state(project.id)
        if (refusal !== null) {
          throw new Error(`The link ${id} may have entries of the person's, since ${APP_TITLE} cannot read the brief whole: ask them before it goes. ${refusal}`)
        }
        // Looked at as the file is about to be written, so that one the person has just added counts.
        const theirs = this.entriesOn(project, id).filter((entry) => entry.by === 'person').length
        if (theirs) {
          const many = `${theirs} ${theirs === 1 ? 'entry' : 'entries'}`
          throw new Error(`The link ${id} has ${many} of the person's: ask them before it goes.`)
        }
        const unread = this.deps.brief.keptNaming(project.id, id)
        if (unread) {
          const many = `${unread} ${unread === 1 ? 'entry' : 'entries'}`
          throw new Error(`The link ${id} is named by ${many} of the brief that ${APP_TITLE} cannot read, which may be the person's: ask them before it goes.`)
        }
      }
      return { ...file, links: file.links.filter((one) => one.id !== id) }
    })
    // After the link: a molda.json that is not written must cost no entry.
    const only = who.by === 'agent' ? ('agent' as const) : undefined
    if (this.entriesOn(project, id).some((entry) => only === undefined || entry.by === only)) {
      // The agent's alone for the agent: one the person added while the file was written stays, listed as on a link
      // that is gone.
      await this.deps.brief.removeScope(project.id, onLink(id), only)
    }
  }

  private entriesOn(project: ProjectInfo, link: string): BriefEntry[] {
    return this.deps.brief.list(project.id, { scope: onLink(link) })
  }

  /** The ids of the items that are in the project: listed, and with a folder that is there. */
  private async present(project: ProjectInfo): Promise<Set<string>> {
    const items = await this.deps.items(project)
    return new Set(items.filter((item) => item.state !== 'folder-missing').map((item) => item.id))
  }

  private async states(project: ProjectInfo, links: LinkEntry[]): Promise<LinkState[]> {
    const present = await this.present(project)
    return linkStates(links, present, this.deps.brief.list(project.id))
  }

  private bookOf(project: ProjectInfo): ProjectBook {
    const book = this.deps.book(project.id)
    if (!book) throw new Error(`The project ${project.name} is not open.`)
    return book
  }
}
