// MOLDA's own tools, which the agent has whatever toolkits are loaded.

import type { BuildRecord, Frame, Mark, Stage } from '@molda/sdk'
import { z, type ZodRawShape } from 'zod'
import { alternateNames, type AlternateName } from '../../shared/alternates'
import { APP_TITLE, toolName } from '../../shared/app'
import { blockedLine, LONGEST_WAIT_S, longRanLine, outcomeWords, problemLines, progressWords, readWords, waitsWords } from '../../shared/builds'
import type { CompareAnswer, CompareAsk } from '../../shared/compare'
import type { ItemState, KindInput } from '../../shared/items'
import { type Camera, DEFAULT_SIZE, leftOut, LOOK_TIMEOUT_MS, type LookRequest, MAX_SIZE, MIN_SIZE, type NotDrawn, notDrawnLine, notPassedOn, pictureProblem, type PictureSize, pictureSize, type StaleDrawn, staleLine, tooSlow, toolsLines } from '../../shared/look'
import { markWhere, MAX_NOTE } from '../../shared/marks'
import type { ProjectInfo } from '../../shared/project'
import { MAX_REF } from '../../shared/ref'
import { stagedScene } from '../../shared/stage'
import { parseView, type ShowAnswer, type ShowRequest } from '../../shared/views'
import { said, within } from '../../shared/within'
import type { Builds, UnderWay } from '../builds'
import { readSource } from '../builds/history'
import { runningLine, waitForBuilds } from '../builds/hold'
import { MOST_RECORDS } from '../builds/records'
import { notKeptWords } from '../goBack'
import type { Items, NewItem } from '../items'
import type { EndedJob, Jobs } from '../jobs'
import type { JobState } from '../../shared/jobs'
import type { MarkStore } from '../marks'
import { pinOnRef } from '../pinRef'
import type { SceneDesk } from '../sceneContent'
import { notReady, refProblem, resolveShow, unplacedProblem } from '../show'
import { awaitsPlace, unplacedLine } from '../../shared/place'
import { MOST_SELECTED, type SelectionBook } from '../selection'
import type { ItemRemoval } from '../itemRemoval'
import { PLAN_CHANGES_NOTHING, PLAN_MAKES_NO_ITEM, PLAN_REMOVES_NO_ITEM } from '../sessions/itemNew'
import { NoAnswer } from '../window'
import { checkLines, type OfferedCheck } from './briefTools'
import { HOST, type ToolRegistry } from './registry'
import { refused, type Reply, text, TOOL_TEXT_LIMIT } from './reply'

type Toolkit = { id: string; name: string; state: string }

export interface HostToolDeps {
  /** The toolkits as they stand now, and each one's state in words. */
  toolkits(): Toolkit[] | Promise<Toolkit[]>
  selection: Pick<SelectionBook, 'set'>
  items: Pick<Items, 'list' | 'switchedOn' | 'create' | 'inputs' | 'place' | 'setReference' | 'describe' | 'knows'>
  itemRemoval: Pick<ItemRemoval, 'remove'>
  /** Asks the window to show a view (`ViewDesk.show`). */
  show(request: ShowRequest): Promise<ShowAnswer>
  /** Asks the window for a picture of a view (`ViewDesk.look`). */
  look(request: LookRequest): Promise<unknown>
  /** The shape of the options a view's capture takes, as its toolkit's main side registered it. */
  captureOptions(toolkit: string, kind: string, viewId: string): ZodRawShape | undefined
  /** The ids switched on for the project's session (`SessionSwitches.of`); without it, or for undefined, the file's hold. */
  sessionToolkits?(projectId: string): ReadonlySet<string> | undefined
  /** The requirement checks of the toolkits switched on: those of `on`, or else the file's. */
  checks(project: ProjectInfo, on?: ReadonlySet<string>): OfferedCheck[]
  /** The permission mode of the project's running session (`Sessions.mode`). */
  sessionMode?(projectId: string): string | undefined
  marks: Pick<MarkStore, 'list' | 'add' | 'resolve'>
  /** The builds of the open project. */
  builds: Pick<Builds, 'latest' | 'output' | 'underWay' | 'blocked' | 'onRecord' | 'asked'>
  /** Two builds of an item and what changed between them (`compareBuilds`). */
  compare(project: ProjectInfo, ask: CompareAsk, on?: ReadonlySet<string>): Promise<CompareAnswer>
  /** A line for each saved export that follows the builds of an item, or of any (`SavedExports.followingLines`). */
  followingExports?(project: ProjectInfo, itemId?: string): string[]
  /** The long jobs of items. */
  jobs: Pick<Jobs, 'running' | 'last'>
  /** What the scene draws of an item: where a pin of the agent's is put. */
  scene: Pick<SceneDesk, 'drawing'>
}

const SELECT_DESCRIPTION = `Selects things of the open project by their refs (\`<item>\` or \`<item>/<rest>\`), so that the person sees in ${APP_TITLE} which you mean. It takes the place of the whole selection; an empty list clears it. One ref that is wrong selects none of them.`

const PROJECT_DESCRIPTION = `The project open in ${APP_TITLE}: its name, its folder, each toolkit with its state, those switched on, and each item with its state, where it is placed (or that it is not, yet) and its views; then the input a new item takes, for each kind that takes some, and the checks an item's requirement may have.`
/** The most refs one `describe` takes. */
const MOST_DESCRIBED = 50
const DESCRIBE_DESCRIPTION = `What a ref is: a label and one line. A ref is the id of an item, or the id, "/" and a part of the item. Give \`ref\` for one, or \`refs\` for up to ${MOST_DESCRIBED} at once, which are answered one line each: ask that way rather than one call for each.`
const ITEM_NEW_DESCRIPTION =
  'Makes a new item: a folder of that id in the project, with the first files of its kind, listed in molda.json. It is not placed in the Assembly until item_place places it. The toolkit has to be loaded and switched on. A kind may take `input`, whose fields `project` lists; give none to a kind it lists none for. `reference` makes it a reference (something that exists and is not made here, such as a rig, a room or a machine that was bought) or not, over where its kind starts; leave it out to take the kind\'s. The person is asked first.'
const ITEM_REMOVE_DESCRIPTION =
  "Removes an item from the project: its line and the links it is in leave molda.json, and the entries on them go too. Its folder and its files are not deleted. The person is asked first. It is refused while one of its links is the person's, while they have an entry on the item or on one of its links, or while the brief cannot be read whole: ask them before it goes."
const ITEM_PLACE_DESCRIPTION =
  "Places an item in the project, which the Assembly draws only then: its position in millimetres, Z up, and its rotation in degrees about the project's fixed axes, X first, then Y, then Z. With no rotation it keeps the one it has."

const ITEM_REFERENCE_DESCRIPTION =
  "Marks an item as a reference, or clears it: something that exists and is not made here, such as a rig, a room or a machine that was bought, kept as an item so that others can be checked against it. A reference builds, is checked and is placed as any item is; the Assembly draws it only while its switch is on, which begins off, and a picture the app takes for itself leaves it out. It changes nothing else of the item."

const SHOW_DESCRIPTION = `Takes the person's view in ${APP_TITLE} to a view of the project: \`map\`, \`assembly\`, an item (\`<item>\`) or a view of one (\`<item>/<view id>\`; the project tool lists each item's views). With a ref, it is framed in a 3D view, or selected in any other. With \`problem\`, it goes to one problem of the item's latest build, by the number the \`builds\` tool and the prompt give it, or with \`job: true\` beside it to one of the item's last ended job, by the number the \`jobs\` tool and the prompt give it: to the view of its place, which is told of it, or else to its ref in \`view\`. While the person is busy in the view, it is offered to them instead. They can always go back.`
const MARKS_DESCRIPTION =
  'The marks of the open project: pins the person or you put on things, each with its number, where it is, who put it, whether it is a draft, sent or resolved, and its note. With no argument, all of them.'
const MARK_ADD_DESCRIPTION = `Puts a pin with a note at the middle of a ref, in ${APP_TITLE}'s 3D views, so that the person sees what you mean. The ref has to be an item, or a part of one that its 3D view draws.`
const MARK_RESOLVE_DESCRIPTION = 'Resolves a mark, by its number, once what it asks for is done. The note says what was done.'

const LOOK_DESCRIPTION = `A picture (PNG, 16:10, ${DEFAULT_SIZE} on the long side unless \`size\` says ${MIN_SIZE} to ${MAX_SIZE}) of a view of the project: \`assembly\`, an item's 3D view (\`<item>/scene\`), another view of an item (\`<item>/<view id>\`), or an item alone for its first view. It is drawn for you: the person's view is not moved. In a 3D view, \`ref\` frames a thing, or \`camera\` says where it is looked at from (millimetres, Z up). A toolkit's view may take \`options\` of its own. A build may have alternates, other contents of the item to look at: for an item's 3D view, \`alternate\` names one to picture instead of the main content, with no \`ref\`. While the person has that item's view on screen with an alternate in it, a picture of its main content says which, with its name.`

const triple = z.array(z.number()).length(3)

/** How many records `builds` gives, unless asked, and at most. */
const DEFAULT_BUILDS = 10
const MOST_BUILDS = 20
/** How long `build_wait` waits, unless asked, and at most. */
const DEFAULT_WAIT_S = 60

/** The room kept, in the text of a tool, for the line that counts the marks left out. */
const LEFT_OUT_ROOM = 100

function markLine(mark: Mark, there: ReadonlySet<string>): string {
  const { id, item, status, by, note, resolution, anchor } = mark
  const where = `${markWhere(mark)}${there.has(item) ? '' : ' (missing item)'}`
  // A view anchor's data is the toolkit's alone.
  const at = anchor.in === 'scene' ? `at [${anchor.point.join(', ')}] mm in the frame of ${item}` : 'in that view'
  const done = resolution === undefined ? '' : ` Resolved: ${JSON.stringify(resolution)}`
  return `#${id} ${status}, by the ${by}, on ${where}, ${at}: ${JSON.stringify(note)}${done}`
}

/** The lines that fit in a tool's text, the newest of them: how many older ones do not is said before them. */
function newestThatFit(lines: string[]): string {
  let from = lines.length - 1
  let length = lines[from].length
  while (from > 0 && length + 1 + lines[from - 1].length <= TOOL_TEXT_LIMIT - LEFT_OUT_ROOM) length += 1 + lines[--from].length
  const kept = lines.slice(from).join('\n')
  return from ? `${from} older ones are left out: ask for one item or one status.\n${kept}` : kept
}

const triples = ({ position, rotation }: Frame): string => `[${position.join(', ')}] mm, turned [${rotation.join(', ')}] degrees`

function itemLine({ id, toolkit, kindName, state, problem, frame, placedWith, reference, drawsNothing, views }: ItemState): string {
  const stands = (problem === undefined ? state : `${state} (${problem})`) + (reference ? '. A reference' : '')
  const on = placedWith ? `Stands on ${placedWith} and moves with it, ` : ''
  const unplaced = on ? 'which is not placed in the Assembly yet' : 'Not placed in the Assembly yet'
  const where = drawsNothing ? 'Draws nothing, so it has no place in the Assembly' : on + (frame ? `${on ? 'at' : 'At'} ${triples(frame)}` : unplaced)
  return `- ${id}: ${kindName} of ${toolkit}, ${stands}. ${where}. Views: ${views.map((view) => view.id).join(', ') || 'none'}.`
}

/** What `project` says of the input each kind takes; nothing when none takes any. */
function inputLines(inputs: KindInput[]): string[] {
  if (inputs.length === 0) return []
  const field = ({ name, description }: KindInput['fields'][number]): string =>
    description === undefined ? name : `${name} (${description.replace(/\s+/g, ' ').trim()})`
  return [
    `Input a new item takes (the \`input\` of ${toolName('item_new')}):`,
    ...inputs.map(({ toolkit, kind, fields }) => `- ${toolkit}, kind ${kind}: ${fields.map(field).join('; ')}.`)
  ]
}

interface LookInput {
  view: string
  ref?: string
  camera?: Camera
  size?: number
  options?: Record<string, unknown>
  /** The tool's alone: a toolkit's `host.scene.look` pictures the main content. */
  alternate?: string
  /** A toolkit's (`host.scene.look`): the picture's size, in place of `pictureSize(size)`. The tool gives `size` alone. */
  box?: PictureSize
  /** A toolkit's: the Assembly as it stages it, checked by whoever hands it. The tool has none. */
  stage?: Stage
}

/** The alternates of the build of an item that is drawn: its newest good one, while that one's folder is there. */
function drawnAlternates(builds: Pick<HostToolDeps['builds'], 'latest'>, id: string): AlternateName[] {
  const good = builds.latest(id, MOST_RECORDS + 1).find((one) => one.status === 'ok')
  return good?.kept ? alternateNames(good) : []
}

/**
 * The item, if what is drawn of it is stale by its records: its last build failed, and the last good one left a scene,
 * which stays drawn while that build's folder is there.
 */
function staleOf(builds: Pick<HostToolDeps['builds'], 'latest'>, id: string): StaleDrawn[] {
  const [last] = builds.latest(id)
  if (last?.status !== 'failed') return []
  // The records kept: the newest few hundred, and the newest ok one beside them.
  const good = builds.latest(id, MOST_RECORDS + 1).find((one) => one.status === 'ok')
  return good?.kept && good.scene ? [{ id, failed: last.number, drawn: good.number }] : []
}

export type LookDeps = Pick<HostToolDeps, 'look' | 'captureOptions' | 'sessionToolkits'> & {
  items: Pick<HostToolDeps['items'], 'list' | 'knows'>
  builds: Pick<HostToolDeps['builds'], 'latest'>
}

/**
 * What `look` answers. All that is wrong with what was asked is refused before the window is asked. `controls` are a
 * toolkit's (`host.scene.look`), checked by whoever hands them: the tool takes none. `own` is the agent's own `look`, the
 * one picture that has the person's Section, Explode and sizes of the view.
 */
export async function picture(
  deps: LookDeps,
  project: ProjectInfo,
  { view: asked, ref, camera, size: long, options = {}, alternate, box, stage }: LookInput,
  deadline: number,
  resolved: (view: string) => void,
  controls?: LookRequest['controls'],
  own = false
): Promise<Reply> {
  // A staged look is of the items as the window draws them, by `molda.json`'s switches: the chat's start does not limit it.
  const given = stage ? undefined : deps.sessionToolkits?.(project.id)
  const items = await deps.items.list(project, given)
  const named = items.map((item) => ({ id: item.id, views: item.views.map((one) => one.id) }))
  // An item that is not ready may have no views to name: why it is not ready is what there is to say.
  const alone = items.find((item) => item.id === asked)
  if (alone && alone.views.length === 0) return refused(`${asked} cannot be pictured${alone.problem === undefined ? '.' : `: ${alone.problem}`}`)
  const read = parseView(asked, named)
  if ('problem' in read) return refused(notReady(asked, items, 'pictured') ?? read.problem)
  if (read.kind === 'map') return refused('map cannot be pictured yet.')

  const item = read.kind === 'item' ? items.find((one) => one.id === read.item)! : null
  // An item alone is its first view, as `show` opens it.
  const viewId = read.kind === 'item' ? (read.view ?? item!.views[0].id) : null
  const view = item ? `${item.id}/${viewId}` : 'assembly'
  resolved(view)
  const is3d = !item || viewId === 'scene'
  const ofItem = item && viewId === 'scene' ? item.id : null
  if (alternate !== undefined && ofItem === null) return refused(`${view} is not an item's 3D view: only that draws an alternate.`)
  if (alternate !== undefined && ref !== undefined) return refused('An alternate has no refs: give no ref.')
  if (!is3d && (ref !== undefined || camera !== undefined)) return refused(`${view} is not a 3D view: it takes no ref and no camera.`)
  if (!is3d && box !== undefined) return refused(`${view} is not a 3D view: it takes no size.`)
  if (!is3d && controls) return refused(`${view} is not a 3D view: it takes no controls.`)
  if (ref !== undefined && camera !== undefined) return refused('Give a ref to frame or a camera, not both.')
  if (camera && camera.position.every((at, i) => at === camera.target[i])) return refused("The camera's position and its target are the same point.")
  if (ref !== undefined) {
    const wrong = await refProblem(ref, item?.id ?? null, named, () => deps.items.knows(project, ref, given))
    if (wrong !== null) return refused(wrong)
    const away = item ? null : unplacedProblem(ref, items, 'look at')
    if (away !== null) return refused(away)
  }
  if (item && item.state !== 'ready') return refused(`${view} cannot be pictured: ${item.problem ?? item.state}`)
  const others = ofItem === null ? [] : drawnAlternates(deps.builds, ofItem)
  const pictured = others.find((one) => one.name === alternate)
  if (alternate !== undefined && !pictured) {
    return refused(`${ofItem} has no alternate ${JSON.stringify(alternate)}: its newest good build has ${others.map((one) => one.name).join(', ') || 'none'}.`)
  }

  const shape = (!is3d && deps.captureOptions(item.toolkit, item.kind, viewId!)) || {}
  const checked = await z.strictObject(shape).safeParseAsync(options)
  if (!checked.success) return refused(`The options of ${view} are wrong:\n${z.prettifyError(checked.error)}`)

  // Of what the stage can draw, as the items stand: nothing drawn is a refusal, some left out is said.
  const staged = stage ? stagedScene(items, stage) : null
  if (stage && staged!.drawn.length === 0) return refused(nothingStaged(staged!.notDrawn))
  const size = box ?? pictureSize(long)
  let answer: unknown
  try {
    answer = await deps.look({
      projectId: project.id,
      view,
      ref: ref ?? null,
      camera: camera ?? null,
      size,
      options: checked.data,
      ...(controls ? { controls } : {}),
      ...(stage ? { stage } : {}),
      ...(alternate === undefined ? {} : { alternate }),
      ...(own && !stage ? { own: true as const } : {}),
      timeoutMs: Math.max(deadline - Date.now(), 0)
    })
  } catch (e) {
    // What the window itself says of the view is a sentence of its own.
    return refused(e instanceof NoAnswer ? `${view} was not pictured: ${said(e)}.` : said(e))
  }
  const { picture: taken, notDrawn, followers, hidden, references, looking, tools } = (answer ?? {}) as { picture?: unknown; notDrawn?: unknown; followers?: unknown; hidden?: unknown; references?: unknown; looking?: unknown; tools?: unknown }
  const problem = pictureProblem(taken, size)
  if (problem !== null) return refused(notPassedOn(view, problem))
  if (staged) {
    // What the window could not draw, with what the host left out first.
    const all = [...staged.notDrawn, ...(Array.isArray(notDrawn) ? (notDrawn as NotDrawn[]).filter((one) => !staged.notDrawn.some((own) => own.id === one?.id)) : [])]
    if (staged.drawn.every((one) => leftOut(all).has(one.id))) return refused(nothingStaged(all))
    const reply = text([`assembly, staged, ${size.width}x${size.height}.`, notDrawnLine(all)].filter(Boolean).join('\n'))
    reply.content.push({ type: 'image', data: Buffer.from((taken as { data: Uint8Array }).data).toString('base64'), mimeType: 'image/png' })
    return reply
  }
  const left = view === 'assembly' ? notDrawnLine(notDrawn) : ''
  const out = leftOut(view === 'assembly' ? notDrawn : [])
  // Of those that stand on another, the Assembly draws what the person has switched on there, which only the window knows.
  const switched = new Set<unknown>(Array.isArray(followers) ? followers : [])
  // And which of the others the person has switched off: only ids of items that are placed are taken from it.
  const off = new Set<unknown>(Array.isArray(hidden) ? hidden : [])
  const offThere = item ? [] : items.filter((one) => one.frame && !one.placedWith && off.has(one.id)).map((one) => one.id)
  const switchedOff = offThere.length ? `Switched off in the Assembly by the person, so not in the picture: ${offThere.join(', ')}.` : ''
  // Of the agent's own look alone, what the person has of the view's tools there: where the items and parts stand in the
  // picture may not be where they are placed, a cut takes some away, and the sizes are said, not drawn.
  const toolLines = own && is3d ? toolsLines(tools, !item, new Set(items.map((one) => one.id))) : []
  // A reference begins off, so only the window can say which of them the Assembly drew.
  const drawnRefs = new Set<unknown>(Array.isArray(references) ? references : [])
  const refsThere = item ? [] : items.filter((one) => one.frame && one.reference && !one.placedWith && drawnRefs.has(one.id)).map((one) => one.id)
  const referenced = refsThere.length ? `References in the picture: ${refsThere.join(', ')}. Those that exist and are not made here are drawn only while their switch is on.` : ''
  const assembled = items.filter((one) => one.frame && (one.placedWith ? switched.has(one.id) : one.reference ? drawnRefs.has(one.id) : !off.has(one.id)))
  const inPicture = !is3d ? [] : (item ? [item] : assembled).filter((one) => one.state === 'ready' && !out.has(one.id))
  const stale = staleLine(inPicture.flatMap((one) => staleOf(deps.builds, one.id)))
  const of = pictured ? `, the alternate "${pictured.label}"` : ref === undefined ? '' : `, ${ref} framed`
  const first = `${view}${of}, ${size.width}x${size.height}.`
  // Only the name is taken from the window: the label is the record's.
  const theirs = pictured ? undefined : others.find((one) => one.name === looking)
  const seen = theirs ? `The person is looking at ${theirs.label} (alternate "${theirs.name}").` : ''
  const unplaced = item ? [] : items.filter(awaitsPlace).map((one) => one.id)
  const away = unplaced.length ? `Not placed, so not in the Assembly: ${unplaced.join(', ')}.` : ''
  const reply = text([first, seen, away, switchedOff, referenced, ...toolLines, left, stale].filter(Boolean).join('\n'))
  const { data } = taken as { data: Uint8Array }
  reply.content.push({ type: 'image', data: Buffer.from(data).toString('base64'), mimeType: 'image/png' })
  return reply
}

/** Why a stage draws nothing, in a sentence, with the items it named that were left out. */
const nothingStaged = (notDrawn: NotDrawn[]): string =>
  notDrawn.length === 0 ? 'The stage names no item.' : `Nothing in the stage can be drawn. ${notDrawnLine(notDrawn)}`

const BUILDS_DESCRIPTION = `The builds of the open project, or of one item, newest first: each with its verdict and its problems, what is being built now, and any long job that runs on an item. For one item, also what its latest build printed. It gives ${DEFAULT_BUILDS} unless \`most\` says up to ${MOST_BUILDS}.`
const BUILD_WAIT_DESCRIPTION = `Waits for the builds that are running or about to start, of one item or of all, for 1 to ${LONGEST_WAIT_S} seconds (${DEFAULT_WAIT_S} unless \`seconds\` says), and answers how those that ended did. It answers at once when nothing runs.`

/** The most characters of one problem's line. */
const PROBLEM_LIMIT = 300
/** The room kept for what the latest build printed, when there is some to say: the records leave it that. */
const OUTPUT_ROOM = 4500

function recordText(record: BuildRecord): string {
  const { item, number, startedAt, endedAt, verdict, problems } = record
  const took = Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 100) / 10
  const read = readWords(record.reads)
  const head = `${item} #${number} ${outcomeWords(record)}, ${read === null ? '' : `${read}, `}ended ${endedAt} after ${took} s: ${verdict}`
  return [head, ...problemLines(problems, PROBLEM_LIMIT)].join('\n')
}

/** Those of these texts, newest first, that fit in `room`, and how many older ones do not; the newest always does. */
function thoseThatFit(texts: string[], room: number): string[] {
  const fit: string[] = []
  let length = 0
  for (const said of texts) {
    if (fit.length > 0 && length + said.length + LEFT_OUT_ROOM > room) break
    fit.push(said)
    length += said.length + 1
  }
  const left = texts.length - fit.length
  return left > 0 ? [...fit, `${left} older ones are left out.`] : fit
}

/** What a build printed, in the room there is: its end, which is what says how it went. */
function endOf(printed: string, room: number): string {
  if (printed.length <= room) return printed
  const from = printed.length - room + LEFT_OUT_ROOM
  return `(its first ${from} characters are left out)\n${printed.slice(from)}`
}

/** `box #2, lid #3`, each with what it said it is doing; with any of that, semicolons part them. */
const runningNames = (running: UnderWay[]): string =>
  running
    .map(({ item, number, progress }) => `${item} #${number}${progress ? `: ${progressWords(progress)}` : ''}`)
    .join(running.some((one) => one.progress) ? '; ' : ', ')

/** What `build_wait` says of the long builds that run or are on their way still; nothing for none. */
function stillLong(long: UnderWay[]): string[] {
  if (long.length === 0) return []
  const now = Date.now()
  const lines = long.map(({ item, number, startedAt, progress }) => {
    return startedAt === null ? `Building: ${item} #${number}, waiting to start.` : longRanLine({ item, number, startedAt, progress }, now)
  })
  return [...lines, `Still building: call ${toolName('build_wait')} again to keep waiting.`]
}

/** The most running jobs `builds` names, and the most characters it says of a job's last line. */
const MOST_BUILDS_JOBS = 5
const JOB_LINE_LIMIT = 300

const jobLastLine = ({ line }: JobState): string => (line === null ? 'It has said nothing.' : `Last line: ${line.slice(0, JOB_LINE_LIMIT)}`)
const jobSince = ({ startedAt, cancelling }: JobState): string => `since ${startedAt}${cancelling ? ', being cancelled' : ''}.`

/** What `builds` says of the jobs that run on the items it was asked about. */
function jobHead(running: JobState[]): string[] {
  const lines = running.slice(0, MOST_BUILDS_JOBS).map((job) => `Job running on ${job.item}: ${job.label}, ${jobSince(job)} ${jobLastLine(job)}`)
  const left = running.length - lines.length
  return left > 0 ? [...lines, `And ${left} more running: call ${toolName('jobs')}.`] : lines
}

const endedText = ({ item, label, endedAt, verdict, problems }: EndedJob): string =>
  [`${label} for ${item} ended ${endedAt}: ${verdict}`, ...problemLines(problems, PROBLEM_LIMIT)].join('\n')

const JOBS_DESCRIPTION =
  'The long jobs of the open project, or of one item: those that run, each with its last line, and the last one that ended for each item, with its verdict and its problems, which `show` takes by their numbers with `job: true`. A job is long work a toolkit runs apart from builds; the next prompt says how it ended.'

function registerJobTools(registry: ToolRegistry, deps: HostToolDeps): void {
  registry.add({
    owner: HOST,
    name: 'jobs',
    description: JOBS_DESCRIPTION,
    input: { item: z.string().max(40).optional() },
    run: async (input, project) => {
      const { item } = input as { item?: string }
      if (item !== undefined && !(await deps.items.list(project)).some((one) => one.id === item)) return refused(`There is no item ${JSON.stringify(item)}.`)
      const asked = (one: { item: string }): boolean => item === undefined || one.item === item
      const running = deps.jobs.running(project.id).filter(asked)
      const ended = deps.jobs.last(project.id).filter(asked)
      if (running.length === 0 && ended.length === 0) return text(item === undefined ? 'No jobs.' : `${item} has no jobs.`)
      const head = running.map((job) => `Running: ${job.label} for ${job.item}, ${jobSince(job)} ${jobLastLine(job)}`)
      const room = TOOL_TEXT_LIMIT - head.join('\n').length
      return text([...head, ...thoseThatFit(ended.map(endedText), room)].join('\n'))
    }
  })
}

function registerBuildTools(registry: ToolRegistry, deps: HostToolDeps): void {
  /** The ids of the project's items, and why `asked` is none of them. */
  const itemIds = async (project: ProjectInfo, asked: string | undefined): Promise<{ ids: string[]; problem?: string }> => {
    const ids = (await deps.items.list(project)).map((one) => one.id)
    return asked === undefined || ids.includes(asked) ? { ids } : { ids, problem: `There is no item ${JSON.stringify(asked)}.` }
  }

  /** A line for each item asked about that is blocked. */
  const blockedOf = (project: ProjectInfo, item: string | undefined): string[] =>
    deps.builds.blocked(project.id).filter((one) => item === undefined || one.item === item).map(blockedLine)

  registry.add({
    owner: HOST,
    name: 'builds',
    alwaysLoad: true,
    description: BUILDS_DESCRIPTION,
    input: { item: z.string().max(40).optional(), most: z.number().int().min(1).max(MOST_BUILDS).optional() },
    run: async (input, project) => {
      const { item, most = DEFAULT_BUILDS } = input as { item?: string; most?: number }
      const { ids, problem } = await itemIds(project, item)
      if (problem !== undefined) return refused(problem)
      const records = (item === undefined ? ids : [item])
        .flatMap((id) => deps.builds.latest(id, most))
        // Of one item they are in order already; two that ended together keep it.
        .sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt))
        .slice(0, most)
      const underWay = deps.builds.underWay(project.id).filter((one) => item === undefined || one.item === item)
      const running = underWay.filter((one) => !one.waitsFor)
      // A long one that runs has a line of its own, which says how to wait for it.
      const long = running.filter((one) => one.long && one.startedAt !== null)
      const others = running.filter((one) => !long.includes(one))
      const head = [
        ...(others.length > 0 ? [`Building: ${runningNames(others)}`] : []),
        ...long.map((one) => runningLine(one)),
        ...underWay.flatMap((one) => (one.waitsFor ? [`${one.item} #${one.number} ${waitsWords(one.waitsFor)}`] : [])),
        ...blockedOf(project, item),
        ...jobHead(deps.jobs.running(project.id).filter((one) => item === undefined || one.item === item)),
        ...(deps.followingExports?.(project, item) ?? [])
      ]
      if (records.length === 0) return text([...head, item === undefined ? 'No builds yet.' : `${item} has no builds yet.`].join('\n'))
      const printed = item === undefined ? '' : (deps.builds.output(item)?.trimEnd() ?? '')
      const room = TOOL_TEXT_LIMIT - head.join('\n').length - (printed ? OUTPUT_ROOM : 0)
      const above = [...head, ...thoseThatFit(records.map(recordText), room)].join('\n')
      if (!printed) return text(above)
      const title = `What ${item} #${records[0].number}, its latest build, printed:`
      return text(`${above}\n${title}\n${endOf(printed, TOOL_TEXT_LIMIT - above.length - title.length - 2)}`)
    }
  })

  registry.add({
    owner: HOST,
    name: 'build_wait',
    alwaysLoad: true,
    description: BUILD_WAIT_DESCRIPTION,
    input: { item: z.string().max(40).optional(), seconds: z.number().int().min(1).max(LONGEST_WAIT_S).optional() },
    run: async (input, project) => {
      const { item, seconds = DEFAULT_WAIT_S } = input as { item?: string; seconds?: number }
      const { problem } = await itemIds(project, item)
      if (problem !== undefined) return refused(problem)
      const { ended, running } = await waitForBuilds(deps.builds, project.id, { item, ms: seconds * 1000 })
      const said = (record: BuildRecord): string[] => [
        `Build ${record.item} #${record.number} ${outcomeWords(record)}: ${record.verdict}`,
        ...problemLines(record.problems, PROBLEM_LIMIT)
      ]
      const lines = ended.flatMap(said)
      const short = running.filter((one) => !one.long)
      if (short.length > 0) lines.push(`Still running: ${runningNames(short)}. Call ${toolName('build_wait')} again.`)
      lines.push(...stillLong(running.filter((one) => one.long)))
      if (lines.length > 0) return text(lines.join('\n'))
      const blocked = blockedOf(project, item)
      if (item === undefined) return text(['No build is running.', ...blocked].join('\n'))
      const [last] = deps.builds.latest(item)
      return text([`No build of ${item} is running.${last ? ' The last one:' : ''}`, ...(last ? said(last) : []), ...blocked].join('\n'))
    }
  })
}

/** The largest source `build_sources` gives as text. */
const MOST_SOURCE_TEXT = 256 * 1024
const SOURCES_DESCRIPTION = `What a build of an item was made of: the paths of its sources, or with \`path\`, the whole text of one of them as it was in that build (UTF-8, at most ${MOST_SOURCE_TEXT / 1024} KiB). The files the item's kind shares with the project's other items are listed apart, by their paths from the project's folder; give \`shared: true\` with such a path to read one. It only reads. Only the person goes back to a build, and Go back never destroys bytes ${APP_TITLE} cannot give back: it is refused for a file it would write over or remove whose bytes, as they are now, the history does not have.`

/** The bytes as text, or null for what is no UTF-8 text. */
function utf8Text(bytes: Uint8Array): string | null {
  try {
    const read = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return read.includes('\0') ? null : read
  } catch {
    return null
  }
}

function registerSources(registry: ToolRegistry, deps: HostToolDeps): void {
  registry.add({
    owner: HOST,
    name: 'build_sources',
    description: SOURCES_DESCRIPTION,
    input: { item: z.string().max(40), build: z.number().int().min(1), path: z.string().max(1000).optional(), shared: z.boolean().optional() },
    run: async (input, project) => {
      const { item, build, path, shared } = input as { item: string; build: number; path?: string; shared?: boolean }
      if (!(await deps.items.list(project)).some((one) => one.id === item)) return refused(`There is no item ${JSON.stringify(item)}.`)
      const record = deps.builds.latest(item, MOST_RECORDS + 1).find((one) => one.number === build)
      if (!record) return refused(`#${build} is not in ${item}'s records.`)
      const of = shared ? record.shared ?? {} : record.sources
      if (path === undefined) {
        const paths = Object.keys(record.sources).sort()
        const common = Object.keys(record.shared ?? {}).sort()
        const own = paths.length ? [`The sources of ${item} #${build}:`, ...paths.map((one) => `- ${one}`)].join('\n') : `${item} #${build} has no sources.`
        return text(common.length ? [own, '', 'Shared files, by their paths from the project folder:', ...common.map((one) => `- ${one}`)].join('\n') : own)
      }
      if (!Object.hasOwn(of, path)) return refused(`${item} #${build} has no ${shared ? 'shared file' : 'source'} ${JSON.stringify(path)}.`)
      const bytes = await readSource(project, of[path])
      if (!bytes) return refused(notKeptWords(record, path, shared))
      const read = bytes.length <= MOST_SOURCE_TEXT ? utf8Text(bytes) : null
      // The file whole: it is not cut to what a tool's own words may be.
      return read === null ? refused(`${path} is not text, or is over ${MOST_SOURCE_TEXT / 1024} KiB`) : { content: [{ type: 'text', text: read }] }
    }
  })
}

const COMPARE_DESCRIPTION =
  'What changed between two builds of an item, in the words of its toolkit. Without `from` and `to` they are the newest good build and the good one before it. A build can be compared while its folder is kept.'

function registerCompare(registry: ToolRegistry, deps: HostToolDeps): void {
  const number = z.number().int().min(1).optional()
  registry.add({
    owner: HOST,
    name: 'compare',
    description: COMPARE_DESCRIPTION,
    input: { item: z.string().max(40), from: number, to: number },
    run: async (input, project) => {
      const ask = input as CompareAsk
      const answer = await deps.compare(project, ask, deps.sessionToolkits?.(project.id))
      if (!answer.ok) return refused(answer.problem)
      const lines = answer.lines.length ? answer.lines : ['It has nothing to say of what changed.']
      return text([`${ask.item}, from #${answer.from} to #${answer.to}:`, ...lines].join('\n'))
    }
  })
}

/** The lines cut so that all of them fit in `limit` characters with their line breaks: the long ones to one length. */
function shared(lines: string[], limit: number): string[] {
  let room = limit - (lines.length - 1)
  // The shortest first: what one leaves of its share is the longer ones'.
  const lengths = lines.map((one) => one.length).sort((a, b) => a - b)
  let share = Infinity
  for (let i = 0; i < lengths.length; i++) {
    const each = Math.floor(room / (lengths.length - i))
    if (lengths[i]! > each) {
      share = each
      break
    }
    room -= lengths[i]!
  }
  return lines.map((one) => (one.length > share ? `${one.slice(0, share - 1)}…` : one))
}

export function registerHostTools(registry: ToolRegistry, deps: HostToolDeps): void {
  registerBuildTools(registry, deps)
  registerSources(registry, deps)
  registerCompare(registry, deps)
  registerJobTools(registry, deps)
  registry.add({
    owner: HOST,
    name: 'project',
    description: PROJECT_DESCRIPTION,
    input: {},
    alwaysLoad: true,
    run: async (_input, project) => {
      const toolkits = (await deps.toolkits()).map((t) => `${t.id} (${t.state})`)
      const given = deps.sessionToolkits?.(project.id)
      const on = deps.items.switchedOn(project, given)
      const items = await deps.items.list(project, given)
      return text(
        [
          `Project ${project.name} in ${project.dir}. Toolkits: ${toolkits.join(', ') || 'none'}.`,
          `Switched on: ${on.join(', ') || 'none'}.`,
          ...(items.length === 0 ? ['Items: none.'] : ['Items:', ...items.map(itemLine)]),
          unplacedLine(items.filter(awaitsPlace).map((one) => one.id)),
          ...inputLines(deps.items.inputs(project, given)),
          ...checkLines(deps.checks(project, given))
        ].filter(Boolean).join('\n')
      )
    }
  })

  registry.add({
    owner: HOST,
    name: 'describe',
    alwaysLoad: true,
    description: DESCRIBE_DESCRIPTION,
    input: { ref: z.string().max(MAX_REF).optional(), refs: z.array(z.string().max(MAX_REF)).min(1).max(MOST_DESCRIBED).optional() },
    run: async (input, project, signal) => {
      const { ref, refs } = input as { ref?: string; refs?: string[] }
      if ((ref === undefined) === (refs === undefined)) return refused(`Give \`ref\`, or \`refs\` with up to ${MOST_DESCRIBED} of them, not both.`)
      const on = deps.sessionToolkits?.(project.id)
      if (ref !== undefined) {
        const { label, line } = await deps.items.describe(project, ref, on)
        return text(`${ref}: ${label}\n${line}`)
      }
      // One after another, so that a kind is asked as for one ref, and never many at once.
      const lines: string[] = []
      let answered = 0
      for (const one of refs!) {
        if (signal?.aborted) break
        try {
          const { label, line } = await deps.items.describe(project, one, on)
          lines.push(`${one}: ${label} · ${line}`)
          answered += 1
        } catch (e) {
          lines.push(`${one}: ${said(e).replace(/\s+/g, ' ')}`)
        }
      }
      const reply = lines.length > 0 ? shared(lines, TOOL_TEXT_LIMIT).join('\n') : 'Nothing was described.'
      return answered > 0 ? text(reply) : refused(reply)
    }
  })

  // The session's settings have the CLI ask before this one runs (`sessions/claude.ts`), and MOLDA answers by the
  // session's mode (`sessions/itemNew.ts`). Plan mode is refused here too, for a call that was let through without that.
  registry.add({
    owner: HOST,
    name: 'item_new',
    description: ITEM_NEW_DESCRIPTION,
    input: {
      toolkit: z.string().max(31),
      kind: z.string().max(64),
      id: z.string().max(40),
      input: z.record(z.string(), z.unknown()).optional(),
      reference: z.boolean().optional()
    },
    run: async (input, project) => {
      if (deps.sessionMode?.(project.id) === 'plan') return refused(PLAN_MAKES_NO_ITEM)
      const spec = input as NewItem
      const given = deps.sessionToolkits?.(project.id)
      const created = await deps.items.create(project, spec, given)
      // Only the kind's answer says whether the new item is placed with another, which has no place of its own.
      await deps.builds.asked(project.id, created.id)
      const made = (await deps.items.list(project, given)).find((one) => one.id === created.id) ?? created
      const unplaced = made.frame ? '' : ', which is not placed in the Assembly yet'
      const place = made.placedWith
        ? ` It stands on ${made.placedWith} and moves with it${unplaced}.`
        : made.frame ? '' : ` It is not placed in the Assembly yet: ${toolName('item_place')} places it.`
      const reference = made.reference ? ' It is a reference: it exists and is not made here.' : ''
      return text(`Made ${made.id}, a ${made.kindName} of ${made.toolkit}, in the folder ${made.id}. molda.json lists it.${reference}${place}`)
    }
  })

  // Gated as item_place is, and refused in Plan first here too, as item_new is, for a call that got through.
  registry.add({
    owner: HOST,
    name: 'item_reference',
    description: ITEM_REFERENCE_DESCRIPTION,
    input: { item: z.string().max(40), reference: z.boolean() },
    run: async (input, project) => {
      if (deps.sessionMode?.(project.id) === 'plan') return refused(PLAN_CHANGES_NOTHING)
      const { item, reference } = input as { item: string; reference: boolean }
      await deps.items.setReference(project, item, reference)
      return text(reference ? `${item} is a reference now: the Assembly draws it only when its switch is on.` : `${item} is not a reference now.`)
    }
  })

  // Asked and answered as `item_new` is. Only molda.json and the brief change: nothing on disk is deleted.
  registry.add({
    owner: HOST,
    name: 'item_remove',
    description: ITEM_REMOVE_DESCRIPTION,
    input: { item: z.string().max(40) },
    run: async (input, project) => {
      if (deps.sessionMode?.(project.id) === 'plan') return refused(PLAN_REMOVES_NO_ITEM)
      const { item } = input as { item: string }
      await deps.itemRemoval.remove(project, item, { by: 'agent' })
      return text(`Removed ${item} from molda.json, with its links and the entries that went with them. Its folder ${item} and the files in it are untouched.`)
    }
  })

  registry.add({
    owner: HOST,
    name: 'item_place',
    description: ITEM_PLACE_DESCRIPTION,
    input: { item: z.string().max(40), position: triple, rotation: triple.optional() },
    run: async (input, project) => {
      const { item, position, rotation } = input as { item: string; position: Frame['position']; rotation?: Frame['rotation'] }
      // One that is not there keeps no rotation: `place` then says what is there.
      const kept = (await deps.items.list(project)).find((one) => one.id === item)?.frame?.rotation
      const frame: Frame = { position, rotation: rotation ?? kept ?? [0, 0, 0] }
      await deps.items.place(project, item, frame)
      return text(`Placed ${item} at ${triples(frame)}.`)
    }
  })
  registry.add({
    owner: HOST,
    name: 'show',
    description: SHOW_DESCRIPTION,
    input: {
      view: z.string().max(MAX_REF),
      ref: z.string().max(MAX_REF).optional(),
      problem: z.number().int().min(1).optional(),
      job: z.boolean().optional()
    },
    run: async (input, project) => {
      const asked = input as { view: string; ref?: string; problem?: number; job?: boolean }
      const given = deps.sessionToolkits?.(project.id)
      const resolved = await resolveShow(deps, project, asked, given)
      if ('refusal' in resolved) return refused(resolved.refusal)
      const { request, of } = resolved
      const { view, at } = request
      const ref = request.ref ?? undefined
      let outcome: unknown
      let nothingDrawn = false
      try {
        const answer = await deps.show({ projectId: project.id, ...request })
        outcome = answer?.outcome
        nothingDrawn = answer?.nothingDrawn === true
        if (outcome !== 'shown' && outcome !== 'offered') throw new Error('it answered nothing that can be read')
      } catch (e) {
        return refused(`The window did not show ${view}: ${said(e)}.`)
      }
      if (outcome === 'offered') return text(`The person is busy in the view; it is offered to them: "Claude wants to show ${view}".`)
      if (at) return text(`Showing ${view} at ${of}.`)
      if (ref !== undefined && nothingDrawn) return text(`Showing ${view}. ${ref} has nothing the 3D view can draw, so nothing is framed.`)
      return text(ref === undefined ? `Showing ${view}.` : `Showing ${view} with ${ref} framed.`)
    }
  })

  registry.add({
    owner: HOST,
    name: 'marks',
    description: MARKS_DESCRIPTION,
    input: { status: z.enum(['draft', 'sent', 'resolved']).optional(), item: z.string().max(40).optional() },
    run: async (input, project) => {
      const filter = input as { status?: Mark['status']; item?: string }
      const found = deps.marks.list(project.id, filter)
      if (!found.length) return text(filter.status || filter.item ? 'No marks match.' : 'No marks.')
      const there = new Set((await deps.items.list(project)).map((one) => one.id))
      return text(newestThatFit(found.map((mark) => markLine(mark, there))))
    }
  })

  registry.add({
    owner: HOST,
    name: 'mark_add',
    description: MARK_ADD_DESCRIPTION,
    input: { ref: z.string().max(MAX_REF), note: z.string().max(MAX_NOTE) },
    run: async (input, project) => {
      const { ref, note } = input as { ref: string; note: string }
      const pinned = await pinOnRef(deps, project, ref, note, 'agent')
      if (!pinned.ok) return refused(pinned.problem)
      return text(`Put mark #${pinned.mark.id} on ${ref}: a pin at [${pinned.point.join(', ')}] mm in the frame of ${ref.split('/')[0]}.`)
    }
  })

  registry.add({
    owner: HOST,
    name: 'mark_resolve',
    description: MARK_RESOLVE_DESCRIPTION,
    input: { id: z.string().max(12), note: z.string().max(MAX_NOTE).optional() },
    run: async (input, project) => {
      const { id, note } = input as { id: string; note?: string }
      const mark = await deps.marks.resolve(project.id, id, note)
      return text(`Resolved mark #${mark.id}.`)
    }
  })
  registry.add({
    owner: HOST,
    name: 'look',
    alwaysLoad: true,
    description: LOOK_DESCRIPTION,
    input: {
      view: z.string().max(MAX_REF),
      ref: z.string().max(MAX_REF).optional(),
      camera: z.strictObject({ position: triple, target: triple }).optional(),
      size: z.number().int().min(MIN_SIZE).max(MAX_SIZE).optional(),
      options: z.record(z.string(), z.unknown()).optional(),
      alternate: z.string().max(MAX_REF).optional()
    },
    run: async (input, project) => {
      const asked = input as LookInput
      // The whole of it is timed: the toolkits are asked of the ref and the options before the window is.
      const deadline = Date.now() + LOOK_TIMEOUT_MS
      let name = asked.view
      const done = await within(
        picture(deps, project, asked, deadline, (resolved) => (name = resolved), undefined, true),
        LOOK_TIMEOUT_MS
      )
      return done ? done.value : refused(tooSlow(name))
    }
  })
  registry.add({
    owner: HOST,
    name: 'select',
    description: SELECT_DESCRIPTION,
    input: { refs: z.array(z.string()).max(MOST_SELECTED) },
    run: (input, project) => {
      const { refs } = input as { refs: string[] }
      const done = deps.selection.set(project.id, refs, 'agent')
      if (!done.ok) return refused(done.problem)
      return text(refs.length ? `Selected ${[...new Set(refs)].join(', ')}.` : 'Nothing is selected now.')
    }
  })
}
