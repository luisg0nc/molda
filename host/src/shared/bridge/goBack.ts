// What the window may ask about Go back: its part of `Bridge`.

/** What going back to a build would do, as it is shown before the person's yes. */
export interface GoBackShown {
  item: string
  to: number
  /** Paths inside the item that would be written. */
  write: string[]
  /** Paths inside the item that would be removed. */
  remove: string[]
  /** Shared files (`KindDef.shared`), by path from the project's folder, that are not as the build had them. Go back leaves them as they are. */
  shared: string[]
  /** Why it cannot be done now, in words; then nothing is done. */
  refusal: string | null
}

/** What the person's yes comes to. */
export type GoBackDone = { ok: true } | { ok: false; refusal: string }

export interface GoBackBridge {
  goBack: {
    /** What going back to build `number` of the item would do. It rejects for a project that is not open. */
    plan(projectId: string, itemId: string, number: number): Promise<GoBackShown>
    /** The person's yes to the plan last shown of the item. What has changed since is refused, in words. */
    go(projectId: string, itemId: string, number: number): Promise<GoBackDone>
  }
}
