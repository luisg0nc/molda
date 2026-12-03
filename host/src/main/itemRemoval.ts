// Removing an item from the open project: its line and the links it is in leave `molda.json`, and the entries on them
// leave the brief. Nothing on disk is deleted: the item's folder and files stay as they are. What is held of the item in
// memory (builds, selection, switches) is let go as for an item taken out of `molda.json` by hand, which the book's
// change tells (`whyGone`).

import type { BriefEntry, EntryScope } from '@molda/sdk'
import { APP_TITLE } from '../shared/app'
import type { Who } from '../shared/brief'
import type { ItemRemovalCounts } from '../shared/itemRemoval'
import type { ProjectInfo } from '../shared/project'
import type { ProjectFile } from '../shared/projectFile'
import type { BriefStore } from './brief/store'
import { keptFrom } from './links'
import type { ProjectBook } from './projectFile'

export interface ItemRemovalDeps {
  /** The file of the project of this id, if it is the one open. */
  book(projectId: string): ProjectBook | undefined
  brief: Pick<BriefStore, 'list' | 'removeScope' | 'keptNaming' | 'state'>
}

const onItem = (item: string): EntryScope => ({ on: 'item', item })
const onLink = (link: string): EntryScope => ({ on: 'link', link })
const many = (n: number): string => `${n} ${n === 1 ? 'entry' : 'entries'}`

function entryOf(file: ProjectFile, id: string): void {
  if (!file.items.some((item) => item.id === id)) throw new Error(`There is no item ${JSON.stringify(id)}.`)
}

/** The ids of the links the item is one end of. */
const linksOf = (file: ProjectFile, id: string): string[] => file.links.filter((link) => link.a === id || link.b === id).map((link) => link.id)

export class ItemRemoval {
  constructor(private readonly deps: ItemRemovalDeps) {}

  /** What a removal would take with the item, for the window to say before the yes. */
  removal(project: ProjectInfo, id: string): ItemRemovalCounts {
    const file = this.bookOf(project).get()
    entryOf(file, id)
    const links = linksOf(file, id)
    const entries = this.entriesOn(project, id, links)
    return { links: links.length, entries: entries.length, claudes: entries.filter((entry) => entry.by === 'agent').length }
  }

  /**
   * The agent's is refused while a link that goes with the item is the person's (`links.ts`), while entries of theirs
   * are on the item or on such a link, while an entry that cannot be read names either, which may be one of theirs, and
   * while the brief cannot be read whole; it takes its own entries with it. The person's takes all the entries with it.
   */
  async remove(project: ProjectInfo, id: string, who: Who): Promise<void> {
    const book = this.bookOf(project)
    await book.readAgain()
    let links: string[] = []
    await book.change((file) => {
      entryOf(file, id)
      links = linksOf(file, id)
      const kept = file.links.find((link) => links.includes(link.id) && keptFrom(link, who))
      if (kept) throw new Error(`The item ${id} is in the link ${kept.id}, which is the person's: you cannot remove it, so ask them to.`)
      if (who.by === 'agent') this.agentMay(project, id, links)
      return { ...file, items: file.items.filter((item) => item.id !== id), links: file.links.filter((link) => !links.includes(link.id)) }
    })
    // After the file: a molda.json that is not written must cost no entry.
    const only = who.by === 'agent' ? ('agent' as const) : undefined
    for (const scope of [onItem(id), ...links.map(onLink)]) {
      if (this.deps.brief.list(project.id, { scope }).some((entry) => only === undefined || entry.by === only)) {
        // The agent's alone for the agent: one the person added while the file was written stays, listed as on an item
        // that is gone.
        await this.deps.brief.removeScope(project.id, scope, only)
      }
    }
  }

  private agentMay(project: ProjectInfo, id: string, links: string[]): void {
    // A brief that is not read whole shows none of its entries, so none can be counted.
    const { refusal } = this.deps.brief.state(project.id)
    if (refusal !== null) {
      throw new Error(`The item ${id} may have entries of the person's, since ${APP_TITLE} cannot read the brief whole: ask them before it goes. ${refusal}`)
    }
    // Looked at as the file is about to be written, so that one the person has just added counts.
    const theirs = (scope: EntryScope): number => this.deps.brief.list(project.id, { scope }).filter((entry) => entry.by === 'person').length
    const own = theirs(onItem(id))
    if (own) throw new Error(`The item ${id} has ${many(own)} of the person's: ask them before it goes.`)
    for (const link of links) {
      const there = theirs(onLink(link))
      if (there) throw new Error(`The item ${id} is in the link ${link}, which has ${many(there)} of the person's: ask them before it goes.`)
    }
    const unread = [id, ...links].reduce((sum, name) => sum + this.deps.brief.keptNaming(project.id, name), 0)
    if (unread) {
      throw new Error(`The item ${id} or its links are named by ${many(unread)} of the brief that ${APP_TITLE} cannot read, which may be the person's: ask them before it goes.`)
    }
  }

  private entriesOn(project: ProjectInfo, id: string, links: string[]): BriefEntry[] {
    return [onItem(id), ...links.map(onLink)].flatMap((scope) => this.deps.brief.list(project.id, { scope }))
  }

  private bookOf(project: ProjectInfo): ProjectBook {
    const book = this.deps.book(project.id)
    if (!book) throw new Error(`The project ${project.name} is not open.`)
    return book
  }
}
