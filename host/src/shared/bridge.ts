// Everything the renderer may ask of main, and the types both sides share for it. `window.molda` is `Bridge`, as the
// preload script exposes it; its channels are those of `main/ipc.ts`.

import type { ExportsBridge } from './bridge/exports'
import type { FoldersBridge } from './bridge/folders'
import type { GoBackBridge } from './bridge/goBack'
import type { LibraryBridge } from './bridge/library'
import type { ShelfBridge } from './bridge/shelf'
import type { SizesBridge } from './bridge/sizes'
import type { Space } from './space'
import type { AlternateName } from './alternates'
import type { BuildProblem, EntryCheck, EntryScope, Legend, Mark, Ref, Selection } from '@molda/sdk'
import type { Entry, KeptApart } from './brief'
import type { AppliesChoice, Columns } from './columns'
import type { Display } from './display'
import type { LinkState } from './links'
import type { AwayBuild, BuildState } from './builds'
import type { BuildSummary, CompareAnswer, CompareAsk } from './compare'
import type { ChatAnswer, ChatCommand, ChatHistory, ChatItem, ChatMeta, ChatModel, Effort, Mode } from './chat'
import type { PromptPicture } from './chatPicture'
import type { ItemSpec, ItemState, MakeableKind } from './items'
import type { ItemRemovalCounts } from './itemRemoval'
import type { JobState } from './jobs'
import type { NewMark } from './marks'
import type { Notice } from './notice'
import type { NewProjectSpec } from './newProject'
import type { KnownProject, ProjectInfo } from './project'
import type { ProjectSummary } from './projectSummary'
import type { RefMap } from './refMap'
import type { ShowRequest } from './views'
import type { ActionLine, AddHow, AddResult, AddSource, CallResult, ProjectToolkit, ToolkitDownload, ToolkitEvent, ToolkitQuestion, ToolkitState, UiReport } from './toolkits'
import type { Theme } from './theme'
import type { ProjectUsage } from './usage'

/** How a session shows. A chat is the only way: there is no terminal view of a session. */
export type AgentView = 'chat'

export type SessionStatus = 'starting' | 'idle' | 'working' | 'needs_input' | 'exited'

/** What a start answers with: the session as it stands, or why there is none, with what the person may say to that. */
export type StartResult =
  | { sessionId: string; status: SessionStatus }
  | { refused: string; question?: { kind: 'trust'; files: string[] } }

/** A selected ref as a prompt names it: with the label its kind has for it, where one came. */
export interface SaidRef {
  ref: Ref
  label?: string
}

/** What a prompt says of the selection: the refs it names, and how many more it only counts. */
export interface SelectionSaid {
  entries: SaidRef[]
  more: number
}

/** What setting the selection answers with: done, or why none of it is selected, in words. */
export type SelectionResult = { ok: true } | { ok: false; problem: string }

/** Where a show the person asked for goes, or why it is refused, in words. */
export type ShowResolution = { ok: true; request: ShowRequest } | { ok: false; problem: string }

/** What opening or making a project answers with: the project, now open, or why not, in words for the person. */
export type OpenResult = { ok: true; project: ProjectInfo } | { ok: false; problem: string }

/**
 * What the scene draws of an item: its `.glb`, on `molda-project://`, with its ref map; or why it draws nothing, in
 * words that follow the item's name. A new `version` is new content, at a new address.
 */
/** `empty`: nothing is wrong, the item has nothing built to draw. */
/** `build`, for a kind that builds, is the number of the build the content is of. */
export type ContentAnswer =
  | { ok: true; glb: string; refs: RefMap; version: string; space?: Space; covers?: true; legend?: Legend; build?: number; alternates?: AlternateAnswer[] }
  | { ok: false; problem: string; empty?: true }

/** An alternate of the build a content is of: where its `.glb` is, with no ref map, or why it cannot be drawn. */
export type AlternateAnswer = AlternateName & ({ ok: true; glb: string; version: string; space?: Space; legend?: Legend } | { ok: false; problem: string })

/** What answering a question answers with: the entry as answered, or why not, in words for the person. */
export type AnswerResult = { ok: true; entry: Entry } | { ok: false; refusal: string }

/** What renaming a project answers with: done, or why not, in words for the person. */
export type RenameResult = { ok: true } | { ok: false; problem: string }
/** What "Move to Trash…" answers: done, or why not in words for the person; nothing is changed then. */
export type TrashResult = { ok: true } | { ok: false; problem: string }

/** Each area with a file of its own, in `bridge/`, adds its part. */
export interface Bridge extends ExportsBridge, ShelfBridge, LibraryBridge, GoBackBridge, FoldersBridge, SizesBridge {
  /** The platform the app runs on, as Node names it (`process.platform`). The window asks it in `state/platform.ts`. */
  platform: 'linux' | 'darwin' | 'win32' | string
  window: {
    minimize(): void
    toggleMaximize(): void
    close(): void
    onState(cb: (s: { maximized: boolean }) => void): () => void
  }
  theme: {
    /** The setting. */
    get(): Promise<Theme>
    /** Shows it at once and saves it. */
    set(theme: Theme): Promise<void>
  }
  /** How the window is laid out on this computer, the same for every project but for the Map's zoom. */
  layout: {
    /** The chat column's width the person chose; null while it is the default (`shared/chatWidth.ts`). */
    chatWidth(): Promise<number | null>
    /** Saves it; null goes back to the default. */
    setChatWidth(width: number | null): Promise<void>
    /** What the person chose of an item's page, its columns and its strip (`shared/columns.ts`). */
    columns(): Promise<Columns>
    /** Saves the panels' width; null goes back to the default. */
    setPanelsWidth(width: number | null): Promise<void>
    /** Saves a panel as folded or open, by its `panelKey`. */
    setPanelFolded(key: string, folded: boolean): Promise<void>
    /** Saves whether "Applies here" is folded; null lets the room decide. */
    setApplies(applies: AppliesChoice | null): Promise<void>
    /** Saves whether the strip of builds is open for a kind of item, by its `stripKey`. */
    setStripOpen(key: string, open: boolean): Promise<void>
    /** How a 3D view draws, as the person chose it (`shared/display.ts`). */
    display(): Promise<Display>
    /** Saves it, whole; what is as the app draws is not kept. */
    setDisplay(display: Display): Promise<void>
    /** The zoom of the Map of the known project in this folder; null where it is 100 % (`shared/mapZoom.ts`). */
    mapZoom(dir: string): Promise<number | null>
    /** Saves it beside that project's entry; a folder that is not known keeps none. */
    setMapZoom(dir: string, zoom: number): Promise<void>
  }
  projects: {
    known(): Promise<KnownProject[]>
    /** What the room shows of each known project, in the order of `known`: read from its folder, with nothing opened. */
    summaries(): Promise<ProjectSummary[]>
    /** Opens a folder, ending the session of the project that was open. One that is refused leaves that one open. */
    open(dir: string): Promise<OpenResult>
    /** "Open a folder": the dialog; null when the person chooses none. */
    pickFolder(): Promise<string | null>
    /**
     * The one way a project starts: makes the folder `<parent>/<name>` with those toolkits on, the words and the files
     * as its brief's first entries, opens it, and starts its chat with the words. What goes wrong once it is made is
     * told as a notice.
     */
    createWith(spec: NewProjectSpec): Promise<OpenResult>
    /** "New project": the dialog for where to put it; null when the person chooses none. */
    pickParent(): Promise<string | null>
    /** Calls a known project `name`: its `molda.json`'s name is written. Its folder keeps its own (`main/rename.ts`). */
    rename(dir: string, name: string): Promise<RenameResult>
    /** Takes a folder off the list. Nothing of the folder is touched. */
    forget(dir: string): Promise<void>
    /** Puts a known project off the wall of the room into "Archived", or back. Nothing of the folder is touched. */
    archive(dir: string, archived: boolean): Promise<void>
    /** Shows a known project's folder in the file manager. */
    reveal(dir: string): Promise<void>
    /**
     * Moves a known project's folder to the system's Trash, after the person's yes, and takes it off the list. It is
     * refused in words for the open project, a link and a folder that is not known or not there.
     */
    trash(dir: string): Promise<TrashResult>
    /** False when the person kept the project open, as when a long build of it would have been lost. */
    close(): Promise<boolean>
    current(): Promise<ProjectInfo | null>
    onChange(cb: (p: ProjectInfo | null) => void): () => void
  }
  /** The open project. */
  project: {
    /** The toolkits there are, then those switched on in the project that are not here. */
    toolkits(): Promise<ProjectToolkit[]>
    /** Writes the project's file. `restart`: a session runs, and gets the change only when the next one starts. */
    setToolkit(id: string, on: boolean): Promise<{ restart: boolean }>
  }
  session: {
    /** The project's running session, if any, and whether a conversation can be resumed. */
    current(projectId: string): Promise<{ running: { sessionId: string; status: SessionStatus } | null; resumable: boolean }>
    /** Starts Claude Code in the project's folder; answers with the session already running there, if any. */
    start(projectId: string, opts?: { resume?: boolean }): Promise<StartResult>
    /** The person said to start the chat in a folder that has Claude Code settings of its own: remembered in MOLDA's own data. */
    trust(projectId: string): Promise<void>
    stop(sessionId: string): Promise<void>
    onStatus(cb: (m: { sessionId: string; status: SessionStatus }) => void): () => void
  }
  chat: {
    /** Everything the window needs to draw a session, whenever it asks; readable also after it ended, until another starts. */
    history(sessionId: string): Promise<ChatHistory>
    /** The end of the conversation the project's next session would resume, or null when there is none. */
    lastConversation(projectId: string): Promise<{ items: ChatItem[]; at: string | null } | null>
    /** `images`: the pictures of the prompt, as the window brought them under what is sent (`chatPicture.ts`); refused in words, with nothing sent, for more than 8, a type that is no PNG, JPEG or WebP, and a size over it. */
    send(sessionId: string, prompt: { text: string; images?: PromptPicture[] }): Promise<void>
    /** Answers a request of the agent's. The tool runs with the input it asked with; only the answers of `AskUserQuestion` are taken from the window. */
    answer(sessionId: string, requestId: string, answer: ChatAnswer): void
    interrupt(sessionId: string): Promise<void>
    /** For this session only, as the next two: the person's settings are not written. */
    setModel(sessionId: string, model: string): Promise<void>
    setMode(sessionId: string, mode: Mode): Promise<void>
    setEffort(sessionId: string, effort: Effort): Promise<void>
    /** The models a session can be started on before it has said its own. */
    models(): Promise<ChatModel[]>
    /** The model and effort new chats start on: this computer's, kept when one is chosen (none is the person's own default). */
    choice(): Promise<{ model?: string; effort?: Effort }>
    /** Keeps a choice made before a session exists. Absent leaves one as it is; null puts it back to the person's default. */
    setChoice(choice: { model?: string | null; effort?: Effort | null }): Promise<void>
    /** An item of the transcript was added or changed. One whose `seq` is not above that of the history asked for before holds nothing new. */
    onItem(cb: (m: { sessionId: string; item: ChatItem; seq: number }) => void): () => void
    onMeta(cb: (m: { sessionId: string; meta: ChatMeta; seq: number }) => void): () => void
    onCapabilities(cb: (m: { sessionId: string; commands: ChatCommand[]; models: ChatModel[]; seq: number }) => void): () => void
  }
  usage: {
    /** The prompts of the project with what their turns took (the CLI's numbers, kept in the chat logs), and the median cost of a prompt. Read only. */
    project(projectId: string): Promise<ProjectUsage>
  }
  selection: {
    /** What is selected in the project; nothing for one that is not open. */
    get(projectId: string): Promise<Selection>
    /**
     * Takes the place of the whole selection, for the scene, a view or the person: `agent` is not the window's to say.
     * `drawn` is, by item, the build the window drew where the refs were picked.
     */
    set(projectId: string, refs: Ref[], from: Selection['from'], drawn?: Record<string, number>): Promise<SelectionResult>
    /** What the next prompt will say of the selection, in the words of each ref's kind; nothing for a project that is not open. */
    said(projectId: string): Promise<SelectionSaid>
    /** Each selection set, by whoever set it, and each one main clears. */
    onChange(cb: (m: { projectId: string; selection: Selection }) => void): () => void
  }
  view: {
    /** What main asks of the window: each question is answered once, by its id. */
    onAsk(cb: (question: { id: number; kind: string; request: unknown }) => void): () => void
    /** The answer to a question; `{ error }` refuses it, in words. */
    answer(id: number, answer: unknown): void
    /** The window has the question and shows it: said at once, for one main must know is shown (`heardMs`). */
    heard(id: number): void
    /** The window shows this view of the open project from now on. */
    looking(projectId: string, view: string): void
    /** Selects, as Claude's, a ref Claude asked to be shown selected, now that it is shown. */
    selectShown(projectId: string, ref: Ref): Promise<SelectionResult>
    /** Where a show of the person's goes, by the rules of the agent's `show`. It rejects for a project that is not open. */
    resolveShow(projectId: string, asked: { view: string; ref?: Ref; problem?: number }): Promise<ShowResolution>
  }
  /** The marks of the project that is open. What is refused rejects with why, in words for the person. */
  marks: {
    /** A new note of the person's on a ref, a draft with no words yet, pinned in the middle of what the 3D view draws of it. */
    addOnRef(projectId: string, ref: Ref): Promise<Mark>
    /** All of them, oldest first; none for a project that is not open. */
    list(projectId: string): Promise<Mark[]>
    /** A new pin of the person's: a draft, which goes with the next prompt. */
    add(projectId: string, mark: NewMark): Promise<Mark>
    /** Another note for a draft. */
    edit(projectId: string, id: string, note: string): Promise<void>
    resolve(projectId: string, id: string): Promise<void>
    /** Each change, with all of them as they stand. */
    onChange(cb: (m: { projectId: string; marks: Mark[] }) => void): () => void
  }
  /**
   * The brief of the project that is open. What is asked here is the person's. What is refused rejects with why, in
   * words for the person.
   */
  brief: {
    /** All of its entries, oldest first; none for a project that is not open. */
    list(projectId: string): Promise<Entry[]>
    /**
     * How many entries of the file are kept and not shown, with them counted apart by why when there are any, and why
     * the file is not written, if it is not.
     */
    state(projectId: string): Promise<{ kept: number; refusal: string | null; apart?: KeptApart }>
    add(projectId: string, entry: { kind: 'words' | 'requirement' | 'decision'; scope: EntryScope; text: string; check?: EntryCheck }): Promise<Entry>
    edit(projectId: string, id: string, change: { text?: string; check?: EntryCheck | null }): Promise<Entry>
    remove(projectId: string, id: string): Promise<void>
    /** "Make it yours". */
    adopt(projectId: string, id: string): Promise<Entry>
    /** A question to another scope, Claude's too, without taking it over. */
    move(projectId: string, id: string, scope: EntryScope): Promise<Entry>
    /** By the project's folder, so the Projects room answers any. */
    answer(dir: string, id: string, answer: string): Promise<AnswerResult>
    /** The answers a list has given to a request of the agent's that still waits, by question text: its card shows them chosen. */
    chosen(sessionId: string, requestId: string): Promise<Record<string, string>>
    /** Files the person dropped, by their paths (`files.pathOf`). It rejects with why those that were not added were not. */
    addReferences(projectId: string, scope: EntryScope, paths: string[]): Promise<Entry[]>
    checkAgain(projectId: string): Promise<void>
    /** Each change, with all the entries as they stand. */
    onChange(cb: (m: { projectId: string; entries: Entry[] }) => void): () => void
  }
  /** The links between the items of the project that is open. */
  links: {
    list(projectId: string): Promise<LinkState[]>
    add(projectId: string, link: { a: string; b: string; says: string }): Promise<LinkState>
    edit(projectId: string, id: string, says: string): Promise<LinkState>
    /** What a removal would take with it, to be said before the yes. */
    removal(projectId: string, id: string): Promise<{ entries: number; claudes: number }>
    /** The link and all its entries. */
    remove(projectId: string, id: string): Promise<void>
    /** Each change, with all the links as they stand. */
    onChange(cb: (m: { projectId: string; links: LinkState[] }) => void): () => void
  }
  /** The small pictures of the open project, under its `.molda/pictures/`. */
  pictures: {
    /** Those of items that are there, by item id, each with its version; none for a project that is not open. */
    list(projectId: string): Promise<Record<string, string>>
    /** One was written: an item's (`<item>.png`), or with `item` null the project's. `version` is another for another picture. */
    onChange(cb: (m: { projectId: string; item: string | null; version: string }) => void): () => void
  }
  files: {
    /** Where a file the person dropped or chose is on this computer; '' for one that is nowhere. */
    pathOf(file: File): string
  }
  items: {
    /** The items of the project, which must be the one that is open, each as it stands now. */
    list(projectId: string): Promise<ItemState[]>
    /** The kinds a new item can be made of now. */
    kinds(projectId: string): Promise<MakeableKind[]>
    /**
     * "New item". For a kind that starts from nothing the person's click is their yes; for one with a `createPick`
     * main asks for the file in the system's dialog, then asks the person. Null: they picked nothing or said no. It
     * rejects with why none was made, in words for them.
     */
    create(projectId: string, spec: ItemSpec): Promise<{ id: string } | null>
    /**
     * A new item a toolkit's UI asks for (`UiHost.items.create`), which main holds to its rules. Main asks for the
     * file `pick` names in the system's dialog, then asks the person (`view.onAsk`, kind `confirm`). Null: they said
     * no, or picked nothing. It rejects in words.
     */
    createFor(projectId: string, toolkit: string, spec: unknown): Promise<{ id: string } | null>
    /** "Place": puts an item that has no place beside those that are placed. It rejects in words for the person. */
    place(projectId: string, itemId: string): Promise<void>
    /** What removing the item would take with it (its links, the entries on them), to be said before the yes. */
    removal(projectId: string, itemId: string): Promise<ItemRemovalCounts>
    /**
     * Takes the item and its links out of `molda.json`, and the entries on them out of the brief, after the person's
     * yes. Its folder and files stay. It rejects in words for them.
     */
    remove(projectId: string, itemId: string): Promise<void>
    /** The items, or how one stands, may be another. */
    onChange(cb: () => void): () => void
  }
  builds: {
    /** How each item of the open project that builds stands; none for a project that is not open. */
    state(projectId: string): Promise<BuildState[]>
    /** Each change of one. */
    onChange(cb: (m: { projectId: string; state: BuildState }) => void): () => void
    /** "Rebuild": as if the item's sources had changed. */
    request(projectId: string, itemId: string): Promise<void>
    /**
     * "Cancel", of a long build that runs: it leaves no record, and none follows until something it is built from
     * changes. It rejects, in words, when no build of the item runs or the one that does is not long.
     */
    cancel(projectId: string, itemId: string): Promise<void>
    /** All that is kept of the item's builds, newest first: the Map's build list. */
    list(projectId: string, itemId: string): Promise<BuildSummary[]>
    /** Two builds of an item, and what changed between them. It answers once the kind's `diff` has, which has 30 s. */
    compare(projectId: string, ask: CompareAsk): Promise<CompareAnswer>
    /** The problems of one build of an item, as its record numbers them. It rejects for a build with no record. */
    problems(projectId: string, itemId: string, number: number): Promise<BuildProblem[]>
    /**
     * The long builds that go on in projects that were closed, and those that have ended since, until each project is
     * opened again: what the Projects room shows on their cards.
     */
    away(): Promise<AwayBuild[]>
    /** Each change of them, with all as they stand. */
    onAway(cb: (builds: AwayBuild[]) => void): () => void
    /** "Cancel" of one that goes on in a project that was closed: no record. It rejects, in words, when none runs. */
    cancelAway(projectId: string, itemId: string): Promise<void>
  }
  /** The long jobs of items. */
  jobs: {
    /** Those that run in the open project, oldest first; none for a project that is not open. */
    list(projectId: string): Promise<JobState[]>
    /** Aborts the signal of the item's job. */
    cancel(projectId: string, itemId: string): Promise<void>
    /** Each change, with all that run as they stand. */
    onChange(cb: (m: { projectId: string; jobs: JobState[] }) => void): () => void
  }
  ready: {
    /** What this computer has of what MOLDA needs, and whether the command of the agent is another than Claude Code's own. */
    host(): Promise<{ claude: boolean; agentReplaced: boolean }>
    /** The person's home folder, by each path it goes by: what the window shows with `~` (`shared/homePath.ts`). */
    homes(): Promise<string[]>
  }
  toolkits: {
    /** The toolkits there are, loaded or not, by name. */
    list(): Promise<ToolkitState[]>
    /** "Check again". */
    check(id: string): Promise<void>
    /** The button of a check's action. It answers once the action has started; one at a time for a toolkit. */
    action(id: string, actionId: string): Promise<void>
    /** Aborts the signal of the toolkit's action under way. */
    cancelAction(id: string): Promise<void>
    /**
     * Where the toolkit's engines run on this computer. A change while one of its builds runs is refused with the items
     * that build, unless `stopBuilds` says the person said yes to stopping them.
     */
    setEngineIn(id: string, where: 'native' | 'container', opts?: { stopBuilds?: boolean }): Promise<{ ok: true } | { ok: false; problem: string; building?: string[] }>
    /** Each line an action says, as it says it. The list holds them too (`ToolkitState.action`). */
    onActionLine(cb: (line: ActionLine) => void): () => void
    /**
     * "Add a toolkit": main's dialog for a folder or an archive, or the https address the person typed, then the
     * question (`onAsk`). Null: cancelled.
     */
    add(how: AddHow): Promise<AddResult | null>
    /** Under test only, where no dialog is shown: `add` for this source. Refused otherwise. */
    addFrom(source: AddSource): Promise<AddResult | null>
    /** How a download of an archive goes, and that it is over. */
    onDownload(cb: (now: ToolkitDownload) => void): () => void
    /** Cancels the download of this number: its `add` answers null. */
    cancelDownload(download: number): Promise<void>
    /** Added ones only. Its environment and every project's files are left alone. */
    remove(id: string): Promise<void>
    /** An added folder that is not the one in use, by `ToolkitState.others`. */
    removeOther(id: string, dir: string): Promise<void>
    /** The list, or the readiness of one in it, has changed. */
    onChange(cb: () => void): () => void
    /** The question asked before a toolkit is added: the window asks it in its own page, and answers. */
    onAsk(cb: (question: ToolkitQuestion) => void): () => void
    answer(ask: number, yes: boolean): void
  }
  /** What the toolkits' UI modules, which run in the window, need of main. */
  toolkitUi: {
    /**
     * What a toolkit's UI asks its main side (`host.call`). A refusal is an answer, not a failed call. `pressed`: it was
     * made in the handler of the person's own act (`renderer/state/press.ts`), with the browser's transient activation.
     */
    call(id: string, op: string, body: unknown, pressed?: boolean): Promise<CallResult>
    /** How a toolkit's UI module stands. */
    report(report: UiReport): void
    /** What the main side of a toolkit sends its UI. */
    onEvent(cb: (m: ToolkitEvent) => void): () => void
  }
  scene: {
    /** What the scene draws of an item of the open project; with `build`, what that build of it drew. */
    content(projectId: string, itemId: string, build?: number): Promise<ContentAnswer>
    /** The content of this item has changed: whoever draws it asks `content` again. */
    onChanged(cb: (m: { projectId: string; itemId: string }) => void): () => void
  }
  notices: {
    /** What main has to tell the person, those said before this call too. One may come more than once, with the same id. */
    onNotice(cb: (notice: Notice) => void): () => void
  }
}
