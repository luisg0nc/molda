// What a kind's `build` answered, held to the contract before anything is made of it: what is kept is what the
// contract names and no more, and no more of it than a record should hold. A job's problems are held to the same.

import type { Alternate, BuildAnswer, BuildProblem, BuildRecord, Legend } from '@molda/sdk'
import { z } from 'zod'
import { alternatesProblem } from '../../shared/alternates'
import { legendProblem } from '../../shared/legend'
import { MAX_ANCHOR_DATA } from '../../shared/marks'
import { MAX_REF } from '../../shared/ref'

const VERDICT_LIMIT = 500
export const MOST_PROBLEMS = 100
const MESSAGE_LIMIT = 2000
/** The most characters of a problem's `code`. */
const CODE_LIMIT = 200
/** The most bytes of what a build printed that are kept. */
const OUTPUT_LIMIT = 8192
/** The most bytes of a build's `data`, as JSON. */
const DATA_LIMIT = 64 * 1024

const part = z.string().min(1)
export const problemShape = z.object({
  message: z.string(),
  // One the contract has none of is left out, which makes it an error.
  severity: z.enum(['error', 'warning', 'info']).optional().catch(undefined),
  code: z.string().optional(),
  ref: z.string().optional(),
  at: z.object({ view: z.string().max(MAX_REF), data: z.unknown() }).optional()
})
const sceneShape = z.object({
  glb: part,
  refs: part,
  version: part,
  space: z.enum(['mm-z-up', 'gltf']).optional(),
  // Taken as it comes: its rules are `legendProblem`'s, whose words the failed build says (`legendRefusal`).
  legend: z.custom<Legend>().optional(),
  covers: z.literal(true).optional()
})
const answer = z.object({
  ok: z.boolean(),
  verdict: z.string(),
  problems: z.array(problemShape).optional(),
  scene: sceneShape.nullable().optional(),
  // Taken as they come: their rules are `alternatesProblem`'s, whose words the failed build says (`alternatesRefusal`).
  alternates: z.custom<Alternate[]>().optional(),
  output: z.string().optional(),
  data: z.unknown().optional(),
  // A whole path: its file is looked at once the build has ended (`cardProblem`). Null is none, as absent is.
  card: z.string().nullable().optional()
})

export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, VERDICT_LIMIT)

/** How many problems there are of each severity. One that says none, or none the contract has, is an error. */
export function countsOf(problems: ReadonlyArray<BuildProblem | null>): BuildRecord['counts'] {
  const counts = { error: 0, warning: 0, info: 0 }
  for (const problem of problems) {
    const severity = problem?.severity
    counts[severity === 'warning' || severity === 'info' ? severity : 'error']++
  }
  return counts
}

/** The last bytes of a text, cut between characters. */
function tail(text: string, limit: number): string {
  const bytes = Buffer.from(text)
  let from = Math.max(0, bytes.length - limit)
  while (from < bytes.length && (bytes[from] & 0xc0) === 0x80) from++
  return bytes.toString('utf8', from)
}

/** A value as JSON writes it; undefined for one it cannot. */
function asJson(value: unknown): string | undefined {
  try {
    return JSON.stringify(value)
  } catch {
    // A circle, a big integer, a `toJSON` that throws.
    return undefined
  }
}

/**
 * An answer's `data` as its record keeps it: what JSON makes of it, so that it reads the same here and from the file.
 * `problem` is why it cannot be kept, said of whoever answered it: a record keeps no part of it.
 */
export function readData(data: unknown): { data?: unknown } | { problem: string } {
  if (data === undefined) return {}
  const text = asJson(data)
  if (text === undefined) return { problem: 'answered data that is not JSON' }
  if (Buffer.byteLength(text) > DATA_LIMIT) return { problem: `answered more than ${DATA_LIMIT / 1024} KB of data` }
  return { data: JSON.parse(text) as unknown }
}

/** A problem with no more than a record should hold, and no key that says nothing. */
export function cutProblem({ message, severity, code, ref, at }: z.infer<typeof problemShape>): BuildProblem {
  return {
    message: message.slice(0, MESSAGE_LIMIT),
    ...(severity === undefined ? {} : { severity }),
    ...(code === undefined ? {} : { code: code.slice(0, CODE_LIMIT) }),
    ...(ref === undefined ? {} : { ref }),
    ...(at === undefined ? {} : { at: { view: at.view, data: at.data } })
  }
}

/**
 * The problems as their record keeps them: the data of each place is what JSON makes of it, and is at most what a
 * mark's anchor holds. `problem` is why they cannot be kept, said of whoever answered them.
 */
export function readPlaces(problems: BuildProblem[]): { problems: BuildProblem[] } | { problem: string } {
  const kept: BuildProblem[] = []
  for (const one of problems) {
    if (!one.at) {
      kept.push(one)
      continue
    }
    const text = asJson(one.at.data)
    if (text === undefined) return { problem: "answered a problem whose place's data is not JSON" }
    if (Buffer.byteLength(text) > MAX_ANCHOR_DATA) return { problem: `answered a problem with more than ${MAX_ANCHOR_DATA / 1024} KB of data in its place` }
    kept.push({ ...one, at: { view: one.at.view, data: JSON.parse(text) as unknown } })
  }
  return { problems: kept }
}

/** Why the legend of an answer's scene cannot be taken, as the failed build says it; null for none, and for a good one. */
export function legendRefusal({ scene }: BuildAnswer): string | null {
  if (scene?.legend === undefined) return null
  const problem = legendProblem(scene.legend)
  return problem === null ? null : `The scene's legend ${problem}`
}

/**
 * Why the alternates of an answer cannot be taken, as the failed build says it, of the toolkit called `name`; null for
 * none, and for good ones. Their files are looked for where the scene's are, by whoever knows the build's folder.
 */
export function alternatesRefusal({ scene, alternates }: BuildAnswer, name: string): string | null {
  if (alternates === undefined) return null
  const problem = alternatesProblem(alternates)
  if (problem !== null) return `${name} ${problem}`
  if (alternates.length > 0 && !scene) return `${name} answered alternates with no scene`
  for (const one of alternates) {
    const legend = one.content.legend === undefined ? null : legendProblem(one.content.legend)
    if (legend !== null) return `The legend of the alternate "${one.name}" ${legend}`
  }
  return null
}

/** Alternates as a record keeps them: what the contract names and no more. Those that break a rule are left as they came, to be refused. */
function keptAlternates(given: Alternate[] | undefined): { alternates?: Alternate[] } {
  if (given === undefined) return {}
  if (alternatesProblem(given) !== null) return { alternates: given }
  if (given.length === 0) return {}
  return {
    alternates: given.map(({ name, label, content: { glb, version, space, legend } }) => ({
      name,
      label,
      content: { glb, version, ...(space === undefined ? {} : { space }), ...(legend === undefined ? {} : { legend }) }
    }))
  }
}

/**
 * The answer as it is kept, with the counts of all the problems it had, those past the most that are kept too; null for
 * what is no `BuildAnswer`.
 */
export function readAnswer(value: unknown): { answer: BuildAnswer; counts: BuildRecord['counts'] } | null {
  let read: ReturnType<typeof answer.safeParse>
  try {
    read = answer.safeParse(value)
  } catch {
    return null
  }
  if (!read.success) return null
  const { verdict, problems = [], output, alternates, card, ...rest } = read.data
  const kept: BuildAnswer = {
    ...rest,
    ...(card == null ? {} : { card }),
    ...keptAlternates(alternates),
    verdict: oneLine(verdict),
    problems: problems.slice(0, MOST_PROBLEMS).map(cutProblem),
    ...(output === undefined ? {} : { output: tail(output, OUTPUT_LIMIT) })
  }
  return { answer: kept, counts: countsOf(problems) }
}
