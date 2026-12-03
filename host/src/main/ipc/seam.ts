// What the channels of one area, in a file of its own beside this one, are registered with. `ipc.ts` makes it, so that
// every channel is held to the same rule: only the page of MOLDA's own window is heard.

import type { ProjectInfo } from '../../shared/project'

export interface IpcSeam {
  /** A channel the window invokes. */
  handle(channel: string, listener: (...args: any[]) => unknown): void
  /** A channel the window only sends on. */
  hear(channel: string, listener: (...args: any[]) => void): void
  /** Sends to the window, if there is one. */
  broadcast(channel: string, message: unknown): void
  /** The open project of this id, if it is the one that is open. */
  openProject(id: unknown): ProjectInfo | undefined
  /** The same, and a throw when it is not. */
  mustBeOpen(id: unknown): ProjectInfo
}
