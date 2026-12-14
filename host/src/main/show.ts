// Where a show goes, and why one is refused: the rules of the agent's `show` tool, which the person's own show through a
// toolkit's UI (`UiHost.show`) is held to too. And a build's problems, numbered as `show` takes them.

import type { BuildProblem } from '@molda/sdk'
import { toolName } from '../shared/app'
import type { ItemState } from '../shared/items'
import { readAnchor } from '../shared/marks'
import { placedFor } from '../shared/place'
import type { ProjectInfo } from '../shared/project'
import { notRef, parseRef } from '../shared/ref'
import { parseView, type ShowRequest } from '../shared/views'
import type { Builds } from './builds'
import { MOST_RECORDS } from './builds/records'
import type { Items } from './items'
import type { Jobs } from './jobs'

export interface ShowDeps {
  items: Pick<Items, 'list' | 'knows'>
  builds: Pick<Builds, 'latest'>
  jobs: Pick<Jobs, 'last'>
}

/** What is asked of a show: a view and, to go further, a ref or the number of a problem. */
export interface ShowAsked {
  view: string
  ref?: string
  problem?: number
  /** The problem is one of the item's last ended job, not of its latest build. */
  job?: boolean
  /** The build whose problems `problem` is one of: refused unless it is the latest. Read with a build's problem alone. */
  build?: number
}

type Named = Array<{ id: string; views: string[] }>

/**
 * Why a ref cannot be shown or framed in a view, which is `item`'s alone or, for null, every item's; null when it can.
 */
export async function refProblem(ref: string, viewItem: string | null, named: Named, knows: () => Promise<boolean>): Promise<string | null> {
  const parsed = parseRef(ref)
  if (!parsed) return notRef(ref)
  const item = viewItem ?? parsed.item
  const there = parseView(parsed.item, named)
  if (viewItem === null && 'problem' in there) return there.problem
  return parsed.item === item && (await knows()) ? null : `${ref} is not one of ${item}'s.`
}

/**
 * Why a ref cannot be framed in the Assembly, which draws no item that is not placed, nor one whose kind draws
 * nothing; null when its item is. `done` says what to do in the item's own view instead.
 */
export function unplacedProblem(ref: string, items: ItemState[], done: 'show' | 'look at'): string | null {
  const item = items.find((one) => one.id === parseRef(ref)?.item)
  if (!item || item.frame) return null
  if (item.drawsNothing) return `${item.id} draws nothing, so it is not in the Assembly: ${done} ${item.id} instead.`
  return `${placedFor(items, item).id} is not placed in the Assembly yet: place it with ${toolName('item_place')}, or ${done} ${item.id}/scene.`
}

/**
 * Why a name `parseView` found no view for is refused, where it is of a listed item that is not ready: such an item
 * may list no views, or not all of them. Null for any other name.
 */
export function notReady(asked: string, items: ItemState[], done: 'shown' | 'pictured'): string | null {
  const item = items.find((one) => asked.startsWith(`${one.id}/`))
  return item && item.state !== 'ready' ? `${asked} cannot be ${done}: ${item.problem ?? item.state}` : null
}

/** Where a problem is looked for: those of a build, or of a job that ended. */
interface Problems {
  /** What they are the problems of, as it is said after a problem's number, and with what it is to the item. */
  of: string
  described: string
  list: readonly BuildProblem[]
}

/**
 * The problems of the item's latest build, or with `job` of the job of it that ended last; or why there are none.
 * `build` is the build they are asked of, if one is named: they are refused where another is the latest by now.
 */
function problemsToShow(
  deps: Pick<ShowDeps, 'builds' | 'jobs'>,
  projectId: string,
  item: string,
  { job, build }: Pick<ShowAsked, 'job' | 'build'>
): Problems | { refusal: string } {
  if (job) {
    const last = deps.jobs.last(projectId).find((one) => one.item === item)
    if (!last) return { refusal: `${item} has no ended job.` }
    const of = `${last.label} for ${item}`
    return { of, described: `${of}, its last ended job,`, list: last.problems }
  }
  const [record] = deps.builds.latest(item)
  if (!record) return { refusal: `${item} has no builds yet.` }
  if (build !== undefined && build !== record.number) {
    return { refusal: build < record.number ? `${item} has a newer build, #${record.number}.` : `${item} has no build #${build}.` }
  }
  const of = `${item} #${record.number}`
  return { of, described: `${of}, its latest build,`, list: record.problems }
}

/**
 * Where `show` goes for problem `number` of `problems`, asked of the view `asked`, or of the item alone for null: the
 * view of its place, which is passed its data, or else its ref, shown as any ref is; or why neither. The place is held
 * to a mark's rule for an anchor in a view: the toolkit named it, and a record is read from a file.
 */
function whereProblem(
  problems: Problems,
  items: ItemState[],
  item: ItemState,
  asked: string | null,
  number: number
): { refusal: string } | { ref: string } | { view: string; place: { data: unknown; of: string } } {
  const refusal = (words: string): { refusal: string } => ({ refusal: words })
  const found = problems.list[number - 1]
  if (typeof found?.message !== 'string') {
    const has = problems.list.length ? `no problem ${number}: it has ${problems.list.length}` : 'no problems'
    return refusal(`${problems.described} has ${has}.`)
  }
  const { ref, at } = found
  const of = `problem ${number} of ${problems.of}`
  const its = `Problem ${number} of ${problems.of}`
  if (at && (asked === null || asked === at.view)) {
    const views = item.views.map((one) => one.id).filter((id) => id !== 'scene')
    const read = readAnchor(item.id, { in: 'view', view: at.view, data: at.data }, views)
    if (!read.ok || read.anchor.in !== 'view') {
      const why = notReady(String(at.view), items, 'shown') ?? (read.ok ? '' : read.problem)
      return refusal(`${its} cannot be shown. ${why}`)
    }
    return { view: read.anchor.view, place: { data: read.anchor.data, of } }
  }
  if (typeof ref === 'string') return { ref }
  if (at) return refusal(`${its} is a place in ${at.view}: show ${item.id}, or that view.`)
  return refusal(`${its} says no place: it has no ref and no view.`)
}

/** What a show comes to: what the window is to show, and for a place of a problem's own, what the problem is called. */
export type ShowResolved = { refusal: string } | { request: Omit<ShowRequest, 'projectId'>; of?: string }

/** `given` is the toolkits a session was given (`SessionSwitches.of`); without it, the project file's hold. */
export async function resolveShow(deps: ShowDeps, project: ProjectInfo, asked: ShowAsked, given?: ReadonlySet<string>): Promise<ShowResolved> {
  let { view, ref } = asked
  if (ref !== undefined && asked.problem !== undefined) return { refusal: 'Give a ref or a problem, not both.' }
  if (asked.job && asked.problem === undefined) return { refusal: '`job` goes with `problem`: say which.' }
  const items = await deps.items.list(project, given)
  const named = items.map((item) => ({ id: item.id, views: item.views.map((one) => one.id) }))
  const read = parseView(view, named)
  if ('problem' in read) return { refusal: notReady(view, items, 'shown') ?? read.problem }
  /** For a problem with a place of its own: its data, and what the problem is called. */
  let place: { data: unknown; of: string } | undefined
  if (asked.problem !== undefined) {
    if (read.kind !== 'item') {
      return { refusal: `${asked.job ? 'A job is of an item' : "A problem is one of an item's builds"}: name the item, or a view of it.` }
    }
    const problems = problemsToShow(deps, project.id, read.item, asked)
    if ('refusal' in problems) return problems
    const found = whereProblem(problems, items, items.find((one) => one.id === read.item)!, read.view === null ? null : view, asked.problem)
    if ('refusal' in found) return found
    if ('ref' in found) ref = found.ref
    else ({ view, place } = found)
  }
  if (ref !== undefined) {
    const shown = ref
    // An item's views show that item alone; the Map and the Assembly show every item.
    const wrong = await refProblem(shown, read.kind === 'item' ? read.item : null, named, () => deps.items.knows(project, shown, given))
    if (wrong !== null) return { refusal: wrong }
    const away = view === 'assembly' ? unplacedProblem(shown, items, 'show') : null
    if (away !== null) return { refusal: away }
  }
  // An item's page opens on its first view.
  const opened = read.kind === 'item' ? (read.view ?? items.find((item) => item.id === read.item)?.views[0]?.id) : undefined
  // A place is never in the 3D view.
  const how = !place && (view === 'assembly' || opened === 'scene') ? 'frame' : 'select'
  return { request: { view, ref: ref ?? null, how, ...(place ? { at: { data: place.data } } : {}) }, ...(place ? { of: place.of } : {}) }
}

/**
 * The problems of one recorded build of an item, in the order its record holds them: the number of a problem is its
 * place in them, from 1, which the prompt, the `builds` tool and `show` all go by. A record is read from a file, so an
 * entry that is no problem keeps its place with words that say so. Throws for a build there is no record of.
 */
export function buildProblems(builds: Pick<Builds, 'latest'>, item: string, number: number): BuildProblem[] {
  const record = builds.latest(item, MOST_RECORDS + 1).find((one) => one.number === number)
  if (!record) throw new Error(`${item} has no build #${number}.`)
  return record.problems.map((problem) => (typeof problem?.message === 'string' ? problem : { message: 'This problem cannot be read.' }))
}
