// How a 3D view draws, as the person chose it in its Display card: the background, the style of what is in it, and what
// "Only" does with the rest. It is this computer's (config.json), the same in every project and every view, and only
// what differs from the app's is kept. It is about looking: nothing here changes a file of a project.

export const GROUNDS = ['floor', 'pattern', 'plain'] as const
export const STYLES = ['edges', 'shaded', 'see-through', 'wireframe'] as const
export const OTHERS = ['ghosts', 'hidden'] as const

export type Ground = (typeof GROUNDS)[number]
export type DrawStyle = (typeof STYLES)[number]
export type Others = (typeof OTHERS)[number]

export interface Display {
  ground: Ground
  style: DrawStyle
  others: Others
}

export const AS_THE_APP_DRAWS: Display = { ground: 'floor', style: 'edges', others: 'ghosts' }

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {})

const oneOf = <T extends string>(all: readonly T[], value: unknown): value is T => all.includes(value as T)

/** A choice out of whatever a file holds: each field by itself, and one that is not known is the app's. */
export function displayOf(value: unknown): Display {
  const { ground, style, others } = record(value)
  return {
    ground: oneOf(GROUNDS, ground) ? ground : AS_THE_APP_DRAWS.ground,
    style: oneOf(STYLES, style) ? style : AS_THE_APP_DRAWS.style,
    others: oneOf(OTHERS, others) ? others : AS_THE_APP_DRAWS.others
  }
}

/** Whether all three are there and known, as the window has to send them. */
export function isDisplay(value: unknown): value is Display {
  const { ground, style, others } = record(value)
  return oneOf(GROUNDS, ground) && oneOf(STYLES, style) && oneOf(OTHERS, others)
}

/** What is written: the fields that differ from the app's, and undefined where none does. */
export function displayKept(display: Display): Partial<Display> | undefined {
  const differs = Object.entries(display).filter(([key, value]) => AS_THE_APP_DRAWS[key as keyof Display] !== value)
  return differs.length > 0 ? (Object.fromEntries(differs) as Partial<Display>) : undefined
}

/** The background after this one, in the card's order. */
export const nextGroundOf = (ground: Ground): Ground => GROUNDS[(GROUNDS.indexOf(ground) + 1) % GROUNDS.length]!
