// What the Export page is told: the rows of its table, and one item whole, under the table. And what "Show in folder"
// shows.

import { join } from 'node:path'
import type { ItemInfo } from '@molda/sdk'
import { type ExportItemView, type ExportRow, setId } from '../../shared/exports'
import type { ProjectInfo } from '../../shared/project'
import { ITEM_ID } from '../../shared/ref'
import { exportsFolder } from './publish'
import { plainFile, setPath, setStands } from './prune'
import type { Exporter } from './run'
import type { SavedExports } from './saved'
import type { ExportStore } from './store'

/** An item is listed when its kind has exports, or something is saved or made of it. */
function listed(exporter: Exporter, saved: SavedExports, project: ProjectInfo, info: ItemInfo): boolean {
  if (exporter.switchedOn(project, info.toolkit) && exporter.offered(info).length > 0) return true
  return exporter.list(project.id, info.id).length > 0 || saved.list(project.id, info.id).length > 0
}

/** One row for each listed item, in the project's order. It asks no toolkit anything, so nothing holds the table up. */
export async function exportRows(exporter: Exporter, saved: SavedExports, project: ProjectInfo): Promise<ExportRow[]> {
  return Promise.all(
    exporter
      .items(project)
      .filter((info) => listed(exporter, saved, project, info))
      .map(async (info) => ({ item: info.id, toolkit: info.toolkit, build: exporter.newestGood(info.id)?.number ?? null, saved: await saved.stands(project, info.id) }))
  )
}

/** One item whole, with what its toolkit says of the newest good build; null for one the table does not list. */
export async function exportItem(exporter: Exporter, saved: SavedExports, project: ProjectInfo, itemId: string): Promise<ExportItemView | null> {
  const info = exporter.items(project).find((one) => one.id === itemId)
  if (!info || !listed(exporter, saved, project, info)) return null
  const on = exporter.switchedOn(project, info.toolkit)
  const offered = on ? exporter.offered(info) : []
  const build = exporter.newestGood(info.id)
  const [exports, views] = await Promise.all([Promise.all(offered.map((held) => exporter.describe(project, info, held, build))), saved.views(project, info.id)])
  const suggested = (on ? exporter.registered(info) : []).map((held) => held.def.id).find((id) => exports.some((one) => one.id === id && one.advice?.suggest))
  return { item: info.id, toolkit: info.toolkit, build: build?.number ?? null, exports, first: suggested ?? exports[0]?.id ?? null, saved: views, sets: exporter.sets(project, info.id) }
}

/** What to show in the file manager: a set, by its first file, or the exports folder, whole or an item's. */
export function folderToShow(store: ExportStore, project: ProjectInfo, what: { set: string } | { item: string | null }): string {
  if ('set' in what) {
    const set = store.read(project.id).sets.find((one) => setId(one) === what.set)
    if (!set || !setStands(project.dir, set)) throw new Error('The folder of that set is not there any more.')
    const folder = setPath(project.dir, set)
    const [first] = set.files
    return first !== undefined && plainFile(folder, first) ? join(folder, ...first.split('/')) : folder
  }
  if (what.item !== null && !ITEM_ID.test(what.item)) throw new Error(`${JSON.stringify(what.item)} is not an item id`)
  return exportsFolder(project.dir, what.item)
}
