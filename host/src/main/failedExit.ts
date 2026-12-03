// The way out after a failure MOLDA cannot go on from. `app.exit` skips `will-quit`, where a quit ends what runs,
// and an engine leads a process group of its own: what is not ended here outlives the app.

export interface FailedExitDeps {
  /** Each ends something that runs, at once. */
  ends: Array<() => void>
  exit(code: number): void
  log?(e: unknown): void
}

export function failedExit({ ends, exit, log = (e) => console.error(e) }: FailedExitDeps): (e: unknown) => void {
  return (e) => {
    log(e)
    for (const end of ends) {
      try {
        end()
      } catch (why) {
        // A failure early in the start finds some of them not there yet.
        log(why)
      }
    }
    exit(1)
  }
}
