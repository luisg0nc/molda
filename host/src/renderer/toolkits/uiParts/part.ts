// The parts of a toolkit's `UiHost` that live beside `uiHost.ts`, one file to an area.

import type { ToolkitState } from '../../../shared/toolkits'

export interface UiPartContext {
  /** The toolkit whose host this is. */
  toolkit: ToolkitState
  /** Throws once the host has been released. */
  check(): void
  /** Holds what stops a listening, so that the release stops it too. Returns the same stop, to be called once. */
  listen(stop: () => void): () => void
}

/** What a piece of the contract that is not built answers. A released host says that it is released, as everywhere. */
export function notBuilt(part: UiPartContext, what: string): never {
  part.check()
  throw new Error(`${what} is not built yet`)
}
