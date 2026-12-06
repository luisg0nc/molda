/** A project: a folder, as the app has it open. */
export interface ProjectInfo {
  /** `p` and 12 hex characters of a hash of the folder's real path: one URL segment, whatever the path is. */
  id: string
  /** The folder's real path. */
  dir: string
  name: string
}

/** A project MOLDA has opened before, as the Projects room lists it. */
export interface KnownProject {
  dir: string
  name: string
  /** When it was opened last, as `Date.toISOString` writes it. */
  openedAt: string
  /** The folder is not there any more, or is not a folder: it stays listed until the person forgets it. */
  missing: boolean
  /** The person put it off the wall of the Projects room, into "Archived". Opening it brings it back. */
  archived: boolean
}
