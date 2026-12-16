// The MainHost a toolkit's `activate` is handed: all it reaches the app through. What it registers is its own, held
// by its id, and taken away together when it is released. A host that has been released takes no more calls: a
// toolkit that was too slow still holds one, and could register late.

import { lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { type Frame, type ItemInfo, type KindDef, type MainHost, type RequirementCheckDef, type ToolDef, type ToolkitManifest, type ToolReply } from '@molda/sdk'
import { z, type ZodRawShape } from 'zod'
import { APP_TITLE } from '../../shared/app'
import { briefEntryOf, type Entry } from '../../shared/brief'
import { entriesOfItem } from '../../shared/links'
import { BUILDS_ARE_THE_HOSTS, BUILDS_FOLDER } from '../../shared/builds'
import { EXPORTS_FOLDER } from '../../shared/exports'
import { readPick } from '../../shared/pick'
import type { ProjectInfo } from '../../shared/project'
import { pressWords, rootOf, setupSteps } from '../../shared/readiness'
import { ITEM_ID } from '../../shared/ref'
import type { CheckState } from '../../shared/toolkits'
import type { TurnRef } from '../../shared/chat'
import type { HostDomain } from '../hostDomain'
import type { Jobs } from '../jobs'
import type { AwayView, Builds } from '../builds'
import { causeWith } from '../builds/cause'
import { registerLibrary, releaseLibraries } from '../library/registry'
import { fullName, type ToolRegistry } from '../mcp/registry'
import { refused, type Reply, text } from '../mcp/reply'
import { ownFolder } from '../own'
import type { CardLines } from '../cardLines'
import type { NeedsDesk } from '../needs'
import type { SizesDesk } from '../sizes'
import type { SceneViews } from '../sceneViews'
import type { UiCalls } from '../uiCalls'
import { asker, asking, buildMark, pressedIn } from './asker'
import { said } from '../../shared/within'
import type { ToolCalls } from './calls'
import type { Engines } from './engine'
import { checkRefs } from './hostParts/carry'
import { exportsPart, type HeldExport } from './hostParts/exports'
import { foldersPart, releaseRecognizer } from './hostParts/folders'
import { itemsPart } from './hostParts/items'
import type { PartContext, Reading } from './hostParts/part'
import { scenePart } from './hostParts/scene'
import { releaseShelfKinds, shelfPart } from './hostParts/shelf'
import type { ReadinessBook } from './readiness'

export interface HostParts {
  registry: ToolRegistry
  readiness: ReadinessBook
  domain: HostDomain
  /** What passes between a toolkit's UI and its main side. */
  ui: UiCalls
  engines: Engines
  /** The cache folder of the toolkit of this id, on this computer (`paths.ts`). */
  cacheOf(id: string): string
  /** The open project of this id, if there is one. */
  project(id: string): ProjectInfo | undefined
  /** Whether a project of this id was closed while a long build of it goes on (`Builds.leave`). */
  away?(id: string): boolean
  /** What such a build reads of its project (`Builds.awayView`); undefined where none goes on. */
  awayView?(id: string): AwayView | undefined
  /** All the items of the open project, as `molda.json` lists them. */
  items(project: ProjectInfo): ItemInfo[]
  /** Where an item of the open project stands; null for one not placed, or not there. */
  itemFrame(project: ProjectInfo, itemId: string): Frame | null
  /** Places an item of the open project, as `item_place` does, if it is an item of `toolkit`. */
  placeItem(project: ProjectInfo, itemId: string, frame: Frame, toolkit: string): Promise<void>
  /** Whether the open project's file has the toolkit switched on. */
  switchedOn(project: ProjectInfo, toolkit: string): boolean
  /** The prompt the project's turn answers now: what a build a tool's call asks for is of. */
  turnNow?(projectId: string): TurnRef | undefined
  /** The builds of the open project. */
  builds:Pick<Builds, 'latest' | 'request' | 'standing' | 'current' | 'hold' | 'out'>
  /** The long jobs of items, of every project. */
  jobs: Pick<Jobs, 'run' | 'state' | 'cancelOwner'>
  /** The calls of toolkits' tools under way, of every project. */
  calls: ToolCalls
  /** The content of an item of the open project has changed: the window is told. */
  sceneChanged(projectId: string, itemId: string): void
  /** Pictures of views, and taking the person to one (`sceneViews.ts`). Without it, what asks for them is not there yet. */
  viewing?: SceneViews
  /** The brief of the open project, and its links. Without it, what asks of the brief is not there yet. */
  brief?: {
    list(projectId: string): Entry[]
    links(project: ProjectInfo): ReadonlyArray<{ id: string; a: string; b: string }>
    /** The checks of the item's entries and links run again. */
    checkAgain(project: ProjectInfo, itemId: string): void
  }
  /** The previews' queue: a toolkit that is released has what waits or runs for it dropped. */
  previews?: { release(id: string): void }
  /** The libraries' desk: a toolkit that is released has its searches and descriptions that run stopped. */
  libraries?: { release(id: string): void }
  /** What an item needs, asked of its kind (`needs.ts`): a toolkit that is released has its calls under way stopped and its answers dropped. */
  needs?: Pick<NeedsDesk, 'ask' | 'release'>
  /** What faces kinds say (`sizes.ts`): the same for a toolkit that is released. */
  sizes?: Pick<SizesDesk, 'release'>
  /** The lines of items' cards, asked of their kinds (`cardLines.ts`): a toolkit that is released has its asks stopped and its lines dropped. */
  cardLines?: Pick<CardLines, 'ask' | 'release'>
  /**
   * A source of a toolkit's own item, read, and changed for the person (`sourceEdit.ts`). The host has asked first who
   * calls, and that the item and its kind are the toolkit's. Without it, neither is there yet.
   */
  sources?: {
    read(item: ItemInfo, kind: KindDef, path: unknown): Promise<{ text: string; sha256: string }>
    /** `pressed` asks whether the person's press is still under way, which the write asks again just before it writes. */
    write(project: ProjectInfo, item: ItemInfo, kind: KindDef, toolkitName: string, edit: unknown, pressed: () => boolean): Promise<{ sha256: string }>
  }
  log(id: string, message: string): void
}

/**
 * One toolkit's host: whether it still takes calls, the item kinds it registered, by their name in the manifest, the
 * shapes of its views' capture options, by `<kind>/<view id>`, and what it publishes to those that depend on it.
 */
interface Handed {
  released: boolean
  /** Its `activate` has returned: what it publishes is taken no more. */
  started: boolean
  /** What it published with `provide`; null for nothing. */
  api: object | null
  /** The ids it gave `readiness.register` as optional. */
  optional: readonly string[]
  /** What its tools need, by the tool's name. */
  needs: Map<string, readonly string[]>
  /** What it is called. */
  name: string
  kinds: Map<string, KindDef>
  captures: Map<string, ZodRawShape>
  /** Its requirement checks, by their ids. */
  checks: Map<string, RequirementCheckDef>
  /** Its exports, by their ids. */
  exports: Map<string, HeldExport>
}

/** An id of a requirement check. */
const CHECK_ID = /^[a-z][a-z0-9-]*$/

/** The host of each id that takes calls, for each app (its parts). */
const live = new WeakMap<HostParts, Map<string, Handed>>()

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg'])

/** A toolkit's reply as the agent gets it; null for what is no reply. */
function replyOf(answer: unknown): Reply | null {
  const { text: words, refused: no, images = [] } = (typeof answer === 'object' && answer !== null ? answer : {}) as Partial<ToolReply>
  if (typeof words !== 'string' || !Array.isArray(images)) return null
  if (!images.every((i) => i?.data instanceof Uint8Array && IMAGE_TYPES.has(i.mimeType))) return null
  const reply = no === true ? refused(words) : text(words)
  reply.content.push(...images.map((i) => ({ type: 'image' as const, data: Buffer.from(i.data).toString('base64'), mimeType: i.mimeType })))
  return reply
}

/** A zod shape: an object of schemas, which an object of options can be checked against. Not a schema itself. */
function isShape(input: unknown): input is ZodRawShape {
  if (typeof input !== 'object' || input === null || Array.isArray(input) || '_zod' in input) return false
  try {
    // The toolkit may bring a zod of its own, so a schema is known by what can be made of it, not by its class.
    z.toJSONSchema(z.strictObject(input as ZodRawShape), { io: 'input', unrepresentable: 'any' })
    return true
  } catch {
    return false
  }
}

/**
 * A kind's `createPick` is a pick as `items.create` takes one, and its `key` is a string field of the kind's shape. What
 * the field is comes from the shape's JSON form, since the toolkit's zod may be a copy of its own: where that form does
 * not say, the key is taken, and a wrong one is refused in words at the first new item.
 */
function checkPick({ createInput, createPick }: KindDef): void {
  if (createPick === undefined) return
  let pick
  try {
    pick = readPick(createPick)
  } catch {
    throw new Error("a kind's createPick is { key, title, extensions }: the field the file's path goes in, what the dialog says, and the endings a file may have, written without the dot")
  }
  if (createInput === undefined) throw new Error("a kind's createPick needs a createInput, with a field for the file's path")
  let fields: Record<string, { type?: unknown } | undefined> = {}
  try {
    fields = (z.toJSONSchema(z.strictObject(createInput), { io: 'input', unrepresentable: 'any' }).properties ?? {}) as typeof fields
  } catch {
    return
  }
  const field = fields[pick.key]
  if (field === undefined) throw new Error(`a kind's createPick names a field "${pick.key}" that its createInput does not have`)
  if (field.type !== undefined && field.type !== 'string') throw new Error(`a kind's createPick needs a field "${pick.key}" that is a string in its createInput`)
}

/** A kind builds with its sources named, or has neither, and shares files only with them. */
/**
 * The members of SDK 1.4 and 1.5: a kind's `needs`, `cardLine` and `surface` are functions, and `drawsNothing` is `true`
 * alone, with no `scene`, on a kind the manifest gives a view of its own (`hasView`).
 */
function checkNewMembers({ needs, cardLine, surface, drawsNothing, scene }: KindDef, hasView: boolean): void {
  if (surface !== undefined && typeof surface !== 'function') throw new Error("a kind's surface is a function")
  if (needs !== undefined && typeof needs !== 'function') throw new Error("a kind's needs is a function")
  if (cardLine !== undefined && typeof cardLine !== 'function') throw new Error("a kind's cardLine is a function")
  if (drawsNothing === undefined) return
  if (drawsNothing !== true) throw new Error("a kind's drawsNothing is true, or not there")
  if (scene !== undefined) throw new Error('a kind that draws nothing has no scene')
  if (!hasView) throw new Error('a kind that draws nothing needs a view of its own in toolkit.json')
}

function checkBuilds({ sources, shared, build }: KindDef): void {
  const named = Array.isArray(sources) && sources.length > 0 && sources.every((glob) => typeof glob === 'string' && glob !== '')
  if (build !== undefined && !named) throw new Error('a kind that builds names its sources')
  if (build === undefined && sources !== undefined) throw new Error('a kind that names its sources has a build')
  if (shared === undefined) return
  if (!Array.isArray(shared) || shared.length === 0 || !shared.every((glob) => typeof glob === 'string' && glob !== '')) throw new Error('a kind that shares files names them as a list of globs')
  if (sources === undefined) throw new Error('a kind that shares files builds from its sources')
}

/**
 * A toolkit's cache folder, `root`, or the folder these names lead to inside it, each made when it is not there. As
 * with its storage in a project, no name may lead out, and no link inside is gone through. What leads to `root` is the
 * person's own, and may be a link.
 */
async function cacheFolder(root: string, inside: string[]): Promise<string> {
  const wrong = inside.findIndex((name) => typeof name !== 'string' || name === '' || name === '.' || name === '..' || name.includes('/'))
  if (wrong !== -1) throw new Error(`${JSON.stringify(inside[wrong])} is not the name of a folder in ${root}.`)
  await mkdir(root, { recursive: true })
  let path = root
  for (const name of inside) {
    path = join(path, name)
    await mkdir(path).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e
    })
    const what = await lstat(path)
    if (what.isSymbolicLink()) throw new Error(`${path} is a link: ${APP_TITLE} gives no folder through it.`)
    if (!what.isDirectory()) throw new Error(`${path} is a file, not a folder.`)
  }
  return path
}

const sentence = (words: string): string => (/[.!?]$/.test(words) ? words : `${words}.`)

/** A list of check ids, as a toolkit gave it; none for none. */
function checkIds(what: 'needs' | 'optional', value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every((one) => typeof one === 'string')) throw new Error(`${what} is a list of check ids`)
  return [...(value as string[])]
}

/** A tool may need an optional check only: one that is required stops every tool when it fails. */
function checkNeeds(toolkit: string, tool: string, needs: readonly string[], optional: readonly string[]): void {
  const wrong = needs.find((id) => !optional.includes(id))
  if (wrong !== undefined) throw new Error(`${tool} needs the check ${JSON.stringify(wrong)}, which is not among the optional checks of ${toolkit}`)
}

/** A refusal: what stands in the way, with the check's label, its fix, and for first-run steps what to press. */
function refusal(start: string, { label, fix }: CheckState, steps: readonly CheckState[] | null): string {
  const step = steps ? [`It is a first-run step that has not been done, with nothing to repair: ${pressWords(steps)}.`] : []
  return [`${start}: ${sentence(label)}`, ...(fix ? [sentence(fix)] : []), ...step].join(' ')
}

/**
 * Why a tool is not run for want of a check it needs, by what the checks last found, also while they run again; null
 * when nothing stands in its way. Before the first answer nothing is known to fail. What is told of is the end of the
 * failed check's chain: a check that waits has nothing to be done about it.
 */
function lacks(tool: string, needs: readonly string[], readiness: ReadinessBook, id: string): string | null {
  if (needs.length === 0) return null
  const { checks } = readiness.get(id)
  const failed = checks.find((c) => !c.ok && needs.includes(c.id))
  if (!failed) return null
  const root = rootOf(failed, checks)
  return refusal(`${tool} can't run${root.setup ? ', as it is not set up yet' : ''}`, root, root.setup ? [root] : null)
}

/** Why a toolkit's tools are not run, by what its checks last found; null when nothing stands in the way. */
function notReady(name: string, readiness: ReadinessBook, id: string): string | null {
  const { state, checks } = readiness.get(id)
  if (state !== 'needs' && state !== 'no-answer') return null
  const failed = checks.find((c) => !c.ok && !c.optional)!
  const steps = setupSteps(checks)
  return refusal(`${name} is not ${steps ? 'set up yet' : 'ready'}`, rootOf(failed, checks), steps)
}

/**
 * Why something of a toolkit that needs these checks cannot be used now, in the words a refused tool call has: the
 * toolkit itself is not ready, or a check named in `needs` fails. Null when nothing stands in the way. `what` names it.
 */
export function cannotUse(what: string, needs: readonly string[], readiness: ReadinessBook, id: string, toolkitName: string): string | null {
  return notReady(toolkitName, readiness, id) ?? lacks(what, needs, readiness, id)
}

export function makeMainHost(manifest: ToolkitManifest, dir: string, parts: HostParts): MainHost {
  const { id, name, version, items } = manifest
  let hosts = live.get(parts)
  if (!hosts) live.set(parts, (hosts = new Map()))
  const mine: Handed = { released: false, started: false, api: null, name, optional: [], needs: new Map(), kinds: new Map(), captures: new Map(), checks: new Map(), exports: new Map() }
  hosts.set(id, mine)

  const check = (): void => {
    if (mine.released) throw new Error(`${APP_TITLE} has released the toolkit ${id}: this host takes no more calls.`)
  }
  /** Why nothing is given of a project that is not open, in words: one whose long build goes on is said as such. */
  const notOpenWords = (project: { id: string } | undefined): string =>
    `no project ${JSON.stringify(project?.id)} is open${typeof project?.id === 'string' && parts.away?.(project.id) ? ' (it was closed, and only its long build goes on)' : ''}`
  /** The same, noted on the run of a build of that project: a failure after it is the close's doing (`builds/queue.ts`). */
  const notOpen = (project: { id: string } | undefined): string => {
    const why = notOpenWords(project)
    const mark = buildMark()
    if (mark && typeof project?.id === 'string' && mark.project.id === project.id) mark.refused ??= why
    return why
  }
  /**
   * What is read of a project: the open one; or one that was closed while a long build of it goes on, from within that
   * build's run alone, and whatever it calls (another toolkit's API too), as it was left. Null where nothing is.
   */
  const read = (project: { id: string } | undefined): Reading | null => {
    const open = parts.project(project?.id as string)
    if (open) return { project: open, items: () => parts.items(open), frame: (itemId) => parts.itemFrame(open, itemId), builds: parts.builds }
    const mark = buildMark()
    const view = mark && typeof project?.id === 'string' && mark.project.id === project.id ? parts.awayView?.(project.id) : undefined
    return view ? { project: view.project, items: () => view.items, frame: (itemId) => view.frame(itemId), builds: view } : null
  }
  /** What the pieces of the contract that live in `hostParts/` are handed. */
  const part: PartContext = { manifest, parts, check, read, notOpen }
  let checked = false
  let contributed = false

  /** A part of the contract that this MOLDA does not do yet. */
  const notYet = (): never => {
    check()
    throw new Error('not yet')
  }

  const startEngine = (spec: Parameters<Engines['start']>[1]) => {
    check()
    return parts.engines.start(id, { ...spec, cwd: spec.cwd ?? dir }, dir)
  }

  const register = (tool: ToolDef): void => {
    check()
    const needs = checkIds('needs', tool.needs)
    const full = fullName(id, tool.name)
    // Until `activate` returns the checks may still be registered: then `activated` holds what each tool needs to them.
    if (mine.started) checkNeeds(name, full, needs, mine.optional)
    parts.registry.add({
      owner: id,
      name: tool.name,
      description: tool.description,
      input: tool.input,
      alwaysLoad: tool.alwaysLoad,
      run: async (input, project, request) => {
        const why = notReady(name, parts.readiness, id) ?? lacks(full, needs, parts.readiness, id)
        if (why !== null) return refused(why)
        const call = parts.calls.begin(id, project.id, parts.switchedOn(project, id), request, 'tool')
        const turn = parts.turnNow?.(project.id)
        try {
          const answer = await asking({ by: 'agent', ...(turn ? { turn: { prompt: turn.prompt } } : {}) }, () => tool.run(input as never, { project: { ...project }, signal: call.signal }))
          return replyOf(answer) ?? refused(`${full} gave no answer ${APP_TITLE} could read.`)
        } catch (e) {
          return refused(said(e))
        } finally {
          call.over()
        }
      }
    })
    mine.needs.set(full, needs)
  }

  /**
   * A requirement check of the toolkit's. It is held with a `run` whose signal aborts with the one the app hands it, and
   * as a tool's does: at the toolkit's release, at the project's close, and when it is switched off during the run.
   */
  const registerCheck = (def: RequirementCheckDef): void => {
    check()
    const { id: checkId, kind, name: title, description, input, refs, run, fromSize } = def
    if (typeof checkId !== 'string' || !CHECK_ID.test(checkId)) {
      throw new Error(`${JSON.stringify(checkId)} is no id of a check: small letters, digits and hyphens, a letter first`)
    }
    if (mine.checks.has(checkId)) throw new Error(`brief.registerCheck is called once for ${JSON.stringify(checkId)}`)
    if (!items.some((item) => item.kind === kind)) throw new Error(`toolkit.json does not list the item kind ${JSON.stringify(kind)}`)
    if (!title || !description || typeof run !== 'function') throw new Error(`the check ${checkId} needs a name, a description and a run`)
    if (!isShape(input)) throw new Error(`the check ${checkId}'s input is a zod shape, and it was given something else`)
    checkRefs(def)
    if (fromSize !== undefined && typeof fromSize !== 'function') throw new Error(`the check ${checkId}'s fromSize is a function`)
    mine.checks.set(checkId, {
      id: checkId,
      kind,
      name: title,
      description,
      input,
      ...(refs === undefined ? {} : { refs: [...refs] }),
      ...(fromSize === undefined ? {} : { fromSize: (size, held) => fromSize.call(def, size, held) }),
      run: async (item, params, ctx) => {
        const open = parts.project(ctx.project.id)
        const call = parts.calls.begin(id, ctx.project.id, open ? parts.switchedOn(open, id) : false, ctx.signal)
        try {
          return await run.call(def, item, params, { ...ctx, signal: call.signal })
        } finally {
          call.over()
        }
      }
    })
  }

  const isItemId = (itemId: unknown): void => {
    if (typeof itemId !== 'string' || !ITEM_ID.test(itemId)) throw new Error(`${JSON.stringify(itemId)} is not an item id`)
  }
  const hasItem = (open: ProjectInfo, itemId: string): void => {
    if (!parts.items(open).some((one) => one.id === itemId)) throw new Error(`The project ${open.name} has no item ${JSON.stringify(itemId)}.`)
  }
  /** The open project, for what is asked of the app. `what` names what there would be none of. */
  const openFor = (what: 'builds' | 'items' | 'brief', project: { id: string }): ProjectInfo => {
    // Thrown, not answered with nothing: no records would read as none made, and a toolkit that clears away what no record names would take all.
    const open = parts.project(project?.id as string)
    if (!open) throw new Error(`${APP_TITLE} has no ${what} to give: ${notOpen(project)}.`)
    return open
  }
  /** What is read of the project, for what is asked of the app. `what` names what there would be none of. */
  const readFor = (what: 'builds' | 'items', project: { id: string }): Reading => {
    const reading = read(project)
    if (!reading) throw new Error(`${APP_TITLE} has no ${what} to give: ${notOpen(project)}.`)
    return reading
  }
  /** The builds of one item, which the project must have, for what only reads them. */
  const askedOfBuilds = (project: { id: string }, itemId: string): Reading['builds'] => {
    check()
    isItemId(itemId)
    const reading = readFor('builds', project)
    if (!reading.items().some((one) => one.id === itemId)) throw new Error(`The project ${reading.project.name} has no item ${JSON.stringify(itemId)}.`)
    return reading.builds
  }
  /**
   * The open project, for what a toolkit says of one of its items; null, with a line in the log, when it is not open.
   * Not thrown: a long build may end after the person has closed its project.
   */
  const passedOn = (what: string, project: { id: string }, itemId: string): ProjectInfo | null => {
    isItemId(itemId)
    const open = parts.project(project?.id as string)
    if (!open) {
      // Only logged, so no refusal a build's failure would follow from.
      parts.log(id, `${what} of "${itemId}" is not passed on: ${notOpenWords(project)}`)
      return null
    }
    hasItem(open, itemId)
    return open
  }
  /**
   * The open project, the item and the kind, for what is asked of a source of one of the toolkit's own items; it throws,
   * in words, for a project not open, an item not there or another toolkit's, and a kind of none of its sources.
   */
  const ownSource = (project: { id: string }, itemId: string): { open: ProjectInfo; item: ItemInfo; kind: KindDef; sources: NonNullable<HostParts['sources']> } => {
    isItemId(itemId)
    const open = parts.project(project?.id as string)
    if (!open) throw new Error(`${APP_TITLE} has no source to give: ${notOpen(project)}.`)
    const item = parts.items(open).find((one) => one.id === itemId)
    if (!item) throw new Error(`The project ${open.name} has no item ${JSON.stringify(itemId)}.`)
    if (item.toolkit !== id) throw new Error(`${itemId} is not ${name}'s: a toolkit reads and changes the sources of its own items alone.`)
    const kind = mine.kinds.get(item.kind)
    if (!kind?.sources) throw new Error(`${itemId} is not built from sources: ${name} registered no sources for its kind ${JSON.stringify(item.kind)}.`)
    if (!parts.sources) throw new Error(`${APP_TITLE} reads and writes no source yet.`)
    return { open, item, kind, sources: parts.sources }
  }

  return {
    toolkit: { id, dir, version },
    items: {
      registerKind: (def) => {
        check()
        const { kind } = def
        if (!items.some((item) => item.kind === kind)) throw new Error(`toolkit.json does not list the item kind ${JSON.stringify(kind)}`)
        checkBuilds(def)
        if (def.createInput !== undefined && !isShape(def.createInput)) throw new Error("a kind's createInput is a zod shape")
        checkPick(def)
        const { atOnce } = def
        if (atOnce !== undefined && !(Number.isSafeInteger(atOnce) && atOnce >= 1)) throw new Error("a kind's atOnce is a whole number of at least 1")
        const { limitMinutes } = def
        if (limitMinutes !== undefined) {
          if (!(Number.isSafeInteger(limitMinutes) && limitMinutes >= 10 && limitMinutes <= 720)) throw new Error("a kind's limitMinutes is a whole number from 10 to 720")
          if (def.long !== true) throw new Error("a kind's limitMinutes is for a long kind alone")
        }
        checkNewMembers(def, manifest.views.some((view) => view.kind === kind))
        mine.kinds.set(kind, def)
      },
      get: (project, itemId) => {
        check()
        return readFor('items', project).items().find((one) => one.id === itemId) ?? null
      },
      list: (project) => {
        check()
        return readFor('items', project).items()
      },
      ...itemsPart(part),
      cardChanged: (project, itemId) => {
        check()
        isItemId(itemId)
        const open = parts.project(project?.id as string)
        if (!open) throw new Error(`${APP_TITLE} has no items to give: no project ${JSON.stringify(project?.id)} is open.`)
        const item = parts.items(open).find((one) => one.id === itemId)
        if (!item) throw new Error(`The project ${open.name} has no item ${JSON.stringify(itemId)}.`)
        if (item.toolkit !== id) throw new Error(`${itemId} is not ${name}'s: a toolkit has the line of its own items asked again.`)
        if (typeof mine.kinds.get(item.kind)?.cardLine !== 'function') throw new Error(`${itemId} has no card line: ${name} registered no cardLine for its kind ${JSON.stringify(item.kind)}.`)
        if (!parts.cardLines) throw new Error(`${APP_TITLE} answers no card lines yet.`)
        parts.cardLines.ask(open.id, itemId)
      },
      readSource: async (project, itemId, path) => {
        check()
        const { item, kind, sources } = ownSource(project, itemId)
        return sources.read(item, kind, path)
      },
      writeSource: async (project, itemId, edit) => {
        check()
        // Asked first, of the call this is: only the person's press in this toolkit's own UI, while its handler runs.
        if (!pressedIn(id)) {
          throw new Error(
            `items.writeSource is for a change the person asked for with a press in ${name}'s own panel: call it from the handler of ui.handle that a host.call made in that press reaches, while it runs, never from a tool's run, activate, a timer or an engine's event`
          )
        }
        const { open, item, kind, sources } = ownSource(project, itemId)
        // And again just before the write, which may wait past the window's patience.
        return sources.write(open, item, kind, name, edit, () => pressedIn(id))
      }
    },
    scene: {
      changed: (project, itemId) => {
        check()
        const open = passedOn('scene.changed', project, itemId)
        if (open) parts.sceneChanged(open.id, itemId)
      },
      ...scenePart(part)
    },
    exports: exportsPart(part, mine.exports),
    shelf: shelfPart(part),
    library: {
      register: (def) => {
        // As a tool's: until `activate` returns the checks may still be registered, and `activated` holds each to them then.
        const needs = registerLibrary(part, def, (wanted) => {
          if (mine.started) checkNeeds(name, `the library ${def.id}`, wanted, mine.optional)
        })
        mine.needs.set(`the library ${def.id}`, needs)
      }
    },
    folders: foldersPart(part),
    ui: {
      handle: (op, fn) => {
        check()
        parts.ui.handle(id, op, fn)
      },
      send: (event, body) => {
        check()
        parts.ui.send(id, event, body)
      }
    },
    views: {
      captureOptions: (kind, viewId, input) => {
        check()
        const view = `"${viewId}" of the kind "${kind}"`
        if (!manifest.views.some((one) => one.kind === kind && one.id === viewId)) throw new Error(`toolkit.json does not list the view ${view}`)
        if (mine.captures.has(`${kind}/${viewId}`)) throw new Error(`views.captureOptions is called once for ${view}`)
        if (!isShape(input)) throw new Error(`views.captureOptions takes a zod shape, and ${view} was given something else`)
        mine.captures.set(`${kind}/${viewId}`, input)
      }
    },
    readiness: {
      register: (run, opts) => {
        check()
        if (checked) throw new Error('readiness.register is called once')
        const optional = checkIds('optional', opts?.optional)
        checked = true
        mine.optional = optional
        parts.readiness.set(id, run, optional)
      },
      onAction: (actionId, run) => {
        check()
        if (parts.readiness.hasAction(id, actionId)) throw new Error(`readiness.onAction is called once for ${JSON.stringify(actionId)}`)
        parts.readiness.setAction(id, actionId, run)
      }
    },
    builds: {
      latest: (project, itemId, most) => askedOfBuilds(project, itemId).latest(itemId, most ?? 1),
      request: (project, itemId, opts) => {
        check()
        if (!passedOn('builds.request', project, itemId)) return
        // The note is all that is the toolkit's to say. The app cuts it.
        const who = asker()
        parts.builds.request(itemId, 'request', causeWith(who?.by ?? 'toolkit', who?.turn?.prompt, opts?.note))
      },
      state: (project, itemId) => askedOfBuilds(project, itemId).standing(itemId),
      current: async (project, itemId, record) => askedOfBuilds(project, itemId).current(itemId, record),
      out: (project, itemId, number) => askedOfBuilds(project, itemId).out(itemId, number),
      // Takes a turn: of the open project alone.
      hold: async (project, itemId, fn) => {
        check()
        isItemId(itemId)
        hasItem(openFor('builds', project), itemId)
        return parts.builds.hold(itemId, fn)
      }
    },
    jobs: {
      run: async (project, spec, fn) => {
        check()
        const itemId = spec?.item
        isItemId(itemId)
        const open = parts.project(project?.id as string)
        if (!open) throw new Error(`${APP_TITLE} runs no job: ${notOpen(project)}.`)
        hasItem(open, itemId)
        // A session started before the switch has the toolkit's tools still, and no more starts than a build would.
        if (!parts.switchedOn(open, id)) throw new Error(`${name} is switched off in this project.`)
        return parts.jobs.run(id, open.id, spec, fn)
      },
      // Of a project that has been left, a job runs until it has heeded its signal: it is answered like any other.
      state: (project, itemId) => {
        check()
        isItemId(itemId)
        return parts.jobs.state(project?.id as string, itemId)
      }
    },
    provide: (api) => {
      check()
      // Before its dependents start, so that none of them finds nothing and is given something later.
      if (mine.started) throw new Error('provide is taken before activate returns')
      if (mine.api !== null) throw new Error('provide is called once')
      if (api === null || (typeof api !== 'object' && typeof api !== 'function')) throw new Error('provide takes an object')
      mine.api = api
    },
    use: <T,>(toolkitId: string): T | null => {
      check()
      if (!manifest.dependsOn.includes(toolkitId)) throw new Error(`${toolkitId} is not in dependsOn`)
      // The loader started it before this one, and stops this one before it.
      return (live.get(parts)?.get(toolkitId)?.api ?? null) as T | null
    },
    // The SDK's `register` is generic over the tool's input; the registry takes any.
    tools: { register: register as unknown as MainHost['tools']['register'] },
    brief: {
      // The SDK's `registerCheck` is generic over the check's input; what runs them takes any.
      registerCheck: registerCheck as unknown as MainHost['brief']['registerCheck'],
      list: (project, itemId) => {
        check()
        isItemId(itemId)
        const open = openFor('brief', project)
        hasItem(open, itemId)
        const brief = parts.brief ?? notYet()
        return entriesOfItem(brief.list(open.id), brief.links(open), itemId).map(briefEntryOf)
      },
      checkAgain: (project, itemId) => {
        check()
        const brief = parts.brief ?? notYet()
        const open = passedOn('brief.checkAgain', project, itemId)
        if (open) brief.checkAgain(open, itemId)
      }
    },
    session: {
      contribute: (part) => {
        check()
        if (contributed) throw new Error('session.contribute is called once')
        contributed = true
        parts.domain.set(id, name, part)
      }
    },
    storage: {
      dir: async (project, ...inside) => {
        check()
        // The ref is the toolkit's word: only the folder of a project that is open is written into.
        const no = (why: string): Error => new Error(`${APP_TITLE} gives the toolkit ${id} no folder: ${why}.`)
        // Of a project whose long build goes on too, from within that build's run: the toolkit's own folder of it.
        const open = read(project)?.project
        if (!open) throw no(notOpen(project))
        if (project.dir !== open.dir) throw no(`${JSON.stringify(project.dir)} is not the folder of the project ${open.name}`)
        // A toolkit may name folders by its items' ids: the builds' folders are not to be had by any name of its own.
        if (inside[0] === BUILDS_FOLDER) throw no(BUILDS_ARE_THE_HOSTS)
        if (inside[0] === EXPORTS_FOLDER) throw no(`${EXPORTS_FOLDER} is the host's, for export sets`)
        // What a later 1.y adds under `.molda/` has such a name, so that no toolkit's file is ever in its way.
        if (typeof inside[0] === 'string' && inside[0].startsWith('_')) throw no(`${inside[0]} starts with an underscore, and such a name is the host's`)
        // The id is the first name under `.molda`, and no name may lead out of the folder before it (`own.ts`).
        return ownFolder(open.dir, id, ...inside)
      }
    },
    cache: {
      dir: async (...inside) => {
        check()
        return cacheFolder(parts.cacheOf(id), inside)
      }
    },
    engine: {
      start: startEngine,
      python: (spec) => {
        check()
        return parts.engines.python(id, dir, spec, name)
      },
      environment: async () => {
        check()
        return parts.engines.environmentOf(id, dir)
      },
      sync: async (spec, say, signal) => {
        check()
        return parts.engines.sync(id, dir, spec, say, signal, name)
      },
      uv: async () => {
        check()
        return parts.engines.uv()
      },
      where: () => {
        check()
        return parts.engines.where(id)
      },
      runtime: async () => {
        check()
        return parts.engines.runtimeState()
      }
    },
    log: (message) => {
      check()
      parts.log(id, String(message))
    }
  }
}

/** The item kinds the toolkit of this id has registered: none for one that has no host. */
export function kindsOf(id: string, parts: HostParts): ReadonlyMap<string, KindDef> {
  return live.get(parts)?.get(id)?.kinds ?? new Map()
}

/** The exports the toolkit of this id has registered: none for one that has no host. */
export function exportsOf(id: string, parts: HostParts): ReadonlyMap<string, HeldExport> {
  return live.get(parts)?.get(id)?.exports ?? new Map()
}

/** The requirement checks the toolkit of this id has registered: none for one that has no host. */
export function checksOf(id: string, parts: HostParts): ReadonlyMap<string, RequirementCheckDef> {
  return live.get(parts)?.get(id)?.checks ?? new Map()
}

export function checkOf(id: string, parts: HostParts, checkId: string): RequirementCheckDef | undefined {
  return checksOf(id, parts).get(checkId)
}

/** The shape of the options `look` may pass to a view's capture; undefined where the toolkit registered none. */
export function captureOptionsOf(id: string, parts: HostParts, kind: string, viewId: string): ZodRawShape | undefined {
  return live.get(parts)?.get(id)?.captures.get(`${kind}/${viewId}`)
}

/** The `activate` of the toolkit of this id has returned. Throws, failing the load, for a tool's `needs` no check meets. */
export function activated(id: string, parts: HostParts): void {
  const mine = live.get(parts)?.get(id)
  if (!mine) return
  for (const [tool, needs] of mine.needs) checkNeeds(mine.name, tool, needs, mine.optional)
  mine.started = true
}

/** Takes away all that the toolkit of this id registered or published, and shuts the host it was handed. */
export function release(id: string, parts: HostParts): void {
  const mine = live.get(parts)?.get(id)
  if (mine) mine.released = true
  live.get(parts)?.delete(id)
  parts.registry.removeOwner(id)
  parts.readiness.remove(id)
  parts.domain.remove(id)
  parts.ui.remove(id)
  releaseShelfKinds(id, parts)
  releaseLibraries(id, parts)
  parts.previews?.release(id)
  parts.libraries?.release(id)
  parts.needs?.release(id)
  parts.sizes?.release(id)
  parts.cardLines?.release(id)
  releaseRecognizer(id, parts)
  parts.jobs.cancelOwner(id)
  parts.calls.cancelOwner(id)
  parts.engines.disposeOwner(id).catch((e: unknown) => parts.log(id, `its engines could not be stopped: ${said(e)}`))
}
