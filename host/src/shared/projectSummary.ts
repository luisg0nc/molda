// What the Projects room shows of each project it knows, as main reads it from the project's folder without opening it.

import type { Entry } from './brief'

/** The most bytes of a project's picture that the room is given. */
export const MAX_PROJECT_PICTURE_BYTES = 512 * 1024

/** An open question of a project, with where it is: the room answers it by the project's folder. */
export interface WaitingQuestion {
  dir: string
  projectName: string
  entry: Entry
  scopeLabel: string
}

export interface ProjectSummary {
  dir: string
  toolkits: string[]
  items: number
  waiting: WaitingQuestion[]
  /** The newest record of any item, from the last line of each `.molda/builds/<item>.jsonl`. */
  lastBuild: { item: string; status: 'ok' | 'failed'; endedAt: string; verdict: string } | null
  /** `.molda/pictures/project.png` as a data URL, at most 512 KB; null for none. */
  picture: string | null
}
