// What an item needs (`KindDef.needs`): the limits the host holds a kind's answer to. A toolkit's answer is never taken
// at its word, so a line that breaks a rule is left out and counted, and a field that breaks one is dropped or cut.

import type { Need } from '@molda/sdk'
import { oneLine } from './library'
import { parseRef } from './ref'
import { cutWords } from './shelf'

/** The lines of one answer that are kept: the rest are counted in `leftOut`. */
export const MOST_NEEDS = 500
/** How long a kind has to say what an item needs, in the Timeouts table. */
export const NEEDS_TIMEOUT_MS = 5_000
/** The answers the host keeps at once (by project, item, build and the toolkit's version): the oldest goes past this. */
export const MOST_NEEDS_KEPT = 500

const KEY = /^[\x21-\x7e]{1,100}$/
const MOST_COUNT = 1e9
const MAX_UNIT = 20
const MAX_NAME = 120
const MAX_WORDS = 2000
const MAX_SUPPLIER = 120
const MAX_URL = 2000
const GROUPS = ['buy', 'order', 'make']

const isKey = (value: unknown): value is string => typeof value === 'string' && KEY.test(value)

/** A string made one line and cut at `most`, or null where nothing is left. */
function line(value: unknown, most: number): string | null {
  if (typeof value !== 'string') return null
  const shown = cutWords(oneLine(value), most)
  return shown === '' ? null : shown
}

/** An http or https address of at most 2000 characters, as it was given; null otherwise. */
function addressOf(value: unknown): string | null {
  if (typeof value !== 'string' || value === '' || value.length > MAX_URL) return null
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

function supplierOf(value: unknown): Need['supplier'] | null {
  if (typeof value !== 'object' || value === null) return null
  const { name, id, url } = value as Record<string, unknown>
  const shown = line(name, MAX_SUPPLIER)
  if (shown === null) return null
  const kept = line(id, MAX_SUPPLIER)
  const address = addressOf(url)
  return { name: shown, ...(kept === null ? {} : { id: kept }), ...(address === null ? {} : { url: address }) }
}

function refOf(ref: unknown, itemId: string, lasting: ((rest: string) => boolean) | undefined): string | null {
  if (typeof ref !== 'string' || lasting === undefined) return null
  const parts = parseRef(ref)
  if (parts === null || parts.item !== itemId || parts.rest === null) return null
  try {
    return lasting(parts.rest) ? ref : null
  } catch {
    return null
  }
}

/** One line of an answer at the limits, or null for a line that is to be left out. */
function needOf(value: unknown, itemId: string, lasting: ((rest: string) => boolean) | undefined): Need | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const given = value as Record<string, unknown>
  const { key, group, count } = given
  if (!isKey(key) || typeof group !== 'string' || !GROUPS.includes(group)) return null
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0 || count > MOST_COUNT) return null
  const name = line(given.name, MAX_NAME)
  if (name === null) return null
  const ref = refOf(given.ref, itemId, lasting)
  const unit = line(given.unit, MAX_UNIT)
  const words = typeof given.words === 'string' && given.words !== '' ? cutWords(given.words, MAX_WORDS) : null
  const supplier = supplierOf(given.supplier)
  return {
    key,
    ...(isKey(given.same) ? { same: given.same } : {}),
    ...(ref === null ? {} : { ref }),
    group: group as Need['group'],
    count,
    ...(unit === null ? {} : { unit }),
    name,
    ...(words === null ? {} : { words }),
    ...(supplier === null || supplier === undefined ? {} : { supplier })
  }
}

/**
 * What a kind answered to `needs`, held to its limits: the lines that break a rule left out, the first of a repeated key
 * kept, at most `MOST_NEEDS` lines, and the rest counted in `leftOut`. `lasting` is the kind's rule for what below the item
 * a ref may name; with none, a line's `ref` is dropped. Null when the answer is no array.
 */
export function readNeeds(
  value: unknown,
  itemId: string,
  lasting?: (rest: string) => boolean
): { needs: Need[]; leftOut: number } | null {
  if (!Array.isArray(value)) return null
  const needs: Need[] = []
  const seen = new Set<string>()
  let leftOut = 0
  for (let at = 0; at < value.length; at++) {
    if (needs.length >= MOST_NEEDS) {
      leftOut += value.length - at
      break
    }
    const need = needOf(value[at], itemId, lasting)
    if (need === null || seen.has(need.key)) {
      leftOut++
      continue
    }
    seen.add(need.key)
    needs.push(need)
  }
  return { needs, leftOut }
}
