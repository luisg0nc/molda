import { existsSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { app, BrowserWindow, dialog, Menu, nativeImage, type NativeImage, nativeTheme, protocol, shell } from 'electron'
import { APP, APP_TITLE, envName, toolName, WM_CLASS } from '../shared/app'
import type { CompareAnswer, CompareAsk } from '../shared/compare'
import type { LookAnswer } from '../shared/look'
import type { ProjectInfo } from '../shared/project'
import type { Theme } from '../shared/theme'
import { Checker, newestGood } from './brief/checks'
import { briefDesk } from './brief/desk'
import { briefPrompt } from './brief/promptLine'
import { Questions } from './brief/questions'
import { answerElsewhere, BriefStore } from './brief/store'
import { Builds } from './builds'
import { awayEndedWords } from '../shared/builds'
import { type LeaveQuestion, leaveQuestion, lostBuilds } from './builds/lost'
import { mayOpenOver } from './builds/openAsk'
import { followGoodBuilds } from './builds/followed'
import { SessionBuilds } from './builds/hold'
import { sharedRead } from './builds/sources'
import { CardAsks } from './cardAsks'
import { CardLines } from './cardLines'
import { Carry, type StampDeps } from './carry'
import { compareBuilds } from './compare'
import { openConfig } from './configStore'
import { failedExit } from './failedExit'
import { firstPaint, followTheme, frameOptions, MIN_WINDOW, windowSize } from './frame'
import { GoBackDesk } from './goBack'
import { readItemSource, SourceEdits } from './sourceEdit'
import { HostDomain, lookingLine } from './hostDomain'
import { startHttp } from './http'
import { testSwitches } from './testGraphics'
import { registerIpc } from './ipc'
import { createFor, newItem } from './createFor'
import { Exporter } from './exports/run'
import { SavedExports } from './exports/saved'
import { ExportStore } from './exports/store'
import { Folders } from './folders'
import { Items } from './items'
import { Jobs } from './jobs'
import { applyLoginPath } from './loginPath'
import { macMenuTemplate } from './macMenu'
import { ItemRemoval } from './itemRemoval'
import { Links } from './links'
import { MarkStore, marksLine } from './marks'
import { type OfferedCheck, registerBriefTools } from './mcp/briefTools'
import { exportTools } from './mcp/exportTools'
import { registerHostTools } from './mcp/hostTools'
import { ToolRegistry } from './mcp/registry'
import { mountMcp } from './mcp/server'
import { libraryTool } from './mcp/libraryTool'
import { shelfTools } from './mcp/shelfTools'
import { LibraryDesk } from './library/desk'
import { librariesOf } from './library/registry'
import { goodBuild, NeedsDesk } from './needs'
import { SizesDesk } from './sizes'
import { forgetWhenReadinessChanges } from './previews/again'
import { PREVIEWS, WORKING } from './previews/cache'
import { Previews } from './previews/queue'
import { DRAW_TIMEOUT_MS, type DrawRequest, PREVIEW_SIZE } from '../shared/preview'
import { ShelfStore } from './shelf/store'
import { recognizersOf } from './toolkits/hostParts/folders'
import { shelfKindsOf } from './toolkits/hostParts/shelf'
import { Notices, secondLaunch, tellNotOwn } from './notices'
import { Pictures } from './pictures'
import { type Opened, openedHolder } from './opened'
import { renameProject } from './rename'
import { agentConfigDir, builtInToolkitsDir, bundledUv, cacheDir,configDir, containersDir, installedToolkitsDir, placeElectron, shelfDir, testCacheDir, toolkitCacheDir, userDataDir, windowIconFile } from './paths'
import { placerBeside } from './placeBeside'
import { createWith } from './project'
import { ProjectBook } from './projectFile'
import { drawnBox } from './refCentre'
import { unplacedLine } from '../shared/place'
import { registerSchemes, serveProtocols } from './protocols'
import { askBeforeQuit, leaveAnswer, leaveOnce, openAnswer, QUIT_LIMIT_MS, quitGate } from './quit'
import { SceneDesk } from './sceneContent'
import { pinOnRef } from './pinRef'
import { selectionLine, selectionOver, selectionSaid } from './selection'
import { agentEnv } from './sessions/agentEnv'
import { findCommand } from './sessions/choice'
import { agentReplaced, mainAdapter } from './sessions/claude'
import { Sessions } from './sessions/manager'
import { listPrompts } from './sessions/prompts'
import { KnownModels } from './sessions/models'
import { makeTestProfile, removeTestProfileAfterExit } from './testProfile'
import { ToolCalls } from './toolkits/calls'
import { chosenContainer, type ContainerOffer, containerOf, type MountPlaces, platformOf, runtimeCommandOf } from './toolkits/container'
import { engineChoice as choosingEngines, reachesContainer } from './toolkits/engineChoice'
import { Engines } from './toolkits/engine'
import { Loader, type LoaderDeps } from './toolkits/loader'
import { locate } from './toolkits/locate'
import { activated, cannotUse, captureOptionsOf, checkOf, checksOf, exportsOf, type HostParts, kindsOf, makeMainHost, release } from './toolkits/mainHost'
import { ReadinessBook } from './toolkits/readiness'
import { toolkitsDesk } from './toolkits/room'
import { agentWords, sessionToolkits, toolkitStates } from './toolkits/states'
import { projectToolkitsDesk, SessionSwitches } from './toolkits/switches'
import { Trust } from './trust'
import { UiCalls } from './uiCalls'
import { resolveShow } from './show'
import { heedSandbox, programPath } from './sandbox'
import { sceneViews } from './sceneViews'
import { type AskWindow, NotHeard, ViewDesk, watchRenderer, windowAsker } from './window'

// Environment switches:
//   MOLDA_TEST=1             the window is created hidden and never shown, the profile is a temporary folder, any
//                            number of copies may run, no dialog is shown, and the test hooks are there
//   MOLDA_PROJECT=<path>     a folder to open at start, instead of the one open last
//   MOLDA_CONFIG=<path>      the config file to use instead of `config.json` in MOLDA's settings folder (`paths.ts`;
//                            under test there is none unless one is named)
//   MOLDA_AGENT_CMD=<cmd>    the command to run for a session instead of `claude`, split on spaces; under test there
//                            is no session without it
//   MOLDA_TOOLKITS=<dir>     the folder of the toolkits that come with MOLDA (`paths.ts`)
//   MOLDA_TEST_PROFILE=<dir> under test, the profile in this folder, kept after the run: two launches share it
//   MOLDA_TEST_SIZE=<w>x<h>  under test, the window's size
//   MOLDA_TEST_PARENT=<dir>  under test, the folder the dialog for where a new project goes answers with
//   MOLDA_TEST_FILE=<path>   under test, the file the dialog for a toolkit's new item answers with
//   MOLDA_TEST_SHELF=<dir>   under test, the folder the dialog for the shelf's folder answers with
//   MOLDA_TEST_LOGIN_PATH=1  under test, the login shell is asked for its PATH as at a person's start (`loginPath.ts`)
//   MOLDA_DEBUG=1            print where the MCP server is, and the command line and the hooks of every session

const isMac = process.platform === 'darwin'

// Whose window this is, said outright and before the app is ready. A Linux desktop finds MOLDA's entry and icon by it
// (the Wayland app id, the X11 class). A Mac shows it to the person, in the menu, the Dock and About.
if (isMac) app.setName(APP_TITLE)
else {
  app.setName(WM_CLASS)
  ;(app as unknown as { setDesktopName?: (name: string) => void }).setDesktopName?.(`${WM_CLASS}.desktop`)
}

const env = (name: string): string | undefined => process.env[envName(name)]
const isTest = env('TEST') === '1'
const isDebug = env('DEBUG') === '1'

/** Where a failure MOLDA cannot go on from ends: the actions, sessions and engines first, as `will-quit` is skipped. */
const fail = failedExit({
  ends: [() => cancelActions?.(), () => jobs.close(), () => sessions?.killAll(), () => engines.killAll()],
  exit: (code) => app.exit(code)
})

// Where Electron keeps its own, said before anything reads it (the single-instance lock is in `userData`): MOLDA's
// data folder and its cache folder (`paths.ts`). Under test it keeps nothing under the person's home: its profile
// (data, cache, crash dumps) is a folder of this run in the temporary folder (`testProfile.ts`), removed once the
// process has gone.
if (isTest) {
  // With a listener of ours Electron shows no error dialog, which would come up on the desktop of whoever runs the tests.
  process.on('uncaughtException', fail)
  const named = env('TEST_PROFILE')
  const profile = named ?? makeTestProfile()
  placeElectron(app, profile, profile)
  if (!named) app.on('quit', () => removeTestProfileAfterExit(profile))
} else placeElectron(app, userDataDir(), cacheDir())

// The two protocols the window reads toolkits' and projects' files by (`protocols.ts`): Electron takes their schemes
// only before it is ready. They are answered in `start`.
registerSchemes(protocol)

// A hidden window stops getting frame callbacks from the compositor. Once a repaint coincides with input, Chromium
// then waits a second for each frame, so every mouse move in a test takes a second. Without the frame-rate limit its
// frames come as fast as they are asked for, so the window holds its own to 60 a second under test
// (`renderer/state/pacedFrames.ts`). Never set for a visible window.
if (isTest) app.commandLine.appendSwitch('disable-frame-rate-limit')

// What draws under test (`testGraphics.ts`). Never set for a visible window.
if (isTest) for (const [name, value] of testSwitches(process.platform)) app.commandLine.appendSwitch(name, value)

/** The folder named at this start, whole: what a second copy hands to the first. */
const askedAtStart = env('PROJECT') ? resolve(env('PROJECT')!) : undefined

// One MOLDA at a time: two would each run an agent in the same folders and write the same files. A second launch
// hands the first the folder it was given, if any, and exits. Not under test: test runs launch side by side.
const isFirst = isTest || app.requestSingleInstanceLock({ project: askedAtStart ?? null })
if (!isFirst) {
  const handed = askedAtStart ? `; it was asked to open ${askedAtStart}` : ''
  console.error(`${APP_TITLE} is already running: its window was brought to the front${handed}`)
  app.quit()
}

// No menu on Linux: with one, even hidden, a lone press of Alt shows the menu bar and the view is resized under the
// pointer. Text fields keep copy, paste, select all and undo without it, which on a Mac they do not (`macMenu.ts`).
Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate(macMenuTemplate()) : null)

// The projects opened before, and the one open last, are remembered in `config.json` in MOLDA's settings folder. A
// test run neither reads nor writes the person's own file: only one it names itself.
const configPath: string | null = env('CONFIG') ?? (isTest ? null : join(configDir(), 'config.json'))

let mainWindow: BrowserWindow | null = null
let sessions: Sessions | undefined
let opened: Opened | undefined
/** A line of a toolkit's, or about one, for whoever reads MOLDA's own log. */
const toolkitLog = (id: string, message: string): void => console.error(`[${APP.name}] ${id}: ${message}`)
/** Where each toolkit's engines run, and what a container of one mounts: set once the config and the toolkits are there. */
let engineChoice: (owner: string) => ContainerOffer | null = () => null
let enginePlaces: (owner: string) => Omit<MountPlaces, 'toolkitDir' | 'toolkitFrom' | 'toolkitId'> = () => {
  throw new Error('no engine runs in a container before the start')
}
let engineCopies: (owner: string) => string = (owner) => containersDir(owner)
/** Under test, the stand-in for Docker or Podman that `MOLDA_CONTAINER_CMD` names, and with none no runtime at all. */
const containerCommand = runtimeCommandOf(process.env, isTest)
/** The processes of the toolkits: none outlives the app, nor any container it started. */
const engines = new Engines({
  bundled: () => bundledUv(),
  containerFor: (owner) => engineChoice(owner),
  placesFor: (owner) => enginePlaces(owner),
  goesOn: (dir) => builds?.awayDirs().includes(dir) ?? false,
  copiesFor: (owner) => engineCopies(owner),
  // Set by the AppImage's `AppRun`, which is where a toolkit's folder is in a mount a daemon cannot enter.
  ...(process.env.APPDIR ? { appDir: process.env.APPDIR } : {}),
  ...(containerCommand ? { runtimeCommand: containerCommand } : {})
})
/** The long jobs of items: their signals abort with the app. */
const jobs = new Jobs({ log: toolkitLog })
/** The calls of toolkits' tools under way: their signals abort with a switch and with a project that closes. */
const calls = new ToolCalls()
/** What main has to tell the person, in the window and in MOLDA's own log. */
const notices = new Notices((line) => console.error(`[${APP.name}] ${line}`))
/** What is still being written of the config. */
let configWriting: () => Promise<void> | null = () => null
/** And of a project's marks. */
let marksWriting: () => Promise<void> | null = () => null
/** And of a brief, the open project's or one answered from outside it. */
let briefWriting: () => Promise<unknown> | null = () => null
/** And of the record of a project's exports. */
let exportsWriting: () => Promise<unknown> | null = () => null
/** Under test, what "Show in folder" was asked to show. */
const revealed: string[] = []
/** And what "Move to Trash…" of a project was asked to move: under test nothing is trashed. */
const trashed: string[] = []
/** The toolkits, once MOLDA has started. */
let toolkitLoader: Loader | undefined
/** The builds of the open project. */
let builds: Builds | undefined
/** Aborts the readiness actions under way: their signals, before the engines they may use go. */
let cancelActions: (() => void) | undefined
/** What main asks of the window, once MOLDA has started. */
/** The lines of the cards, which `items` asks before it is made. */
let cardLinesDesk: CardLines | undefined
let askWindow: AskWindow | undefined

/** How long the window's question before a long build is lost stands: then it goes, and nothing is lost. */
const LEAVE_ASK_MS = 5 * 60_000
/** How soon the window says it has that question: a page that does not is taken for none, and MOLDA goes. */
const LEAVE_HEARD_MS = 3000
/**
 * Under test, the questions asked before a quit or a close would lose a long build, and what each is answered: yes, no,
 * or `window`, to ask the window as for the person. The question is a spec's to see, through main's test hook.
 */
const leaving = { answer: true as boolean | 'window', asked: [] as LeaveQuestion[] }

/**
 * The person's yes before a long build is lost (`builds/lost.ts`). Before a quit, a window that cannot take the question
 * (none, a page that is gone or does not respond, or no word in `LEAVE_HEARD_MS` that it has it) stands in nobody's way
 * (`leaveAnswer`); before an open of another project, it is a no (`openAnswer`).
 */
async function askLeave(question: LeaveQuestion, answerOf: (asking: Promise<boolean>) => Promise<boolean> = leaveAnswer): Promise<boolean> {
  if (isTest) {
    leaving.asked.push(question)
    if (leaving.answer !== 'window') return leaving.answer
  }
  if (!askWindow) return answerOf(Promise.reject(new NotHeard('there is no window')))
  const asking = askWindow<{ yes?: unknown }>('leave', { ...question, timeoutMs: LEAVE_ASK_MS }, LEAVE_ASK_MS + 5_000, { heardMs: LEAVE_HEARD_MS })
  return answerOf(asking.then(({ yes }) => yes === true))
}

/**
 * A quit has gone through `before-quit`: the window that closes with it asks nothing. On Linux that is every quit but the
 * window's own close (a signal, which a logout sends too, or MOLDA's own code), and it is never held.
 */
let quitting = false

/**
 * Before a quit loses a long build, of the open project or one that goes on in a project that was left: null when it may
 * go through now (`quit.ts`).
 */
const mayQuit = askBeforeQuit({
  question: () => {
    const project = opened?.project()
    if (!builds) return null
    return leaveQuestion([...(project ? lostBuilds(builds.underWay(project.id)) : []), ...builds.awayLost()])
  },
  ask: askLeave
})

/** What each folder dialog asks for, and what its button says. */
const DIALOGS = {
  open: ['Open a folder', 'Open'],
  parent: ['Choose where the new project goes', 'Choose'],
  toolkit: ["Choose the toolkit's folder", 'Choose'],
  shelf: ["Choose the shelf's folder", 'Choose']
} as const

/**
 * The folder dialog. Under test none is shown, and nothing is chosen but where a new project goes and the shelf's
 * folder, when the run names them: a spec names the other folders by the page's test hook.
 */
async function pickFolder(purpose: keyof typeof DIALOGS): Promise<string | null> {
  if (isTest) return (purpose === 'parent' ? env('TEST_PARENT') : purpose === 'shelf' ? env('TEST_SHELF') : undefined) ?? null
  const [title, buttonLabel] = DIALOGS[purpose]
  const options: Electron.OpenDialogOptions = {
    title,
    buttonLabel,
    defaultPath: homedir(),
    properties: ['openDirectory', 'createDirectory']
  }
  return choose(options)
}

/** The dialog for a toolkit's archive. Under test none is shown, and nothing is chosen. */
async function pickArchive(): Promise<string | null> {
  if (isTest) return null
  return choose({
    title: "Choose the toolkit's archive",
    buttonLabel: 'Choose',
    defaultPath: homedir(),
    filters: [{ name: "A toolkit's archive (.tgz)", extensions: ['tgz'] }],
    properties: ['openFile']
  })
}

/** The one path the person chose in a dialog, or null. */
async function choose(options: Electron.OpenDialogOptions): Promise<string | null> {
  const chosen = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
  return chosen.canceled ? null : (chosen.filePaths[0] ?? null)
}

/**
 * The dialog for the file a toolkit's new item is made from, with the title the toolkit gave it. Under test none is
 * shown, and what is chosen is the file the run names, if it names one.
 */
async function pickFile({ title, extensions }: { title: string; extensions: string[] }): Promise<string | null> {
  if (isTest) return env('TEST_FILE') ?? null
  const options: Electron.OpenDialogOptions = {
    title,
    defaultPath: homedir(),
    properties: ['openFile'],
    ...(extensions.length ? { filters: [{ name: extensions.join(', '), extensions }] } : {})
  }
  const chosen = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
  return chosen.canceled ? null : (chosen.filePaths[0] ?? null)
}

/** The window's icon (`paths.ts`), when it is there: one that is not is no error. */
function windowIcon(): NativeImage | undefined {
  const file = windowIconFile()
  if (!existsSync(file)) return undefined
  const icon = nativeImage.createFromPath(file)
  return icon.isEmpty() ? undefined : icon
}

/** The theme the setting asks for, as `prefers-color-scheme` says it in every page from now on. */
function themeSource(theme: Theme): string {
  nativeTheme.themeSource = theme
  return firstPaint(theme, nativeTheme.shouldUseDarkColors)
}

function createWindow(theme: Theme): BrowserWindow {
  const icon = windowIcon()
  const win = new BrowserWindow({
    ...windowSize(isTest, env('TEST_SIZE')),
    // The size is the page's, as there is no native frame.
    useContentSize: true,
    show: false,
    title: APP_TITLE,
    ...(icon ? { icon } : {}),
    // The window's own background, painted before the renderer's first frame; no native frame (`frame.ts`).
    backgroundColor: firstPaint(theme, nativeTheme.shouldUseDarkColors),
    ...frameOptions(nativeTheme.shouldUseDarkColors),
    minWidth: MIN_WINDOW.width,
    minHeight: MIN_WINDOW.height,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      preload: join(__dirname, '../preload/index.js')
    }
  })

  if (!isTest) win.once('ready-to-show', () => win.show())

  // The window draws its own controls (`registerIpc` hears them), and is told when it is maximised.
  const told = (): void => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('window:state', { maximized: win.isMaximized() })
  }
  win.on('maximize', told)
  win.on('unmaximize', told)
  win.webContents.on('did-finish-load', told)
  win.on('closed', () => {
    mainWindow = null
  })
  watchRenderer(win)
  // Closing the window quits: one that would lose a long build asks first, and a no keeps the window. Not as the app
  // quits, which has asked already where it asks at all.
  win.on('close', (event) => {
    if (quitting) return
    const asked = mayQuit()
    if (!asked) return
    event.preventDefault()
    void asked.then((yes) => {
      if (yes && !win.isDestroyed()) win.close()
    })
  })

  // The renderer is a single local page: it opens no windows and goes nowhere else. It may reload itself, which is
  // how the dev server applies a change it cannot hot-swap.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })

  // electron-vite serves the renderer from its dev server under `pnpm dev`.
  // `?test=1` tells the renderer to expose its test hook (window.__moldaTest).
  const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
  if (devUrl) void win.loadURL(isTest ? `${devUrl}?test=1` : devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), isTest ? { query: { test: '1' } } : {})
  return win
}

/** Another copy was started: come to the front, and open the folder it was given if no project is open here. */
app.on('second-instance', (_event, _argv, _cwd, data) => {
  void secondLaunch((data as { project?: unknown } | null)?.project, mainWindow, opened, notices)
})

async function start(): Promise<void> {
  // A start from a desktop entry may have a PATH without `claude`: the login shell is asked, before any session.
  await applyLoginPath()
  const config = await openConfig(configPath)
  configWriting = config.writing
  // Said at every start the window's sandbox is off, whoever switched it off. Where the config requires it, MOLDA goes
  // no further than the dialog (`sandbox.ts`).
  const goOn = await heedSandbox({
    hasSwitch: (name) => app.commandLine.hasSwitch(name),
    underTest: isTest,
    required: config.read().requireSandbox === true,
    program: programPath(process.env, process.execPath),
    notify: (id, words, how) => notices.notify(id, words, how),
    refuse: async (title, words) => {
      // In the log too, from which a command can be copied where the dialog's words cannot.
      console.error(`[${APP.name}] ${title}\n${words}`)
      await dialog.showMessageBox({ type: 'error', title: APP_TITLE, message: title, detail: words, buttons: ['Quit'] })
    }
  })
  if (!goOn) return app.quit()
  // Before there is a window: its first frame and its page are in the person's theme.
  themeSource(config.read().theme)
  // The files an agent is given by path (its MCP server's, which holds no secret): what a run that crashed left is of no use.
  const configDir = agentConfigDir()
  rmSync(configDir, { recursive: true, force: true })
  // Kept in MOLDA's own data; under test, in the run's temporary profile. So Electron is asked where that is.
  const dataDir = app.getPath('userData')
  const trust = new Trust(join(dataDir, 'trusted.json'))
  const models = new KnownModels(join(dataDir, 'models.json'))
  // What the agent's CLI talks to: its hooks, and the MCP server through which it asks MOLDA.
  const http = await startHttp()
  /** The open project of this id, for the MCP server and the toolkits. */
  const openProject = (id: string): ProjectInfo | undefined => {
    const project = opened?.project()
    return project?.id === id ? project : undefined
  }
  // What the window's scene is given of the open project's items (`items`, below).
  // An item that builds is drawn by what its last good build answered (`builds`, below).
  const scene = new SceneDesk(
    (project, itemId) => items.find(project, itemId),
    (projectId, itemId, build) => building.drawn(projectId, itemId, build)
  )
  // The toolkits switched on in the open project, and what its running session was given of them.
  const switches = new SessionSwitches({
    file: (id) => (openProject(id) ? opened?.book()?.get().toolkits : undefined),
    running: (id) => sessions?.underWay(id) ?? false
  })
  const switchedOn = (id: string): Set<string> | undefined => switches.of(id)
  // How a selected ref is named, to the session and in the window's chip alike (`selectionSaid`). `items` is made below.
  const describeSelected = (project: ProjectInfo) => (ref: string) => items.describe(project, ref, switches.of(project.id))
  // What passes between a toolkit's two sides. Each is named as the loader (below) lists it.
  const uiCalls = new UiCalls({
    name: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.name ?? id,
    project: () => opened?.project() ?? null
  })
  // The toolkits and what they register.
  const parts: HostParts = {
    registry: new ToolRegistry(),
    readiness: new ReadinessBook({ log: toolkitLog }),
    // The host's own lines of a prompt. Each selected ref is named as `items` (below) describes it to the session.
    domain: new HostDomain({
      log: toolkitLog,
      switchedOn,
      own: async (project) => {
        const selected = await selectionLine(selection.get(project.id), describeSelected(project))
        // Taken once all else is ready, and said first, so that the cut of a long selection never takes it.
        return [folders.takeLine(project.id), lookingLine(views.looking(project.id)), unplacedLine(items.unplaced(project)), selected].filter(Boolean).join('\n')
      },
      // What the session hears of the builds, the hold of a turn for them, and what a turn built. `heard` is made below, with the builds.
      builds: {
        turnBegins: (id) => heard.turnBegins(id),
        lines: (id) => heard.lines(id),
        hold: (id) => heard.hold(id),
        turnBuilds: (id, since) => heard.turnBuilds(id, since)
      },
      // `goBackDesk` and `sourceEdits` are made below.
      wentBack: (id) => goBackDesk.takeLines(id),
      edited: (id) => sourceEdits.takeLines(id),
      jobs: (id) => jobs.takeLines(id),
      // The brief's news and how it stands (`brief/promptLine.ts`). `brief` is made below.
      brief: (project) => briefLineOf(project),
      // The person's drafts go with the next prompt, and are sent from then on.
      marks: (project) => {
        const sent = marks.takeDrafts(project.id)
        return { text: marksLine(sent, (id) => items.has(project, id)), ids: sent.map((mark) => mark.id) }
      }
    }),
    ui: uiCalls,
    engines,
    // Under test in the run's profile, which is where Electron says its data folder is then.
    cacheOf: (id) => toolkitCacheDir(id, isTest ? testCacheDir(dataDir) : cacheDir()),
    jobs,
    calls,
    project: openProject,
    away: (id) => builds?.awayBuilds().some((one) => one.projectId === id && !one.ended) ?? false,
    awayView: (id) => builds?.awayView(id),
    items: (project) => items.all(project),
    switchedOn: (project, toolkit) => items.switchedOn(project).includes(toolkit),
    // The exports are made below.
    // `items` is made below.
    itemFrame: (project, itemId) => items.frame(project, itemId),
    placeItem: (project, itemId, frame, toolkit) => items.place(project, itemId, frame, toolkit),
    // The sessions are made below.
    turnNow: (projectId) => sessions?.turnNow(projectId),
    // `builds` is made below, with the items it follows.
    builds: {
      latest: (itemId, most) => building.latest(itemId, most),
      request: (itemId, why, cause) => building.request(itemId, why, cause),
      standing: (itemId) => building.standing(itemId),
      current: (itemId, record) => building.current(itemId, record),
      hold: (itemId, fn) => building.hold(itemId, fn),
      out: (itemId, number) => building.out(itemId, number)
    },
    sceneChanged: (projectId, itemId) => scene.changed(projectId, itemId),
    // The brief and its checks are made below.
    brief: {
      list: (projectId) => brief.list(projectId),
      links: (project) => linkList(project),
      checkAgain: (project, itemId) => checker.soon(project, { item: itemId })
    },
    log: toolkitLog
  }
  // A toolkit whose containers a project's open or close ended: a check of its may have been under one of them.
  const checkAgain = (owners: string[]): void => {
    for (const id of owners) void parts.readiness.runAgain(id)
  }
  const loader = new Loader({
    hostFor: (manifest, dir) => makeMainHost(manifest, dir, parts),
    activated: (id) => activated(id, parts),
    released: (id) => release(id, parts),
    log: toolkitLog
  })
  toolkitLoader = loader
  // A toolkit's engines run in its container where the person chose that on this computer and the manifest offers one
  // for its platform; anywhere else on this computer, as they always did.
  engineChoice = (owner) => {
    const manifest = loader.loaded().find((one) => one.manifest.id === owner)?.manifest
    return manifest ? chosenContainer(config.read().engineIn, manifest, platformOf()) : null
  }
  engineCopies = (owner) => containersDir(owner, isTest ? testCacheDir(dataDir) : cacheDir())
  enginePlaces = (owner) => {
    const shelf = shelfDir(config.read().shelf)
    return {
      project: opened?.project()?.dir ?? null,
      cache: parts.cacheOf(owner),
      previews: join(isTest ? testCacheDir(dataDir) : cacheDir(), PREVIEWS, WORKING),
      shelf
    }
  }
  // What a crash or a failed exit left running, on a computer where any toolkit is set to run in a container.
  if (Object.keys(config.read().engineIn ?? {}).length > 0) void engines.sweep().catch((e: unknown) => console.error(e))
  const { registry, readiness } = parts
  cancelActions = () => readiness.cancelAll()
  /** What the session being started is given of the toolkits that are loaded then. */
  let given: Awaited<ReturnType<typeof sessionToolkits>>
  const running = (sessions = new Sessions({
    http,
    prepare: async (project) => {
      const on = switches.take(project.id)
      // Under the folder of the agent's files, so under test in the run's profile; replaced whole at each start.
      given = await sessionToolkits(loader, join(configDir, 'plugin'), { on, subagents: mainAdapter(process.env).subagents, log: toolkitLog })
    },
    adapter: () => mainAdapter(process.env, given.plugin),
    configDir,
    env: process.env,
    domain: parts.domain,
    trust,
    models,
    kept: () => {
      const { agentModel, agentEffort } = config.read()
      return { ...(agentModel ? { model: agentModel } : {}), ...(agentEffort ? { effort: agentEffort } : {}) }
    },
    systemPrompt: () => given.prompt,
    // Claude's asks are questions of the brief, answered by the chat's card or by a list (`brief/questions.ts`, below).
    onAsk: (sessionId, projectId, ask) => questions.asked(sessionId, projectId, ask),
    onAskEnded: (sessionId, requestId, how, answers) => questions.ended(sessionId, requestId, how, answers),
    heldAnswers: (sessionId, requestId) => questions.chosen(sessionId, requestId),
    // What a yes on the card of a write of the shelf's does, and whether a put is of a new entry, by what the shelf holds (made below).
    cardOf: (project, tool, input) => shelf.card(project, tool, input),
    ...(isDebug ? { debug: (line: string) => console.error(`[${APP.name}] ${line}`) } : {})
  }))
  // The items of the open project. Its book is asked for each time: it is another after the project is.
  const items = new Items({
    book: (project) => (openProject(project.id) ? (opened?.book() ?? null) : null),
    toolkits: loader,
    kinds: (id) => kindsOf(id, parts),
    // What each kind that builds says its items read, which the builds ask (`builds`, below).
    placedWith: (projectId, itemId) => builds?.placedWith(projectId, itemId) ?? null,
    reads: (projectId, itemId) => builds?.reads(projectId, itemId) ?? [],
    // The line of its card, asked of its kind (`cardLines`, below).
    cardLine: (projectId, itemId) => cardLinesDesk?.of(projectId, itemId),
    log: toolkitLog
  })
  loader.onChange(() => items.changed())
  // As builds do, jobs follow `molda.json`: those of an item that has left it, and of a toolkit it has switched off, are
  // cancelled. A tool's call under way hears of its toolkit's switch too.
  items.onChange(() => {
    const project = opened?.project()
    if (!project) return
    jobs.keepItems(project.id, (id) => items.has(project, id))
    const on = new Set(items.switchedOn(project))
    jobs.keepOwners(project.id, (toolkit) => on.has(toolkit))
    calls.keepOwners(project.id, (toolkit) => on.has(toolkit))
  })
  // The items that build are watched, and built when their sources change, for as long as their project is open.
  // The previews wait for builds of their toolkit: one that ends lets them look again (`previews` is made above).
  const building = (builds = new Builds({
    items,
    toolkitName: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.name ?? id,
    toolkitVersion: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.version,
    // Where its engines run, by the image's digest where in a container: a build's line says it.
    toolkitWhere: (id) => {
      const offer = engines.where(id) === 'container' ? engineChoice(id) : null
      return offer ? `container:${offer.ref.slice(offer.ref.indexOf('@sha256:') + '@sha256:'.length).slice(0, 12)}` : 'native'
    },
    log: (line) => console.error(`[${APP.name}] ${line}`),
    // Where an item stands may be another: the window lists them again, and the checks run. `checkSoon` is made below.
    placedWithChanged: () => {
      items.changed()
      checkSoon()
    },
    // What the Map draws between items: the window lists them again.
    readsChanged: () => items.changed(),
    // `carryItem` is made below, with the stores that hold refs.
    carry: (project, itemId, to) => carryItem(project, itemId, to),
    // For each build's cause: the turn that runs, and the files Claude's writes and edits named.
    turnNow: (projectId) => running.turnNow(projectId)?.prompt,
    namedBy: (projectId, path) => running.namedBy(projectId, path),
    // What a build that goes on in a project that was left is held to: its kind as the loaded toolkit registered it.
    kindOf: (toolkit, kind) => (loader.loaded().some((one) => one.manifest.id === toolkit) ? kindsOf(toolkit, parts).get(kind) : undefined),
    frameOf: (project, itemId) => items.frame(project, itemId),
    // From the start of a close, its items can no longer be listed (`Opened.leaving`, then no `current`).
    isOpen: (project) => opened?.project()?.id === project.id && opened.leaving()?.id !== project.id
  }))
  // A long build that went on after its project was left has ended: the person is told. The person's Cancel tells nothing.
  building.onAwayEnded((build) => notices.notify(`away:${build.projectId}:${build.item}:${build.number}`, awayEndedWords(build)))
  // Nothing of such a project goes on, however it ended, a Cancel too: its containers go, as at a close.
  building.onAwayOver((dir) => {
    if (opened?.project()?.dir === dir) return
    void engines.projectClosed(dir).then(checkAgain).catch((e: unknown) => console.error(e))
  })
  const heard = new SessionBuilds(building)
  /** Two builds of an item of the open project: for the window, and for a session, with what it was given. */
  const compare = (project: ProjectInfo, ask: CompareAsk, on?: ReadonlySet<string>): Promise<CompareAnswer> =>
    compareBuilds(
      {
        items,
        builds: building,
        toolkitName: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.name ?? id,
        log: (line) => console.error(`[${APP.name}] ${line}`)
      },
      project,
      ask,
      on
    )
  /** The build a ref named now is of, which is kept beside it. `carrier` is made below, with what holds refs. */
  const stamps: StampDeps = {
    builtOf: (projectId, ref, drawn) => {
      const project = openProject(projectId)
      return project ? carrier.builtOf(project, ref, drawn) : undefined
    },
    latestGood: (projectId, itemId) => (openProject(projectId) ? building.newestGood(itemId) : null),
    // A pick the window made on the build before: carried to the newest one now, not at the next build.
    overtaken: (projectId, itemId) => {
      const project = openProject(projectId)
      const to = project ? building.newestGood(itemId) : null
      if (project && to !== null) void carryItem(project, itemId, to)
    }
  }
  building.onChange(() => previews.check())
  // A build that went on in a project that was left holds a toolkit's previews too, until it ends.
  building.onAway(() => previews.check())
  const goBackDesk = new GoBackDesk({
    items,
    builds: building,
    turn: (id) => running.atWork(id),
    job: (id, itemId) => jobs.state(id, itemId)?.label ?? null,
    log: (line) => console.error(`[${APP.name}] ${line}`)
  })
  // A source of a toolkit's item that the person changed in its panel: written for them, as Go back writes, in the
  // item's own turn, and told to the next prompt.
  const sourceEdits = new SourceEdits({
    builds: building,
    item: (project, itemId) => (openProject(project.id) ? (items.all(project).find((one) => one.id === itemId) ?? null) : null),
    switchedOn: (project, toolkit) => items.switchedOn(project).includes(toolkit),
    turn: (id) => running.atWork(id),
    job: (id, itemId) => jobs.state(id, itemId)?.label ?? null,
    closing: (id) => !openProject(id) || opened?.leaving()?.id === id,
    shared: (project, kind) => sharedRead(project.dir, kind, items.all(project))
  })
  parts.sources = {
    read: (item, kind, path) => readItemSource(item, kind, path),
    write: (project, item, kind, toolkitName, edit, pressed) => sourceEdits.write(project, item, kind, toolkitName, edit, pressed)
  }
  // The exports of the open project: the record read as it is opened, the sets made and pruned, and the saved ones.
  const exportStore = new ExportStore({ project: openProject, notices })
  const exporter = new Exporter({
    store: exportStore,
    items,
    exportsOf: (id) => exportsOf(id, parts),
    toolkitName: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.name ?? id,
    builds: building,
    jobs,
    log: (line) => console.error(`[${APP.name}] ${line}`)
  })
  const savedExports = new SavedExports({ exporter, store: exportStore, jobs, builds: building, log: (line) => console.error(`[${APP.name}] ${line}`) })
  exportsWriting = () => exportStore.writing()
  // The marks of the open project, read as it is opened.
  const marks = new MarkStore({ project: openProject, items: (project) => items.list(project), notices, ...stamps })
  marksWriting = () => marks.writing()
  /** The links of the open project as `molda.json` lists them, and the ids that an entry may be on. */
  const linkList = (project: ProjectInfo) => (openProject(project.id) ? (opened?.book()?.get().links ?? []) : [])
  const scopes = (project: ProjectInfo): { items: Set<string>; links: Set<string> } => ({
    items: new Set(items.all(project).map((item) => item.id)),
    links: new Set(linkList(project).map((link) => link.id))
  })
  // The brief of the open project, read as it is opened, its links and the checks of its requirements.
  const brief = new BriefStore({
    project: openProject,
    scopes,
    notices,
    namedBy: (project, scope, check, drawn) => carrier.namedBy(project, scope, check, drawn),
    ofOneBuild: (project, scope, check) => carrier.ofOneBuild(project, scope, check)
  })
  const links = new Links({ book: (id) => (openProject(id) ? (opened?.book() ?? undefined) : undefined), items: (project) => items.list(project), brief })
  const itemRemoval = new ItemRemoval({ book: (id) => (openProject(id) ? (opened?.book() ?? undefined) : undefined), brief })
  const toolkitName = (id: string): string => loader.loaded().find((one) => one.manifest.id === id)?.manifest.name ?? id
  const checker = new Checker({
    brief,
    links: (project) => links.list(project),
    items: (project) => items.list(project),
    info: (project, itemId) => items.all(project).find((one) => one.id === itemId) ?? null,
    features: (project, ref, build, signal) => items.features(project, ref, build, signal),
    toolkitCheck: (toolkit, check) => checkOf(toolkit, parts, check),
    latestGood: (project, itemId) => (openProject(project.id) ? newestGood(building, itemId) : null),
    carries: (project, itemId) => openProject(project.id) !== undefined && building.carries(itemId),
    // The file's switches, not what a session was given: a check is the project's, with a session or none.
    switchedOn: (id) => {
      const project = openProject(id)
      return new Set(project ? items.switchedOn(project) : [])
    },
    toolkitName
  })
  /** The checks of the open project run again: all of them, or those of an item. */
  const checkSoon = (what?: { item: string }): void => {
    const project = opened?.project()
    if (project) checker.soon(project, what)
  }
  const briefLineOf = briefPrompt({ brief, session: (id) => running.current(id)?.sessionId, scopes })
  /** The answers on their way to projects that are not open, which a quit waits for too. */
  const elsewhere = new Set<Promise<unknown>>()
  const questions = new Questions({
    brief,
    sessions: running,
    projectOf: openProject,
    openDir: () => opened?.project()?.dir ?? null,
    scopes,
    notices,
    answerElsewhere: (...args) => {
      const answered = answerElsewhere(...args)
      elsewhere.add(answered)
      void answered.finally(() => elsewhere.delete(answered))
      return answered
    }
  })
  briefWriting = () => {
    const under = [brief.writing(), ...elsewhere].filter((one) => one !== null)
    return under.length ? Promise.allSettled(under) : null
  }
  // A verdict is read from builds, features and places: each of these that may be another runs the checks again. Not
  // the brief's own change, which a verdict is: a check whose words change each time would run for ever.
  building.onRecord((_projectId, { item, status }) => {
    if (status === 'ok') checkSoon({ item })
  })
  loader.onChange(() => checkSoon())
  // The window takes the pictures of a project, as it takes a `look`'s. `views` is made below.
  const pictures = new Pictures({
    look: async (request) => {
      const answer = (await views.look(request)) as LookAnswer
      if ('error' in answer) throw new Error(answer.error)
      return answer.picture
    },
    open: () => opened?.project() ?? null,
    up: (projectId) => mainWindow !== null && views.looking(projectId) !== null,
    draws: (projectId, itemId) => {
      const project = opened?.project()
      return project?.id !== projectId || items.withKinds(project).find((one) => one.item.id === itemId)?.kind.drawsNothing !== true
    },
    log: (line) => console.error(`[${APP.name}] ${line}`)
  })
  // What the toolkits know of a folder with no project file, which the person may take.
  const folders = new Folders({
    recognizers: () => recognizersOf(parts),
    book: (project) => (openProject(project.id) ? (opened?.book() ?? null) : null),
    brief,
    marks,
    checks: (toolkit) => checksOf(toolkit, parts),
    checkSoon: (project) => {
      if (openProject(project.id)) checker.soon(project)
    },
    notify: (id, words) => notices.notify(id, words),
    log: toolkitLog
  })
  // The pictures of shelf entries and library entries their toolkits make: one at a time over the app, behind builds, in
  // the cache folder (under test the run's profile). The window draws a `.glb`: it alone has WebGL.
  const previews = new Previews({
    root: () => (isTest ? testCacheDir(dataDir) : cacheDir()),
    // A build of that toolkit runs or waits in the open project, or goes on in one that was left.
    busy: (toolkit) => buildingWith(toolkit).length > 0,
    draw: async (glb, space, signal) => {
      const request: DrawRequest = { glb, ...(space ? { space } : {}), size: PREVIEW_SIZE }
      const answer = await asker.askWindow<{ data: Uint8Array }>('preview', request, DRAW_TIMEOUT_MS)
      signal.throwIfAborted()
      return new Uint8Array(answer.data)
    },
    log: (id, line) => toolkitLog(id, line)
  })
  parts.previews = previews
  // What gave no picture is asked for again once its toolkit may make it: what it needs is found otherwise, or its
  // environment is made again.
  forgetWhenReadinessChanges(readiness, () => loader.loaded().map((one) => one.manifest.id), previews)
  engines.onSynced((toolkit) => previews.forget(toolkit))
  // The libraries of the toolkits: asked as the window and the agent's tool ask, each answer held to its limits.
  const toolkitNameOf = (id: string): string => loader.loaded().find((one) => one.manifest.id === id)?.manifest.name ?? id
  const libraries = new LibraryDesk({
    libraries: (toolkit) => librariesOf(toolkit, parts),
    toolkits: () => loader.loaded().map((one) => ({ id: one.manifest.id, name: one.manifest.name, version: one.manifest.version })),
    cannotUse: (toolkit, library) => cannotUse(`The library ${library.name}`, library.needs, readiness, toolkit, toolkitNameOf(toolkit)),
    previews,
    log: (id, line) => toolkitLog(id, line)
  })
  parts.libraries = libraries
  // What an item needs, asked of its kind and kept by project, item, build and the toolkit's version.
  const needs = new NeedsDesk({
    find: (project, itemId) => items.find(project, itemId),
    good: (_project, itemId, number) => goodBuild(building, itemId, number),
    toolkitName: toolkitNameOf,
    toolkitVersion: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.version,
    log: (id, line) => toolkitLog(id, line)
  })
  parts.needs = needs
  // What the window asks about the sizes the person measures: faces, checks and keeping one. `carrier`, the brief and
  // the offered checks are made below or above, and are asked for as they are needed.
  const sizes = new SizesDesk({
    find: (project, itemId) => items.find(project, itemId),
    info: (project, itemId) => items.all(project).find((one) => one.id === itemId) ?? null,
    good: (_project, itemId, number) => goodBuild(building, itemId, number),
    toolkitVersion: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.version,
    likes: (project, item, from, refs) => carrier.likes(project, item, from, refs),
    checks: (project) => offeredChecks(project),
    links: (project) => linkList(project),
    brief,
    checkSoon: (project, entry) => {
      if (openProject(project.id)) checker.soon(project, { entry })
    },
    latestGood: (project, itemId) => (openProject(project.id) ? building.newestGood(itemId) : null),
    overtaken: (project, itemId) => stamps.overtaken?.(project.id, itemId),
    log: (line) => console.error(`[${APP.name}] ${line}`)
  })
  parts.sizes = sizes
  // The line of an item's card on the Map, asked of its kind at set moments (below), kept in memory and told when another.
  const cardLines = (cardLinesDesk = new CardLines({
    find: async (projectId, itemId) => {
      const project = openProject(projectId)
      if (!project) return null
      const found = await items.find(project, itemId)
      return 'problem' in found ? null : { project, ...found }
    },
    log: (id, line) => toolkitLog(id, line)
  }))
  parts.cardLines = cardLines
  // A card's line is another: the window lists the items again, and no build is followed or reads asked for it.
  cardLines.onChange(() => items.shown())
  const cardAsks = new CardAsks({
    project: () => opened?.project() ?? null,
    all: (project) => items.all(project),
    withKinds: (project) => items.withKinds(project),
    switchedOn: (project) => items.switchedOn(project),
    lines: cardLines
  })
  // An item that left `molda.json`, or whose toolkit is switched off there, loses its line; a toolkit switched on in the
  // open project is asked for its items' lines.
  items.onChange(() => cardAsks.itemsChanged())
  // A toolkit that is loaded while a project is open, and a build of an item that ends: any status, a cancel too.
  loader.onStarted((toolkit) => cardAsks.started(toolkit))
  building.onRecord((projectId, { item }) => cardAsks.recorded(projectId, item))
  // A cancelled or stopped build leaves no record: its state leaves `building` with none.
  building.onChange((state) => cardAsks.built(state))
  // The sections are another when a toolkit loads or unloads, and when what a library needs is found otherwise.
  loader.onChange(() => libraries.changed())
  readiness.onChange(() => libraries.changed())
  // What the person keeps to use again, across projects, in a folder of its own.
  const shelf = new ShelfStore({
    toolkitVersion: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.version,
    previews,
    dir: () => shelfDir(config.read().shelf),
    items,
    kinds: (toolkit) => shelfKindsOf(toolkit, parts),
    toolkitName,
    pickFolder: () => pickFolder('shelf'),
    keepFolder: (dir) => config.save({ ...config.read(), shelf: dir }),
    log: toolkitLog
  })
  // One project is open at a time, so every session there is, or is being started, is of the one that is left.
  const holder = (opened = openedHolder({
    // With no `molda.json`, a project has on every toolkit that is loaded when it opens.
    openBook: async (project) => {
      const book = await ProjectBook.open(project, { notices, loadedToolkits: () => loader.loaded().map((one) => one.manifest.id) })
      book.onChange(() => {
        // A folder with a project file is offered no more.
        folders.fileWritten(project)
        items.changed()
        // A link, an item's place or a switch: any of them. The book being read now is not the open one yet.
        checkSoon()
      })
      await marks.open(project)
      await brief.open(project)
      await exportStore.open(project)
      savedExports.open(project.id)
      checker.open(project.id)
      return book
    },
    // Not waited for: the project is open whatever the toolkits know of its folder.
    ask: (project) => void folders.ask(project).catch((e: unknown) => console.error(e)),
    // A long build that would go on while another project is open, and reaches an engine in a container: such an engine
    // may be one a toolkit shares, which would be started for that build's project and handed the other's. The person
    // is asked, in the quit's words, and a yes ends those builds with no record. A close to the Projects room asks nothing.
    mayOpen: (project) => {
      const manifests = new Map(loader.loaded().map((one) => [one.manifest.id, one.manifest]))
      return mayOpenOver(project.id, {
        goingOnWith: (id) => building.goingOnWith(id),
        reaches: (toolkit) => reachesContainer(toolkit, (id) => manifests.get(id)?.dependsOn ?? [], (id) => engineChoice(id) !== null),
        // A window that cannot ask or answer is a no (`openAnswer`), not the quit's yes.
        ask: (question) => askLeave(question, openAnswer),
        cancel: (projectId, item) => void building.cancel(projectId, item)
      })
    },
    // The builds before the sessions, and waited for: their records are written before the project can be opened again,
    // but for its long builds, which go on (`Builds.leave`) and are written by the same writer. While it is still the
    // open one: the window can still draw it.
    beforeLeave: (project) => pictures.leaving(project.id),
    beforeClose: async (project) => {
      // First: no export that waits for a job starts as the jobs are cancelled.
      savedExports.close(project.id)
      needs.closed(project.id)
      sizes.closed(project.id)
      cardLines.closed(project.id)
      // Not waited for: one that does not heed its signal is given up on by itself.
      jobs.cancelProject(project.id)
      // Before the sessions are asked to go, so that a tool that heeds its signal does not hold one up.
      calls.cancelProject(project.id)
      // Before the builds are waited for: one that ends meanwhile asks for checks, which are refused from here.
      checker.close(project.id)
      // The builds first, before the sessions are waited for: what goes on is taken as it was followed, with nothing the
      // sessions' end could change of the items in between.
      try {
        await building.leave()
        await running.stopAll()
      } catch (e) {
        // The project stays open (`opened.ts`), and is checked again. Its builds come back (`Builds.start`, which takes
        // back what went on) once `opened` has made it the open one again, which it does as this throws.
        setImmediate(() => {
          if (holder.project()?.id === project.id) void building.start(project).catch((e: unknown) => console.error(e))
        })
        savedExports.open(project.id)
        checker.open(project.id)
        // The lines were dropped as the close began, and the project is still open.
        cardAsks.ask()
        throw e
      }
      // A container mounts the project it was started for: its engine goes with it, but one a long build of it that goes
      // on started under its mark.
      checkAgain(await engines.projectClosed(project.dir, (mark) => building.goesOnUnder(mark)))
    }
  }))
  // Before `registerIpc`, so that a selection is cleared before the window is told of another project.
  const selection = selectionOver(holder, stamps)
  followGoodBuilds(building, { selection, scene })
  // What carries the refs held in the selection, the marks and the brief to a new build, by the item's kind.
  const carrier = new Carry({
    // The file's switches, as with a check: what is held is the project's, with a session or none.
    kinds: (item) => {
      const project = opened?.project()
      return project ? items.withKinds(project).find((one) => one.item.id === item.id && one.item.toolkit === item.toolkit)?.kind : undefined
    },
    info: (project, itemId) => items.all(project).find((one) => one.id === itemId) ?? null,
    latestGood: (project, itemId) => (openProject(project.id) ? building.newestGood(itemId) : null),
    check: (toolkit, check) => checkOf(toolkit, parts, check),
    selection,
    marks,
    brief,
    out: (project, itemId, number) => (openProject(project.id) ? building.out(itemId, number) : null),
    log: (line) => console.error(`[${APP.name}] ${line}`)
  })
  const carryItem = async (project: ProjectInfo, itemId: string, to: number): Promise<void> => {
    const item = items.all(project).find((one) => one.id === itemId)
    if (!item) return
    const { carried, lost } = await carrier.carryTo(project, item, to)
    // A check that waited for its refs, or has lost one, is read again.
    if (lost.length || Object.keys(carried).length) checker.soon(project, { item: itemId })
  }
  /** Carries what is held of the open project's items, of one toolkit or of all, to each one's newest good build. */
  const carryAll = (toolkit?: string): void => {
    const project = opened?.project()
    if (!project) return
    for (const { item } of items.withKinds(project)) {
      if (toolkit !== undefined && item.toolkit !== toolkit) continue
      const to = building.newestGood(item.id)
      if (to !== null) void carryItem(project, item.id, to)
    }
  }
  // A toolkit that is loaded again while a project is open: what was held while it was away is carried.
  loader.onStarted(carryAll)
  // After the scene is told of the build, so that the picture is of it.
  building.onRecord((projectId, { item, status }) => {
    if (status === 'ok') pictures.after(projectId, item)
  })
  // A new project is a new baseline for the toolkits that are on, and for the builds that run.
  holder.onChange((project) => cardAsks.opened(project))
  holder.onChange((project) => marks.keepOnly(project?.id ?? null))
  holder.onChange((project) => brief.keepOnly(project?.id ?? null))
  holder.onChange((project) => folders.keepOnly(project?.id ?? null))
  holder.onChange((project) => exportStore.keepOnly(project?.id ?? null))
  // What is kept up to date is exported after each good build, as a job of its item: it holds no turn.
  building.onRecord((projectId, { item, status }) => {
    const project = openProject(projectId)
    if (project && status === 'ok') savedExports.after(project, item)
  })
  // Not waited for: the builds of a project go on behind the window. Left projects were stopped as they closed.
  holder.onChange((project) => {
    if (!project) return
    // A container's mounts are fixed when it starts: one started with no project, or another, does not see this one.
    void engines.projectOpened(project.dir, (mark) => building.goesOnUnder(mark)).then(checkAgain).catch((e: unknown) => console.error(e))
    // The checks once each item has been looked at: before that no build is known. Not for a project left meanwhile.
    void building.start(project).then(() => {
      if (holder.project()?.id !== project.id) return
      // What a run before this one left uncarried, as when the app quit or a toolkit did not load.
      carryAll()
      cardAsks.ask()
      checker.soon(project)
    })
  })
  // What main asks of the window, and what is kept of the view it shows.
  const asker = windowAsker(() => mainWindow)
  askWindow = asker.askWindow
  const views = new ViewDesk(asker.askWindow, selection)
  // And what a toolkit asks of the same views (`host.scene.look` and `show`), by the rules of the agent's tools.
  parts.viewing = sceneViews({
    items,
    builds: building,
    jobs,
    sessionToolkits: switchedOn,
    captureOptions: (id, kind, viewId) => captureOptionsOf(id, parts, kind, viewId),
    show: (request) => views.show(request),
    look: (request) => views.look(request)
  })
  /** The requirement checks of the toolkits switched on: those a session was given, or else the file's. */
  const offeredChecks = (project: ProjectInfo, on?: ReadonlySet<string>): OfferedCheck[] =>
    items.switchedOn(project, on).flatMap((toolkit) => [...checksOf(toolkit, parts).values()].map((def) => ({ toolkit, def })))
  registerHostTools(registry, {
    selection,
    marks,
    scene,
    items,
    itemRemoval,
    builds: building,
    compare,
    jobs,
    followingExports: (project, itemId) => savedExports.followingLines(project, itemId),
    show: (request) => views.show(request),
    look: (request) => views.look(request),
    captureOptions: (id, kind, viewId) => captureOptionsOf(id, parts, kind, viewId),
    sessionToolkits: switchedOn,
    checks: offeredChecks,
    sessionMode: (id) => running.mode(id),
    toolkits: async () => (await toolkitStates({ loader, registry, readiness })).map((t) => ({ id: t.id, name: t.name, state: agentWords(t) }))
  })
  registerBriefTools(registry, {
    brief,
    links,
    checker,
    scopes,
    linkList,
    itemKind: (project, itemId) => items.all(project).find((one) => one.id === itemId),
    checks: offeredChecks,
    sessionToolkits: switchedOn,
    turnNow: (id) => running.turnNow(id),
    prompts: (project) => listPrompts(project.dir)
  })
  // The host's tools that have a file of their own.
  for (const tool of [...exportTools({ exporter, saved: savedExports, sessionMode: (id) => running.mode(id) }), ...shelfTools({ shelf, sessionToolkits: switchedOn, sessionMode: (id) => running.mode(id) }), ...libraryTool({ library: libraries, sessionToolkits: switchedOn })]) registry.add(tool)
  // A download is saved in the cache while it is added: under test in the run's profile.
  /**
   * The items of a toolkit whose builds run or wait in the open project, then those whose long builds go on in projects
   * that were left.
   */
  function buildingWith(toolkit: string): string[] {
    const project = opened?.project()
    if (!builds) return []
    const mine = new Set(project ? items.all(project).filter((item) => item.toolkit === toolkit).map((item) => item.id) : [])
    const here = project ? builds.underWay(project.id).filter((one) => mine.has(one.item)).map((one) => one.item) : []
    return [...here, ...builds.awayOf(toolkit)]
  }
  // Where each toolkit's engines run, as the person chooses in the Toolkits room (`toolkits/engineChoice.ts`).
  const engineChoices = choosingEngines({
    offer: (id) => {
      const manifest = loader.loaded().find((one) => one.manifest.id === id)?.manifest
      return manifest ? containerOf(manifest, platformOf()) : null
    },
    where: (id) => engines.where(id),
    runtime: async () => {
      const found = await engines.runtime()
      return found ? { found: true as const, kind: found.kind, usable: true } : { found: false as const }
    },
    save: (id, where) => {
      const { engineIn, ...rest } = config.read()
      const next: Record<string, 'container'> = { ...engineIn }
      if (where === 'container') next[id] = 'container'
      else delete next[id]
      return config.save({ ...rest, ...(Object.keys(next).length > 0 ? { engineIn: next } : {}) })
    },
    endEngines: (id) => engines.disposeOwner(id),
    check: (id) => readiness.run(id),
    building: buildingWith,
    // Of any kind, running or on its way, with no record: the engines they ran on are about to end.
    stopBuilds: (id) => building.stopToolkit(opened?.project()?.id ?? '', id),
    // The checks that run again tell the window.
    changed: () => {},
    name: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.name ?? id
  })
  const desk = toolkitsDesk({
    engines: engineChoices,
    loader, registry, readiness, into: installedToolkitsDir(), downloads: join(isTest ? testCacheDir(dataDir) : cacheDir(), 'downloads'),
    pickFolder: () => pickFolder('toolkit'), pickFile: pickArchive,
    notify: (id, text) => notices.notify(id, text)
  })
  // The files of the loaded toolkits and of the open project's `.molda/`, for the window.
  serveProtocols(protocol, {
    toolkit: (id) => loader.loaded().find((toolkit) => toolkit.manifest.id === id)?.dir,
    icons: (id) => desk.icons(id),
    project: (id) => openProject(id)?.dir
  })
  mountMcp(http, {
    project: openProject,
    registry,
    switchedOn,
    toolkitName: (id) => loader.loaded().find((one) => one.manifest.id === id)?.manifest.name ?? id,
    // Kept here, where they were answered, for the tool's card: the chat never reads a file the CLI names.
    pictures: (projectId, toolUseId, pictures) => running.keepToolPictures(projectId, toolUseId, pictures),
    instructions: () => `The tools of ${APP_TITLE}, for the project that is open. Call ${toolName('project')} to learn what this project is.`
  })
  if (isDebug) console.error(`[${APP.name}] listening at ${http.url('/')}`)
  // A folder of a project that MOLDA may not write into is said once.
  tellNotOwn(notices)
  /** The brief and the links as the window asks of them. */
  const briefOfWindow = briefDesk({
    project: openProject,
    openProject: () => holder.project(),
    knownDirs: () => config.read().projects.map((one) => one.dir),
    brief,
    links,
    linkList,
    scopes,
    checker,
    questions,
    items,
    itemKind: (project, itemId) => items.all(project).find((one) => one.id === itemId),
    checks: (project) => offeredChecks(project)
  })
  /** Each notice of a new project is shown once, by an id of its own. */
  let toldOfNew = 0
  // One question about a new item at a time, whichever way it was asked for: a toolkit's UI or the window's form.
  const toolkitCreate = createFor({ items, pickFile, ask: (request) => asker.askWindow('confirm', request, request.timeoutMs) })
  // Before any project is opened: it records opens and closes (`opened.onChange`).
  registerIpc({
    opened: holder,
    config,
    sessions: running,
    trust,
    models,
    showTheme: (theme) => {
      const ground = themeSource(theme)
      // What shows behind the page, as the window is made larger.
      mainWindow?.setBackgroundColor(ground)
    },
    window: () => mainWindow,
    pickFolder,
    selection,
    pinOnRef: async (project, ref) => {
      const pinned = await pinOnRef({ items, scene, marks }, project, ref, '', 'person')
      if (!pinned.ok) throw new Error(pinned.problem)
      return pinned.mark
    },
    selectionSaid: async (id) => {
      const project = openProject(id)
      return project ? selectionSaid(selection.get(id), describeSelected(project)) : { entries: [], more: 0 }
    },
    resolveShow: (project, asked) => resolveShow({ items, builds: building, jobs }, project, asked),
    views: {
      takeAnswer: asker.takeAnswer,
      takeHeard: asker.takeHeard,
      tellLooking: (id, view) => {
        views.tellLooking(id, view)
        pictures.shown(id)
      },
      selectShown: (id, ref) => views.selectShown(id, ref)
    },
    marks,
    brief: briefOfWindow,
    createWith: (spec) =>
      createWith(spec, {
        opened: holder,
        addWords: (id, words) => brief.add(id, { kind: 'words', scope: { on: 'project' }, text: words }, { by: 'person' }),
        asPrompt: (id, entryId) => brief.asPrompt(id, entryId),
        addReferences: (id, paths) => briefOfWindow.addReferences(id, { on: 'project' }, paths),
        startSession: (project) => running.start(project),
        send: (sessionId, text) => running.send(sessionId, { text }),
        say: (project, words) => notices.notify(`new-project:${project.dir}:${++toldOfNew}`, words)
      }),
    pictures,
    hostReady: async () => ({
      claude: findCommand(mainAdapter(process.env).probe.command, agentEnv(process.env).PATH) !== null,
      agentReplaced: agentReplaced(process.env)
    }),
    toolkits: desk,
    scene,
    uiCalls,
    projectToolkits: projectToolkitsDesk({
      book: () => holder.book(),
      states: () => toolkitStates({ loader, registry, readiness }),
      running: () => {
        const project = holder.project()
        return project !== null && running.underWay(project.id)
      },
      given: () => {
        const project = holder.project()
        return project ? switches.of(project.id) : undefined
      },
      switchedOn: carryAll
    }),
    notices,
    items,
    newItem: newItem({ items, createFor: toolkitCreate }),
    itemRemoval,
    createFor: toolkitCreate,
    placeBeside: placerBeside({
      items,
      box: async (project, itemId) => {
        const drawing = await scene.drawing(project, itemId)
        return drawing.ok ? drawnBox(drawing.glb, drawing.refs, drawing.space) : null
      }
    }),
    builds: building,
    compare,
    goBack: goBackDesk,
    sizes,
    jobs,
    exports: {
      store: exportStore,
      exporter,
      saved: savedExports,
      onBuild: (fn) => void building.onRecord(fn),
      // Under test no file manager is opened: what would be shown is kept for a spec to read.
      reveal: (path) => (isTest ? void revealed.push(path) : shell.showItemInFolder(path))
    },
    shelf,
    library: libraries,
    folders,
    rename: (dir, name) => renameProject(dir, name, { opened: holder, known: () => config.read().projects.map((one) => one.dir), offering: (projectId) => folders.offers(projectId) !== null }),
    reveal: (path) => (isTest ? void revealed.push(path) : shell.showItemInFolder(path)),
    trash: (path) => (isTest ? Promise.resolve(void trashed.push(path)) : shell.trashItem(path)),
    underTest: isTest
  })
  // What a spec needs of main that it cannot reach through the window.
  if (isTest) {
    const mcpFor = (projectId: string): { url: string; token: string } => ({ url: http.url(`/mcp/${projectId}`), token: http.grant([`/mcp/${projectId}`]) })
    // A loader of its own, as the bundle has it, for a spec that loads the same folder twice.
    const newLoader = (deps: LoaderDeps): Loader => new Loader(deps)
    Object.assign(globalThis, { [APP.mainHook]: { mcpFor, loader: newLoader, revealed, trashed, leaving } })
  }

  // Before the window: the first session is given what they register. One that fails or hangs does not stop the start.
  // After the desk has swept, which may put a toolkit back.
  await desk.swept
  await loader.loadAll(await locate({ builtIn: builtInToolkitsDir(), installed: installedToolkitsDir() }))

  // The folder named at this start, else the project open last. One that cannot be opened leaves the Projects room.
  const first = askedAtStart ?? config.read().last
  if (first !== undefined) await holder.open(first).catch((e: Error) => console.error(e.message))
  mainWindow = createWindow(config.read().theme)
  followTheme(nativeTheme, () => mainWindow)
  // Not waited for: a check may take as long as it is given.
  void readiness.runAll()
}

void app.whenReady().then(async () => {
  if (!isFirst) return
  // With no window there is nothing to close, so a start that fails would leave a process nobody sees.
  await start().catch(fail)
})

// Sessions are ended, each loaded toolkit is deactivated and the toolkits' engines are ended, in that order (`quit.ts`),
// and the quit waits until they have gone: a session that will not leave is killed two seconds after it is asked to.
// The quit waits once, `QUIT_LIMIT_MS` at most, and what is still there then is killed with it. The open project is not
// closed: it is opened again at the next start.
const quitWaits = quitGate(QUIT_LIMIT_MS)
const leave = leaveOnce(() => ({ sessions, toolkits: toolkitLoader, engines }))

app.on('before-quit', (event) => {
  // Before anything ends, on a Mac, whose Cmd+Q comes here: a quit that would lose a long build asks, and a no keeps
  // MOLDA as it was. On Linux a person quits by closing the window, which asks (`createWindow`), and what comes here
  // is a signal (SIGTERM, SIGHUP, SIGINT, which Chromium turns into a quit before Node hears them, as at a logout) or
  // MOLDA's own: never held.
  const asked = isMac ? mayQuit() : null
  if (asked) {
    event.preventDefault()
    void asked.then((yes) => yes && app.quit())
    return
  }
  quitting = true
  // First, and at once: a build is aborted before its engine goes, so that it leaves no record.
  void builds?.stop()
  cancelActions?.()
  jobs.close()
  // A job that does not heed its signal is waited for until it is given up on.
  const wait = quitWaits([leave(), jobs.ending(), configWriting(), marksWriting(), briefWriting(), exportsWriting(), builds?.writing() ?? null])
  if (!wait) return
  event.preventDefault()
  void wait.then(() => app.quit())
})
app.on('will-quit', () => {
  void builds?.stop()
  jobs.close()
  sessions?.killAll()
  engines.killAll()
})

// Closing the window ends the app: sessions do not outlive it.
app.on('window-all-closed', () => app.quit())
