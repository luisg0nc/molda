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
  | { picture: { data: Uint8Array; mimeType: 'image/png'; width: number; height: number }; notDrawn?: NotDrawn[]; followers?: string[]; hidden?: string[]; references?: string[]; looking?: string; exploded?: true }
  | { error: string }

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
