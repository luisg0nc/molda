// The parts of a toolkit's `MainHost` that live beside `mainHost.ts`, one file to an area: each answers its own piece
// of the contract from what it is handed here.

import type { ToolkitManifest } from '@molda/sdk'
import type { HostParts } from '../mainHost'

export interface PartContext {
  /** Of the toolkit whose host this is. */
  manifest: ToolkitManifest
  /** What the app gives every toolkit's host. */
  parts: HostParts
  /** Throws once the host has been released. */
  check(): void
}

/** What a piece of the contract that is not built answers. A released host says that it is released, as everywhere. */
export function notBuilt(part: PartContext, what: string): never {
  part.check()
  throw new Error(`${what} is not built yet`)
}
