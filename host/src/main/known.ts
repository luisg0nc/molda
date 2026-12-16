// The projects MOLDA has opened, the newest first: what the Projects room lists. They are kept in MOLDA's own config,
// never in a project. This holds the list as a value and says what may be read into it; whoever owns the config
// file reads and writes it.

import { realpathSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import type { KnownProject } from '../shared/project'
import { folderName } from '../shared/projectName'
import { nameIn } from './nameIn'
import { type Effort, isEffort, MODEL_NAME } from '../shared/chat'
import { isChatWidth } from '../shared/chatWidth'
import { type AppliesChoice, isAppliesChoice, isPanelKey, isPanelsWidth, isStripKey, MOST_FOLDED_PANELS, MOST_OPEN_STRIPS } from '../shared/columns'
import { type Display, displayKept, displayOf } from '../shared/display'
import { isMapZoom } from '../shared/mapZoom'
import { type Theme, themeOf } from '../shared/theme'

export const MAX_KNOWN = 200

/**
 * What the config file holds: the projects opened, the newest first, the one to open again at the next start, the theme,
 * the chat's width on this computer, what the person chose of an item's columns (`shared/columns.ts`) and of how a 3D
 * view draws (`shared/display.ts`), each absent while it is the default, and the shelf's folder, absent while it is the one in MOLDA's data (`paths.ts`, `shelfDir`).
 * `requireSandbox` is written by hand alone: with it MOLDA quits where the window's sandbox is off (`sandbox.ts`).
 */
export interface Config {
  /**
   * Each with the zoom of its Map where that is not 100 % (`shared/mapZoom.ts`), and `archived` where the person put it
   * off the wall of the Projects room: written only as true and taken out to clear. Opening it puts it back (`knownWith`).
   */
  projects: Array<{ dir: string; openedAt: string; zoom?: number; archived?: true }>
  last?: string
  theme: Theme
  chatWidth?: number
  panelsWidth?: number
  foldedPanels?: string[]
  applies?: AppliesChoice
  openStrips?: string[]
  display?: Partial<Display>
  shelf?: string
  /** The model and effort the person chose last, for new chats on this computer (never a project's); absent is their own default. */
  agentModel?: string
  agentEffort?: Effort
  /**
   * Where each toolkit's engine runs on this computer, by toolkit id: only `container` is written, and a toolkit with
   * none runs its engine here (`toolkits/container.ts`). Kept for an id with no toolkit loaded.
   */
  engineIn?: Record<string, 'container'>
  requireSandbox?: true
}

/** A toolkit's id, by the SDK's rule, so that no key of `engineIn` is anything else. */
const TOOLKIT_ID = /^[a-z][a-z0-9-]{1,30}$/

/** The entries of `engineIn` that are whole; null where none is. */
function engineInOf(value: unknown): Record<string, 'container'> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const kept = Object.entries(value).filter(([id, where]) => TOOLKIT_ID.test(id) && where === 'container')
  return kept.length > 0 ? (Object.fromEntries(kept) as Record<string, 'container'>) : null
}

/** A relative path would be read from wherever MOLDA itself was started. */
const wholePath = (value: unknown): value is string => typeof value === 'string' && isAbsolute(value)

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {})

/** A config out of whatever the file holds: what is not whole is left out. */
export function configOf(value: unknown): Config {
  const file = record(value)
  const projects: Config['projects'] = []
  const seen = new Set<string>()
  for (const entry of Array.isArray(file.projects) ? file.projects : []) {
    const { dir, openedAt, zoom, archived } = record(entry)
    if (!wholePath(dir) || typeof openedAt !== 'string' || seen.has(dir)) continue
    seen.add(dir)
    projects.push({ dir, openedAt, ...(isMapZoom(zoom) ? { zoom } : {}), ...(archived === true ? { archived: true as const } : {}) })
    if (projects.length === MAX_KNOWN) break
  }
  const foldedPanels = [...new Set((Array.isArray(file.foldedPanels) ? file.foldedPanels : []).filter(isPanelKey))].slice(-MOST_FOLDED_PANELS)
  const openStrips = [...new Set((Array.isArray(file.openStrips) ? file.openStrips : []).filter(isStripKey))].slice(-MOST_OPEN_STRIPS)
  const engineIn = engineInOf(file.engineIn)
  const display = displayKept(displayOf(file.display))
  return {
    projects,
    ...(wholePath(file.last) ? { last: file.last } : {}),
    theme: themeOf(file.theme),
    ...(isChatWidth(file.chatWidth) ? { chatWidth: file.chatWidth } : {}),
    ...(isPanelsWidth(file.panelsWidth) ? { panelsWidth: file.panelsWidth } : {}),
    ...(foldedPanels.length > 0 ? { foldedPanels } : {}),
    ...(isAppliesChoice(file.applies) ? { applies: file.applies } : {}),
    ...(openStrips.length > 0 ? { openStrips } : {}),
    ...(display ? { display } : {}),
    ...(wholePath(file.shelf) ? { shelf: file.shelf } : {}),
    ...(typeof file.agentModel === 'string' && MODEL_NAME.test(file.agentModel) ? { agentModel: file.agentModel } : {}),
    ...(isEffort(file.agentEffort) ? { agentEffort: file.agentEffort } : {}),
    ...(engineIn ? { engineIn } : {}),
    ...(file.requireSandbox === true ? { requireSandbox: true as const } : {})
  }
}

/** What two paths of one folder have in common: its real path, or the path as it is written where there is no folder to ask. */
function sameAs(dir: string): string {
  try {
    return realpathSync(dir)
  } catch {
    return resolve(dir)
  }
}

/** The list without a folder, by whichever of its paths it is named. */
export function knownWithout(list: Config['projects'], dir: string): Config['projects'] {
  const gone = sameAs(dir)
  return list.filter((one) => sameAs(one.dir) !== gone)
}

/** The entry of a folder, by whichever of its paths it is named; undefined for one that is not on the list. */
export function knownEntry(list: Config['projects'], dir: string): Config['projects'][number] | undefined {
  const wanted = sameAs(dir)
  return list.find((one) => sameAs(one.dir) === wanted)
}

/** The list with a folder's Map at this zoom, 1 taken out of its entry; a folder that is not on it is not put on. */
export function knownZoomed(list: Config['projects'], dir: string, zoom: number): Config['projects'] {
  const entry = knownEntry(list, dir)
  return list.map((one) => {
    if (one !== entry) return one
    const { zoom: _, ...rest } = one
    return zoom === 1 ? rest : { ...rest, zoom }
  })
}

/** The list with a folder's entry archived or put back, `archived` taken out of it to clear; a folder that is not on it is not put on. */
export function knownArchived(list: Config['projects'], dir: string, archived: boolean): Config['projects'] {
  const entry = knownEntry(list, dir)
  return list.map((one) => {
    if (one !== entry) return one
    const { archived: _, ...rest } = one
    return archived ? { ...rest, archived: true as const } : rest
  })
}

/** The list with a folder opened at `now`: it comes first, is there once, is on the wall again, and the oldest beyond `MAX_KNOWN` go. */
export function knownWith(list: Config['projects'], dir: string, now: Date): Config['projects'] {
  const zoom = knownEntry(list, dir)?.zoom
  return [{ dir, openedAt: now.toISOString(), ...(zoom === undefined ? {} : { zoom }) }, ...knownWithout(list, dir)].slice(0, MAX_KNOWN)
}

/**
 * The list as the Projects room shows it, each named as its `molda.json` does (`nameIn`). A folder that is gone is said
 * to be missing, and stays until it is forgotten.
 */
export function listed(list: Config['projects']): Promise<KnownProject[]> {
  return Promise.all(
    list.map(async ({ dir, openedAt, archived }) => {
      const missing = !(await stat(dir).then(
        (s) => s.isDirectory(),
        () => false
      ))
      return { dir, name: missing ? folderName(dir) : await nameIn(dir), openedAt, missing, archived: archived === true }
    })
  )
}
