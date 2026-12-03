// The rules of the toolkits' scene tools (`UiHost.scene.tools`): what one has to be to be registered, what a change of
// its state makes of it, and which of the keys the tools ask for they get.

import type { SceneToolDef, SceneToolState } from '@molda/sdk/ui'
import { KEYS, type KeyRow } from './keys'

/** The most tools a toolkit registers for one kind. */
export const MOST_TOOLS = 12
const MOST_NAME = 40
const OPTIONS = { least: 2, most: 12 }
const TYPES = ['hold', 'switch', 'choice']

/** The rule of a panel's id (`ToolkitManifest.panels`). */
const ID = /^[a-z][a-z0-9-]*$/
const isId = (id: unknown): boolean => typeof id === 'string' && ID.test(id) && id !== 'scene'
const isName = (name: unknown): boolean => typeof name === 'string' && name.trim() !== '' && name.length <= MOST_NAME && !/[\n\r\p{Zl}\p{Zp}]/u.test(name)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Why `def` cannot be registered as a tool of a kind that has the tools of `taken`; null when it can. The icon's file
 * is not looked at: a bad one is no reason to refuse a tool.
 */
export function toolProblem(def: unknown, taken: readonly string[]): string | null {
  if (!isObject(def)) return 'a tool is an object'
  const { id, name, icon, key, type, options, card, changed } = def
  if (!isId(id)) return `a tool's id is written as a panel's: small letters, digits or hyphens, a letter first, and not "scene": ${JSON.stringify(id)}`
  const the = `the tool "${id as string}"`
  if (taken.includes(id as string)) return `${the} is registered once for a kind`
  if (taken.length >= MOST_TOOLS) return `a kind has at most ${MOST_TOOLS} tools`
  if (!isName(name)) return `the name of ${the} is 1 to ${MOST_NAME} characters on one line`
  if (typeof icon !== 'string') return `the icon of ${the} is the path of an SVG file in the toolkit's folder`
  if (key !== undefined && typeof key !== 'string') return `the key of ${the} is a string`
  if (typeof type !== 'string' || !TYPES.includes(type)) return `the type of ${the} is ${TYPES.map((one) => `"${one}"`).join(', ')}`
  if (type !== 'choice' && options !== undefined) return `${the} has options, which only a choice has`
  // A choice may have none: it is not drawn for an item until an offer gives it options.
  if (type === 'choice' && options !== undefined) {
    if (!Array.isArray(options) || options.length < OPTIONS.least || options.length > OPTIONS.most) {
      return `${the} is a choice, which has ${OPTIONS.least} to ${OPTIONS.most} options`
    }
    if (!options.every((one) => isObject(one) && isId(one.id) && isName(one.name))) {
      return `each option of ${the} has an id, written as a panel's, and a name of 1 to ${MOST_NAME} characters on one line`
    }
    if (new Set(options.map((one) => (one as { id: string }).id)).size !== options.length) return `${the} has an option's id twice`
  }
  if (card !== undefined && !(isObject(card) && typeof card.mount === 'function')) return `the card of ${the} has a mount function`
  if (changed !== undefined && typeof changed !== 'function') return `the changed of ${the} is a function`
  return null
}

/** The words of an offer's `off`: 1 to this many characters on one line. */
const MOST_OFF = 120
const OFFER_FIELDS = ['shown', 'off', 'options']

/**
 * Why `offer` breaks a rule of `SceneToolOffer` for a tool of this type; null when it breaks none. `{}` is no offer to
 * refuse, and `null` is the definition back.
 */
export function offerProblem(offer: unknown, type: SceneToolDef['type']): string | null {
  if (!isObject(offer)) return 'an offer is an object, or null'
  const other = Object.keys(offer).find((field) => !OFFER_FIELDS.includes(field))
  if (other !== undefined) return `an offer has no "${other}"`
  const { shown, off, options } = offer
  if (shown !== undefined && shown !== false) return 'shown is false or left out: a tool is shown unless an offer says it is not'
  if (off !== undefined && (typeof off !== 'string' || off.trim() === '' || off.length > MOST_OFF || /[\n\r\p{Zl}\p{Zp}]/u.test(off))) {
    return `off is 1 to ${MOST_OFF} characters on one line`
  }
  if (options !== undefined) {
    if (type !== 'choice') return 'options are of a choice, and this tool is none'
    if (!Array.isArray(options) || options.length < OPTIONS.least || options.length > OPTIONS.most) return `options are ${OPTIONS.least} to ${OPTIONS.most}`
    if (!options.every((one) => isObject(one) && isId(one.id) && isName(one.name))) {
      return `each option has an id, written as a panel's, and a name of 1 to ${MOST_NAME} characters on one line`
    }
    if (new Set(options.map((one) => (one as { id: string }).id)).size !== options.length) return "an option's id is there twice"
  }
  return null
}

export const toolStateAtFirst = (def: Pick<SceneToolDef, 'type' | 'options'>): SceneToolState =>
  def.type === 'choice' && def.options?.[0] ? { active: false, choice: def.options[0].id } : { active: false }

/** The state with the fields of `change` in place of its own. It throws for a change the tool's type has no use for. */
export function toolStateAfter(def: Pick<SceneToolDef, 'id' | 'type' | 'options'>, state: SceneToolState, change: Partial<SceneToolState>): SceneToolState {
  const refuse = (why: string): never => {
    throw new Error(`the tool "${def.id}": ${why}`)
  }
  if (!isObject(change)) refuse('a change of its state is an object')
  const other = Object.keys(change).find((field) => field !== 'active' && field !== 'choice')
  if (other !== undefined) refuse(`its state has no "${other}"`)
  const { active, choice } = change
  if (active !== undefined && typeof active !== 'boolean') refuse('active is true or false')
  if (choice !== undefined) {
    if (def.type !== 'choice') refuse('only a choice has a choice')
    if (!def.options?.some((one) => one.id === choice)) refuse(`it has no option ${JSON.stringify(choice)}`)
  }
  if (def.type === 'choice' && active === true) refuse('a choice is never active')
  return { ...state, ...(active === undefined ? {} : { active }), ...(choice === undefined ? {} : { choice }) }
}

/** Heard where a view is: everywhere, or on a view. */
const IN_A_VIEW: readonly string[] = ['global', 'view']

/** The keys the host has for itself where a tool's key is heard. Every digit is its own too. */
export const hostKeys = (rows: readonly KeyRow[] = KEYS): Set<string> => new Set(rows.filter((row) => IN_A_VIEW.includes(row.scope)).flatMap((row) => row.keys))

/** A key a tool may have, as the table of keys writes it: one character that is no digit and no space. Null for none. */
function keyOf(asked: string): string | null {
  return [...asked].length === 1 && !/[\s\d\p{C}]/u.test(asked) ? asked.toUpperCase() : null
}

/**
 * The keys the tools of one bar get, by their ids, asked in the order given: the first has a key, and the host's are
 * never had. `dropped` are those that asked and got none, each with why.
 */
export function toolKeys<T extends { id: string; key?: string }>(
  tools: readonly T[],
  host: ReadonlySet<string>
): { keys: Map<string, string>; dropped: Array<T & { why: string }> } {
  const keys = new Map<string, string>()
  const taken = new Set<string>()
  const dropped: Array<T & { why: string }> = []
  for (const tool of tools) {
    if (tool.key === undefined) continue
    const key = keyOf(tool.key)
    const why =
      key === null
        ? /^\p{Nd}$/u.test(tool.key)
          ? "every digit is the host's"
          : 'a key is one character'
        : host.has(key)
          ? "the host's own key"
          : taken.has(key)
            ? 'another tool has it'
            : null
    if (why !== null) dropped.push({ ...tool, why })
    else {
      keys.set(tool.id, key!)
      taken.add(key!)
    }
  }
  return { keys, dropped }
}
