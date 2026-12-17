import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import type { Mark } from '@molda/sdk'
import { ipcMain, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { type Effort, isEffort, MODEL_NAME } from '../shared/chat'
import type { Bridge, OpenResult, RenameResult, SelectionSaid, TrashResult } from '../shared/bridge'
import type { BriefDesk } from './brief/desk'
import type { Builds } from './builds'
import { MOST_RECORDS } from './builds/records'
import { buildSummaries } from './builds/summaries'
import type { CompareAnswer, CompareAsk } from '../shared/compare'
import type { NewProjectSpec } from '../shared/newProject'
import type { ProjectInfo } from '../shared/project'
import { MAX_REF } from '../shared/ref'
import { isChatWidth } from '../shared/chatWidth'
import { type Columns, isAppliesChoice, isPanelKey, isPanelsWidth, isStripKey, MOST_FOLDED_PANELS, MOST_OPEN_STRIPS } from '../shared/columns'
import { displayKept, displayOf, isDisplay } from '../shared/display'
import { isMapZoom } from '../shared/mapZoom'
import { isTheme, type Theme } from '../shared/theme'
import type { AddHow, AddSource } from '../shared/toolkits'
import { type Config, knownArchived, knownEntry, knownWith, knownWithout, knownZoomed, listed } from './known'
import { type ExportsIpcDeps, registerExportsIpc } from './ipc/exports'
import { type FoldersDesk, registerFoldersIpc } from './ipc/folders'
import { registerGoBackIpc } from './ipc/goBack'
import type { IpcSeam } from './ipc/seam'
import { registerSizesIpc, type SizesIpcDesk } from './ipc/sizes'
import { type LibraryIpcDesk, registerLibraryIpc } from './ipc/library'
import { registerShelfIpc, type ShelfDesk } from './ipc/shelf'
import type { GoBackDesk } from './goBack'
import type { Items } from './items'
import type { ItemRemoval } from './itemRemoval'
import type { Jobs } from './jobs'
import type { MarkStore } from './marks'
import type { Notices } from './notices'
import { trashProject } from './trash'
import type { Opened } from './opened'
import { summaries } from './brief/summary'
import type { Pictures } from './pictures'
import type { SceneDesk } from './sceneContent'
import { buildProblems, type ShowAsked, type ShowResolved } from './show'
import { BAD_FROM, type SelectionBook } from './selection'
import { lastConversation } from './sessions/chatlog'
import type { Sessions } from './sessions/manager'
import type { KnownModels } from './sessions/models'
import { storedConversation } from './sessions/resume'
import type { ToolkitsDesk } from './toolkits/room'
import type { ProjectToolkitsDesk } from './toolkits/switches'
import type { Trust } from './trust'
import type { UiCalls } from './uiCalls'
import { listPrompts } from './sessions/prompts'
import type { ViewDesk } from './window'

// The channels the window may ask on (src/preload/index.ts, `shared/bridge.ts`):
//   invoked: projects:known, projects:summaries, projects:open, projects:pickFolder, projects:createWith, projects:rename,
//            projects:pickParent, projects:forget, projects:archive, projects:reveal, projects:trash, projects:close, projects:current, theme:get, theme:set,
//            layout:chatWidth, layout:setChatWidth, layout:columns,
//            layout:setPanelsWidth, layout:setPanelFolded, layout:setApplies, layout:setStripOpen,
//            layout:mapZoom, layout:setMapZoom, layout:display, layout:setDisplay,
//            session:current, session:start, session:trust, session:stop,
//            chat:history, chat:lastConversation, chat:send, chat:interrupt, chat:setModel, chat:setMode,
//            chat:setEffort, chat:models, chat:choice, chat:setChoice,
//            marks:list, marks:add, marks:addOnRef, marks:edit, marks:resolve,
//            brief:list, brief:state, brief:add, brief:edit, brief:remove, brief:adopt, brief:move, brief:answer,
//            brief:chosen, brief:addReferences, brief:checkAgain,
//            links:list, links:add, links:edit, links:removal, links:remove,
//            pictures:list, usage:project, ready:host, ready:homes, scene:content, selection:get, selection:said, selection:set,
//            project:toolkits, project:setToolkit,
//            toolkits:list, toolkits:check, toolkits:setEngineIn, toolkits:add, toolkits:addFrom (under test only), toolkits:remove,
//            toolkits:removeOther, toolkits:cancelDownload,
//            toolkits:action, toolkits:cancelAction,
//            items:list, items:kinds, items:create, items:createFor, items:place, items:removal, items:remove, builds:state, builds:request, builds:cancel, builds:list, builds:compare, builds:away, builds:cancelAway, jobs:list, jobs:cancel, toolkit:call,
//            view:selectShown, view:resolveShow, builds:problems, goBack:plan, goBack:go, sizes:surface, sizes:carry,
//            sizes:checkedBy, sizes:keep, and those of `ipc/exports.ts`,
//            which sends exports:change
//   sent:    chat:answer, view:answer, view:heard, view:looking, toolkits:answer, toolkit:uiState, notices:listen, window:minimize, window:toggleMaximize, window:close
//   to the window: projects:change, session:status, chat:item, chat:meta, chat:capabilities,
//            toolkits:change, toolkits:ask, toolkits:actionLine, toolkits:download, builds:change, builds:awayChange, jobs:change, toolkit:event, scene:changed, selection:change, marks:change, brief:change, links:change, pictures:change, items:change, notices:notice, window:state (whoever makes the window tells it), view:ask (`window.ts`)
// What the window names (a project, a session) is not taken at its word: a project must be the one that is open.

export interface IpcDeps {
  /** The open project. */
  opened: Opened
  /** MOLDA's config, which holds the projects opened before: as it stands, and a way to save it. */
  config: {
    read(): Config
    save(next: Config): void | Promise<void>
  }
  sessions: Sessions
  trust: Pick<Trust, 'accept'>
  models: Pick<KnownModels, 'list'>
  /** Shows a theme: in the page, and behind it (`index.ts`). */
  showTheme(theme: Theme): void
  /** MOLDA's window; null when there is none. */
  window: () => BrowserWindow | null
  /** The dialog for a folder: one to open, or the one a new project goes in. Null when none is chosen. */
  pickFolder: (purpose: 'open' | 'parent') => Promise<string | null>
  /** Whether what MOLDA needs is on this computer. */
  hostReady: () => ReturnType<Bridge['ready']['host']>
  toolkits: ToolkitsDesk
  /** What passes between a toolkit's two sides. */
  uiCalls: Pick<UiCalls, 'call' | 'onSend'>
  scene: Pick<SceneDesk, 'content' | 'onChanged'>
  /** The toolkits of the open project. */
  projectToolkits: ProjectToolkitsDesk
  selection: Pick<SelectionBook, 'get' | 'set' | 'onChange'>
  /** What the next prompt will say of a project's selection (`selectionSaid`). */
  selectionSaid(projectId: string): Promise<SelectionSaid>
  /** What the window answers main, the view it says it shows, and what it lets be shown (`window.ts`). */
  views: Pick<ViewDesk, 'tellLooking' | 'selectShown'> & { takeAnswer(id: unknown, answer: unknown): void; takeHeard(id: unknown): void }
  /** Where a show of the person's goes (`resolveShow`), by the project's file's switches, or why it is refused. */
  resolveShow(project: ProjectInfo, asked: ShowAsked): Promise<ShowResolved>
  /** The marks of the open project. */
  marks: Pick<MarkStore, 'list' | 'add' | 'edit' | 'resolve' | 'onChange'>
  /** A note of the person's on a ref, where main finds it to be drawn (`pinRef.ts`). It rejects with why there is none. */
  pinOnRef(project: ProjectInfo, ref: string): Promise<Mark>
  /** The brief and the links of the open project, as the person's (`brief/desk.ts`). */
  brief: BriefDesk
  /** "What are you making?": makes the project and opens it (`createWith`). It rejects while none is made. */
  createWith(spec: NewProjectSpec): Promise<ProjectInfo>
  pictures: Pick<Pictures, 'list' | 'onChange'>
  notices: Pick<Notices, 'held' | 'onNotice'>
  /** The items of the open project. */
  items: Pick<Items, 'list' | 'makeable' | 'onChange' | 'onShown'>
  /** "New item" of the window's own form (`newItem` of `createFor.ts`): null when the person picked nothing or said no. */
  newItem(project: ProjectInfo, spec: { toolkit: string; kind: string; id: string }): Promise<{ id: string } | null>
  /** A new item a toolkit's UI asks for, made once the person has said yes (`createFor.ts`). */
  createFor(project: ProjectInfo, toolkit: string, spec: unknown): Promise<{ id: string } | null>
  /** The Assembly's Place: puts an item that has no place beside those that are placed (`placeBeside.ts`). */
  placeBeside(project: ProjectInfo, itemId: string): Promise<void>
  /** Removing an item, which the window asks after the person's yes (`itemRemoval.ts`). */
  itemRemoval: Pick<ItemRemoval, 'removal' | 'remove'>
  /** The builds of the open project. */
  builds: Pick<Builds, 'states' | 'request' | 'cancel' | 'onChange' | 'latest' | 'versionOf' | 'whereOf' | 'awayBuilds' | 'onAway'>
  /** Two builds of an item of the open project, and what changed between them. */
  compare(project: ProjectInfo, ask: CompareAsk): Promise<CompareAnswer>
  /** Go back, which is the person's alone. */
  goBack: Pick<GoBackDesk, 'plan' | 'go'>
  /** The sizes the person measures in a view (`sizes.ts`). */
  sizes: SizesIpcDesk
  /** The long jobs of items. */
  jobs: Pick<Jobs, 'running' | 'cancel' | 'onChange'>
  /** What the channels of exports are made with (`ipc/exports.ts`). */
  exports: ExportsIpcDeps
  /** The shelf (`shelf/store.ts`). */
  shelf: ShelfDesk
  /** The libraries of the toolkits (`library/desk.ts`). */
  library: LibraryIpcDesk
  /** The offers for a folder toolkits know (`folders.ts`). */
  folders: FoldersDesk
  /** Renames a known project (`rename.ts`). It rejects with why not. */
  rename(dir: string, name: unknown): Promise<void>
  /** Shows a known project's folder in the file manager (`shell.showItemInFolder`; under test it is kept for a spec to read). */
  reveal(path: string): void
  /** Moves a folder to the system's Trash (`shell.trashItem`; under test it trashes nothing and keeps the path). It rejects where the Trash cannot take it. */
  trash(path: string): Promise<void>
  /** Under test no dialog is shown, and the window may name what a toolkit is added from. */
  underTest: boolean
}

/** How the window asks to add a toolkit: of what it names only an address is taken, and anything else is the folder's dialog. */
function readHow(how: unknown): AddHow {
  const { url } = (typeof how === 'object' && how !== null ? how : {}) as { url?: unknown }
  if (typeof url === 'string') return { url }
  return how === 'file' ? 'file' : 'folder'
}

/** What the specs name to add a toolkit from. */
function readSource(source: unknown): AddSource {
  const { folder, file, url } = (typeof source === 'object' && source !== null ? source : {}) as { folder?: unknown; file?: unknown; url?: unknown }
  if (typeof folder === 'string') return { folder }
  if (typeof file === 'string') return { file }
  if (typeof url === 'string') return { url }
  throw new Error('no source of a toolkit')
}

/** What the window asks to show, and no more of it: a job's problems are the agent's to ask of. Null for what is none. */
function readShow(asked: unknown): ShowAsked | null {
  const { view, ref, problem, build } = (asked ?? {}) as { view?: unknown; ref?: unknown; problem?: unknown; build?: unknown }
  const isName = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_REF
  const isNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1
  if (!isName(view) || (ref !== undefined && !isName(ref))) return null
  const named = { view, ...(ref === undefined ? {} : { ref }) }
  // A build says which list a problem's number is of: with no problem it is not read.
  if (problem === undefined) return named
  if (!isNumber(problem) || (build !== undefined && !isNumber(build))) return null
  return { ...named, problem, ...(build === undefined ? {} : { build }) }
}

export function registerIpc({ opened, config, showTheme, sessions, trust, models, window, pickFolder, hostReady, toolkits, projectToolkits, uiCalls, scene, selection, selectionSaid, views, resolveShow, marks, pinOnRef, brief, createWith, pictures, notices, items, newItem, createFor, placeBeside, itemRemoval, builds, compare, goBack, jobs, exports, shelf, library, folders, rename, reveal, trash, underTest, sizes }: IpcDeps): void {
  const live = (): BrowserWindow | null => {
    const win = window()
    return win && !win.isDestroyed() && !win.webContents.isDestroyed() ? win : null
  }
  /** Sends a message to the window, if there is one to hear it. */
  const broadcast = (channel: string, message: unknown): void => live()?.webContents.send(channel, message)

  /** Only the page of MOLDA's own window is heard: the one local page, and its main frame. */
  const ours = (event: IpcMainEvent | IpcMainInvokeEvent): boolean => {
    const win = live()
    return win !== null && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame
  }
  const handle = (channel: string, listener: (...args: any[]) => unknown): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!ours(event)) throw new Error('not heard')
      return listener(...args)
    })
  }
  const hear = (channel: string, listener: (...args: any[]) => void): void => {
    ipcMain.on(channel, (event, ...args) => {
      if (ours(event)) listener(...args)
    })
  }

  const openProject = (id: unknown): ProjectInfo | undefined => {
    const open = opened.project()
    return open && open.id === id ? open : undefined
  }
  const mustBeOpen = (id: unknown): ProjectInfo => {
    const project = openProject(id)
    if (!project) throw new Error('That project is not open')
    return project
  }

  // The channels that have a file of their own.
  const seam: IpcSeam = { handle, hear, broadcast, openProject, mustBeOpen }
  registerExportsIpc(seam, exports)
  // `shelf.onPreviewsAgain` is of the libraries' pictures too: the one queue makes both.
  registerShelfIpc(seam, shelf, () => listed(config.read().projects))
  registerLibraryIpc(seam, library)
  registerGoBackIpc(seam, goBack)
  registerFoldersIpc(seam, folders)
  registerSizesIpc(seam, sizes)

  /** Saves the config. A save that fails costs the list its newest change, never what the person asked for. */
  const save = async (next: Config): Promise<void> => {
    try {
      await config.save(next)
    } catch (e) {
      console.error(e)
    }
  }

  /** Keeps the model or effort the person chose last for new chats: absent leaves one as it is, null puts it back to their default. */
  const keep = (choice: { model?: string | null; effort?: Effort | null }): Promise<void> => {
    const { agentModel, agentEffort, ...rest } = config.read()
    const model = choice.model === undefined ? agentModel : (choice.model ?? undefined)
    const effort = choice.effort === undefined ? agentEffort : (choice.effort ?? undefined)
    return save({ ...rest, ...(model ? { agentModel: model } : {}), ...(effort ? { agentEffort: effort } : {}) })
  }

  // However a project came to be open or closed, it is remembered and the window is told.
  opened.onChange((project) => {
    const { last: _, ...rest } = config.read()
    void save(project ? { ...rest, projects: knownWith(rest.projects, project.dir, new Date()), last: project.dir } : rest)
    broadcast('projects:change', project)
  })

  // The open project called otherwise is the same one: the window is told its new name, and nothing else of it changes.
  opened.onRename((project) => broadcast('projects:change', project))

  /** A refusal is an answer, in its own words, not a failed call. */
  const opening = async (open: () => Promise<ProjectInfo>): Promise<OpenResult> => {
    try {
      return { ok: true, project: await open() }
    } catch (e) {
      return { ok: false, problem: e instanceof Error ? e.message : String(e) }
    }
  }

  hear('window:minimize', () => live()?.minimize())
  hear('window:toggleMaximize', () => {
    const win = live()
    if (win?.isMaximized()) win.unmaximize()
    else win?.maximize()
  })
  hear('window:close', () => live()?.close())

  handle('theme:get', () => config.read().theme)
  handle('theme:set', (theme: unknown) => {
    if (!isTheme(theme)) throw new Error('That is not a theme')
    showTheme(theme)
    return save({ ...config.read(), theme })
  })

  handle('layout:chatWidth', () => config.read().chatWidth ?? null)
  handle('layout:setChatWidth', (width: unknown) => {
    if (width !== null && !isChatWidth(width)) throw new Error('That is not a width of the chat')
    const { chatWidth: _, ...rest } = config.read()
    return save(width === null ? rest : { ...rest, chatWidth: width })
  })
  handle('layout:columns', (): Columns => {
    const { panelsWidth = null, foldedPanels = [], applies = null, openStrips = [] } = config.read()
    return { panelsWidth, foldedPanels, applies, openStrips }
  })
  handle('layout:setStripOpen', (key: unknown, open: unknown) => {
    if (!isStripKey(key) || typeof open !== 'boolean') throw new Error('That is not a strip')
    const { openStrips = [], ...rest } = config.read()
    const others = openStrips.filter((one) => one !== key)
    const next = (open ? [...others, key] : others).slice(-MOST_OPEN_STRIPS)
    return save(next.length === 0 ? rest : { ...rest, openStrips: next })
  })
  handle('layout:setPanelsWidth', (width: unknown) => {
    if (width !== null && !isPanelsWidth(width)) throw new Error('That is not a width of the panels')
    const { panelsWidth: _, ...rest } = config.read()
    return save(width === null ? rest : { ...rest, panelsWidth: width })
  })
  handle('layout:setPanelFolded', (key: unknown, folded: unknown) => {
    if (!isPanelKey(key) || typeof folded !== 'boolean') throw new Error('That is not a panel')
    const { foldedPanels = [], ...rest } = config.read()
    const others = foldedPanels.filter((one) => one !== key)
    const next = (folded ? [...others, key] : others).slice(-MOST_FOLDED_PANELS)
    return save(next.length === 0 ? rest : { ...rest, foldedPanels: next })
  })
  handle('layout:setApplies', (applies: unknown) => {
    if (applies !== null && !isAppliesChoice(applies)) throw new Error('That is not a way to show what applies')
    const { applies: _, ...rest } = config.read()
    return save(applies === null ? rest : { ...rest, applies })
  })

  handle('layout:display', () => displayOf(config.read().display))
  handle('layout:setDisplay', (display: unknown) => {
    if (!isDisplay(display)) throw new Error('That is not a way to draw a view')
    const { display: _, ...rest } = config.read()
    const kept = displayKept(display)
    return save(kept ? { ...rest, display: kept } : rest)
  })

  handle('layout:mapZoom', (dir: unknown) => knownEntry(config.read().projects, String(dir))?.zoom ?? null)
  handle('layout:setMapZoom', (dir: unknown, zoom: unknown) => {
    if (!isMapZoom(zoom)) throw new Error('That is not a zoom of the Map')
    return save({ ...config.read(), projects: knownZoomed(config.read().projects, String(dir), zoom) })
  })

  handle('projects:known', () => listed(config.read().projects))
  handle('projects:summaries', async () => summaries(await listed(config.read().projects)))
  // A folder the window names is looked at like any other (`projectOf`).
  handle('projects:open', (dir: unknown) => opening(() => opened.open(String(dir))))
  handle('projects:pickFolder', () => pickFolder('open'))
  // Each part of what is asked for is held to its rule by `createWith`.
  handle('projects:createWith', (spec: NewProjectSpec) => opening(() => createWith(spec)))
  handle('projects:pickParent', () => pickFolder('parent'))
  handle('projects:rename', async (dir: unknown, name: unknown): Promise<RenameResult> => {
    try {
      await rename(String(dir), name)
      return { ok: true }
    } catch (e) {
      return { ok: false, problem: e instanceof Error ? e.message : String(e) }
    }
  })
  handle('projects:forget', (dir: unknown) => {
    const { projects, last, ...rest } = config.read()
    const kept = knownWithout(projects, String(dir))
    // The one to open at the next start only while it is still on the list.
    return save({ ...rest, projects: kept, ...(last !== undefined && kept.some((p) => p.dir === last) ? { last } : {}) })
  })
  handle('projects:archive', (dir: unknown, archived: unknown) => {
    if (typeof archived !== 'boolean') throw new Error('Say whether to archive it or put it back.')
    return save({ ...config.read(), projects: knownArchived(config.read().projects, String(dir), archived) })
  })
  // Only a folder on the list is shown.
  handle('projects:reveal', (dir: unknown) => {
    const entry = knownEntry(config.read().projects, String(dir))
    if (entry) reveal(entry.dir)
  })
  // In the open project's turn: no project opens or closes from the first look to the list's change.
  handle('projects:trash', (asked: unknown): Promise<TrashResult> =>
    opened.exclusive(async () => {
      const dir = String(asked)
      const done = await trashProject(dir, {
        known: () => config.read().projects.map((one) => one.dir),
        open: () => opened.project(),
        goingOn: () => builds.awayBuilds().filter((one) => !one.ended),
        trash
      })
      if (!done.ok) return done
      // Off the list as a forget takes it, by the very entry: its folder is gone, so no other name of it would match.
      const { projects, last, ...rest } = config.read()
      const kept = projects.filter((one) => one.dir !== dir)
      await save({ ...rest, projects: kept, ...(last !== undefined && kept.some((p) => p.dir === last) ? { last } : {}) })
      return done
    })
  )
  handle('projects:close', () => opened.close())
  handle('projects:current', () => opened.project())

  handle('session:current', (id: unknown) => {
    const project = openProject(id)
    if (!project) return { running: null, resumable: false }
    return { running: sessions.current(project.id), resumable: sessions.resumable(project) }
  })
  handle('session:start', (id: unknown, opts?: { resume?: unknown }) => sessions.start(mustBeOpen(id), { resume: opts?.resume === true }))
  handle('session:trust', (id: unknown) => trust.accept(mustBeOpen(id).dir))
  handle('session:stop', (sessionId: unknown) => sessions.stop(String(sessionId)))

  handle('chat:history', (sessionId: unknown) => {
    const history = sessions.history(String(sessionId))
    if (!history) throw new Error('That conversation is no longer held')
    return history
  })
  handle('chat:lastConversation', async (id: unknown) => {
    const project = openProject(id)
    const conversation = project ? storedConversation(project.dir) : null
    return project && conversation ? lastConversation(project.dir, conversation) : null
  })
  handle('chat:send', (sessionId: unknown, prompt: { text?: unknown; images?: unknown }) =>
    sessions.send(String(sessionId), { text: String(prompt?.text ?? ''), ...(Array.isArray(prompt?.images) ? { images: prompt.images.map((one: { data?: unknown }) => ({ data: typeof one?.data === 'string' ? one.data : '' })) } : {}) })
  )
  handle('chat:interrupt', (sessionId: unknown) => sessions.interrupt(String(sessionId)))
  // The manager holds each to its rule before the CLI is asked.
  handle('chat:setModel', async (sessionId: unknown, model: string) => {
    await sessions.setModel(String(sessionId), model)
    return keep({ model })
  })
  handle('chat:setMode', (sessionId: unknown, mode: Parameters<Sessions['setMode']>[1]) => sessions.setMode(String(sessionId), mode))
  handle('chat:setEffort', async (sessionId: unknown, effort: Parameters<Sessions['setEffort']>[1]) => {
    await sessions.setEffort(String(sessionId), effort)
    return keep({ effort })
  })
  // What new chats start on, chosen on the start screens: this computer's, kept in the config. null puts one back to the person's default.
  handle('chat:choice', () => {
    const { agentModel, agentEffort } = config.read()
    return { ...(agentModel ? { model: agentModel } : {}), ...(agentEffort ? { effort: agentEffort } : {}) }
  })
  handle('chat:setChoice', (choice: { model?: unknown; effort?: unknown } | null) => {
    const { model, effort } = choice ?? {}
    if (model !== undefined && model !== null && !(typeof model === 'string' && MODEL_NAME.test(model))) throw new Error('That is not a model')
    if (effort !== undefined && effort !== null && !isEffort(effort)) throw new Error('That is not an effort')
    return keep({ model: model as string | null | undefined, effort: effort as Effort | null | undefined })
  })
  handle('chat:models', () => models.list())
  hear('chat:answer', (sessionId: unknown, requestId: unknown, answer: Parameters<Sessions['answer']>[2]) => sessions.answer(String(sessionId), String(requestId), answer))

  // What each prompt of the project took (`sessions/usage.ts`): the turn lines of `.molda/chat/`, read only.
  handle('usage:project', (id: unknown) => {
    const project = openProject(id)
    return project ? sessions.usage(project) : { rows: [] }
  })
  handle('ready:host', () => hostReady())
  handle('ready:homes', async () => [...new Set([homedir(), await realpath(homedir()).catch(() => homedir())])])

  handle('project:toolkits', () => projectToolkits.list())
  handle('project:setToolkit', (id: unknown, on: unknown) => projectToolkits.set(String(id), on === true))
  handle('selection:get', (id: unknown) => selection.get(openProject(id)?.id ?? ''))
  // The book holds what the window names to its rules. `agent` is the one thing the window may not say.
  handle('selection:said', (id: unknown) => selectionSaid(String(id)))
  handle('selection:set', (id: unknown, refs: string[], from: Parameters<SelectionBook['set']>[2], drawn: unknown) =>
    from === 'agent' ? { ok: false, problem: BAD_FROM } : selection.set(String(id), refs, from, drawn)
  )
  selection.onChange((projectId, now) => broadcast('selection:change', { projectId, selection: now }))

  hear('view:answer',(id: unknown, answer: unknown) => views.takeAnswer(id, answer))
  hear('view:heard', (id: unknown) => views.takeHeard(id))
  hear('view:looking', (id: unknown, view: unknown) => {
    const project = openProject(id)
    if (project) views.tellLooking(project.id, view)
  })
  handle('view:selectShown', (id: unknown, ref: unknown) => views.selectShown(mustBeOpen(id).id, ref))
  // A toolkit's UI asks to show something, for the person (`UiHost.show`): what is asked is held to the tool's rules.
  handle('view:resolveShow', async (id: unknown, asked: unknown) => {
    const project = mustBeOpen(id)
    const read = readShow(asked)
    if (!read) return { ok: false, problem: `show takes { view, ref?, problem?, build? }: a view's name, a ref, a problem's number from 1, and the number of the build it is of.` }
    const resolved = await resolveShow(project, read)
    return 'refusal' in resolved ? { ok: false, problem: resolved.refusal } : { ok: true, request: { projectId: project.id, ...resolved.request } }
  })

  handle('marks:list', (id: unknown) => marks.list(openProject(id)?.id ?? ''))
  // The store holds each part to its rule. What the window adds is the person's, whatever it says.
  handle('marks:add', (id: unknown, mark: { item?: unknown; anchor?: unknown; note?: unknown; drawn?: unknown } | undefined) =>
    marks.add(mustBeOpen(id).id, { item: String(mark?.item), anchor: mark?.anchor as Mark['anchor'], note: mark?.note as string, by: 'person', drawn: mark?.drawn as number | undefined })
  )
  handle('marks:addOnRef', (id: unknown, ref: unknown) => pinOnRef(mustBeOpen(id), String(ref)))
  handle('marks:edit', async (id: unknown, markId: unknown, note: unknown) => void (await marks.edit(mustBeOpen(id).id, String(markId), note as string)))
  handle('marks:resolve', async (id: unknown, markId: unknown) => void (await marks.resolve(mustBeOpen(id).id, String(markId))))
  marks.onChange((projectId, now) => broadcast('marks:change', { projectId, marks: now }))

  // Whatever the window asks of the brief is the person's: the desk takes of each call what is the window's to give.
  handle('brief:list', (id: string) => brief.list(id))
  handle('brief:state', (id: string) => brief.state(id))
  handle('brief:add', (id: string, entry: Parameters<BriefDesk['add']>[1]) => brief.add(id, entry))
  handle('brief:edit', (id: string, entryId: unknown, change: Parameters<BriefDesk['edit']>[2]) => brief.edit(id, String(entryId), change))
  handle('brief:remove', (id: string, entryId: unknown) => brief.remove(id, String(entryId)))
  handle('brief:adopt', (id: string, entryId: unknown) => brief.adopt(id, String(entryId)))
  handle('brief:move', (id: string, entryId: unknown, scope: Parameters<BriefDesk['move']>[2]) => brief.move(id, String(entryId), scope))
  handle('brief:answer', (dir: unknown, entryId: unknown, answer: string) => brief.answer(String(dir), String(entryId), answer))
  handle('brief:chosen', (sessionId: unknown, requestId: unknown) => brief.chosen(String(sessionId), String(requestId)))
  handle('brief:addReferences', (id: string, scope: Parameters<BriefDesk['addReferences']>[1], paths: string[]) => brief.addReferences(id, scope, paths))
  handle('brief:checkAgain', (id: string) => brief.checkAgain(id))
  brief.onChange((message) => broadcast('brief:change', message))
  handle('pictures:list', (id: unknown) => pictures.list(String(id)))
  pictures.onChange((message) => broadcast('pictures:change', message))
  handle('links:list', (id: string) => brief.links(id))
  handle('links:add', (id: string, link: Parameters<BriefDesk['addLink']>[1]) => brief.addLink(id, link))
  handle('links:edit', (id: string, linkId: unknown, says: string) => brief.editLink(id, String(linkId), says))
  handle('links:removal', (id: string, linkId: unknown) => brief.removal(id, String(linkId)))
  handle('links:remove', (id: string, linkId: unknown) => brief.removeLink(id, String(linkId)))
  brief.onLinks((message) => broadcast('links:change', message))

  handle('toolkits:list', () => toolkits.list())
  handle('toolkits:check', (id: unknown) => toolkits.check(String(id)))
  handle('toolkits:setEngineIn', (id: unknown, where: unknown, opts: unknown) =>
    toolkits.setEngineIn(String(id), where === 'container' ? 'container' : 'native', { stopBuilds: (opts as { stopBuilds?: unknown } | null)?.stopBuilds === true })
  )
  handle('toolkits:add', (how: unknown) => toolkits.add(readHow(how)))
  // A toolkit is code that runs here: outside a test its folder or file is the one the person chose in the dialog.
  handle('toolkits:addFrom', (source: unknown) => {
    if (!underTest) throw new Error('not heard')
    return toolkits.addFrom(readSource(source))
  })
  handle('toolkits:cancelDownload', (download: unknown) => toolkits.cancelDownload(Number(download)))
  toolkits.onDownload((now) => broadcast('toolkits:download', now))
  handle('toolkits:remove', (id: unknown) => toolkits.remove(String(id)))
  handle('toolkits:removeOther', (id: unknown, dir: unknown) => toolkits.removeOther(String(id), String(dir)))
  handle('toolkits:action', (id: unknown, actionId: unknown) => toolkits.action(String(id), String(actionId)))
  handle('toolkits:cancelAction', (id: unknown) => toolkits.cancelAction(String(id)))
  toolkits.onActionLine((line) => broadcast('toolkits:actionLine', line))
  hear('toolkits:answer', (ask: unknown, yes: unknown) => toolkits.answer(Number(ask), yes === true))
  toolkits.onChange(() => broadcast('toolkits:change', null))
  toolkits.onAsk((question) => broadcast('toolkits:ask', question))

  // A toolkit's UI runs in the window: what it asks and says is held to its rules by whoever takes it.
  handle('toolkit:call', (asked: { id?: unknown; op?: unknown; body?: unknown; pressed?: unknown } | undefined) =>
    uiCalls.call(String(asked?.id), asked?.op as string, asked?.body, asked?.pressed === true)
  )
  hear('toolkit:uiState', (report: unknown) => toolkits.uiState(report))
  uiCalls.onSend((message) => broadcast('toolkit:event', message))

  /** The number of a build, or nothing for what is none. */
  const buildNumber = (value: unknown): number | undefined => (Number.isSafeInteger(value) && (value as number) >= 1 ? (value as number) : undefined)
  handle('scene:content', (id: unknown, itemId: unknown, build: unknown) => scene.content(mustBeOpen(id), String(itemId), buildNumber(build)))
  scene.onChanged((change) => broadcast('scene:changed', change))

  handle('items:list', (id: unknown) => items.list(mustBeOpen(id)))
  handle('items:kinds', (id: unknown) => items.makeable(mustBeOpen(id)))
  // Each part of what is asked for is held to its rule by `create`.
  handle('items:create', (id: unknown, spec: { toolkit?: unknown; kind?: unknown; id?: unknown } | undefined) =>
    newItem(mustBeOpen(id), { toolkit: String(spec?.toolkit), kind: String(spec?.kind), id: String(spec?.id) })
  )
  // A toolkit's UI asks, so the person is asked before anything is made. Main holds the whole of it to its rules.
  handle('items:createFor', (id: unknown, toolkit: unknown, spec: unknown) => createFor(mustBeOpen(id), String(toolkit), spec))
  // The person's click is their yes, as for a new item.
  handle('items:place', (id: unknown, itemId: unknown) => placeBeside(mustBeOpen(id), String(itemId)))
  // What a removal takes with the item, and then the removal itself, which is the person's whatever the window says.
  handle('items:removal', (id: unknown, itemId: unknown) => itemRemoval.removal(mustBeOpen(id), String(itemId)))
  handle('items:remove', (id: unknown, itemId: unknown) => itemRemoval.remove(mustBeOpen(id), String(itemId), { by: 'person' }))
  items.onChange(() => broadcast('items:change', null))
  // A card's line is another: the window lists the items again, and nothing is followed or watched anew.
  items.onShown(() => broadcast('items:change', null))

  handle('builds:state', (id: unknown) => builds.states(openProject(id)?.id ?? ''))
  handle('builds:request', (id: unknown, itemId: unknown) => {
    mustBeOpen(id)
    // Who asked is main's to say, whatever the window sends.
    builds.request(String(itemId), 'request', { by: 'person' })
  })
  // The person's alone: no tool cancels a build. It rejects, in words, for one that cannot be cancelled.
  handle('builds:cancel', (id: unknown, itemId: unknown) => builds.cancel(mustBeOpen(id).id, String(itemId)))
  // Of a project that was closed while its long build went on: the Projects room's Cancel, the person's alone too.
  handle('builds:away', () => builds.awayBuilds())
  handle('builds:cancelAway', (id: unknown, itemId: unknown) => {
    const goesOn = builds.awayBuilds().some((one) => one.projectId === id && one.item === itemId && !one.ended)
    if (!goesOn) throw new Error(`No build of ${String(itemId)} is running.`)
    builds.cancel(String(id), String(itemId))
  })
  // All that is kept of them: the newest few hundred, and the newest good one beside them.
  handle('builds:list', async (id: unknown, itemId: unknown) => {
    const project = mustBeOpen(id)
    const records = builds.latest(String(itemId), MOST_RECORDS + 1)
    // A cause names its turn by the prompt's id: the person knows a prompt by its number and its words, which the chat's
    // logs give.
    const prompts = records.some((one) => one.cause?.turn) ? await listPrompts(project.dir) : []
    return buildSummaries(
      records,
      prompts,
      (number) => builds.versionOf(String(itemId), number),
      (number) => builds.whereOf(String(itemId), number)
    )
  })
  handle('builds:compare', (id: unknown, asked: { item?: unknown; from?: unknown; to?: unknown } | undefined) => {
    const project = mustBeOpen(id)
    const from = buildNumber(asked?.from)
    const to = buildNumber(asked?.to)
    return compare(project, { item: String(asked?.item), ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) })
  })
  handle('builds:problems', (id: unknown, itemId: unknown, number: unknown) => {
    mustBeOpen(id)
    return buildProblems(builds, String(itemId), buildNumber(number) ?? 0)
  })
  builds.onAway(() => broadcast('builds:awayChange', builds.awayBuilds()))
  // Builds are of the open project alone.
  builds.onChange((state) => {
    const project = opened.project()
    if (project) broadcast('builds:change', { projectId: project.id, state })
  })

  handle('jobs:list', (id: unknown) => jobs.running(openProject(id)?.id ?? ''))
  handle('jobs:cancel', (id: unknown, itemId: unknown) => jobs.cancel(mustBeOpen(id).id, String(itemId)))
  // Of a project that has been left, nothing is said: its jobs may still be ending.
  jobs.onChange((projectId) => {
    if (openProject(projectId)) broadcast('jobs:change', { projectId, jobs: jobs.running(projectId) })
  })

  hear('notices:listen', () => {
    for (const notice of notices.held()) broadcast('notices:notice', notice)
  })
  notices.onNotice((notice) => broadcast('notices:notice', notice))

  sessions.on('status', (m) => broadcast('session:status', { sessionId: m.sessionId, status: m.status }))
  sessions.on('item', (m) => broadcast('chat:item', { sessionId: m.sessionId, item: m.item, seq: m.seq }))
  sessions.on('meta', (m) => broadcast('chat:meta', { sessionId: m.sessionId, meta: m.meta, seq: m.seq }))
  sessions.on('capabilities', (m) => broadcast('chat:capabilities', { sessionId: m.sessionId, commands: m.commands, models: m.models, seq: m.seq }))
}
