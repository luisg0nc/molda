import type { FullConfig, Reporter, Suite } from '@playwright/test/reporter'
import { e2eAsideLine, summarise } from '../../scripts/lock-words.mjs'

/** At a run's end, one line of how many specs stood aside for an empty lock, in the log and the CI job's summary. */
export default class AsideReporter implements Reporter {
  private suite: Suite | undefined

  onBegin(_config: FullConfig, suite: Suite): void {
    this.suite = suite
  }

  onEnd(): void {
    const tests = this.suite?.allTests() ?? []
    summarise(e2eAsideLine(tests.map((one) => ({ file: one.location.file, annotations: one.annotations }))))
  }

  /** The list reporter beside this one prints the run. */
  printsToStdio(): boolean {
    return false
  }
}
