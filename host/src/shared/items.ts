// A project's items as main tells them and the window shows them.

import type { Frame } from '@molda/sdk'
import type { ToolkitFace } from './toolkits'

export interface ItemState {
  id: string
  /** The id of the toolkit that owns it. */
  toolkit: string
  kind: string
  /** The kind's name as its toolkit has it; the kind itself when the toolkit is not here. */
  kindName: string
  /** Where it stands in the Assembly; null for one that is not placed. */
  frame: Frame | null
  /** The item it is placed with and moves with, whose place `frame` follows; null for one that stands by itself. */
  placedWith: string | null
  /** `true` where its kind draws nothing (`KindDef.drawsNothing`): no 3D view, no place in the Assembly. Absent otherwise. */
  drawsNothing?: true
  /** `true` for a reference (`ItemInfo.reference`): something that exists and is not made here. Absent otherwise. */
  reference?: true
  /** The items of the project its build reads, as its kind says; absent when it reads none. */
  reads?: string[]
  /** The line its kind says for its card (`KindDef.cardLine`), one line of at most 60 characters; absent when there is none. */
  cardLine?: string
  state: 'ready' | 'toolkit-missing' | 'toolkit-failed' | 'toolkit-off' | 'folder-missing'
  /** Its toolkit, as the window draws it; main always says it. One that is not here goes by its id. */
  owner?: ToolkitFace
  /** Why it is not ready, in words for the person. */
  problem?: string
  /** The views of it there are: the app's 3D view first, when its kind has a scene, then the toolkit's. */
  views: Array<{ id: string; name: string }>
  /** The toolkit's panels of its kind, which stand beside its view; absent when there are none. */
  panels?: Array<{ id: string; name: string }>
}

/** What a new item is asked for with. */
export interface ItemSpec {
  toolkit: string
  kind: string
  id: string
}

/**
 * What main asks the window before it makes an item that a toolkit's UI asked for (`view:ask`, kind `confirm`): the
 * window answers `{ yes }`. No line holds the folder of a file the person chose.
 */
export interface ConfirmItemRequest {
  projectId: string
  label: string
  /** The kind, the id, and each value of the input on a line of its own. */
  lines: string[]
  /** Main waits this long for the answer. */
  timeoutMs: number
}

/** The fields of the input a new item of a kind takes, each with what the kind says it is. */
export interface KindInput {
  toolkit: string
  kind: string
  fields: Array<{ name: string; description?: string }>
}

/** A kind a new item can be made of now: its toolkit is loaded and switched on, and it makes its first files. */
export interface MakeableKind {
  toolkit: string
  toolkitName: string
  kind: string
  name: string
  /** Its toolkit, as the window draws it; main always says it. */
  owner?: ToolkitFace
  /**
   * How the New item form makes one: `plain`, with a press and an id; `pick`, after a file the person chooses (the
   * kind's `createPick`); `claude`, a kind that needs more than that, which the form lists as one to ask Claude for.
   */
  how: 'plain' | 'pick' | 'claude'
}
