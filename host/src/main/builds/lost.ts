// What a quit of MOLDA would lose: the builds of long kinds that run (`KindDef.long`), of the open project and those that
// go on in projects that were left, and the question the person is asked before they go. Pure: who asks, and what a yes
// does, is `quit.ts`'s, and for an open of another project, which ends those of them whose engines run in a container,
// `index.ts`'s. A close of the project loses none: its long builds go on (`Builds.leave`).

import { type BuildProgressNote, type LeaveQuestion, listWords } from '../../shared/builds'
import type { UnderWay } from './queue'

/** A running build of a long kind, which would be lost. */
export interface LostBuild {
  item: string
  number: number
  progress?: BuildProgressNote
}

export type { LeaveQuestion }

/** Of the builds that run or are on their way, those that run and are of long kinds, with what each last said. */
export function lostBuilds(underWay: readonly UnderWay[]): LostBuild[] {
  return underWay.flatMap(({ item, number, startedAt, long, progress }) =>
    startedAt !== null && long ? [{ item, number, ...(progress ? { progress } : {}) }] : []
  )
}

/** `solving, 50%`, or the line alone. */
const doing = ({ line, fraction }: BuildProgressNote): string => (fraction === undefined ? line : `${line}, ${Math.floor(fraction * 100 + 1e-6)}%`)

/** `solve is still building (solving, 50%)`. */
const stillBuilding = ({ item, progress }: LostBuild): string => `${item} is still building${progress ? ` (${doing(progress)})` : ''}`

/** What loses them: a quit of MOLDA, or an open of another project. */
export type Leaving = 'quit' | 'open'

/** The question before a quit, or an open, loses the builds; null when none would be lost. */
export function leaveQuestion(lost: readonly LostBuild[], leaving: Leaving = 'quit'): LeaveQuestion | null {
  if (lost.length === 0) return null
  const verb = leaving === 'quit' ? 'Quit' : 'Open'
  const answers = { accept: verb, cancel: 'Keep building' }
  if (lost.length === 1) return { label: `${stillBuilding(lost[0])}. ${verb} and lose it?`, lines: [], ...answers }
  return {
    label: `${listWords(lost.map(({ item }) => item))} are still building. ${verb} and lose them?`,
    lines: lost.map((one) => `${stillBuilding(one)}.`),
    ...answers
  }
}
