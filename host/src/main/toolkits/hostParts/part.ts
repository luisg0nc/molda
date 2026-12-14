// The parts of a toolkit's `MainHost` that live beside `mainHost.ts`, one file to an area: each answers its own piece
// of the contract from what it is handed here.

import type { Frame, ItemInfo, ToolkitManifest } from '@molda/sdk'
import type { ProjectInfo } from '../../../shared/project'
import type { Builds } from '../../builds'
import type { HostParts } from '../mainHost'

/**
 * What a toolkit's host reads of a project: the open one, or, from within the run of a long build that goes on in one that
 * was closed, that one as it was left (`Builds.awayView`).
 */
export interface Reading {
  project: ProjectInfo
  items(): ItemInfo[]
  frame(itemId: string): Frame | null
  builds: Pick<Builds, 'latest' | 'standing' | 'current' | 'out'>
}

export interface PartContext {
  /** Of the toolkit whose host this is. */
  manifest: ToolkitManifest
  /** What the app gives every toolkit's host. */
  parts: HostParts
  /** Throws once the host has been released. */
  check(): void
  /** What is read of the project; null where nothing is. */
  read(project: { id: string } | undefined): Reading | null
  /**
   * Why nothing is given of a project that is not open, in words. Noted on the run of a build of that project, which a
   * failure after it then does not record (`builds/queue.ts`).
   */
  notOpen(project: { id: string } | undefined): string
}

/** What a piece of the contract that is not built answers. A released host says that it is released, as everywhere. */
export function notBuilt(part: PartContext, what: string): never {
  part.check()
  throw new Error(`${what} is not built yet`)
}
