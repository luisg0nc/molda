// An item's builds as the window lists them: what its rows say of each record, with what only the host's other files
// know: the words of the prompt a build was made for, and the version of the toolkit that made it. Each field is named
// here: what a toolkit keeps of a build (`data`) and what it drew are not read and not sent.

import type { BuildRecord } from '@molda/sdk'
import type { PromptRow } from '../../shared/chat'
import { type BuildSummary, PROMPT_SAID_MOST } from '../../shared/compare'
import { cutWords } from '../../shared/shelf'

/**
 * Of a build made for what its item reads: the items it read another build of than the one before it did, or did not
 * read then, and where there is none of those, the ones it reads no more. A record in between that read nothing, as one
 * the host made for a fault, is passed over. `older` is newest first.
 */
function readsChanged(reads: Record<string, number>, older: readonly BuildRecord[]): string[] {
  const before = older.find((one) => one.reads)?.reads ?? {}
  const newer = Object.keys(reads).filter((id) => before[id] !== reads[id])
  return newer.length > 0 ? newer : Object.keys(before).filter((id) => !(id in reads))
}

/**
 * `records` is newest first, and what comes back is too. `prompts` is the project's (`listPrompts`), `versionOf`
 * says the toolkit's version of a build of theirs (`Builds.versionOf`) and `whereOf` where its engines ran
 * (`Builds.whereOf`).
 */
export function buildSummaries(
  records: readonly BuildRecord[],
  prompts: readonly PromptRow[],
  versionOf: (number: number) => string | undefined = () => undefined,
  whereOf: (number: number) => string | undefined = () => undefined
): BuildSummary[] {
  const byId = new Map(prompts.map((row) => [row.id, row]))
  const good = records.find((one) => one.status === 'ok')
  const goodWhere = good && whereOf(good.number)
  return records.map((record, at) => {
    const { number, status, verdict, kept, counts, endedAt, backTo, cause, changed, changedShared, changedMore, reads } = record
    const row = byId.get(cause?.turn?.prompt ?? '')
    const said = cutWords(row?.text.replace(/\s+/g, ' ').trim() ?? '', PROMPT_SAID_MOST)
    const because = cause?.by === 'reads' && reads ? readsChanged(reads, records.slice(at + 1)) : []
    const version = versionOf(number)
    const where = whereOf(number)
    const container = where?.startsWith('container:') && where !== goodWhere ? where.slice('container:'.length) : undefined
    return {
      number,
      status,
      verdict,
      kept,
      counts,
      endedAt,
      ...(backTo === undefined ? {} : { backTo }),
      ...(cause ? { cause } : {}),
      ...(changed ? { changed } : {}),
      ...(changedShared ? { changedShared } : {}),
      ...(changedMore ? { changedMore } : {}),
      ...(row ? { prompt: row.number } : {}),
      ...(said ? { promptSaid: said } : {}),
      ...(because.length > 0 ? { readsChanged: because } : {}),
      ...(version === undefined ? {} : { toolkitVersion: version }),
      ...(container === undefined ? {} : { container })
    }
  })
}
