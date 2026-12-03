// What a prompt carries of the brief: one line, with what the person did since the last one first, what waits and what
// fails, and how much there is. It names a few entries and counts the rest; the agent reads them with its `brief` tool.

import type { EntryScope } from '@molda/sdk'
import { toolName } from '../../shared/app'
import type { Entry } from '../../shared/brief'
import type { ProjectInfo } from '../../shared/project'
import type { BriefStore } from './store'

export const BRIEF_LINE_LIMIT = 900
export const MOST_NAMED = 8

/** The most and the fewest characters a text is cut to, and the steps between. */
const MOST_TEXT = 120
const LEAST_TEXT = 20
const TEXT_STEP = 10

/** On one line, cut after a whole word, so that no id and no ref in it is left in two. */
function cut(text: string, most: number): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= most) return line
  const at = line.lastIndexOf(' ', most - 1)
  return at > 0 ? `${line.slice(0, at)}…` : '…'
}

const quoted = (text: string, most: number): string => JSON.stringify(cut(text, most))

/** A failing verdict's words as they read after "Failing:", which has already said what they begin with. */
const afterFailing = (words: string): string => words.replace(/^failing\b[,:]\s*/i, '')

/** A list of the line: its heading, what is in it, and how each is said with texts of at most so many characters. */
interface List {
  heading: string
  entries: Entry[]
  say(entry: Entry, most: number): string
  between: string
}

function section({ heading, entries, say, between }: List, named: number, most: number): string {
  if (!entries.length) return ''
  if (!named) return `${heading}: ${entries.length} of them`
  const rest = entries.length - named
  return `${heading}: ${entries.slice(0, named).map((entry) => say(entry, most)).join(between)}${rest > 0 ? ` and ${rest} more` : ''}`
}

/** One line, or '' for nothing to say. */
export function briefLine(news: { changed: Entry[]; answered: Entry[] }, all: Entry[], scopeWords: (scope: EntryScope) => string): string {
  if (!all.length) return ''
  const lists: List[] = [
    {
      heading: 'Answered since your last prompt',
      entries: news.answered,
      say: ({ id, text, question }, most) => `${id} ${quoted(text, most)}: ${quoted(question?.answer ?? '', most)} (in the ${question?.where === 'list' ? 'list' : 'chat'})`,
      between: '; '
    },
    {
      heading: 'New from the person',
      entries: news.changed,
      say: ({ id, kind, scope, text }, most) => `${id} ${kind} on ${scopeWords(scope)}: ${quoted(text, most)}`,
      between: '; '
    },
    { heading: 'Open questions', entries: all.filter((entry) => entry.question?.state === 'open'), say: ({ id }) => id, between: ', ' },
    {
      heading: 'Failing',
      entries: all.filter((entry) => entry.verdict?.state === 'failing'),
      say: ({ id, scope, verdict }, most) => `${id} on ${scopeWords(scope)} (${cut(afterFailing(verdict!.words), most)})`,
      between: ', '
    }
  ]
  const verdicts = all.flatMap((entry) => (entry.check ? [entry.verdict?.state ?? 'unchecked'] : []))
  const of = (state: string): number => verdicts.filter((one) => one === state).length
  const count = `Brief: ${all.length} ${all.length === 1 ? 'entry' : 'entries'}, ${of('passing')} passing, ${of('failing')} failing, ${of('unchecked')} not checked; ${toolName('brief')} has them all.`

  const named = lists.map((list) => Math.min(list.entries.length, MOST_NAMED))
  const line = (most: number): string => [...lists.map((list, i) => section(list, named[i], most)).filter(Boolean), count].join('. ')
  for (let most = MOST_TEXT; most >= LEAST_TEXT; most -= TEXT_STEP) {
    const said = line(most)
    if (said.length <= BRIEF_LINE_LIMIT) return said
  }
  // Then fewer are named: of the longest list each time, and of two as long, the one said later. The answers lose last.
  let said = line(LEAST_TEXT)
  while (said.length > BRIEF_LINE_LIMIT && named.some((n) => n > 0)) {
    named[named.lastIndexOf(Math.max(...named))]--
    said = line(LEAST_TEXT)
  }
  return said
}

/** A scope as the agent's tools name it: the id of the item or link, and "(gone)" for one the project has no more. */
export const scopeId =
  ({ items, links }: { items: ReadonlySet<string>; links: ReadonlySet<string> }) =>
  (scope: EntryScope): string => {
    if (scope.on === 'project') return 'the whole project'
    const [id, there] = scope.on === 'item' ? [scope.item, items] : [scope.link, links]
    return there.has(id) ? id : `${id} (gone)`
  }

export interface BriefPromptDeps {
  brief: Pick<BriefStore, 'list' | 'takeNews'>
  /** The project's session now. */
  session(projectId: string): string | undefined
  scopes(project: ProjectInfo): { items: ReadonlySet<string>; links: ReadonlySet<string> }
}

/** The brief's line of each prompt (`HostDomainOptions.brief`). It takes the news, and says a line that is only the count once in a session. */
export function briefPrompt({ brief, session, scopes }: BriefPromptDeps): (project: ProjectInfo) => string {
  /** By project: the session that was last given a line, which had the count in it. */
  const counted = new Map<string, string | undefined>()
  return (project) => {
    const said = briefLine(brief.takeNews(project.id), brief.list(project.id), scopeId(scopes(project)))
    if (!said) return ''
    const now = session(project.id)
    if (said.startsWith('Brief: ') && counted.has(project.id) && counted.get(project.id) === now) return ''
    counted.set(project.id, now)
    return said
  }
}
