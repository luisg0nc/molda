// What a toolkit's checks come to, as main and the window both judge it. The checks are those the readiness book keeps
// (`main/toolkits/readiness.ts`): it leaves `waitsFor` only on one that waits, with no circle, and `setup` only on one
// that failed and has a button.

import { APP_TITLE } from './app'
import type { CheckState } from './toolkits'

/** What the agent is to tell the person of first-run steps: the buttons to press, and where. */
export function pressWords(steps: readonly CheckState[]): string {
  const buttons = [...new Set(steps.flatMap((one) => (one.action ? [`"${one.action.label}"`] : [])))]
  return `ask the person to press ${buttons.join(' and ')} in ${APP_TITLE}'s Toolkits room`
}

/** The check this one waits for; undefined for one that waits for none. */
export function waitingFor(check: CheckState, checks: readonly CheckState[]): CheckState | undefined {
  return check.waitsFor === undefined ? undefined : checks.find((one) => one.id === check.waitsFor)
}

/** The check at the end of this one's chain, which waits for none: itself where it waits for none. */
export function rootOf(check: CheckState, checks: readonly CheckState[]): CheckState {
  let at = check
  for (let next = waitingFor(at, checks); next; next = waitingFor(at, checks)) at = next
  return at
}

/**
 * What stands in the way of a toolkit, each once: of every required check that failed, the end of its chain. That is
 * the check itself where it waits for none, and it may be an optional one.
 */
export function blockers(checks: readonly CheckState[]): CheckState[] {
  return [...new Set(checks.filter((one) => !one.ok && !one.optional).map((one) => rootOf(one, checks)))]
}

/** The first-run steps of a toolkit that is not set up yet: what stands in its way, when all of it is such a step. */
export function setupSteps(checks: readonly CheckState[]): CheckState[] | null {
  const found = blockers(checks)
  return found.length > 0 && found.every((one) => one.setup) ? found : null
}
