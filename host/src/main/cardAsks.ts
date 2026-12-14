// When the host asks the kinds of the open project's items for their card lines (`KindDef.cardLine`): the moments are
// here, pure of the app, and `CardLines` does the asking. A kind with no `cardLine` is passed over.

import type { ItemInfo, KindDef } from '@molda/sdk'
import type { ProjectInfo } from '../shared/project'
import type { CardLines } from './cardLines'

export interface CardAsksDeps {
  /** The open project. */
  project(): ProjectInfo | null
  /** Its listed items. */
  all(project: ProjectInfo): Array<{ id: string; toolkit: string }>
  /** Its items of toolkits that are loaded and switched on, with their kinds. */
  withKinds(project: ProjectInfo): Array<{ item: ItemInfo; kind: KindDef }>
  /** The toolkits switched on in it. */
  switchedOn(project: ProjectInfo): string[]
  lines: Pick<CardLines, 'ask' | 'keep'>
}

export class CardAsks {
  /** The toolkits that were on as the project was last looked at, by the project. */
  private on: { project: string; toolkits: Set<string> } | null = null
  /** The items whose build was seen to begin, which may end with no record. */
  private readonly building = new Set<string>()

  constructor(private readonly deps: CardAsksDeps) {}

  /** The items of the open project, those of one toolkit or all, or one item; asked of their kinds. */
  ask(toolkit?: string, only?: string): void {
    const project = this.deps.project()
    if (!project) return
    for (const { item, kind } of this.deps.withKinds(project)) {
      if ((toolkit !== undefined && item.toolkit !== toolkit) || (only !== undefined && item.id !== only)) continue
      if (typeof kind.cardLine === 'function') this.deps.lines.ask(project.id, item.id)
    }
  }

  /** A project is told: the toolkits that are on now are the baseline, and the builds of the last are forgotten. */
  opened(project: ProjectInfo | null): void {
    this.building.clear()
    this.on = project ? { project: project.id, toolkits: new Set(this.deps.switchedOn(project)) } : null
  }

  /**
   * The list, or how an item stands, may be another. An item that left `molda.json`, or whose toolkit is off, loses its
   * line; a toolkit switched on since the last look is asked for its items' lines.
   */
  itemsChanged(): void {
    const project = this.deps.project()
    if (!project) return
    const listed = new Map(this.deps.all(project).map((one) => [one.id, one.toolkit]))
    const on = new Set(this.deps.switchedOn(project))
    this.deps.lines.keep(project.id, (id, toolkit) => listed.get(id) === toolkit && on.has(toolkit))
    const before = this.on?.project === project.id ? this.on.toolkits : new Set<string>()
    this.on = { project: project.id, toolkits: on }
    for (const toolkit of on) if (!before.has(toolkit)) this.ask(toolkit)
  }

  /** A toolkit is loaded while a project is open. */
  started(toolkit: string): void {
    this.ask(toolkit)
  }

  /** A build of an item has ended with a record, any status. */
  recorded(projectId: string, item: string): void {
    if (this.deps.project()?.id !== projectId) return
    // The record is told before the state leaves `building`: that change asks nothing more.
    this.building.delete(item)
    this.ask(undefined, item)
  }

  /** A build that is cancelled or stopped leaves no record: its state leaves `building` with none. */
  built({ item, status }: { item: string; status: string }): void {
    if (status === 'building') return void this.building.add(item)
    if (this.building.delete(item)) this.ask(undefined, item)
  }
}
