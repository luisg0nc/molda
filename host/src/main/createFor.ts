// A new item that a toolkit's UI asks for (`UiHost.items.create`): the file the person picks, then their yes, and only
// then the item. What the window sends is not taken at its word. The picked file's path is put into the input here and
// goes no further: the yes shows the file's name, the answer is the item's id, and no refusal holds the path.

import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, sep } from 'node:path'
import { APP_TITLE } from '../shared/app'
import type { ConfirmItemRequest } from '../shared/items'
import { type FilePick, readPick } from '../shared/pick'
import type { ProjectInfo } from '../shared/project'
import { jsonBody } from '../shared/uiBody'
import { said } from '../shared/within'
import type { Items } from './items'
import { NoAnswer } from './window'

/** How long the person has to answer the question. */
export const YES_TIMEOUT_MS = 5 * 60_000
/** The most characters of one line of the question. */
const LINE_LIMIT = 200
/** A picked file over this is warned of before the yes: what the new item makes of it may be a copy in the project. */
export const LARGE_FILE_BYTES = 64 * 1024 * 1024
// The host does not know what the kind does with the file, so it does not say that a copy is made.
const LARGE_FILE = `This file is over ${LARGE_FILE_BYTES / 1024 / 1024} MB. If a copy of it is kept in your project, the project grows by as much.`

function sizeWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const megabytes = bytes / 1024 / 1024
  return `${megabytes < 10 ? Math.round(megabytes * 10) / 10 : Math.round(megabytes)} MB`
}

/** The picked file's size; null for what cannot be looked at, or is no file. */
const sizeOf = (path: string): Promise<number | null> =>
  stat(path).then(
    (what) => (what.isFile() ? what.size : null),
    () => null
  )

export interface CreateForDeps {
  items: Pick<Items, 'prepare' | 'checkInput' | 'create'>
  /** The system's dialog for one file. Null when none is chosen. */
  pickFile(spec: { title: string; extensions: string[] }): Promise<string | null>
  /** Asks the person in the window, and answers what it says (`view:ask`, kind `confirm`). */
  ask(request: ConfirmItemRequest): Promise<unknown>
}

interface Wanted {
  kind: string
  id?: string
  /** Over the kind's `startsAsReference`; absent leaves it to the kind. */
  reference?: boolean
  input: Record<string, unknown>
  pick?: FilePick
}

const SPEC_MUST = 'items.create takes { kind, id?, reference?, input?, pick? }.'
const REFERENCE_MUST = 'reference is true or false.'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isName = (value: unknown, most: number): value is string => typeof value === 'string' && value !== '' && value.length <= most

function readSpec(asked: unknown): Wanted {
  const read = jsonBody(asked)
  if (!read.ok) throw new Error(read.problem)
  if (!isObject(read.body)) throw new Error(SPEC_MUST)
  const { kind, id, reference, input = {}, pick } = read.body
  if (!isName(kind, 64) || (id !== undefined && typeof id !== 'string')) throw new Error(SPEC_MUST)
  if (reference !== undefined && typeof reference !== 'boolean') throw new Error(REFERENCE_MUST)
  if (!isObject(input)) throw new Error('input is an object, with a value for each field the kind takes.')
  return { kind, ...(id === undefined ? {} : { id }), ...(reference === undefined ? {} : { reference }), input, ...(pick === undefined ? {} : { pick: readPick(pick) }) }
}

/** One line of the question: no break in it, and no longer than can be read. */
function line(words: string): string {
  const one = words.replace(/\s+/g, ' ').trim()
  return one.length > LINE_LIMIT ? `${one.slice(0, LINE_LIMIT - 1)}…` : one
}

function valueWords(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value : JSON.stringify(value)
}

/**
 * Words with a picked file's folder taken out of them, whichever way they name the file: as picked, where a link leads,
 * and either as JSON writes it. The file keeps its name.
 */
async function pathless(path: string): Promise<(words: string) => string> {
  const real = await realpath(path).catch(() => path)
  const written = (one: string): string => JSON.stringify(one).slice(1, -1)
  const files = [...new Set([path, real])]
  const swaps: Array<[string, string]> = [
    ...files.map((one): [string, string] => [one, basename(one)]),
    ...files.map((one): [string, string] => [written(one), written(basename(one))]),
    // What stands beside the file. The root is in every path, and says nothing.
    ...files.flatMap((one): Array<[string, string]> => {
      const dir = dirname(one)
      if (dir === sep || dir === '.') return []
      return [dir, written(dir)].flatMap((folder): Array<[string, string]> => [[folder + sep, ''], [folder, 'its folder']])
    })
  ]
  // The longest first: a folder taken out before one inside it would leave the rest of that one's path standing.
  swaps.sort(([a], [b]) => b.length - a.length)
  return (words) => swaps.reduce((left, [from, to]) => left.replaceAll(from, to), words)
}

/**
 * "New item" of the host's own form: `newItem(deps)(project, { toolkit, kind, id })`. The person's press is their yes
 * for a kind that starts from nothing. For a kind with a `createPick` the way is the toolkit UI's (`createFor`): the
 * file, then the question, the path going no further than the toolkit's main side. The pick is the kind's, never the
 * window's. Null when the person picked nothing or said no.
 */
export function newItem({ items, createFor: ask }: { items: Pick<Items, 'makeable' | 'pickOf' | 'create'>; createFor: ReturnType<typeof createFor> }) {
  return async (project: ProjectInfo, { toolkit, kind, id }: { toolkit: string; kind: string; id: string }): Promise<{ id: string } | null> => {
    const found = items.makeable(project).find((one) => one.toolkit === toolkit && one.kind === kind)
    if (found?.how === 'claude') throw new Error(`A ${found.name} of ${found.toolkitName} needs more than a file to be made. Ask Claude to make one.`)
    const pick = found?.how === 'pick' ? items.pickOf(toolkit, kind) : null
    if (pick) return ask(project, toolkit, { kind, id, pick })
    return { id: (await items.create(project, { toolkit, kind, id })).id }
  }
}

/** `createFor(deps)(project, toolkit, spec)`: the new item's id, or null when the person says no or picks nothing. */
export function createFor({ items, pickFile, ask }: CreateForDeps) {
  /** One at a time: no dialog stands behind another. */
  let busy = false

  const confirmed = async (project: ProjectInfo, label: string, lines: string[]): Promise<boolean> => {
    let answer: unknown
    try {
      answer = await ask({ projectId: project.id, label, lines, timeoutMs: YES_TIMEOUT_MS })
    } catch (e) {
      if (!(e instanceof NoAnswer)) throw e
      throw new Error(`The question about the new item was not answered (${e.message}), so nothing was made.`)
    }
    return (answer as { yes?: unknown } | null | undefined)?.yes === true
  }

  const make = async (project: ProjectInfo, toolkit: string, asked: unknown): Promise<{ id: string } | null> => {
    const { kind, id: named, reference: asReference, input, pick } = readSpec(asked)
    // All that can be refused before the person is troubled, is.
    const { id, kindName, toolkitName, takes, reference } = await items.prepare(project, {
      toolkit, kind, ...(named === undefined ? {} : { id: named }), ...(asReference === undefined ? {} : { reference: asReference })
    })
    let path: string | null = null
    if (pick) {
      if (!takes.includes(pick.key)) throw new Error(`A new ${kindName} of ${toolkitName} takes no input ${JSON.stringify(pick.key)}.`)
      if (Object.hasOwn(input, pick.key)) throw new Error(`input already has ${JSON.stringify(pick.key)}, which is where the chosen file's path goes.`)
      path = await pickFile({ title: pick.title, extensions: pick.extensions })
      if (path === null) return null
    }
    const clean = path === null ? null : await pathless(path)
    try {
      const whole = pick && path !== null ? { ...input, [pick.key]: path } : input
      await items.checkInput(project, { toolkit, kind }, whole)
      const bytes = path === null ? null : await sizeOf(path)
      const lines = [
        `Kind: ${kindName}, of ${toolkitName}`,
        `Id: ${id}`,
        ...(reference ? ['Reference: yes'] : []),
        ...Object.entries(input).map(([key, value]) => `${key}: ${valueWords(value)}`),
        ...(pick && path !== null ? [`${pick.key}: ${basename(path)}${bytes === null ? '' : ` (${sizeWords(bytes)})`}, the file you chose`] : []),
        ...(bytes !== null && bytes > LARGE_FILE_BYTES ? [LARGE_FILE] : [])
      ].map(line)
      if (!(await confirmed(project, line(`Make a new ${kindName}?`), lines))) return null
      // The one place `picked` is said: the file is the one the person chose, and they have said yes to the item.
      // What the person was told is what is made: the answer prepare gave, not the kind's say again.
      await items.create(project, { toolkit, kind, id, reference, input: whole, ...(pick && path !== null ? { picked: true as const } : {}) })
      return { id }
    } catch (e) {
      // Whatever the shape, the toolkit or the system says may name the file.
      throw clean ? new Error(clean(said(e))) : e
    }
  }

  return async (project: ProjectInfo, toolkit: string, asked: unknown): Promise<{ id: string } | null> => {
    if (busy) throw new Error(`${APP_TITLE} is asking about another new item.`)
    busy = true
    try {
      return await make(project, toolkit, asked)
    } finally {
      busy = false
    }
  }
}
