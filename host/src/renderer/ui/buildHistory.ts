// What the strip at an item page's foot says and walks, with no window: the sentence about the newest build, the trail
// of bars beside it, the days its table is grouped by, and what a key on a row of the table asks for.

import { type BuildState, outcomeWords, progressWords } from '../../shared/builds'
import { causeWords } from '../../shared/buildCause'
import type { BuildSummary } from '../../shared/compare'
import { type KeyPress, pressed, which } from '../../shared/keys'
import { builtWhen, changedWords, type BuildTone, toneOf } from './BuildRow'

/** The number of the build that runs and has no record yet; null for none. */
export function pendingBuild(builds: readonly BuildSummary[] | null, { status, number }: BuildState): number | null {
  return status === 'building' && number !== null && !builds?.some((one) => one.number === number) ? number : null
}

/** `Today`, `Yesterday`, `8 Mar`, with the year when it is another's; `No date` for a time that is no time. */
export function dayWords(at: string | undefined, now: number, locale = 'en-GB'): string {
  const then = new Date(at ?? '')
  if (!Number.isFinite(then.getTime())) return 'No date'
  const today = new Date(now)
  if (then.toDateString() === today.toDateString()) return 'Today'
  // By the calendar, since a day is not always 24 hours long.
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (then.toDateString() === yesterday.toDateString()) return 'Yesterday'
  const year = then.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' as const }
  return then.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...year })
}

export interface Day {
  day: string
  builds: BuildSummary[]
}

/** The builds in their order, in runs of one day. */
export function byDay(builds: readonly BuildSummary[], now: number): Day[] {
  const days: Day[] = []
  for (const build of builds) {
    const day = dayWords(build.endedAt, now)
    if (days.at(-1)?.day === day) days.at(-1)!.builds.push(build)
    else days.push({ day, builds: [build] })
  }
  return days
}

/** How many builds the trail shows. */
export const TRAIL_MOST = 20

export interface Bar {
  number: number
  tone: BuildTone | 'running'
  words: string
}

/** A bar for each of the newest builds, oldest first; `builds` is newest first, and `pending` the one that runs. */
export function trailOf(builds: readonly BuildSummary[] | null, pending: number | null): Bar[] {
  const running: Bar[] = pending === null ? [] : [{ number: pending, tone: 'running', words: `#${pending} building` }]
  const made = (builds ?? [])
    .slice(0, TRAIL_MOST - running.length)
    .map((one): Bar => ({ number: one.number, tone: toneOf(one), words: `#${one.number} ${outcomeWords(one)}` }))
  return [...made.reverse(), ...running]
}

/** How many builds the sentence looks back over for failures. */
const LATELY = 5
const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five']

/** `Two of the last five failed.`; empty where none did, or there is only one build to speak of. */
function failedLately(builds: readonly BuildSummary[]): string {
  const lately = builds.slice(0, LATELY)
  const failed = lately.filter((one) => one.status === 'failed').length
  if (failed === 0 || lately.length < 2) return ''
  const some = failed === lately.length ? 'all' : NUMBERS[failed]!
  return `${some[0]!.toUpperCase()}${some.slice(1)} of the last ${NUMBERS[lately.length]} failed.`
}

/** Words that may end in a mark of their own, closed with a period where they don't. */
const closed = (words: string): string => (words === '' || /[.!?…]$/.test(words) ? words : `${words}.`)

export interface Said {
  tone: Bar['tone'] | null
  /** `#4 failed`, set large; empty where there is no build. */
  head: string
  rest: string
}

/** What the strip's line says of the build that runs, else of the newest with a record; null while there is nothing to say yet. */
export function newestSaid(builds: readonly BuildSummary[] | null, state: BuildState, toolkit: string, now: number): Said | null {
  const pending = pendingBuild(builds, state)
  const newest = builds?.[0]
  const lately = failedLately(builds ?? [])
  if (pending !== null) {
    const doing = state.progress ? closed(progressWords(state.progress)) : ''
    const started = builtWhen(state.startedAt, now)
    const ended = builtWhen(newest?.endedAt, now)
    const before = newest ? `after #${newest.number} ${outcomeWords(newest)}${ended ? ` at ${ended}` : ''}` : ''
    const since = closed([started && `since ${started}`, before].filter(Boolean).join(', '))
    const when = since && `${since[0]!.toUpperCase()}${since.slice(1)}`
    return { tone: 'running', head: `#${pending} building`, rest: [doing, when, lately].filter(Boolean).join(' ') }
  }
  if (builds === null) return null
  if (!newest) return { tone: null, head: '', rest: 'No builds yet' }
  const made = [builtWhen(newest.endedAt, now), causeWords(newest, toolkit)].filter(Boolean).join(', ')
  const rest = [newest.verdict, made, changedWords(newest) ?? '', lately].map((one) => closed(one ?? '')).filter(Boolean).join(' ')
  return { tone: toneOf(newest), head: `#${newest.number} ${outcomeWords(newest)}`, rest }
}

/** What a key asks of the table, on the row of build `at`; `numbers` are the rows as they are drawn. */
export function historyKey(e: KeyPress & { repeat?: boolean }, numbers: readonly number[], at: number): { to: number } | 'compare' | 'back' | null {
  const here = numbers.indexOf(at)
  const end = which(e, 'builds.ends')
  const step = pressed(e, 'builds.next') ? 1 : pressed(e, 'builds.previous') ? -1 : 0
  if (end >= 0) return { to: numbers.at(end === 0 ? 0 : -1)! }
  if (step !== 0) return { to: numbers[Math.min(numbers.length - 1, Math.max(0, here + step))]! }
  // A question or another view follows these: a key held down asks once.
  if (e.repeat) return null
  if (pressed(e, 'builds.compare')) return 'compare'
  return pressed(e, 'builds.back') ? 'back' : null
}
