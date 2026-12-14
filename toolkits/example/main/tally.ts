// The example's tally, a kind that draws nothing (SDK 1.4). It reads other items, asks what each needs, adds up the lines
// that mean the same thing, and says the count on its card, as a picture its build answers and as a line it is asked for.
// It imports the SDK's types only.

import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BuildAnswer, BuildProblem, ItemInfo, KindDef, MainHost, Need, ProjectRef, Reads } from '@molda/sdk'

/** One line of what a tally adds up, as `list.json` keeps it. `id` is the word the lines were added by. */
export interface TallyLine {
  id: string
  group: Need['group']
  count: number
  unit?: string
  name: string
  /** The items the line is for, in the order they were read. */
  for: string[]
}

/** The most items a tally reads. */
const MOST_READS = 16

/** An item's id, by the app's rule: nothing it takes leads out of the project's folder. */
export const ITEM_ID = /^[a-z][a-z0-9-]{0,39}$/

/** `<n> thing` or `<n> things`. */
const things = (n: number): string => `${n} ${n === 1 ? 'thing' : 'things'}`

/** The items a `tally.json` names. It throws, in words, for a file that is no `{ "reads": string[] }` of at most 16. */
async function readsOf(item: ItemInfo, signal: AbortSignal): Promise<string[]> {
  const text = await readFile(join(item.dir, 'tally.json'), { encoding: 'utf8', signal }).catch(() => {
    throw new Error(`${item.id} has no tally.json to read`)
  })
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error(`${item.id}'s tally.json is no JSON`)
  }
  const reads = (file as { reads?: unknown } | null)?.reads
  if (!Array.isArray(reads) || !reads.every((one) => typeof one === 'string')) {
    throw new Error(`${item.id}'s tally.json is not {"reads": ["item id", ...]}`)
  }
  if (reads.length > MOST_READS) throw new Error(`${item.id}'s tally.json names ${reads.length} items: a tally reads at most ${MOST_READS}`)
  return reads as string[]
}

/** The lines of a build's `list.json`; none for a file that is not there or not as written here. */
async function linesOf(out: string, signal?: AbortSignal): Promise<TallyLine[]> {
  const text = await readFile(join(out, 'list.json'), { encoding: 'utf8', signal }).catch(() => null)
  if (text === null) return []
  try {
    const lines = (JSON.parse(text) as { lines?: unknown }).lines
    return Array.isArray(lines) ? (lines as TallyLine[]) : []
  } catch {
    return []
  }
}

/** The card: a small self-contained drawing of the count, with no address, no script and no other file. */
function cardOf(n: number): string {
  const words = things(n)
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200" role="img" aria-label="' + words + '">',
    '<rect width="320" height="200" fill="#f4f1ea"/>',
    '<rect x="16" y="16" width="288" height="168" rx="8" fill="none" stroke="#6b665c" stroke-width="2"/>',
    '<text x="160" y="104" text-anchor="middle" font-family="sans-serif" font-size="56" fill="#26241f">' + n + '</text>',
    '<text x="160" y="146" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#6b665c">' + (n === 1 ? 'thing' : 'things') + '</text>',
    '</svg>',
    ''
  ].join('\n')
}

/** The newest good build of an item and its folder, as the host keeps them; null when there is none. */
function newestGood(host: MainHost, project: ProjectRef, id: string): { number: number; out: string } | null {
  const good = host.builds.latest(project, id, 50).find((record) => record.status === 'ok')
  if (!good) return null
  const out = host.builds.out(project, id, good.number)
  return out === null ? null : { number: good.number, out }
}

/**
 * What the UI's `tally` is answered: the lines of the newest good build of an item, none while there is no build.
 */
export async function tallyLines(host: MainHost, body: unknown, project: ProjectRef | null): Promise<{ lines: TallyLine[] }> {
  const item = (body as { item?: unknown } | null)?.item
  if (typeof item !== 'string' || !ITEM_ID.test(item)) throw new Error('tally takes the id of an item')
  if (!project) throw new Error('no project is open')
  const good = newestGood(host, project, item)
  return { lines: good ? await linesOf(good.out) : [] }
}

/**
 * Builds a tally: asks what each item it reads needs, from the build the host handed it, and adds up the lines that
 * share a word (`Need.same`) or, with none, the item's own key. An item whose needs are refused is a warning, and the
 * rest are still added.
 */
async function buildTally(host: MainHost, { project, out, reads, signal }: Parameters<NonNullable<KindDef['build']>>[1]): Promise<BuildAnswer> {
  const needs = host.items.needs
  // The member is optional, from 1.4 on: an older app has none.
  if (!needs) return { ok: false, verdict: 'A tally needs a MOLDA whose SDK is 1.4 or later.' }
  const lines = new Map<string, TallyLine>()
  const problems: BuildProblem[] = []
  const ids = Object.keys(reads)
  for (const id of ids) {
    const got = await needs(project, id, reads[id]!.number).catch((e: unknown) => {
      problems.push({ severity: 'warning', code: 'needs', message: e instanceof Error ? e.message : String(e) })
      return null
    })
    for (const need of got?.needs ?? []) {
      const key = need.same ?? `${id}/${need.key}`
      const line = lines.get(key)
      if (line) {
        line.count += need.count
        if (!line.for.includes(id)) line.for.push(id)
      } else {
        lines.set(key, { id: key, group: need.group, count: need.count, ...(need.unit === undefined ? {} : { unit: need.unit }), name: need.name, for: [id] })
      }
    }
  }
  const list = [...lines.values()]
  await writeFile(join(out, 'list.json'), `${JSON.stringify({ lines: list }, null, 2)}\n`, { signal })
  await writeFile(join(out, 'card.svg'), cardOf(list.length), { signal })
  const read = `${ids.length} ${ids.length === 1 ? 'item' : 'items'}`
  return { ok: true, verdict: `${things(list.length)} from ${read}`, card: join(out, 'card.svg'), ...(problems.length ? { problems } : {}) }
}

/** Registers the tally, and what its view asks of this side. */
export function registerTally(host: MainHost): void {
  host.ui.handle('tally', (body, { project }) => tallyLines(host, body, project))

  host.items.registerKind({
    kind: 'tally',
    name: 'Tally',
    // It has a view of its own in the manifest, and draws nothing in the scene or the Assembly.
    drawsNothing: true,
    create: () => ({ 'tally.json': '{"reads": []}\n' }),
    sources: ['tally.json'],
    // What it reads is built again only for a change of its own file or the person's Rebuild: a tally is no hurry.
    reads: async (item, { signal }): Promise<Reads> => ({ items: await readsOf(item, signal), onChange: 'wait' }),
    build: (_item, ctx) => buildTally(host, ctx),
    // What the card says is pulled: the host asks after each build, and at the open of the project.
    cardLine: async (item, { project }) => {
      const good = newestGood(host, project, item.id)
      return good ? things((await linesOf(good.out)).length) : null
    },
    // What another tally, or whatever gathers needs, may add up of this one: its lines, as it holds them.
    needs: async (_item, { build, signal }) =>
      (await linesOf(build.out, signal)).map((line): Need => {
        const own = line.for.length === 1 && line.id.startsWith(`${line.for[0]}/`)
        return {
          key: line.id,
          ...(own ? {} : { same: line.id }),
          group: line.group,
          count: line.count,
          ...(line.unit === undefined ? {} : { unit: line.unit }),
          name: line.name
        }
      })
  })
}
