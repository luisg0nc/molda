// What a kind says a face is (`KindDef.surface`): the rules the host holds its answer to. A toolkit's answer is never
// taken at its word, so one that breaks a rule is none at all.

import type { Surface, Vec3 } from '@molda/sdk'

/** How long a kind has to say what face a ref is, in the Timeouts table. */
export const SURFACE_TIMEOUT_MS = 5_000
/** The answers the host keeps at once (by project, item, build, ref and the toolkit's version): the oldest goes past this. */
export const MOST_SURFACES_KEPT = 2000

const MOST_MM = 1e9

const within = (value: unknown): value is number => typeof value === 'number' && Math.abs(value) <= MOST_MM
const isVec3 = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && within(value[0]) && within(value[1]) && within(value[2])
const isDirection = (value: unknown): boolean => isVec3(value) && value.some((one) => one !== 0)

/** Why this is no surface, in a few words; null when it is one. */
export function surfaceProblem(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'it is no surface'
  const { type, at, normal, direction, radius } = value as Record<string, unknown>
  if (type !== 'plane' && type !== 'cylinder') return 'its type is neither plane nor cylinder'
  if (!isVec3(at)) return 'its at is not three numbers within 1e9'
  if (type === 'plane') return isDirection(normal) ? null : 'its normal is not a direction'
  if (!isDirection(direction)) return 'its direction is not a direction'
  return within(radius) && radius > 0 ? null : 'its radius is not a number above 0 and within 1e9'
}

/** A copy of the surface's own fields, or null for what is none, also one that throws as it is read. */
export function surfaceOf(value: unknown): Surface | null {
  try {
    // Read once, into a plain copy, and the rules held to the copy: a getter cannot answer one thing and then another.
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const { type, at, normal, direction, radius } = value as Record<string, unknown>
    const vec = (one: unknown): unknown => (Array.isArray(one) ? [...one] : one)
    const copy = type === 'cylinder' ? { type, at: vec(at), direction: vec(direction), radius } : { type, at: vec(at), normal: vec(normal) }
    return surfaceProblem(copy) === null ? (copy as Surface) : null
  } catch {
    return null
  }
}
