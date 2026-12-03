// The toolkits' scene tools (`UiHost.scene.tools`): those their UI modules registered, how each stands for each item,
// and the one hold the window has in hand. It is all the window's own, kept for the run and never in a file. A toolkit
// is trusted code, but its faults are its own: a `changed` or a listener that throws is logged.

import type { ProjectRef } from '@molda/sdk'
import type { SceneToolDef, SceneToolOffer, SceneToolState, ViewContext } from '@molda/sdk/ui'
import { APP } from '../../shared/app'
import { readCompareView } from '../../shared/compare'
import { pressed } from '../../shared/keys'
import { parseRef } from '../../shared/ref'
import { hostKeys, offerProblem, toolKeys, toolProblem, toolStateAfter, toolStateAtFirst } from '../../shared/sceneTools'
import { startsAsSvg } from '../../shared/svg'
import type { ViewName } from '../../shared/views'
import { markActions } from './marks'
import { navStore } from './nav'
import { selectionStore } from './selection'
import { store } from './store'

/** A tool's icon is under this. */
export const MAX_TOOL_ICON_BYTES = 16 * 1024

/** An item of the open project, as a tool's state and its `changed` are told it. */
export type ToolTarget = { project: ProjectRef; item: ViewContext['item'] }

export interface RegisteredTool {
  toolkit: string
  kind: string
  /** The host's own copy of what was registered. */
  def: SceneToolDef
  /** What the bar draws as a mask; null until the file is read, and for a bad one, whose tool is drawn with its name. */
  icon: string | null
}

type Read = (url: string) => Promise<Response>

/**
 * The icon at `path` of a toolkit's folder, as an address that holds the very bytes that were looked at, or why it is
 * none. The protocol gives only a regular file that is inside the folder wherever its links lead (`main/protocols.ts`).
 */
export async function iconOf(toolkit: string, path: string, read: Read): Promise<{ url: string } | { why: string }> {
  const names = path.split('/').filter((name) => name !== '' && name !== '.')
  if (/^\/|[\\\0]/.test(path) || names.includes('..') || !path.endsWith('.svg')) return { why: "is no path of an .svg file inside the toolkit's folder" }
  try {
    const answer = await read(`${APP.name}-toolkit://${toolkit}/${names.map(encodeURIComponent).join('/')}`)
    if (!answer.ok) return { why: 'could not be read: it has to be a regular file inside the folder' }
    const data = await answer.arrayBuffer()
    if (data.byteLength >= MAX_TOOL_ICON_BYTES) return { why: 'is 16 KB or more' }
    const text = new TextDecoder().decode(data)
    return startsAsSvg(text) ? { url: `data:image/svg+xml,${encodeURIComponent(text)}` } : { why: 'does not start as an SVG' }
  } catch {
    return { why: 'could not be read' }
  }
}

/**
 * The item the person is on, by what they see: an item's page, whichever view of it, and in the Assembly the one item
 * that is selected, when exactly one is. Null for none.
 */
export function itemInHand(view: ViewName, toolkitPage: string | null, selected: readonly string[]): string | null {
  if (toolkitPage !== null || view === 'map' || view === 'brief' || view === 'export' || readCompareView(view)) return null
  if (view !== 'assembly') return view.split('/')[0]!
  const items = new Set(selected.map((ref) => parseRef(ref)?.item))
  return items.size === 1 ? ([...items][0] ?? null) : null
}

interface Held {
  target: ToolTarget
  tool: RegisteredTool
}

let registered: RegisteredTool[] = []
/** By `keyOf`: the state of each tool that is not as it began. */
const states = new Map<string, SceneToolState>()
/** By `keyOf`: what hears one tool's state for one item. */
const hearing = new Map<string, Set<(state: SceneToolState) => void>>()
let held: Held | null = null
let standing: { project: string; item: string } | null = null
/** By scene (`assembly`, or an item's id): the items whose content it draws. */
const scenes = new Map<string, readonly string[]>()
/** The tools whose dropped key has been said. */
const saidDropped = new Set<string>()
const listeners = new Set<() => void>()
let version = 0
/** The changes still to be told, in the order they were made, so that one made while another is told is heard after it. */
const toTell: Array<() => void> = []
let telling = false

/** One tool's state of one item. No name here has a line break. */
const keyOf = ({ project, item }: ToolTarget, tool: string): string => [project.id, item.toolkit, item.kind, item.id, tool].join('\n')

const guarded = (fn: () => void): void => {
  try {
    fn()
  } catch (e) {
    console.error(e)
  }
}

function changed(): void {
  version++
  for (const listener of [...listeners]) guarded(listener)
}

function find({ item }: ToolTarget, toolId: string): RegisteredTool {
  const tool = registered.find((one) => one.toolkit === item.toolkit && one.kind === item.kind && one.def.id === toolId)
  if (!tool) throw new Error(`${item.toolkit} has no tool "${toolId}" for the kind "${item.kind}"`)
  return tool
}

/** What the toolkit said of one tool for one item (`UiHost.scene.tools.state(...).offer`), by `keyOf`. Kept for the run. */
const offers = new Map<string, SceneToolOffer>()

/** How a tool stands for an item: whether the bar draws it, the words that say it is off, and the options a choice has. */
export interface Standing {
  shown: boolean
  /** The toolkit's words for a tool that is dimmed; null for one that is not. */
  off: string | null
  options?: Array<{ id: string; name: string }>
}

function standingOf(target: ToolTarget, tool: RegisteredTool): Standing {
  const offer = offers.get(keyOf(target, tool.def.id))
  const options = tool.def.type === 'choice' ? (offer?.options ?? tool.def.options) : undefined
  // A choice that has no options for an item is not drawn for it.
  const shown = offer?.shown !== false && (tool.def.type !== 'choice' || (options?.length ?? 0) >= 2)
  return { shown, off: shown ? (offer?.off ?? null) : null, ...(options ? { options } : {}) }
}

/** Whether the person may use the tool: it is drawn and not dimmed. */
const usable = ({ shown, off }: Standing): boolean => shown && off === null

const stateOf = (target: ToolTarget, tool: RegisteredTool): SceneToolState => {
  const own = { ...(states.get(keyOf(target, tool.def.id)) ?? toolStateAtFirst(tool.def)) }
  if (tool.def.type !== 'choice') return own
  // The option taken, if it is one of those offered for this item, and else the first of them.
  const { options } = standingOf(target, tool)
  const { choice: _, ...rest } = own
  const choice = options?.find((one) => one.id === own.choice)?.id ?? options?.[0]?.id
  return choice === undefined ? rest : { ...rest, choice }
}

/** Makes the state this, and sets down what is to be told of it. */
function put(target: ToolTarget, tool: RegisteredTool, next: SceneToolState): void {
  const key = keyOf(target, tool.def.id)
  states.set(key, { ...next })
  toTell.push(() => {
    const { project, item } = target
    guarded(() => tool.def.changed?.({ ...next }, { project: { ...project }, item: { ...item } }))
    for (const fn of [...(hearing.get(key) ?? [])]) guarded(() => fn({ ...next }))
  })
}

/** Tells what was set down, once all that goes together has been made so. */
function tell(): void {
  changed()
  if (telling) return
  telling = true
  try {
    while (toTell.length > 0) toTell.shift()!()
  } finally {
    telling = false
  }
}

/** Takes the held tool out of the hand, if there is one. What is to be told of it is told by whoever calls `tell`. */
function release(): boolean {
  const was = held
  if (!was) return false
  held = null
  put(was.target, was.tool, { ...stateOf(was.target, was.tool), active: false })
  return true
}

export const sceneTools = {
  /** How an icon's file is read: for tests. */
  read: ((url) => fetch(url)) as Read,

  /** A tool of a toolkit's for a kind. It throws for what cannot be one. Its icon is read after. */
  register(toolkit: string, kind: string, def: SceneToolDef): void {
    const taken = registered.filter((one) => one.toolkit === toolkit && one.kind === kind).map((one) => one.def.id)
    const problem = toolProblem(def, taken)
    if (problem !== null) throw new Error(`scene.tools.register: ${problem}`)
    // What the toolkit does to what it registered after this changes nothing. Its functions are called on it still.
    const kept: SceneToolDef = {
      id: def.id,
      name: def.name,
      icon: def.icon,
      type: def.type,
      ...(def.key === undefined ? {} : { key: def.key }),
      ...(def.options ? { options: def.options.map(({ id, name }) => ({ id, name })) } : {}),
      ...(def.card ? { card: { mount: def.card.mount.bind(def.card) } } : {}),
      ...(def.changed ? { changed: def.changed.bind(def) } : {})
    }
    const tool: RegisteredTool = { toolkit, kind, def: kept, icon: null }
    registered.push(tool)
    changed()
    void iconOf(toolkit, kept.icon, sceneTools.read).then((read) => {
      if (!registered.includes(tool)) return
      if ('why' in read) return console.warn(`${toolkit}: the icon of its tool "${kept.id}" (${kept.icon}) ${read.why}: the tool is drawn with its name`)
      tool.icon = read.url
      changed()
    })
  },

  /** The tools of a toolkit's kind in their order, each with the key it got, if it asked for one and got it. */
  of(toolkit: string, kind: string): Array<RegisteredTool & { key?: string }> {
    const mine = registered.filter((one) => one.toolkit === toolkit && one.kind === kind)
    const { keys, dropped } = toolKeys(
      mine.map((tool) => ({ id: tool.def.id, key: tool.def.key })),
      hostKeys()
    )
    for (const { id, key, why } of dropped) {
      const said = `${toolkit}\n${kind}\n${id}`
      if (saidDropped.has(said)) continue
      saidDropped.add(said)
      console.warn(`${toolkit}: its tool "${id}" gets no key ${JSON.stringify(key)}: ${why}`)
    }
    return mine.map((tool) => ({ ...tool, ...(keys.has(tool.def.id) ? { key: keys.get(tool.def.id) } : {}) }))
  },

  /** Takes away a toolkit's tools and their states. Its held one is let go first, and it hears that. */
  remove(toolkit: string): void {
    if (held?.tool.toolkit === toolkit) {
      release()
      tell()
    }
    const before = registered.length
    registered = registered.filter((one) => one.toolkit !== toolkit)
    // One that took itself up again as it was let go.
    if (held?.tool.toolkit === toolkit) held = null
    for (const key of [...states.keys()]) if (key.split('\n')[1] === toolkit) states.delete(key)
    for (const key of [...offers.keys()]) if (key.split('\n')[1] === toolkit) offers.delete(key)
    for (const said of [...saidDropped]) if (said.startsWith(`${toolkit}\n`)) saidDropped.delete(said)
    if (registered.length !== before) changed()
  },

  get: (target: ToolTarget, toolId: string): SceneToolState => stateOf(target, find(target, toolId)),

  set(target: ToolTarget, toolId: string, change: Partial<SceneToolState>): void {
    const tool = find(target, toolId)
    const look = standingOf(target, tool)
    if (!look.shown) throw new Error(`the tool "${toolId}" is not shown for ${target.item.id}`)
    if (look.off !== null) throw new Error(`the tool "${toolId}" is off for ${target.item.id}: ${look.off}`)
    const was = stateOf(target, tool)
    const next = toolStateAfter({ ...tool.def, ...(look.options ? { options: look.options } : {}) }, was, change)
    if (next.active === was.active && next.choice === was.choice) return
    if (tool.def.type === 'hold') {
      if (next.active) {
        if (standing?.project !== target.project.id || standing.item !== target.item.id) {
          throw new Error(`the tool "${toolId}" cannot be held for ${target.item.id}, which the person is not on`)
        }
        release()
        held = { target, tool }
        // One tool in the whole window: the host's own is put down.
        markActions.setTool('none')
      } else held = null
    }
    put(target, tool, next)
    tell()
  },

  on(target: ToolTarget, toolId: string, fn: (state: SceneToolState) => void): () => void {
    const key = keyOf(target, find(target, toolId).def.id)
    let heard = hearing.get(key)
    if (!heard) hearing.set(key, (heard = new Set()))
    const mine = (state: SceneToolState): void => fn(state)
    heard.add(mine)
    return () => void heard.delete(mine)
  },

  /** The person's press on a tool, or its key: a hold is taken up or put down, a switch turned, a choice moved on. */
  press(target: ToolTarget, toolId: string): void {
    const { def } = find(target, toolId)
    const standing = sceneTools.standing(target, toolId)
    // A tool that is not drawn has no button, and a dimmed one no key: neither does anything.
    if (!usable(standing)) return
    const now = sceneTools.get(target, toolId)
    if (def.type !== 'choice') return sceneTools.set(target, toolId, { active: !now.active })
    const options = standing.options!
    const at = options.findIndex((one) => one.id === now.choice)
    sceneTools.set(target, toolId, { choice: options[(at + 1) % options.length]!.id })
  },

  /** How a tool stands for an item: whether it is drawn, why it is dimmed, and the options a choice has there. */
  standing: (target: ToolTarget, toolId: string): Standing => standingOf(target, find(target, toolId)),

  /**
   * Says how a tool stands for an item, in place of its definition's; null for the definition back. What the offer
   * makes of the state is one change: a held tool is let go, a switch is turned off and a choice whose option is gone
   * moves to the first, each heard by `changed` and `on`. It throws, and changes nothing, for an offer that breaks a
   * rule of `SceneToolOffer`.
   */
  offer(target: ToolTarget, toolId: string, offer: SceneToolOffer | null): void {
    const tool = find(target, toolId)
    if (offer !== null) {
      const problem = offerProblem(offer, tool.def.type)
      if (problem !== null) throw new Error(`the tool "${toolId}": ${problem}`)
    }
    const key = keyOf(target, toolId)
    const was = stateOf(target, tool)
    // Only what is said: `{}` is the definition back.
    const kept: SceneToolOffer = {
      ...(offer?.shown === false ? { shown: false as const } : {}),
      ...(offer?.off === undefined ? {} : { off: offer.off }),
      ...(offer?.options ? { options: offer.options.map(({ id, name }) => ({ id, name })) } : {})
    }
    if (Object.keys(kept).length === 0) offers.delete(key)
    else offers.set(key, kept)
    const next = stateOf(target, tool)
    if (!usable(standingOf(target, tool))) {
      next.active = false
      if (held && keyOf(held.target, held.tool.def.id) === key) held = null
    }
    if (next.active !== was.active || next.choice !== was.choice) put(target, tool, next)
    tell()
  },

  /**
   * What the toolkit said of a tool for an item of the open project; null where it said nothing. For the Assembly's
   * rows, which draw a switch the way the item's own bar does.
   */
  offerOf(itemId: string, toolId: string): SceneToolOffer | null {
    const project = store.getState().project?.id
    for (const [key, offer] of offers) {
      const [on, , , item, tool] = key.split('\n')
      if (on === project && item === itemId && tool === toolId) {
        return { ...offer, ...(offer.options ? { options: offer.options.map((one) => ({ ...one })) } : {}) }
      }
    }
    return null
  },

  /** The held tool; null for none. */
  held: (): { project: string; item: string; tool: string } | null =>
    held ? { project: held.target.project.id, item: held.target.item.id, tool: held.tool.def.id } : null,

  /** Lets go of the held tool. Says whether there was one. */
  letGo(): boolean {
    if (!release()) return false
    tell()
    return true
  },

  /** The item the person is on from now on. Another one lets go. */
  stand(on: { project: string; item: string } | null): void {
    standing = on
    if (held && (on?.project !== held.target.project.id || on.item !== held.target.item.id)) sceneTools.letGo()
  },

  /**
   * What a scene of the window draws now, and whether it is still reading; null as it goes. A held tool whose item that
   * scene drew and, with nothing more to read, draws no more is let go: nothing would show it held.
   */
  drawn(scene: string, ids: readonly string[] | null, loading = false): void {
    const before = scenes.get(scene)
    if (ids === null) scenes.delete(scene)
    // While it reads, what it drew stands.
    else if (!loading || ids.length > 0) scenes.set(scene, [...ids])
    else return
    changed()
    const item = held?.target.item.id
    if (!loading && ids !== null && item !== undefined && before?.includes(item) && !ids.includes(item)) sceneTools.letGo()
  },
  /** Whether a scene draws an item's content now. */
  draws: (scene: string, item: string): boolean => scenes.get(scene)?.includes(item) === true,

  /** Told of each change of the tools, their states, the one held or what the scenes draw. Returns what stops it. */
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** Another number after each of those changes. */
  version: (): number => version,

  /** As the window began: for tests. */
  reset(): void {
    registered = []
    states.clear()
    offers.clear()
    hearing.clear()
    held = null
    standing = null
    scenes.clear()
    saidDropped.clear()
    listeners.clear()
    toTell.length = 0
    telling = false
    version++
  }
}

// The host's own tool taken up is another tool: the held one is let go.
markActions.onTool((tool) => {
  if (tool !== 'none') sceneTools.letGo()
})

/**
 * Follows where the person is and what they select, and hears Escape on `keys`, the window, from now on. Escape lets go
 * before anything else hears it, so it has to listen before whatever else listens for Escape there; a dialog that has
 * the whole window keeps its own. Returns what stops it.
 */
export function connectSceneTools(keys: EventTarget | null): () => void {
  const follow = (): void => {
    const project = store.getState().project
    const { view, toolkit } = navStore.getState()
    const item = project ? itemInHand(view, toolkit, selectionStore.getState().selection.refs) : null
    sceneTools.stand(project && item !== null ? { project: project.id, item } : null)
  }
  const offs = [navStore.subscribe(follow), selectionStore.subscribe(follow), store.subscribe(follow)]
  follow()
  const escape = (e: Event): void => {
    if (!pressed(e as KeyboardEvent, 'view.leave')) return
    // Such as the sheet of keys, whose Escape puts it away and puts no tool down.
    if (typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]') !== null) return
    if (!sceneTools.letGo()) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  keys?.addEventListener('keydown', escape, true)
  return () => {
    for (const off of offs) off()
    keys?.removeEventListener('keydown', escape, true)
  }
}
