// The rules of a build's alternates (the SDK's `Alternate`): other contents of an item to look at in its own view. A
// build's answer is held to them, and so is a line of a record's file as it is read. A legend of a content is held to
// its own rules (`legend.ts`), and the files to a build's folder, where they are looked for.

import type { Alternate, BuildRecord } from '@molda/sdk'
import { isSpace } from './space'

export const MOST_ALTERNATES = 8
const MOST_LABEL = 40
/** The rule of a panel's id (`ToolkitManifest.panels`). */
const NAME = /^[a-z][a-z0-9-]*$/

/** An alternate as it is said: what picks it, and what the person reads. */
export type AlternateName = Pick<Alternate, 'name' | 'label'>

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const isLabel = (label: unknown): boolean =>
  typeof label === 'string' && label.trim() !== '' && label.length <= MOST_LABEL && !/[\n\r\p{Zl}\p{Zp}]/u.test(label)

/** What a scene's content has and an alternate's does not. */
const NOT_ITS = ['refs', 'covers']

/** Why this is no content of an alternate, in words that follow its name; null for one that is. */
function contentProblem(content: unknown): string | null {
  if (!isObject(content) || ![content.glb, content.version].every((part) => typeof part === 'string' && part !== '')) {
    return 'with no content of a glb and a version'
  }
  const extra = NOT_ITS.find((field) => content[field] !== undefined)
  if (extra !== undefined) return `with a content that has ${extra}, which an alternate has none of`
  return content.space === undefined || isSpace(content.space) ? null : "with a space that is neither 'mm-z-up' nor 'gltf'"
}

/** Why this is no list of alternates, in words that follow the name of whoever answered it; null for one that is. */
export function alternatesProblem(given: unknown): string | null {
  if (!Array.isArray(given)) return 'answered alternates that are no list'
  if (given.length > MOST_ALTERNATES) return `answered ${given.length} alternates; a build has at most ${MOST_ALTERNATES}`
  const names = new Set<string>()
  for (const one of given as unknown[]) {
    const { name, label, content } = isObject(one) ? one : {}
    if (typeof name !== 'string' || !NAME.test(name) || name === 'scene') {
      return `answered an alternate whose name is not written as a panel's id (small letters, digits or hyphens, a letter first, and not "scene"): ${JSON.stringify(name)}`
    }
    if (names.has(name)) return `answered two alternates named "${name}"`
    names.add(name)
    if (!isLabel(label)) return `answered the alternate "${name}" with a label that is not 1 to ${MOST_LABEL} characters on one line`
    const problem = contentProblem(content)
    if (problem !== null) return `answered the alternate "${name}" ${problem}`
  }
  return null
}

/** The names and labels of the alternates of a record that was held to the rules, in their order. */
export const alternateNames = (record: Pick<BuildRecord, 'alternates'> | undefined): AlternateName[] =>
  (record?.alternates ?? []).map(({ name, label }) => ({ name, label }))
