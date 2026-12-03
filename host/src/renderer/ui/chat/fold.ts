import { type ChatItem, isAppTool, toolLabel } from '../../../shared/chat'
import { isTaskTool } from './taskList'

// A turn of thirty `Read`, `Grep` and `Bash` calls is thirty lines. Three or more calls to one tool, one after
// another, are drawn as one line, "MOLDA · project, 12 calls", as they finish. And once the turn is over, a run of
// three or more of the agent's own tools, whichever they are, is one line too: "Read 3 files, Grep ×2, Bash". Each
// opens to its lines. Only tools that finished fold. Drawing only: the items are the transcript, and folding changes
// none of them.

type Tool = Extract<ChatItem, { kind: 'tool' }>

/** The fewest tools that fold. */
export const FOLD_AT = 3

/**
 * One thing the pane draws: an item as it is, or a run of tools drawn as one line (`items` are all it holds, the tools
 * and the thoughts between them). `same` is there for a run of calls to one tool: how that tool is named, whether it
 * is MOLDA's own, and how many calls there are.
 */
export type Entry =
  | { kind: 'item'; item: ChatItem }
  | { kind: 'fold'; id: string; items: ChatItem[]; label: string; same?: { name: string; own: boolean; calls: number } }

/** Whether a tool may be drawn within a fold: finished, with nothing under it that is not its line (a picture, a context added to it) and no list of tasks. */
function finished(item: ChatItem, under: ReadonlySet<string>): item is Tool {
  return item.kind === 'tool' && item.state === 'done' && item.images.length === 0 && !under.has(item.id) && !isTaskTool(item)
}

/** Whether a tool is one that folds with others, whichever they are: one of those, and the agent's own. */
export function foldable(item: ChatItem, under: ReadonlySet<string>): item is Tool {
  return finished(item, under) && !item.own
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** A tool's name as a fold says it: MOLDA's own as its card does, another server's `mcp__server__tool` as `server · tool`. */
const nameOf = (name: string): string => (isAppTool(name) ? toolLabel(name, undefined) : name.startsWith('mcp__') ? name.slice(5).replace('__', ' · ') : name)

const oneTool = (tools: readonly Tool[]): boolean => tools.every((tool) => tool.name === tools[0].name)

/** What the run did: "MOLDA · project, 12 calls" of one tool, else each tool once, in the order it first came: "Read 3 files, Grep ×2, Bash". */
export function foldLabel(tools: readonly Tool[]): string {
  if (tools.length >= FOLD_AT && oneTool(tools)) return `${nameOf(tools[0].name)}, ${tools.length} calls`
  const counts = new Map<string, number>()
  for (const tool of tools) counts.set(tool.name, (counts.get(tool.name) ?? 0) + 1)
  return [...counts].map(([name, n]) => (name === 'Read' ? `Read ${plural(n, 'file', 'files')}` : n === 1 ? nameOf(name) : `${nameOf(name)} ×${n}`)).join(', ')
}

/**
 * The run that begins at `at` and ends before `before`: to its last tool that `takes`, with the thoughts that are over
 * between them. Nothing when it has fewer than `FOLD_AT` tools.
 */
function runAt(order: readonly ChatItem[], at: number, before: number, takes: (item: ChatItem) => item is Tool): Extract<Entry, { kind: 'fold' }> | undefined {
  if (at >= before || !takes(order[at])) return undefined
  let end = at
  for (let next = at + 1; next < before; next++) {
    const one = order[next]
    if (takes(one)) end = next
    else if (!(one.kind === 'thinking' && !one.streaming)) break
  }
  const items = order.slice(at, end + 1)
  const tools = items.filter((one): one is Tool => one.kind === 'tool')
  if (tools.length < FOLD_AT) return undefined
  const same = oneTool(tools) ? { name: nameOf(tools[0].name), own: tools[0].own, calls: tools.length } : undefined
  return { kind: 'fold', id: items[0].id, items, label: foldLabel(tools), ...(same ? { same } : {}) }
}

/**
 * The items as they are drawn, each run that folds as one entry: before the end of a turn, a run of the agent's own
 * tools; anywhere, a run of calls to one tool (a turn still going on shows its other lines as they come). A thought
 * between two tools of a run is part of it; any other item ends it. `under` is the ids of the items something is drawn
 * under.
 */
export function foldRuns(order: readonly ChatItem[], under: ReadonlySet<string>): Entry[] {
  const lastTurn = order.map((item) => item.kind).lastIndexOf('turn')
  const out: Entry[] = []
  let at = 0
  while (at < order.length) {
    const item = order[at]
    const callsTo =
      (name: string) =>
      (one: ChatItem): one is Tool =>
        finished(one, under) && one.name === name
    const run =
      runAt(order, at, lastTurn, (one): one is Tool => foldable(one, under)) ?? (item.kind === 'tool' ? runAt(order, at, order.length, callsTo(item.name)) : undefined)
    if (run) {
      out.push(run)
      at += run.items.length
      continue
    }
    out.push({ kind: 'item', item })
    at++
  }
  return out
}
