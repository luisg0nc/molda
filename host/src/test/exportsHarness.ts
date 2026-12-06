// What the tests of exports stand on: a project folder of its own in the temporary folder, the app's real jobs, store
// and exporters, and builds and exports that stand in for a toolkit's. A build here is a folder with `made.json`: the
// text of the note and the sections it has. `words` writes `note.txt`; `sheets` writes a file for each section.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import type { BuildRecord, ExportDef, ItemInfo } from '@molda/sdk'
import { z } from 'zod'
import { Exporter } from '../main/exports/run'
import { SavedExports } from '../main/exports/saved'
import { ExportStore } from '../main/exports/store'
import { Jobs } from '../main/jobs'
import { holdExport, type HeldExport } from '../main/toolkits/hostParts/exports'

interface Made {
  text: string
  sections: string[]
}

const madeOf = async (out: string): Promise<Made> => JSON.parse(await readFile(join(out, 'made.json'), 'utf8')) as Made

export async function exportsHarness() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'molda exports-')))
  const project = { id: 'p1', dir: join(root, 'lamp'), name: 'lamp' }
  mkdirSync(project.dir)
  const items: ItemInfo[] = ['todo', 'lid'].map((id) => ({ id, toolkit: 'example', kind: 'note', dir: join(project.dir, id) }))
  for (const item of items) mkdirSync(item.dir)
  const on = new Set(['example'])
  const records = new Map<string, BuildRecord[]>()
  const notices: string[] = []
  /** Every call of a `make`, as `<export> <item> #<build> <pieces>`. */
  const made: string[] = []
  /** What a `make` waits for, and what it does instead of its own work. */
  const control: { gate: Promise<void> | null; instead: ExportDef['make'] | null; suffix: string } = { gate: null, instead: null, suffix: '.txt' }

  const make =
    (id: string, files: (made: Made, pieces: string[], options: Record<string, unknown>) => Array<[string, string]>): ExportDef['make'] =>
    async (item, options, ctx) => {
      made.push(`${id} ${item.id} #${ctx.build.number} ${ctx.pieces.join('+')}`)
      if (control.gate) await control.gate
      if (control.instead) return control.instead(item, options, ctx)
      const out = files(await madeOf(ctx.build.out), ctx.pieces, options)
      for (const [name, text] of out) await writeFile(join(ctx.out, name), text)
      return { verdict: `Made ${out.length}.`, files: out.map(([name]) => name) }
    }

  const defs = new Map<string, HeldExport>()
  const register = (def: ExportDef<any>): void => void defs.set(def.id, holdExport(def))
  register({
    id: 'words',
    kind: 'note',
    name: 'Words',
    line: 'The words of the note in a file',
    options: { letters: z.enum(['as-written', 'upper']).default('as-written').describe('Letters'), count: z.boolean().default(false).describe('Count them') },
    make: make('words', ({ text }, _pieces, { letters }) => [['note.txt', letters === 'upper' ? text.toUpperCase() : text]])
  })
  register({
    id: 'sheets',
    kind: 'note',
    name: 'Sheets',
    line: 'A file for each section',
    options: {},
    pieces: async (_item, { build }) => (await madeOf(build.out)).sections.map((id) => ({ id, name: `Section ${id}` })),
    make: make('sheets', ({ text }, pieces) => pieces.map((id) => [`${id}${control.suffix}`, `${id}: ${text}`]))
  })

  const jobs = new Jobs()
  const builds = {
    latest: (item: string, most = 1): BuildRecord[] => (records.get(item) ?? []).slice(-most).reverse(),
    out: (item: string, number: number): string | null => (records.get(item)?.some((one) => one.number === number && one.kept) ? join(project.dir, '.molda', 'example', 'builds', item, String(number)) : null)
  }
  const store = new ExportStore({ project: (id) => (id === project.id ? project : undefined), notices: { notify: (_id, words) => void notices.push(words) } })
  const exporter = new Exporter({
    store,
    items: { all: () => items, switchedOn: () => [...on] },
    exportsOf: (toolkit) => (toolkit === 'example' ? defs : new Map()),
    toolkitName: () => 'Example',
    builds,
    jobs
  })
  const saved = new SavedExports({ exporter, store, jobs, builds })
  await store.open(project)
  saved.open(project.id)

  /** A build of an item lands: of this text and these sections, or failed. A good one is told, as main tells it. */
  const build = (item: string, text: string, { sections = [] as string[], failed = false } = {}): number => {
    const all = records.get(item) ?? []
    records.set(item, all)
    const number = all.length + 1
    if (!failed) {
      const out = join(project.dir, '.molda', 'example', 'builds', item, String(number))
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, 'made.json'), JSON.stringify({ text, sections } satisfies Made))
    }
    const status = failed ? 'failed' : 'ok'
    all.push({ item, number, status, startedAt: '2026-03-01T10:00:00.000Z', endedAt: '2026-03-01T10:00:01.000Z', verdict: 'Built', problems: [], sources: {}, kept: !failed, counts: { error: 0, warning: 0, info: 0 } })
    if (!failed) saved.after(project, item)
    return number
  }

  const inProject = (...names: string[]): string => join(project.dir, ...names)
  return {
    root,
    project,
    items,
    on,
    records,
    notices,
    made,
    control,
    defs,
    register,
    jobs,
    builds,
    store,
    exporter,
    saved,
    build,
    path: inProject,
    text: (...names: string[]): string => readFileSync(inProject(...names), 'utf8'),
    /** Every file under a folder of the project, by its path from it; none for a folder that is not there. */
    files: (...names: string[]): string[] => {
      const at = inProject(...names)
      try {
        return readdirSync(at, { recursive: true, encoding: 'utf8' })
          .filter((one) => !statSync(join(at, one)).isDirectory())
          .map((one) => relative(at, join(at, one)))
          .sort()
      } catch {
        return []
      }
    },
    /** The folders of the sets there are, as `<item>/<build>/<export>-<key>`. */
    setFolders: (): string[] => {
      const at = inProject('.molda', 'example', 'exports')
      try {
        return readdirSync(at, { recursive: true, encoding: 'utf8' })
          .filter((one) => one.split('/').length === 3 && statSync(join(at, one)).isDirectory())
          .sort()
      } catch {
        return []
      }
    },
    /** Once nothing of an export is running or on its way. */
    settle: async (): Promise<void> => {
      await saved.idle()
      await store.writing()
    },
    end: (): void => {
      saved.close(project.id)
      jobs.close()
      rmSync(root, { recursive: true, force: true })
    }
  }
}

export type Harness = Awaited<ReturnType<typeof exportsHarness>>
