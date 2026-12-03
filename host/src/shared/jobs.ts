// A long job that runs on an item, as main tells the window (`main/jobs.ts`).

export interface JobState {
  item: string
  label: string
  startedAt: string
  /** The last line it said; null before it has said one. */
  line: string | null
  /** Its signal has aborted, and it has not ended yet. */
  cancelling: boolean
}
