// The agent's tools for exports: `exports`, which lists, and `export`, which makes a set, runs saved exports or
// switches "Keep up to date". `export` writes into the person's project, so the session's settings have the CLI ask
// before it, and MOLDA answers that by the session's mode (`sessions/itemNew.ts`). Neither can replace or remove a file
// MOLDA did not write: only the person can, on the Export page.

import { z } from 'zod'
import { toolName } from '../../shared/app'
import { EXPORT_WORDS, EXPORTS_FOLDER, type ExportReport, setId } from '../../shared/exports'
import type { ProjectInfo } from '../../shared/project'
import { said, within } from '../../shared/within'
import type { Exporter } from '../exports/run'
import type { SavedExports } from '../exports/saved'
import { PLAN_EXPORTS_NOTHING } from '../sessions/itemNew'
import { HOST, type RegisteredTool } from './registry'
import { refused, type Reply, text } from './reply'

/** How long `export` waits for what it started. */
export const EXPORT_WAIT_MS = 120_000

/** What the tools are made with. */
export interface ExportToolDeps {
  exporter: Exporter
  saved: SavedExports
  /** The permission mode of the project's running session (`Sessions.mode`). */
  sessionMode(projectId: string): string | undefined
  waitMs?: number
}

const LIST_DESCRIPTION =
  "What has been exported from the open project, or from one item: the saved exports (an export with its options and pieces chosen once, whose files go to the project's exports/ folder), each with its id, and the numbered sets under .molda/, each with its folder, its files and whether the person keeps it."
const EXPORT_DESCRIPTION = `Exports from the project's items. With only \`item\`, or with nothing, runs the saved exports of that item or of all, from each newest good build, writing their files to exports/<item>/. With \`item\` and \`export\` (and \`options\`, \`build\`), makes one numbered set under .molda/ and nothing in exports/. With \`saved\` alone, runs that saved export; with \`saved\` and \`keep_up_to_date\`, switches whether it is exported after each good build. It waits up to ${EXPORT_WAIT_MS / 1000} s. When a file in exports/ was not written by it, the export is refused: tell the person and do not try again, as only they can replace or remove the file. The person is asked first.`

const NEEDS_PERSON = 'Tell the person, and do not try again: only they can choose Replace it or Remove it, on the Export page.'
const NOTHING_SAVED = 'No export is saved. The person saves one on the Export page; to make one set now, name an item and an export.'

interface ExportInput {
  item?: string
  export?: string
  options?: Record<string, unknown>
  build?: number
  saved?: string
  keep_up_to_date?: boolean
}

const inFolder = (setIdOf: string, files: string[]): string => `.molda/${setIdOf}: ${files.join(', ')}`

export function exportTools({ exporter, saved, sessionMode, waitMs = EXPORT_WAIT_MS }: ExportToolDeps): RegisteredTool[] {
  async function oneOff(project: ProjectInfo, { item, export: exportId, options, build }: ExportInput): Promise<Reply> {
    const name = exporter.find(project, item!, exportId!).held.def.name
    const started = await exporter.start(project, { item: item!, export: exportId!, ...(options ? { options } : {}), ...(build === undefined ? {} : { build }) })
    if ('earlier' in started) return text(`${started.words}\nIn ${inFolder(setId(started.earlier), started.earlier.files)}`)
    const ended = await within(started.done, waitMs)
    if (!ended) {
      started.done.catch(() => {})
      return text(`${name} is still being made from ${item}: call ${toolName('jobs')} for how it stands.`)
    }
    const { set, verdict } = ended.value
    return text(`${verdict}\nIn ${inFolder(setId(set), set.files)}`)
  }

  async function runSaved(project: ProjectInfo, item: string | undefined, savedId: string | undefined): Promise<Reply> {
    if (item !== undefined) exporter.item(project, item)
    const wanted = saved.runnable(project, item).filter((one) => savedId === undefined || one.id === savedId)
    if (savedId !== undefined && wanted.length === 0) return refused(`There is no saved export ${JSON.stringify(savedId)}${item === undefined ? '' : ` of ${item}`}.`)
    if (wanted.length === 0) return refused(item === undefined ? NOTHING_SAVED : `No export of ${item} is saved. The person saves one on the Export page; to make one set now, name an export too.`)
    const running = saved.run(project, item ?? null, savedId)
    const ended = await within(running, waitMs)
    if (!ended) {
      running.catch(() => {})
      return text(`${wanted.length === 1 ? 'It is' : 'They are'} still being exported: call ${toolName('jobs')} for how it stands.`)
    }
    const line = ({ item: of, saved: id, name, words }: ExportReport): string => `${of} ${id} (${name}): ${words}`
    const lines = ended.value.map(line)
    if (ended.value.some((one) => one.needsPerson)) lines.push(NEEDS_PERSON)
    return (ended.value.every((one) => one.ok) ? text : refused)(lines.join('\n'))
  }

  return [
    {
      owner: HOST,
      name: 'exports',
      description: LIST_DESCRIPTION,
      input: { item: z.string().max(40).optional() },
      run: async (input, project) => {
        const { item } = input as { item?: string }
        try {
          const ids = item === undefined ? exporter.items(project).map((one) => one.id) : [exporter.item(project, item).id]
          const lines: string[] = []
          for (const id of ids) {
            for (const one of await saved.views(project, id)) {
              const pieces = one.pieces === 'all' ? 'all pieces' : `the pieces ${one.pieces.join(', ')}`
              const parts = [
                `Saved: ${one.id}, ${one.name} of ${id} ${JSON.stringify(one.options)}, ${pieces}, ${one.from}${one.keepUpToDate ? ', kept up to date' : ''}.`,
                one.files.length ? `Files in ${EXPORTS_FOLDER}/${id}/: ${one.files.join(', ')}.` : '',
                ...one.notes.map(({ says, of }) => (of ? `${says}: ${of.map((name) => JSON.stringify(name)).join(', ')}.` : says)),
                ...one.offers.filter((offer) => offer.why === 'left').map((offer) => `${offer.says}.`),
                one.problem ? `Its last run: ${one.problem}` : ''
              ]
              lines.push(parts.filter(Boolean).join(' '))
            }
          }
          for (const id of ids) {
            for (const set of exporter.sets(project, id)) {
              const stands = [set.kept ? ` ${EXPORT_WORDS.kept}.` : '', set.gone ? ' Its folder is gone.' : '', set.running ? ' Its job runs.' : ''].join('')
              lines.push(`Set: ${set.name} of ${id} #${set.build}, in ${inFolder(set.id, set.files)}.${stands}`)
            }
          }
          return text(lines.join('\n') || 'Nothing has been exported, and no export is saved.')
        } catch (e) {
          return refused(said(e))
        }
      }
    },
    {
      owner: HOST,
      name: 'export',
      description: EXPORT_DESCRIPTION,
      input: {
        item: z.string().max(40).optional(),
        export: z.string().max(40).optional(),
        options: z.record(z.string(), z.unknown()).optional(),
        build: z.number().int().min(1).optional(),
        saved: z.string().max(8).optional(),
        keep_up_to_date: z.boolean().optional()
      },
      run: async (input, project) => {
        const asked = input as ExportInput
        // Refused here too, for a call that was let through without the ask.
        if (sessionMode(project.id) === 'plan') return refused(PLAN_EXPORTS_NOTHING)
        try {
          const { item, export: exportId, options, build, saved: savedId, keep_up_to_date: keep } = asked
          if (keep !== undefined) {
            if (savedId === undefined || exportId !== undefined || options !== undefined || build !== undefined) {
              return refused('keep_up_to_date takes `saved`, the id of a saved export (the exports tool lists them), and nothing else.')
            }
            return text(await saved.keepUpToDate(project, savedId, keep))
          }
          if (exportId !== undefined) {
            if (item === undefined) return refused('A one-off export takes the item it is of.')
            if (savedId !== undefined) return refused('Name a saved export or an export, not both.')
            return await oneOff(project, asked)
          }
          if (options !== undefined || build !== undefined) return refused('`options` and `build` are of a one-off: name the export too.')
          return await runSaved(project, item, savedId)
        } catch (e) {
          return refused(said(e))
        }
      }
    }
  ]
}
