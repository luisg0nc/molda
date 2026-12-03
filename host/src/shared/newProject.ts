// What a new project is made with, and which toolkits it starts with.

import type { ToolkitState } from './toolkits'

export interface NewProjectSpec {
  /** The folder the project's own is made in. */
  parent: string
  name: string
  /** What the person is making: the brief's first entry, and the chat's first prompt. */
  words: string
  /** The ids of the toolkits switched on. */
  toolkits: string[]
  /** The whole paths of the files that are the brief's first references. */
  files: string[]
}

/**
 * The toolkits that come with the app for whoever writes toolkits, and are in no package of it: a new project starts
 * with them off. The app's own setting, since a manifest says nothing of it.
 */
export const DEVELOPMENT_TOOLKITS: readonly string[] = ['example']

/** Whether a new project starts with this toolkit on if it is ready: one that comes with the app and is not for development. */
export const mayStartOn = ({ id, builtIn, status }: ToolkitState): boolean => builtIn && status === 'loaded' && !DEVELOPMENT_TOOLKITS.includes(id)

/** Whether it starts on, as it stands now. */
export const startsOn = (toolkit: ToolkitState): boolean => mayStartOn(toolkit) && toolkit.readiness.state === 'ready'
