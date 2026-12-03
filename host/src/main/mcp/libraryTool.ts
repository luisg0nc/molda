// The agent's tool for the libraries of the toolkits: `library`, which only reads, so a toolkit's sub-agent may be given
// it (`readOnly.ts`). A library is what a toolkit brings, such as its stock items: the tool lists the libraries, searches
// one and describes an entry, and writes nothing, in a project or anywhere.

import { z } from 'zod'
import { APP_TITLE } from '../../shared/app'
import { type LibraryRow, MAX_LIBRARY_ENTRY_ID, MAX_LIBRARY_QUERY, moreWords, MOST_LIBRARY_ENTRIES } from '../../shared/library'
import type { LibraryDesk } from '../library/desk'
import { HOST, type RegisteredTool } from './registry'
import { refused, type Reply, text } from './reply'

/** What the tool is made with. */
export interface LibraryToolDeps {
  library: Pick<LibraryDesk, 'sections' | 'search' | 'describe'>
  /** The ids switched on for the project's session (`SessionSwitches.of`); without it, or for undefined, every loaded toolkit's. */
  sessionToolkits?(projectId: string): ReadonlySet<string> | undefined
}

const DESCRIPTION = `The libraries of the toolkits switched on in ${APP_TITLE}: what a toolkit brings, such as its stock items. Never what the person made: that is on the shelf. With no argument it lists the libraries and whether each is ready. Give \`toolkit\` (and \`library\`, where the toolkit has several) with a \`query\` to search it: at most ${MOST_LIBRARY_ENTRIES} entries, best first, and when more matched it says "N more, narrow the search", with no paging. Give \`entry\`, an id from a search, to read what the entry is and how to ask the toolkit for it. Search the library before you make by hand what it may hold.`

const entryLine = ({ id, name, line, group }: LibraryRow): string => `- ${id}: ${name}${group ? ` [${group}]` : ''}.${line ? ` ${line}` : ''}`

export function libraryTool({ library, sessionToolkits }: LibraryToolDeps): RegisteredTool[] {
  return [
    {
      owner: HOST,
      name: 'library',
      description: DESCRIPTION,
      input: {
        toolkit: z.string().max(64).optional().describe("A toolkit's id, as the list gives it."),
        library: z.string().max(64).optional().describe("A library's id. Left out, it is the toolkit's only library."),
        query: z.string().max(MAX_LIBRARY_QUERY).optional().describe('Words that the names and lines of the entries are matched against. Left out, the entries the library lists first.'),
        entry: z.string().max(MAX_LIBRARY_ENTRY_ID).optional().describe('An entry id from a search: it is described instead of searched.')
      },
      run: async (input, project): Promise<Reply> => {
        const { toolkit, library: libraryId, query, entry } = input as { toolkit?: string; library?: string; query?: string; entry?: string }
        const sections = library.sections(sessionToolkits?.(project.id))
        if (toolkit === undefined) {
          if (sections.length === 0) return text('No toolkit that is switched on has a library.')
          const lines = sections.map((one) => `- ${one.toolkit}/${one.id}: ${one.name}, of ${one.toolkitName}. ${one.notReady === null ? 'Ready.' : `Not ready: ${one.notReady}`}`)
          return text(`${lines.join('\n')}\nGive \`toolkit\` and \`library\` with a \`query\` to search one, or with an \`entry\` to read how to use an entry.`)
        }
        const mine = sections.filter((one) => one.toolkit === toolkit)
        if (mine.length === 0) return refused(`${toolkit} has no library switched on in this project.`)
        const chosen = libraryId === undefined ? (mine.length === 1 ? mine[0] : undefined) : mine.find((one) => one.id === libraryId)
        if (!chosen) {
          const ids = mine.map((one) => one.id).join(', ')
          return refused(libraryId === undefined ? `${toolkit} has several libraries: ${ids}. Give \`library\`.` : `${toolkit} has no library ${libraryId}. It has: ${ids}.`)
        }
        if (entry !== undefined) {
          const described = await library.describe(chosen.toolkit, chosen.id, entry)
          return described.ok ? text(`${described.words}\n\nHow to use it: ${described.use}`) : refused(described.problem)
        }
        // No asker: sub-agents share the session, and a search of one takes no other's place.
        const found = await library.search(chosen.toolkit, chosen.id, query ?? '')
        if (!found.ok) return refused(found.why === 'replaced' ? 'A newer search took its place.' : found.words)
        if (found.entries.length === 0) return text(`No entry matches ${JSON.stringify(query ?? '')}.`)
        const lines = found.entries.map(entryLine)
        return text(found.more > 0 ? `${lines.join('\n')}\n${moreWords(found.more)}.` : lines.join('\n'))
      }
    }
  ]
}
