// The agent's tools for the shelf: `shelf`, which only reads, and `shelf_put` and `shelf_use`, which write, and which
// the session's settings have the CLI ask before (`sessions/claude.ts`). MOLDA answers that ask by the session's mode,
// but for a put over an entry that is there and `replace: true`, which the person answers in every mode (`sessions/itemNew.ts`).

import { z } from 'zod'
import { APP_TITLE } from '../../shared/app'
import { MAX_LIBRARY_QUERY, moreWords } from '../../shared/library'
import { cutWords, MAX_SHELF_LINE_LISTED, MAX_SHELF_NAME, MOST_LISTED_SHELF, SHELF_ENTRY_ID, type ShelfRow } from '../../shared/shelf'
import { said } from '../../shared/within'
import { PLAN_PUTS_NOTHING, PLAN_USES_NOTHING } from '../sessions/itemNew'
import type { PutSpec, ShelfStore, UseSpec } from '../shelf/store'
import { HOST, type RegisteredTool } from './registry'
import { refused, type Reply, text } from './reply'

/** What the tools are made with. */
export interface ShelfToolDeps {
  shelf: Pick<ShelfStore, 'list' | 'put' | 'use'>
  /** The ids switched on for the project's session (`SessionSwitches.of`); without it, or for undefined, the file's hold. */
  sessionToolkits?(projectId: string): ReadonlySet<string> | undefined
  /** The permission mode of the project's running session (`Sessions.mode`). */
  sessionMode?(projectId: string): string | undefined
}

// The descriptions say what a tool does, the one rule of updating and what is refused. How to go about it is a skill's.
const SHELF_DESCRIPTION = `The shelf of ${APP_TITLE}: what the person keeps to use again, across projects. Lists at most ${MOST_LISTED_SHELF} entries, those with a copy in this project first, then the newest, or with \`query\` the best matches. A line of what an entry is gets cut short there and ends in …: give its id as \`entry\` for the whole line.`
const ASKS = (always: string): string => `Do not ask first: ${APP_TITLE}'s card asks the person where the chat's mode asks before edits, and ${always} in every mode.`
const PUT_DESCRIPTION = `Copies a folder of an item, or of the project, to the shelf as an entry. An entry that is there is updated only from a copy of it (a folder whose \`.shelf.json\` names it, at the shelf's version) or with \`replaces\`. Refused from any other folder, over an entry of another toolkit or kind, and in Plan first. ${ASKS('over an entry that is there')}`
const USE_DESCRIPTION = `Copies an entry of the shelf into an item, in the folder its kind names, replacing an older copy of it whole. It is refused over any other folder, over a copy with changes of its own unless \`replace: true\` loses them, and in Plan first. ${ASKS('with `replace: true`')}`

const sentence = (words: string): string => (/[.!?…]$/.test(words) ? words : `${words}.`)
const problemWords = (problems: string[]): string => problems.map((one) => ` Problem: ${sentence(one)}`).join('')

/** An entry in a line of the answer; with `whole`, all of the line its kind says, as far as it is kept. */
function rowLine({ id, version, name, kindName, toolkitName, line, items, problems }: ShelfRow, whole = false): string {
  const copies = items.flatMap(({ item, has }) => (has === null ? [] : [`${item} has v${has}`]))
  const said = line === '' ? '' : ` ${sentence(whole ? line : cutWords(line.replace(/\s+/g, ' '), MAX_SHELF_LINE_LISTED))}`
  const who = `- ${id} v${version}, ${JSON.stringify(name)}: ${kindName} of ${toolkitName}.`
  const held = `${copies.length ? `Copies: ${copies.join(', ')}.` : 'No item holds a copy.'}${problemWords(problems)}`
  // A line with breaks of its own (paragraphs, a list) is set apart, so that its items run into neither the entry nor the copies.
  if (whole && line.includes('\n')) return `${who}\n\n${line}\n\n${held}`
  return `${who}${said} ${held}`
}

/** The words of a query, or of what it is matched against: letters and digits, in small letters. */
const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** How well an entry matches: each word counts most in its id or name, then in its kind or toolkit, then in its line. 0 unless it holds every word. */
function score({ id, name, kindName, toolkitName, line }: ShelfRow, words: readonly string[]): number {
  const places = [`${id} ${name}`, `${kindName} ${toolkitName}`, line].map((one) => one.toLowerCase())
  const each = words.map((word) => {
    const at = places.findIndex((one) => one.includes(word))
    return at < 0 ? 0 : places.length - at
  })
  return each.includes(0) ? 0 : each.reduce((sum, one) => sum + one, 0)
}

const held = (row: ShelfRow): number => Number(row.items.some((one) => one.has !== null))

/** The entries of a list, in its order: those with a copy in the project first, then by how well they match, then the newest. */
function listed(entries: readonly ShelfRow[], words: readonly string[]): ShelfRow[] {
  return entries
    .map((row) => ({ row, score: words.length ? score(row, words) : 1 }))
    .filter((one) => one.score > 0)
    .sort((a, b) => held(b.row) - held(a.row) || b.score - a.score || b.row.madeAt.localeCompare(a.row.madeAt) || a.row.id.localeCompare(b.row.id))
    .map((one) => one.row)
}

/** A refusal of the shelf's is the tool's answer, in its words. */
const answer = (work: () => Promise<string>): Promise<Reply> => work().then(text, (e: unknown) => refused(said(e)))

const entryId = z.string().regex(SHELF_ENTRY_ID).describe('The entry\'s id: small letters, digits and _, a letter first, 2 to 48 characters.')
const itemId = z.string().max(40)

export function shelfTools({ shelf, sessionToolkits, sessionMode }: ShelfToolDeps): RegisteredTool[] {
  /** A tool that writes. Refused in Plan first here too, for a call that was let through without the ask. */
  const write = (projectId: string, plan: string, work: () => Promise<string>): Promise<Reply> =>
    sessionMode?.(projectId) === 'plan' ? Promise.resolve(refused(plan)) : answer(work)
  return [
    {
      owner: HOST,
      name: 'shelf',
      description: SHELF_DESCRIPTION,
      input: {
        query: z.string().max(MAX_LIBRARY_QUERY).optional().describe("Words that an entry's id, name, kind, toolkit and line are matched against: it holds every one."),
        entry: entryId.optional().describe("One entry's id: it alone is said, with its whole line.")
      },
      run: async (input, project) => {
        const { query, entry } = input as { query?: string; entry?: string }
        const { entries } = await shelf.list(project, sessionToolkits?.(project.id))
        if (entry !== undefined) {
          const one = entries.find((row) => row.id === entry)
          return one ? text(rowLine(one, true)) : refused(`There is no entry ${entry} on the shelf.`)
        }
        if (entries.length === 0) return text('The shelf is empty.')
        const found = listed(entries, wordsOf(query ?? ''))
        if (found.length === 0) return text(`No entry matches ${JSON.stringify(query)}.`)
        const lines = found.slice(0, MOST_LISTED_SHELF).map((row) => rowLine(row))
        if (found.length > lines.length) lines.push(`${moreWords(found.length - lines.length)}.`)
        return text(lines.join('\n'))
      }
    },
    {
      owner: HOST,
      name: 'shelf_put',
      description: PUT_DESCRIPTION,
      input: {
        item: itemId,
        folder: z.string().max(500).describe("The folder to put, from the item's folder or from `from`, written with /."),
        id: entryId,
        name: z.string().min(1).max(MAX_SHELF_NAME).describe('What the person reads it by.'),
        from: z
          .enum(['item', 'project'])
          .optional()
          .describe("What `folder` is measured from: the item's folder (the default), or the project's, for a folder that is in no item. The item's toolkit reads it either way."),
        replaces: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('The version the entry has now, to replace it from a folder that is no copy of it, such as 2. Not needed from a copy of the entry.')
      },
      run: (input, project) =>
        write(project.id, PLAN_PUTS_NOTHING, async () => {
          const spec = input as PutSpec
          const { id, version, kindName, problems, updated, marked } = await shelf.put(project, spec, sessionToolkits?.(project.id))
          const named = spec.from === 'project' ? spec.folder : `${spec.item}/${spec.folder}`
          const copy = !updated ? '' : marked ? ` ${named} is now marked as a copy of v${version}.` : ` ${named} could not be marked as a copy of v${version}: put it again from a copy of ${id}, or with replaces.`
          return `${named} is on the shelf as ${id} v${version}, a ${kindName}.${copy}${problemWords(problems)}`
        })
    },
    {
      owner: HOST,
      name: 'shelf_use',
      description: USE_DESCRIPTION,
      input: { entry: entryId, item: itemId, replace: z.boolean().optional().describe('Over a copy that has changes of its own, which are lost.') },
      run: (input, project) =>
        write(project.id, PLAN_USES_NOTHING, async () => {
          const { entry, version, folder, replaced } = await shelf.use(project, input as UseSpec, sessionToolkits?.(project.id))
          const over = replaced === null ? '' : `, in place of the copy of v${replaced}, whole`
          return `${entry} v${version} is in ${folder}${over}.`
        })
    }
  ]
}
