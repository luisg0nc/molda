// What a quit of MOLDA or a close of its project would lose: the builds of long kinds that run (`KindDef.long`), and
// the question the person is asked before they go. Pure: who asks, and what a yes does, is `quit.ts`'s and `opened.ts`'s.

import { type BuildProgressNote, type LeaveQuestion, listWords } from '../../shared/builds'
import type { UnderWay } from './queue'

/** A running build of a long kind, which would be lost. */
export interface LostBuild {
  item: string
  number: number
  progress?: BuildProgressNote
}

/** A quit of MOLDA, or a close of the project. */
export type Leaving = 'quit' | 'close'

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

/** The question before the builds are lost; null when none would be. */
export function leaveQuestion(lost: readonly LostBuild[], leaving: Leaving): LeaveQuestion | null {
  if (lost.length === 0) return null
  const verb = leaving === 'quit' ? 'Quit' : 'Close'
  const answers = { accept: verb, cancel: 'Keep building' }
  if (lost.length === 1) return { label: `${stillBuilding(lost[0])}. ${verb} and lose it?`, lines: [], ...answers }
  return {
    label: `${listWords(lost.map(({ item }) => item))} are still building. ${verb} and lose them?`,
    lines: lost.map((one) => `${stillBuilding(one)}.`),
    ...answers
  }
}
