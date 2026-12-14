// Before another project opens in the place of whatever is open, or of nothing: a long build that would go on meanwhile
// and reaches an engine in a container (its toolkit's, or one it uses through `host.use`) may share that engine with the
// project that opens, which would be handed that project's work while mounted with the first. The person is asked, in
// the quit's words with "Open", and a yes ends those builds with no record. Unlike a quit's, a question the window cannot
// take or answer is a no: nothing has to go. A close asks nothing. Who asks is `index.ts`, through `OpenedDeps.mayOpen`.

import { type LeaveQuestion, leaveQuestion, type LostBuild } from './lost'

/** A long build that would go on, with its project and its toolkit. */
export type GoingOn = LostBuild & { projectId: string; toolkit: string }

export interface OpenAskDeps {
  /** The long builds that would go on were this project opened (`Builds.goingOnWith`). */
  goingOnWith(projectId: string): GoingOn[]
  /** Whether the toolkit, or one it uses, runs its engines in a container (`reachesContainer`). */
  reaches(toolkit: string): boolean
  /** Asks the person; it may reject, for a window that cannot take the question or answer it. */
  ask(question: LeaveQuestion): Promise<boolean>
  /** Ends a build with no record (`Builds.cancel`). It throws for one that has ended. */
  cancel(projectId: string, item: string): void
}

/** Whether the project of this id may open: true with nothing to ask, else the person's yes, after which those end. */
export async function mayOpenOver(projectId: string, deps: OpenAskDeps): Promise<boolean> {
  const ending = deps.goingOnWith(projectId).filter((one) => deps.reaches(one.toolkit))
  const question = leaveQuestion(ending, 'open')
  if (!question) return true
  const yes = await deps.ask(question).catch((e: unknown) => (console.error(e), false))
  if (!yes) return false
  for (const one of ending) {
    try {
      deps.cancel(one.projectId, one.item)
    } catch (e) {
      // It has ended meanwhile.
      console.error(e)
    }
  }
  return true
}
