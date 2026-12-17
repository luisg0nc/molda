// What `look` asks of the window and is answered: the size a picture is taken at, and the one rule for what is passed on
// as a picture. The window holds a capture to it before it sends it, and main again, which takes no window at its word.

import type { SceneControls, Stage, Vec3 } from '@molda/sdk'
import { APP_TITLE } from './app'
import { ITEM_ID } from './ref'

export const MIN_SIZE = 400
export const MAX_SIZE = 2000
export const DEFAULT_SIZE = 1280
export const MAX_PICTURE_BYTES = 8 * 1024 * 1024
/** For the whole of a `look`. */
export const LOOK_TIMEOUT_MS = 15_000

export interface PictureSize {
  width: number
  height: number
}

/** The size of a picture whose long side is `long`: 16:10. */
export const pictureSize = (long: number = DEFAULT_SIZE): PictureSize => ({ width: long, height: Math.round((long * 10) / 16) })

export interface Camera {
  position: Vec3
  target: Vec3
}

/** What main asks the window to picture. */
export interface LookRequest {
  projectId: string
  /** `assembly`, or `<item>/<view id>`: the view `scene` is the item's 3D view. */
  view: string
  /** For a 3D view: what is framed, or where it is looked at from. At most one of them. */
  ref: string | null
  camera: Camera | null
  size: PictureSize
  /** For a toolkit's view: as its main side's shape has read them. */
  options: Record<string, unknown>
  /**
   * For a 3D view, a toolkit's (`host.scene.look`): the scene controls of each of these items in this picture, by item
   * id. An item it does not name has none, whatever the window has.
   */
  controls?: Record<string, Partial<SceneControls>>
  /**
   * Of the Assembly, a toolkit's (`host.scene.look`): the picture is of this stage alone, with its own `camera` and `size`
   * and none of the person's switches, Explode, selection or marks. Main has held it to `stageProblem`. Never with `controls`.
   */
  stage?: Stage
  /** Of an item's 3D view, the agent's: the name of the alternate that is pictured; none for the main content. */
  alternate?: string
  /** Of a picture of a 3D view that the app takes for itself: drawn with no selection and no marks. */
  bare?: true
  /**
   * Of a 3D view, the agent's own `look`: drawn with the Section and Explode the person has in that view, which the
   * answer says (`PicturedTools`), with the sizes they took there in words. A toolkit's `host.scene.look`, a stage and a
   * picture the app takes for itself have none of it.
   */
  own?: true
  /** How long the window has before it gives up. */
  timeoutMs: number
}

/** An item a picture of a 3D view left out, and why. */
export interface NotDrawn {
  id: string
  problem: string
}

/**
 * The picture, or why there is none, in a sentence. With one of the Assembly: the items it could not draw in it, of
 * those that stand on another the ids of the ones that are in it, and the ids of the placed items that are not because
 * the person switched them off there, and the ids of the references that are in it, which begin switched off. With one
 * of an item's 3D view where no alternate was asked, the name of the
 * alternate the person has on screen in that item's own view.
 */
export type LookAnswer =
  | { picture: { data: Uint8Array; mimeType: 'image/png'; width: number; height: number }; notDrawn?: NotDrawn[]; followers?: string[]; hidden?: string[]; references?: string[]; looking?: string; tools?: PicturedTools }
  | { error: string }

export type ToolAxis = 'x' | 'y' | 'z'
export type ToolWay = 'middle' | ToolAxis

/** What of the person's view tools a picture of the agent's own `look` drew, as they have them in that view. */
export interface PicturedTools {
  /** Their Section: across which axis, where in mm, whether flipped, and the parts (the items in the Assembly) left whole. */
  section?: { axis: ToolAxis; at: number; flip: boolean; whole: string[] }
  /** The Assembly's Explode, by its way. */
  exploded?: ToolWay
  /** The items whose parts their Explode moves apart. */
  apart?: string[]
  /** The sizes they took in the view, each in words, in the order they took them. */
  sizes?: string[]
}

/** The most sizes a `look` names; the rest are counted. */
export const MOST_SIZES_SAID = 20
/** The most characters of one size's words, and of one part left whole. */
const MAX_TOOL_WORDS = 200
/** The most parts left whole that are named; the rest are counted. */
const MOST_WHOLE_SAID = 20

const AXES: readonly ToolAxis[] = ['x', 'y', 'z']
const cut = (words: string): string => (words.length > MAX_TOOL_WORDS ? `${words.slice(0, MAX_TOOL_WORDS - 1)}…` : words)
const strings = (given: unknown): string[] =>
  (Array.isArray(given) ? given : []).flatMap((one: unknown) => (typeof one === 'string' && one.trim() !== '' ? [cut(one.replace(/\s+/g, ' ').trim())] : []))
const listed = (all: string[], most: number): string =>
  all.length > most ? `${all.slice(0, most).join('; ')}; and ${all.length - most} more` : all.join('; ')

/**
 * The lines that say what of the person's view tools a picture drew, from the window's word for them, in this order: the
 * Explode, the Section, the sizes. Of the Assembly (`assembly`) its Explode is said; `items` are the ids an `apart` may
 * name. What is not as `PicturedTools` says is left out.
 */
export function toolsLines(given: unknown, assembly: boolean, items: ReadonlySet<string>): string[] {
  const tools = (typeof given === 'object' && given !== null ? given : {}) as Record<string, unknown>
  const lines: string[] = []
  const { exploded, apart, section, sizes } = tools
  if (assembly && typeof exploded === 'string' && (exploded === 'middle' || AXES.includes(exploded as ToolAxis))) {
    const how = exploded === 'middle' ? 'out from the middle of their places' : `apart along ${exploded.toUpperCase()}`
    lines.push(`The person has the Assembly exploded: the items that stand by themselves are moved ${how}, with what stands on each, so the picture is not of their places.`)
  }
  const parted = [...new Set(strings(apart))].filter((id) => items.has(id))
  if (parted.length > 0) {
    lines.push(`The person has the parts of ${parted.join(', ')} moved apart (Explode), so they are not drawn where they stand.`)
  }
  const { axis, at, flip, whole } = (typeof section === 'object' && section !== null ? section : {}) as Record<string, unknown>
  if (AXES.includes(axis as ToolAxis) && typeof at === 'number' && Number.isFinite(at) && typeof flip === 'boolean') {
    const along = (axis as string).toUpperCase()
    const kept = strings(whole)
    const left = kept.length > 0 ? ` Left whole by it: ${kept.slice(0, MOST_WHOLE_SAID).join(', ')}${kept.length > MOST_WHOLE_SAID ? `, and ${kept.length - MOST_WHOLE_SAID} more` : ''}.` : ''
    lines.push(`The person's Section cuts the picture across ${along} at ${at.toFixed(1)} mm, taking away what lies on its ${flip ? 'lower' : 'higher'} ${along} side.${left}`)
  }
  const said = strings(sizes)
  if (said.length > 0) lines.push(`Sizes the person took here, not drawn in the picture: ${listed(said, MOST_SIZES_SAID)}.`)
  return lines
}

/** The most items the line of those left out names; the rest are counted. */
export const MOST_NOT_DRAWN = 10
/** The most characters of one reason in it. */
export const MAX_REASON = 200

/** The line that names the items left out of a picture, from the window's word for them; '' for none. */
export function notDrawnLine(given: unknown): string {
  const entries = (Array.isArray(given) ? given : []).flatMap((one: unknown) => {
    const { id, problem } = (typeof one === 'object' && one !== null ? one : {}) as Partial<NotDrawn>
    if (typeof id !== 'string' || !ITEM_ID.test(id) || typeof problem !== 'string') return []
    const words = problem.replace(/\s+/g, ' ').trim().replace(/\.$/, '')
    return [`${id} (${words.length > MAX_REASON ? `${words.slice(0, MAX_REASON - 1)}…` : words})`]
  })
  if (entries.length === 0) return ''
  const more = entries.length > MOST_NOT_DRAWN ? `, and ${entries.length - MOST_NOT_DRAWN} more` : ''
  return `Not drawn: ${entries.slice(0, MOST_NOT_DRAWN).join(', ')}${more}.`
}

/** An item a picture draws from an older build: its last build, which failed, and the one that is drawn. */
export interface StaleDrawn {
  id: string
  failed: number
  drawn: number
}

/** The line that says which items of a picture are stale; '' for none. It names as many as that of those left out. */
export function staleLine(stale: StaleDrawn[]): string {
  if (stale.length === 0) return ''
  const named = stale.slice(0, MOST_NOT_DRAWN).map(({ id, failed, drawn }) => `${id} (#${failed} failed, #${drawn} drawn)`)
  const more = stale.length > MOST_NOT_DRAWN ? `, and ${stale.length - MOST_NOT_DRAWN} more` : ''
  return `Stale: ${named.join(', ')}${more}`
}

/** The ids of the items a window says it left out of a picture. */
export const leftOut = (given: unknown): ReadonlySet<unknown> =>
  new Set((Array.isArray(given) ? given : []).map((one: unknown) => (one as Partial<NotDrawn> | null)?.id))

export const tooSlow =(view: string): string => `${view} did not give a picture in ${LOOK_TIMEOUT_MS / 1000} s.`

export const notPassedOn = (view: string, why: string): string => `${view} gave no picture ${APP_TITLE} can pass on: ${why}.`

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** The name of the first chunk, which holds the size. */
const IHDR = [0x49, 0x48, 0x44, 0x52]

/** Why an answer is no picture of this size that is passed on; null when it is one. */
export function pictureProblem(answer: unknown, { width, height }: PictureSize): string | null {
  const given = (typeof answer === 'object' && answer !== null ? answer : {}) as Record<string, unknown>
  const { data, mimeType } = given
  if (!(data instanceof Uint8Array) || mimeType !== 'image/png') return 'it is not a PNG'
  if (data.length > MAX_PICTURE_BYTES) return `it is over ${MAX_PICTURE_BYTES / 1024 / 1024} MB`
  const holds = (bytes: number[], from: number): boolean => bytes.every((byte, i) => data[from + i] === byte)
  if (data.length < 24 || !holds(SIGNATURE, 0) || !holds(IHDR, 12)) return 'it is not a PNG'
  const header = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const [wide, high] = [header.getUint32(16), header.getUint32(20)]
  if (wide !== width || high !== height) return `it is ${wide}x${high}, not ${width}x${height}`
  if (given.width !== width || given.height !== height) return `it says it is ${String(given.width)}x${String(given.height)}, not ${width}x${height}`
  return null
}
