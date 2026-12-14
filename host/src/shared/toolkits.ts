// What the app knows of a toolkit, as main tells it and the window shows it.

import type { ReadinessCheck, ToolkitIcon, ToolkitManifest } from '@molda/sdk'

/**
 * A toolkit's icon as the window draws it: the files of it that are good, each served by
 * `molda-toolkit://<id>/<path>`. `stamp` is another for each read of the files, so the window asks for them anew.
 */
export type ShownIcon = ToolkitIcon & { id: string; stamp: number }

/** What the window draws a toolkit by: its name, and its icon where it has a good one. */
export interface ToolkitFace {
  name: string
  icon?: ShownIcon
}

/** A check as it was answered. `optional`: its toolkit named it so, and its failure alone leaves the toolkit ready. */
export type CheckState = ReadinessCheck & { optional?: true }

/** Whether what a toolkit needs on this computer is there. `needs`: a check that is not optional fails. */
export type Readiness = { state: 'unknown' | 'checking' | 'ready' | 'needs' | 'no-answer'; checks: CheckState[]; at?: string }

/** The most lines kept of what a readiness action says. */
export const MOST_ACTION_LINES = 200

/** A readiness action: the one under way, or the last one that ran, with what it said. */
export interface ActionState {
  /** The action's id. */
  id: string
  /** The id of the check whose button it was. */
  check: string
  running: boolean
  /** How many lines it has said, those no longer kept too. */
  said: number
  /** The last of them, at most `MOST_ACTION_LINES`. */
  lines: string[]
}

/** A line an action has just said: its `n`th, counted from 1. */
export interface ActionLine {
  id: string
  actionId: string
  line: string
  n: number
}

export interface ToolkitState {
  /**
   * The manifest's id. One that could not be taken (no readable manifest, or an id that is another's) goes by its
   * folder's name, with `~2` and so on after it where that is already someone's id: no two states have one id.
   */
  id: string
  name: string
  version: string
  description: string
  /** Its folder. */
  dir: string
  /** It comes with the app. */
  builtIn: boolean
  /** Its manifest says that a new project starts with it switched off. */
  startsOff?: boolean
  /** `blocked`: something it depends on is missing or did not load. */
  status: 'loaded' | 'failed' | 'blocked'
  /** Why it is not loaded; one line for each thing that is wrong. */
  problem?: string
  items: Array<{ kind: string; name: string }>
  dependsOn: string[]
  /** Of one whose manifest names good icon files, loaded or not. */
  icon?: ShownIcon
  /** One line for each thing left out of its manifest, or of its icon, none of which stops it. */
  manifestWarnings?: string[]
  /** The full names of its tools. */
  tools: string[]
  /** Its sub-agents that are whole. */
  agents: Array<{ name: string; description: string; model: string }>
  /** One line for each sub-agent file refused. */
  agentProblems: string[]
  readiness: Readiness
  /**
   * The other folders that hold a toolkit of this id, none of which runs, best first. `why` says which each is and why
   * it is left out, such as `1.0.0 came with MOLDA; 1.1.0, added, is in use`. None of them has a state of its own.
   * `dir`, its folder, is what an added one is removed by.
   */
  others?: Array<{ version: string; builtIn: boolean; dir: string; why: string }>
  /** Of a loaded toolkit that has run one. */
  action?: ActionState
  /** Where a loaded toolkit's engines run on this computer, and whether it may be chosen (Since SDK 1.2). */
  engine?: ToolkitEngine
  /** The UI module the window loads: only a loaded toolkit whose manifest names one has it. */
  uiModule?: {
    /** The manifest's `ui`, a path inside the toolkit. */
    path: string
    /** The manifest's `views`: the only ones the module may register. */
    views: ToolkitManifest['views']
    /** The manifest's `panels`, in the same way. */
    panels: ToolkitManifest['panels']
    /** Which start of the toolkit this is: another one is loaded anew. */
    start: number
  }
  /** How that module stands, once the window has said. */
  ui?: UiState
}

export interface UiState {
  state: 'loaded' | 'failed'
  /** Why it failed. */
  problem?: string
}

/** What the window tells of a toolkit's UI module: of one start of it. */
export interface UiReport {
  id: string
  start: number
  ui: UiState
}

/** What a toolkit's UI is answered when it asks its main side. */
export type CallResult = { ok: true; value: unknown } | { ok: false; problem: string }

/** What a toolkit's main side sends its UI. */
export interface ToolkitEvent {
  id: string
  event: string
  body: unknown
}

export type ToolkitLight = 'ok' | 'warn' | 'fail' | 'wait'

/** A toolkit as the open project has it: one there is, or one switched on in its file that is not here. */
export interface ProjectToolkit {
  id: string
  name: string
  /** Switched on in the project's file. */
  on: boolean
  /** How it stands, in the words of the `project` tool; `not found` for one that is not here. */
  state: string
  /** The light the window draws for that: `wait` while nothing is known yet. */
  light: ToolkitLight
  icon?: ShownIcon
  /**
   * Only while the chat that runs holds something else than the file: `next`, switched on since it began, so the next
   * chat gets it; `kept`, switched off since, and the chat keeps its tools until it ends.
   */
  chat?: 'next' | 'kept'
}

/** Where a toolkit is added from: a folder or an archive on this computer, each by its path, or an archive's https address. */
export type AddSource = { folder: string } | { file: string } | { url: string }

/** How the window asks to add one: main's own dialog for a folder or an archive, or the address the person typed. */
export type AddHow = 'folder' | 'file' | { url: string }

/** What the person is asked before a toolkit is added. `ask` is what an answer names the question by. */
export interface ToolkitQuestion {
  ask: number
  id: string
  name: string
  version: string
  /** Where it came from: the folder's or the file's path, or the address without its query. */
  from: string
  /** Of an archive: the SHA-256 of the bytes that are added. */
  sha256?: string
  /** What its files add up to. */
  bytes: number
  /** The version of the added copy it takes the place of. */
  replaces?: string
  /**
   * The copy of its id that runs now and would be stopped, with its builds and jobs. `replaced`: it is the one replaced;
   * else this one goes ahead of it.
   */
  stops?: { version: string; builtIn: boolean; replaced: boolean }
  /** Of one that would be kept and not run: the copy that would be chosen over it. */
  behind?: { version: string; builtIn: boolean }
  icon?: ShownIcon
}

/**
 * How far a download of an archive is, or that it is over. `download` is its number, which a cancel names, and `from`
 * the address as the question says it.
 */
export type ToolkitDownload = { download: number; from: string; bytes: number; total?: number } | { download: number; over: true }

/** What adding a toolkit answers with; null where the person chose nothing, or said no. */
export type AddResult = { ok: true; id: string } | { ok: false; problem: string }

/**
 * Where a toolkit's engines run on this computer. `offers`: its manifest has an image for this platform, so the person
 * may choose. `runtime`: the Docker or Podman found, of which none is said where nothing offers one. `megabytes`: about
 * how much the image is to download, where the manifest says.
 */
export interface ToolkitEngine {
  offers: boolean
  where: 'native' | 'container'
  runtime: 'docker' | 'podman' | null
  megabytes?: number
}
