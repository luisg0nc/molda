// What the shared scene draws of an item, asked of its toolkit, or taken from its last good build, and checked before
// the window hears of it: a `.glb` and the ref map beside it, both under the toolkit's storage in the project. Whatever
// is wrong with them is a problem in words, which the scene shows in the item's place.

import type { FileHandle } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Alternate, ItemInfo, KindDef, ProjectRef, SceneContent } from '@molda/sdk'
import { APP } from '../shared/app'
import type { AlternateAnswer, ContentAnswer } from '../shared/bridge'
import { legendProblem } from '../shared/legend'
import { type RefMap, readRefMap } from '../shared/refMap'
import { isSpace, type Space } from '../shared/space'
import { whyNotOwn } from './own'
import { MAX_SERVED_BYTES, type NoFile, openInside, PROJECT_SCHEME } from './protocols'
import { said, within } from '../shared/within'

/** How long a kind's `scene` is given. */
export const SCENE_TIMEOUT_MS = 30_000

/** Thrown where the content is wrong; its message is the problem. `empty` says nothing is wrong: nothing is built. */
class Refused extends Error {
  constructor(
    message: string,
    readonly empty = false
  ) {
    super(message)
  }
}

const NOT_A_GLB = 'the .glb is not a glTF binary'
const NO_JSON = "the .glb's JSON cannot be read"
const NOT_CONTENT = 'the toolkit did not answer a glb, a ref map and a version'
const NO_SPACE = "the toolkit answered a space that is neither 'mm-z-up' nor 'gltf'"

function isAnswer(value: unknown): value is SceneContent {
  const { glb, refs, version } = (typeof value === 'object' && value !== null ? value : {}) as Partial<SceneContent>
  return [glb, refs, version].every((part) => typeof part === 'string' && part !== '')
}

const NOTHING_YET = 'there is nothing to draw yet'

/** What there is to draw of an item: for a kind that builds, `built`, which its last good build answered. */
async function asked(project: ProjectRef, item: ItemInfo, kind: KindDef, built: SceneContent | null): Promise<SceneContent> {
  if (kind.build) {
    // No build yet, or the newest good one drew nothing, which is how the build of an empty source ends.
    if (!built) throw new Refused(NOTHING_YET, true)
    // It comes from a file in the project.
    if (!isAnswer(built)) throw new Refused(NOT_CONTENT)
    return built
  }
  if (!kind.scene) throw new Refused('its kind draws nothing')
  let done: { value: SceneContent | null } | null
  try {
    done = await within((async () => kind.scene!(item, { project: { ...project } }))(), SCENE_TIMEOUT_MS)
  } catch (e) {
    throw new Refused(`the toolkit could not say what to draw: ${said(e)}`)
  }
  if (!done) throw new Refused(`the toolkit did not say what to draw in ${SCENE_TIMEOUT_MS / 1000} s`)
  if (done.value === null) throw new Refused(NOTHING_YET, true)
  if (!isAnswer(done.value)) throw new Refused(NOT_CONTENT)
  return done.value
}

/** Reads one of the two files, which must be under `.molda/<toolkit id>/`. `names` is its way from that folder. */
async function readContent<T>(
  project: ProjectRef,
  toolkit: string,
  what: string,
  path: string,
  read: (handle: FileHandle, size: number) => Promise<T>
): Promise<{ names: string[]; value: T }> {
  const under = `.${APP.name}/${toolkit}/`
  const storage = join(project.dir, APP.folder, toolkit)
  const way = isAbsolute(path) ? relative(storage, resolve(path)) : ''
  const names = way.split(sep)
  if (way === '' || isAbsolute(way) || names[0] === '..') throw new Refused(`${what} is not under ${under}`)
  const notOwn = await whyNotOwn(project.dir, toolkit)
  if (notOwn !== null) throw new Refused(notOwn)
  const file = await openInside(storage, names)
  if (!file.ok) {
    const why: Record<NoFile, string> = {
      missing: 'is not there',
      outside: `is behind a link that leads out of ${under}`,
      'not-a-file': 'is not a file',
      'too-large': `is over ${MAX_SERVED_BYTES / 1024 / 1024} MB`,
      unreadable: 'cannot be read'
    }
    throw new Refused(`${what} ${why[file.why]}`)
  }
  try {
    return { names, value: await read(file.handle, file.size) }
  } finally {
    await file.handle.close()
  }
}

async function bytesAt(handle: FileHandle, from: number, length: number): Promise<Buffer> {
  const into = Buffer.alloc(length)
  const { bytesRead } = await handle.read(into, 0, length, from)
  return into.subarray(0, bytesRead)
}

/**
 * The names of the nodes of a binary glTF, from its JSON chunk, which is the first: the 12 bytes of the file's header,
 * the chunk's length and its type, then the JSON. The rest of the file is not read here.
 */
async function nodeNames(handle: FileHandle, size: number): Promise<Set<string>> {
  const head = await bytesAt(handle, 0, 20)
  if (head.toString('latin1', 0, 4) !== 'glTF') throw new Refused(NOT_A_GLB)
  const length = head.length === 20 && head.toString('latin1', 16, 20) === 'JSON' ? head.readUInt32LE(12) : null
  // The length is the file's own word: no more is made room for than the file holds.
  if (length === null || length > size - 20) throw new Refused(NO_JSON)
  let gltf: unknown
  try {
    gltf = JSON.parse((await bytesAt(handle, 20, length)).toString('utf8'))
  } catch {
    throw new Refused(NO_JSON)
  }
  if (typeof gltf !== 'object' || gltf === null || Array.isArray(gltf)) throw new Refused(NO_JSON)
  const { nodes = [] } = gltf as { nodes?: unknown }
  if (!Array.isArray(nodes)) throw new Refused(NO_JSON)
  return new Set(nodes.map((node: { name?: unknown } | null) => node?.name).filter((name): name is string => typeof name === 'string'))
}

async function refMapOf(handle: FileHandle): Promise<RefMap> {
  let value: unknown
  try {
    value = JSON.parse(await handle.readFile('utf8'))
  } catch {
    throw new Refused('the ref map is not JSON')
  }
  const read = readRefMap(value)
  if (!read.ok) throw new Refused(`the ref map does not read: ${read.problem}`)
  return read.map
}

/** The two files of a content, checked: the `.glb`, as `read` reads it, and its ref map. */
async function checkedFiles<T extends { nodes: Set<string> }>(
  project: ProjectRef,
  item: ItemInfo,
  content: SceneContent,
  read: (handle: FileHandle, size: number) => Promise<T>
) {
  if (content.space !== undefined && !isSpace(content.space)) throw new Refused(NO_SPACE)
  // A build with such a legend has failed already; a kind's `scene` and a record written by hand are held to it here.
  const legend = content.legend === undefined ? null : legendProblem(content.legend)
  if (legend !== null) throw new Refused(`the scene's legend ${legend}`)
  const glb = await readContent(project, item.toolkit, 'the .glb', content.glb, read)
  const refs = await readContent(project, item.toolkit, 'the ref map', content.refs, refMapOf)
  const unknown = [...Object.keys(refs.value.nodes), ...refs.value.ranges.map((range) => range.node)].find((name) => !glb.value.nodes.has(name))
  if (unknown !== undefined) throw new Refused(`the ref map names ${JSON.stringify(unknown)}, which the file has no node of`)
  return { content, glb, refs: refs.value }
}

/** The two files of an item's content, checked. */
async function checked<T extends { nodes: Set<string> }>(
  project: ProjectRef,
  item: ItemInfo,
  kind: KindDef,
  built: SceneContent | null,
  read: (handle: FileHandle, size: number) => Promise<T>
) {
  return checkedFiles(project, item, await asked(project, item, kind, built), read)
}

const nodesOnly = async (handle: FileHandle, size: number) => ({ nodes: await nodeNames(handle, size) })

/** Why a content the item already has, as a build's record holds it, cannot be drawn; null when it can. It does not reject. */
export async function sceneProblem(project: ProjectRef, item: ItemInfo, content: SceneContent): Promise<string | null> {
  try {
    if (!isAnswer(content)) throw new Refused(NOT_CONTENT)
    await checkedFiles(project, item, content, nodesOnly)
    return null
  } catch (e) {
    return refusal(e).problem
  }
}

/** What main itself reads of an item's content: the file's bytes and its ref map. */
export type Drawing = { ok: true; glb: Buffer; refs: RefMap; space?: Space } | { ok: false; problem: string; empty?: true }

/** The space of a content, as it is passed on: left out where the toolkit said none. */
const spaceOf = ({ space }: Pick<SceneContent, 'space'>): { space?: Space } => (space === undefined ? {} : { space })

function refusal(e: unknown): { ok: false; problem: string; empty?: true } {
  if (!(e instanceof Refused)) console.error(e)
  return { ok: false, problem: said(e), ...(e instanceof Refused && e.empty ? { empty: true as const } : {}) }
}

/** The bytes of what the scene draws of an item, held to the same rules as what the window is given. It does not reject. */
export async function readDrawing(project: ProjectRef, item: ItemInfo, kind: KindDef, built: SceneContent | null = null): Promise<Drawing> {
  try {
    const { content, glb, refs } = await checked(project, item, kind, built, async (handle, size) => {
      const nodes = await nodeNames(handle, size)
      return { nodes, bytes: await bytesAt(handle, 0, size) }
    })
    return { ok: true, glb: glb.value.bytes, refs, ...spaceOf(content) }
  } catch (e) {
    return refusal(e)
  }
}

/** Where the window reads a `.glb` from. The version is in the address, so new content is a new address to the window. */
function addressOf(project: ProjectRef, item: ItemInfo, names: string[], version: string): string {
  const path = [item.toolkit, ...names].map(encodeURIComponent).join('/')
  return `${PROJECT_SCHEME}://${project.id}/${path}?v=${encodeURIComponent(version)}`
}

/** The content of an item, by the `scene` of its kind, or `built` for a kind that builds. It does not reject. */
export async function resolveContent(project: ProjectRef, item: ItemInfo, kind: KindDef, built: SceneContent | null = null): Promise<ContentAnswer> {
  try {
    const { content, glb, refs } = await checked(project, item, kind, built, nodesOnly)
    return {
      ok: true,
      glb: addressOf(project, item, glb.names, content.version),
      refs,
      version: content.version,
      ...spaceOf(content),
      ...(content.covers === true ? { covers: true as const } : {}),
      ...(content.legend === undefined ? {} : { legend: content.legend })
    }
  } catch (e) {
    return refusal(e)
  }
}

/**
 * An alternate of a build, as its record holds it, checked as the main content is, but for a ref map, which it has none
 * of. What is wrong with it is its own. It does not reject.
 */
async function resolveAlternate(project: ProjectRef, item: ItemInfo, { name, label, content }: Alternate): Promise<AlternateAnswer> {
  try {
    const { glb, version, legend } = content
    const { names } = await readContent(project, item.toolkit, 'the .glb', glb, nodeNames)
    return { ok: true, name, label, glb: addressOf(project, item, names, version), version, ...spaceOf(content), ...(legend === undefined ? {} : { legend }) }
  } catch (e) {
    return { ok: false, name, label, problem: refusal(e).problem }
  }
}

export interface SceneChange {
  projectId: string
  itemId: string
}

/** The item of this id in a project, with its kind, or why there is none to draw. */
export type FindItem = (project: ProjectRef, itemId: string) => Promise<{ item: ItemInfo; kind: KindDef } | { problem: string }>

/** What a good build answered to draw, and the build's number. */
export interface BuiltContent {
  number: number
  scene: SceneContent
  alternates?: Alternate[]
}

/** What main does for the window's scene: the content of an item when it asks, and word when one has changed. */
export class SceneDesk {
  private listeners = new Set<(change: SceneChange) => void>()

  constructor(
    private find: FindItem,
    /** What the last good build of an item answered to draw, or with a number that build of it, while it is kept. */
    private built: (projectId: string, itemId: string, build?: number) => BuiltContent | null = () => null
  ) {}

  /** `build`, for a kind that builds, asks for what that build of the item drew, as Compare does. */
  async content(project: ProjectRef, itemId: string, build?: number): Promise<ContentAnswer> {
    /** Of the very record that is drawn: another may land while its files are read. */
    let of: BuiltContent | undefined
    let alternates: AlternateAnswer[] | undefined
    const resolve: typeof resolveContent = async (project, item, kind, built) => {
      const answer = await resolveContent(project, item, kind, built)
      if (answer.ok && of?.alternates?.length) alternates = await Promise.all(of.alternates.map((one) => resolveAlternate(project, item, one)))
      return answer
    }
    const answer = await this.of(project, itemId, resolve, build, (built) => (of = built))
    if (!answer.ok || of === undefined) return answer
    return { ...answer, build: of.number, ...(alternates ? { alternates } : {}) }
  }

  drawing(project: ProjectRef, itemId: string): Promise<Drawing> {
    return this.of(project, itemId, readDrawing)
  }

  private async of<T>(
    project: ProjectRef,
    itemId: string,
    read: (project: ProjectRef, item: ItemInfo, kind: KindDef, built: SceneContent | null) => Promise<T>,
    build?: number,
    drawing: (built: BuiltContent) => void = () => {}
  ): Promise<T | { ok: false; problem: string; empty?: true }> {
    try {
      const found = await this.find(project, itemId)
      if ('problem' in found) return { ok: false, problem: found.problem }
      const built = found.kind.build ? this.built(project.id, itemId, build) : null
      if (found.kind.build && build !== undefined && !built) return { ok: false, problem: `build #${build} drew nothing`, empty: true }
      if (built) drawing(built)
      return await read(project, found.item, found.kind, built?.scene ?? null)
    } catch (e) {
      return { ok: false, problem: said(e) }
    }
  }

  changed(projectId: string, itemId: string): void {
    for (const listener of this.listeners) {
      try {
        listener({ projectId, itemId })
      } catch (e) {
        console.error(e)
      }
    }
  }

  onChanged(cb: (change: SceneChange) => void): () => void {
    this.listeners.add(cb)
    return () => void this.listeners.delete(cb)
  }
}
