// The processes of the toolkits' own: their engines, whose pipes the toolkit speaks over itself, and their `uv sync`.
// Each leads a process group of its own, so that what it starts goes with it. Only a group of a process started here is
// ever signalled. Which uv is run is chosen here too: the one on `PATH`, or the one that comes with the app.
//
// Nothing an environment keeps names the toolkit's folder, which may be another at the next start (an AppImage is
// mounted at a new path each time): the engine's own project is never installed there, and is run from its source
// through `PYTHONPATH`.
//
// Where the person chose a container for a toolkit and its manifest offers one for this platform, its engines run in
// that image instead (`container.ts`): each is one `run` of Docker's or Podman's CLI, whose client is the process held
// here, and the container is ended by its name, since ending the client does not end it. Its environment is the image,
// which is pulled only by `sync`, the person's press.

import { type ChildProcessWithoutNullStreams, execFile, spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { type Dirent, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { PassThrough } from 'node:stream'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { ContainerPlatform, Engine, MainHost } from '@molda/sdk'
import pinned from '../../../../scripts/uv.json'
import { APP, APP_TITLE } from '../../shared/app'
import { environmentsDir } from '../paths'
import { withoutSession } from '../sessions/agentEnv'
import { said, within } from '../../shared/within'
import { type BuildMark, buildMark } from './asker'
import {
  type ContainerOffer,
  containerName,
  handedProblem,
  imageVerdict,
  inAppImage,
  type MountPlaces,
  mountsFor,
  NO_REASON,
  platformOf,
  RUN_LABEL,
  type Runtime,
  runArgs,
  runtimeOf,
  runtimeWords,
  saysNoImage,
  withoutRuntimeHint
} from './container'
import { copyOutOfAppImage } from './containerCopy'

type Spec = { command: string[]; cwd?: string; env?: Record<string, string>; reads?: string[]; writes?: string[] }
type PythonSpec = Parameters<MainHost['engine']['python']>[0]

/** Time to leave once its input is closed, and again once it is asked to. */
const LEAVE_GRACE_MS = 2000
const TERM_GRACE_MS = 2000
/** What is kept of an engine's stderr: its last lines, each cut to its end. */
const TAIL_LINES = 200
const TAIL_LINE = 2000
/** How long the last words of an engine that has gone are waited for: what left its group may still hold the pipe. */
const LAST_WORDS_MS = 500

/** The file in an environment's folder that says it was made, and from which lock. */
const MARKER = `${APP.name}-synced.json`
const LOCK = 'uv.lock'
/** How long uv has to say its version. */
const UV_MS = 3000
/** The lines of what uv said that a failed sync keeps, the newest. */
const KEPT_LINES = 4
/** How far a toolkit's folder is searched for its `uv.lock` files: folders below it, and entries looked at in all. */
const LOCK_SEARCH_DEPTH = 3
const LOCK_SEARCH_ENTRIES = 2000

/** The file in an environment's folder that says which Python project the toolkit's image was pulled for. */
const CONTAINER_MARKER = `${APP.name}-container.json`
/** Where an image keeps its environment, inside it. */
const IMAGE_ENV = '/opt/venv'
const IMAGE_PYTHON = `${IMAGE_ENV}/bin/python`
/** How long the runtime has to say its version, and then to answer a question of it or to kill a container by name. */
const RUNTIME_VERSION_MS = 3000
const RUNTIME_ASK_MS = 5000
/** How long the sweep at a start may take, all told. */
const SWEEP_MS = 10_000
/** The folder under a toolkit's cache that is its container's home. */
const CONTAINER_HOME = '_home'

/** The version of the uv that comes with the app, which `scripts/fetch-uv.mjs` fetches. */
export const BUNDLED_UV_VERSION: string = pinned.version

/**
 * A Python engine that may sync first, since `uv run` cannot leave the project out of what it installs: a sync that
 * does, which keeps what else the environment holds as `uv run` would, and then a run that changes nothing. What the
 * sync prints goes to stderr and it reads nothing, so the engine's pipes carry the engine's words alone. `$0` is uv,
 * then come the project's folder, the module and its arguments.
 */
const SYNC_THEN_RUN =
  '"$0" sync --no-install-project --inexact --project "$1" </dev/null >&2 || exit; ' +
  'project=$1 module=$2; shift 2; exec "$0" run --no-sync --project "$project" python -m "$module" "$@"'

/** What uv said of its version: whether it is there, whether it ran to a good end, and the version it said. */
interface Asked {
  found: boolean
  ok: boolean
  version?: string
}

const answerOf = (code: string | undefined, ok: boolean, stdout: unknown): Asked => {
  if (code === 'ENOENT' || code === 'EACCES') return { found: false, ok: false }
  const version = /\b(\d+\.\d+\.\d+)\b/.exec(String(stdout ?? ''))?.[1]
  return { found: true, ok, ...(version ? { version } : {}) }
}

/** Whether `version` is at least `least`, number by number. */
const atLeast = (version: string, least: string): boolean => {
  const [one, other] = [version, least].map((each) => each.split('.').map(Number))
  const at = one.findIndex((part, i) => part !== other[i])
  return at < 0 || one[at] > other[at]
}

/** Whether the uv on `PATH` is the one to run: it ran well, in time, and is no older than the app's. */
const serves = (asked: Asked): boolean => asked.ok && asked.version !== undefined && atLeast(asked.version, BUNDLED_UV_VERSION)

const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

interface Marker {
  /** The Python project synced, as the toolkit named it. */
  project: string
  /** The SHA-256 of its lock as the sync began. */
  lock: string
}

export interface EnginesOptions {
  /** The folder of the toolkits' environments. */
  envs?: () => string
  /** The environment engines inherit; MOLDA's own when not said. */
  env?: Record<string, string | undefined>
  /** How long uv has to say its version. */
  uvMs?: number
  /** The uv that came with the app (`bundledUv` of `paths.ts`); none when not said. */
  bundled?: () => string | null
  /** The image `owner`'s engines run in: where the person chose a container and the manifest offers one here; else null. */
  containerFor?: (owner: string) => ContainerOffer | null
  /** What `owner`'s container mounts, beside its folder and what a call names. */
  placesFor?: (owner: string) => Omit<MountPlaces, 'toolkitDir' | 'toolkitFrom' | 'toolkitId'>
  /**
   * Whether a long build of the project in this folder goes on after it was closed (`Builds.awayDirs`): an engine its
   * build starts is mounted with it, though another is open.
   */
  goesOn?: (dir: string) => boolean
  /** The AppImage's mount (`APPDIR`), where the app runs from one: a toolkit's folder in it is mounted from a copy. */
  appDir?: string
  /** The folder of `owner`'s copies of its folder, in MOLDA's cache: `<cache>/containers/<id>`. */
  copiesFor?: (owner: string) => string
  /** The runtime's command line, in place of looking for `docker` and then `podman` on `PATH`: the stand-in under test. */
  runtimeCommand?: string[]
  /** How long the runtime has to answer a question of it, or to kill a container. */
  askMs?: number
  /** This run's id, the value of the label of every container it starts. A new one when not said. */
  runId?: string
  /** The person's home folder, which no container is handed whole. */
  home?: string
  /** This computer's platform for images. */
  platform?: ContainerPlatform | null
}

/** What `Engines.runtimeState` says of the runtime: found, and whether it answers now. */
export type RuntimeState =
  | { found: false }
  | { found: true; kind: Runtime['kind']; version?: string; usable: boolean; problem?: string }

/** The toolkit's environment where it is an image: `environment` of the SDK. */
export interface ImageEnvironment {
  made: boolean
  current: boolean
  dir: string
  asked?: false
  problem?: string
  image?: { ref: string; megabytes?: number; bytes?: number }
}

/** What this file needs of what it runs: an engine, or a run of uv. */
interface Running {
  dispose(): Promise<void>
  kill(): void
  /** Settles when the process has gone. */
  closed: Promise<void>
}

/** A child that leads a process group of its own. */
function spawnLeader(spec: Spec, env: Record<string, string>): ChildProcessWithoutNullStreams {
  const [command, ...args] = spec.command
  return spawn(command, args, { cwd: spec.cwd, env, detached: true, stdio: 'pipe' })
}

/** Signals the group: the child and whatever it started. */
function signalGroup(child: ChildProcessWithoutNullStreams, name: NodeJS.Signals): void {
  if (child.pid === undefined || child.pid <= 1) return
  try {
    process.kill(-child.pid, name)
  } catch {
    // The group has gone.
  }
}

/** Why a start failed, of a command that never ran. */
const notStarted = (command: string, e: NodeJS.ErrnoException): string => (e.code === 'ENOENT' ? `${command} was not found` : e.message)

/**
 * Asks a child to go: its input is closed, then its group is asked to end, then it is killed. `last`, where there is
 * one, is what kills it in place of a SIGKILL of the group, which comes after it all the same: a container by its name.
 */
async function endGroup(child: ChildProcessWithoutNullStreams, closed: Promise<unknown>, last?: () => Promise<void>): Promise<void> {
  const goneWithin = async (ms: number): Promise<boolean> => (await within(closed.then(() => true), ms)) !== null
  child.stdin.end()
  if (await goneWithin(LEAVE_GRACE_MS)) return
  signalGroup(child, 'SIGTERM')
  if (await goneWithin(TERM_GRACE_MS)) return
  if (last) await last()
  signalGroup(child, 'SIGKILL')
  await goneWithin(TERM_GRACE_MS)
}

/** The end of what is written to a stream: the last `TAIL_LINES` lines, the one that has no end yet among them. */
function tailOf(): { add(text: string): void; read(): string } {
  const lines: string[] = []
  let open = ''
  const cut = (line: string): string => (line.length > TAIL_LINE ? line.slice(-TAIL_LINE) : line)
  return {
    add(text) {
      const parts = (open + text).split('\n')
      open = cut(parts.pop()!)
      for (const line of parts.slice(-TAIL_LINES)) lines.push(cut(line))
      if (lines.length > TAIL_LINES) lines.splice(0, lines.length - TAIL_LINES)
    },
    read: () => (open ? [...lines, open].slice(-TAIL_LINES) : lines).join('\n')
  }
}

/**
 * An engine, whose pipes are the toolkit's. Nothing here reads its stdout, and its stderr is always read, so neither
 * holds the app up. It has gone when its process has: not when its pipes close, which waits for whoever reads them.
 */
function startEngine(
  spec: Spec,
  env: Record<string, string>,
  contained?: { kill(): Promise<void>; killNow(): void; missing: string }
): Running & { engine: Engine } {
  const [command] = spec.command
  const child = spawnLeader(spec, env)
  const tail = tailOf()
  let hasExited = false
  let disposing: Promise<void> | undefined
  let leave!: (how: { code: number | null; signal: string | null }) => void
  const exited = new Promise<{ code: number | null; signal: string | null }>((done) => (leave = done))
  const closed = exited.then(() => {})

  child.stdin.on('error', () => {}) // A write to a child that has gone is heard of by its exit.
  child.stdout.on('error', () => {})
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (text: string) => tail.add(text))
  child.stderr.on('error', () => {})
  child.on('error', (e: NodeJS.ErrnoException) => {
    if (child.pid !== undefined) return
    hasExited = true
    tail.add(contained && e.code === 'ENOENT' ? `${contained.missing}\n` : `could not run ${command}: ${notStarted(command, e)}\n`)
    leave({ code: null, signal: null })
  })
  child.on('exit', (code, signal) => {
    // What it left in its group goes now, while the group's number is still its.
    signalGroup(child, 'SIGKILL')
    // A client ended by a signal leaves its container running: it goes by its name.
    if (contained && signal !== null) contained.killNow()
    hasExited = true
    child.stdin.destroy()
    const how = { code, signal }
    if (child.stderr.readableEnded) return leave(how)
    const late = setTimeout(() => leave(how), LAST_WORDS_MS)
    child.stderr.once('end', () => {
      clearTimeout(late)
      leave(how)
    })
  })

  const dispose = (): Promise<void> => (disposing ??= hasExited ? closed : endGroup(child, closed, contained?.kill))
  return {
    closed,
    dispose,
    kill: () => {
      if (hasExited) return
      contained?.killNow()
      signalGroup(child, 'SIGKILL')
    },
    engine: { stdin: child.stdin, stdout: child.stdout, stderrTail: () => (contained ? withoutRuntimeHint(tail.read()) : tail.read()), exited, dispose }
  }
}

/** The SHA-256 of the file; null for one that cannot be read. */
const hashOf = (path: string): string | null => {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex')
  } catch {
    return null
  }
}

/**
 * The hash of each `uv.lock` the toolkit carries: of its folder and of the folders below it, `LOCK_SEARCH_DEPTH` down,
 * of which `LOCK_SEARCH_ENTRIES` entries are looked at. They are gone through level by level, so that what one folder
 * holds hides no other beside it. A folder behind a link is not gone into, nor is `node_modules` or a hidden one. A
 * lock that is a link is read, as `lockOf` reads it.
 */
function locksIn(toolkitDir: string): string[] {
  const folders = [{ path: toolkitDir, depth: 0 }]
  let left = LOCK_SEARCH_ENTRIES
  // The list grows as it is gone through.
  for (const { path, depth } of folders) {
    if (depth === LOCK_SEARCH_DEPTH || left === 0) continue
    let entries: Dirent[]
    try {
      entries = readdirSync(path, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries.slice(0, left)) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      folders.push({ path: join(path, entry.name), depth: depth + 1 })
    }
    left -= Math.min(left, entries.length)
  }
  return folders.flatMap(({ path }) => {
    const hash = hashOf(join(path, LOCK))
    return hash === null ? [] : [hash]
  })
}

const cancelled = (what = 'making the environment'): Error => new Error(`${what} was cancelled`)

/**
 * A run of `uv sync`, which says its lines as it goes and leads a group of its own. `done` settles when uv has gone:
 * it rejects with what uv last said when it failed, or with why it could not be run, and as cancelled when it was
 * ended, whatever it answered.
 */
function runSync(
  command: string[],
  env: Record<string, string>,
  say: (line: string) => void,
  { program, doing }: { program: string; doing: string } = { program: 'uv', doing: 'making the environment' }
): Running & { done: Promise<void> } {
  const child = spawnLeader({ command }, env)
  const tail: string[] = []
  let ended = false
  let stopped = false
  const heard = (line: string): void => {
    const plain = line.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').trim()
    if (plain === '' || stopped) return
    tail.push(plain)
    if (tail.length > KEPT_LINES) tail.shift()
    say(plain)
  }
  for (const stream of [child.stdout, child.stderr]) {
    let partial = ''
    stream.setEncoding('utf8')
    stream.on('data', (text: string) => {
      const lines = (partial + text).split(/\r?\n|\r/)
      partial = lines.pop()!.slice(-TAIL_LINE)
      lines.forEach(heard)
    })
    stream.on('end', () => heard(partial))
    stream.on('error', () => {})
  }
  child.stdin.on('error', () => {})
  child.stdin.end()

  const done = new Promise<void>((resolve, reject) => {
    let late: NodeJS.Timeout | undefined
    const end = (error?: Error): void => {
      if (ended) return
      ended = true
      clearTimeout(late)
      if (stopped) reject(cancelled(doing))
      else if (error) reject(error)
      else resolve()
    }
    const left = (code: number | null, signal: string | null): void =>
      end(code === 0 ? undefined : new Error(tail.join('\n') || (signal ? `${program} was ended by ${signal}` : `${program} stopped with status ${code}`)))
    child.once('error', (e) => {
      if (child.pid === undefined) end(new Error(`could not run ${program}: ${e.message}`))
    })
    child.once('exit', (code, signal) => {
      // What it left in its group goes now, while the group's number is still its.
      signalGroup(child, 'SIGKILL')
      // What left the group may hold the pipes open: they are not waited for long.
      late = setTimeout(() => left(code, signal), LAST_WORDS_MS)
    })
    // `close`: by then its last words have been read.
    child.once('close', left)
  })
  const closed = done.catch(() => {})
  // At once, when ended: it holds nothing that a kill would lose, and a sync begun again takes up where it was.
  const kill = (): void => {
    if (ended) return
    stopped = true
    signalGroup(child, 'SIGKILL')
  }
  return { done, closed, kill, dispose: () => (kill(), closed) }
}

/** Whether `path` is `folder` or under it. */
const isUnder = (folder: string, path: string): boolean => {
  const way = relative(folder, path)
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

/**
 * Whether `folder`, links followed, is a folder that is there in `toolkitDir`. One that is not there cannot be told:
 * a link on the way to it, or one that leads nowhere yet, may take it out of the toolkit.
 */
const isFolderIn = (toolkitDir: string, folder: string): boolean => {
  try {
    const real = realpathSync(folder)
    return isUnder(realpathSync(toolkitDir), real) && statSync(real).isDirectory()
  } catch {
    return false
  }
}

/** The hash of the lock of the toolkit's project `project`; null where there is no such project or lock. */
function lockOf(toolkitDir: string, project: string): string | null {
  try {
    return hashOf(join(projectIn(toolkitDir, project), LOCK))
  } catch {
    return null
  }
}

/** The folder of the Python project `project` of the toolkit; one that is not inside it is refused. */
function projectIn(toolkitDir: string, project: string): string {
  const folder = resolve(toolkitDir, project)
  if (!project || isAbsolute(project) || !isUnder(resolve(toolkitDir), folder) || !isFolderIn(toolkitDir, folder)) {
    throw new Error(`${JSON.stringify(project)} is no Python project inside the toolkit's folder`)
  }
  return folder
}

/** An engine that never ran, for why: it has gone already, and says why in its stderr. */
function failedEngine(words: string): Running & { engine: Engine } {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  stdout.end()
  const exited = Promise.resolve({ code: null, signal: null })
  const closed = exited.then(() => {})
  return { closed, dispose: () => closed, kill: () => {}, engine: { stdin, stdout, stderrTail: () => words, exited, dispose: () => closed } }
}

/** What a run of the runtime's CLI answered: whether it ended well, and what it said. */
interface Said {
  ok: boolean
  found: boolean
  stdout: string
  stderr: string
  /** It was ended for not answering in time. */
  timedOut?: boolean
}

/** Runs the runtime's CLI with `args`, for at most `ms`. Never rejects. */
function askRuntime(command: string[], args: string[], env: Record<string, string>, ms: number): Promise<Said> {
  const [program, ...before] = command
  return new Promise((resolve) => {
    const child = execFile(program!, [...before, ...args], { timeout: ms, killSignal: 'SIGKILL', env, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = (error as NodeJS.ErrnoException | null)?.code
      const timedOut = (error as { killed?: boolean } | null)?.killed === true
      resolve({ ok: !error, found: code !== 'ENOENT' && code !== 'EACCES', stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), ...(timedOut ? { timedOut } : {}) })
    })
    child.stdin?.end()
  })
}

/** The same, holding the app until it answers: for what cannot wait. */
function askRuntimeNow(command: string[], args: string[], env: Record<string, string>, ms: number): Said {
  const [program, ...before] = command
  const done = spawnSync(program!, [...before, ...args], { timeout: ms, killSignal: 'SIGKILL', env, encoding: 'utf8' })
  const code = (done.error as NodeJS.ErrnoException | undefined)?.code
  const timedOut = code === 'ETIMEDOUT'
  return { ok: !done.error && done.status === 0, found: code !== 'ENOENT' && code !== 'EACCES', stdout: done.stdout ?? '', stderr: done.stderr ?? '', ...(timedOut ? { timedOut } : {}) }
}

/** What the runtime said of a question it did not answer, for the person. */
const whyOf = (said: Said): string => runtimeWords(said.stderr.trim() || said.stdout) || NO_REASON

/** What `info` is asked: a word that says whether the containers run as the person. */
const INFO_FORMAT: Record<Runtime['kind'], string> = { docker: '{{json .SecurityOptions}}', podman: '{{.Host.Security.Rootless}}' }

const rootlessIn = (kind: Runtime['kind'], said: string): boolean => (kind === 'podman' ? said.trim() === 'true' : said.includes('rootless'))

const RUNTIME_WORDS: Record<Runtime['kind'], string> = { docker: 'Docker', podman: 'Podman' }

const NO_RUNTIME = 'No Docker or Podman was found on this computer.'

/** Makes `inside` under `base`, following no link on the way: a link there is refused, as `own.ts` would. */
function makeOwn(base: string, ...inside: string[]): string {
  let at = base
  for (const name of inside) {
    at = join(at, name)
    let stat
    try {
      stat = lstatSync(at)
    } catch {
      mkdirSync(at)
      continue
    }
    if (!stat.isDirectory()) throw new Error(`${name} in the project's .molda folder is a link or a file, so no engine's container is given it`)
  }
  return at
}

export class Engines {
  /** By owner: those that have not gone. */
  private readonly running = new Map<string, Set<Running>>()
  /** Every one that has not gone, those being disposed among them. */
  private readonly all = new Set<Running>()
  /** The app is leaving: all are being ended, and one started now would be left behind. */
  private leaving = false
  /** The owners whose environment is being made. */
  private readonly syncing = new Set<string>()
  /** The uv chosen at the last look; none before the first. */
  private chosen?: string
  private readonly syncedListeners = new Set<(owner: string) => void>()
  /** The runtime found, kept for the run once there is one. */
  private found?: Runtime
  /**
   * The project of each owner's container that a mount names, for a project's close, and the mark of the build whose run
   * started it, if one did: a long build that goes on after its project was left keeps its own containers alone.
   */
  private readonly mounting = new Map<Running, { project: string | null; mark?: BuildMark }>()
  /** The Python project of each owner's engine, as a call named it last. */
  private readonly projects = new Map<string, string>()
  /** Each image and lock hash found to match at a start: an image by its digest never changes, so it is asked once a run. */
  private readonly matched = new Set<string>()
  /** The same by the same key, for an image made from another lock: a digest's labels never change, so neither does this. */
  private readonly mismatched = new Map<string, string | null>()
  private readonly runId: string
  private readonly askMs: number

  constructor(private readonly opts: EnginesOptions = {}) {
    this.runId = opts.runId ?? randomUUID()
    this.askMs = opts.askMs ?? RUNTIME_ASK_MS
  }

  /** Where `owner`'s engines run now. */
  where(owner: string): 'native' | 'container' {
    return this.offerOf(owner) ? 'container' : 'native'
  }

  private offerOf(owner: string): ContainerOffer | null {
    return this.opts.containerFor?.(owner) ?? null
  }

  /** Told, by its owner, of each sync that ended well: the environment is as its lock says now. */
  onSynced(cb: (owner: string) => void): () => void {
    this.syncedListeners.add(cb)
    return () => void this.syncedListeners.delete(cb)
  }

  /** An engine has not gone yet. */
  get busy(): boolean {
    return this.all.size > 0
  }

  /** `toolkitDir`: the toolkit's folder, which its container mounts where its engine runs in one. */
  start(owner: string, spec: Spec, toolkitDir?: string): Engine {
    if (!Array.isArray(spec.command) || !spec.command[0] || !spec.command.every((part) => typeof part === 'string')) {
      throw new Error('an engine is started with a command: a list of strings, the program first')
    }
    // Refused, not passed over: a toolkit that asked for lines would wait for answers nothing reads.
    if ((spec as Spec & { framing?: unknown }).framing !== undefined) {
      throw new Error("engine.start takes no framing: an engine's pipes are the toolkit's to speak over. Leave `framing` out.")
    }
    this.notLeaving()
    const offer = this.offerOf(owner)
    if (offer && toolkitDir !== undefined) return this.startContained(owner, offer, spec, toolkitDir)
    const { reads: _r, writes: _w, ...native } = spec
    const started = startEngine({ ...native, cwd: spec.cwd ?? toolkitDir }, { ...this.inherited(), ...spec.env })
    this.keep(owner, started)
    return started.engine
  }

  /** One `run` of the runtime: refused before it runs for what a mount cannot be. */
  private startContained(owner: string, offer: ContainerOffer, spec: Spec, toolkitDir: string): Engine {
    const home = this.opts.home ?? homedir()
    const why = handedProblem(spec.reads, 'reads', home) ?? handedProblem(spec.writes, 'writes', home)
    if (why) throw new Error(why)
    const given = this.opts.placesFor?.(owner)
    if (!given) throw new Error('no engine runs in a container here')
    // Started from within a build's run: mounted with that build's project, which is no longer the open one where it
    // was closed while its long build goes on. Where it is neither, there is no project to mount, and none is guessed.
    const mark = buildMark() ?? undefined
    const build = mark?.project.dir
    if (build !== undefined && build !== given.project && !this.opts.goesOn?.(build)) {
      throw new Error('This engine is for a build of a project that is not open, and no build of it goes on: it is not started.')
    }
    const places = build === undefined ? given : { ...given, project: build }
    const runtime = this.runtimeNow()
    if (!runtime) {
      const failed = failedEngine(`${NO_RUNTIME} Install one, or run this toolkit's engine on this computer in the Toolkits room.`)
      this.keep(owner, failed)
      return failed.engine
    }
    const stale = this.staleImage(owner, offer, toolkitDir, runtime)
    if (stale) {
      const failed = failedEngine(stale)
      this.keep(owner, failed)
      return failed.engine
    }
    // In an AppImage the toolkit's folder is mounted from a copy, since a daemon that runs as root cannot enter the
    // AppImage's mount. Where the copy cannot be made, the folder is not mounted from there.
    let toolkitFrom: string | undefined
    if (inAppImage(this.opts.appDir, toolkitDir)) {
      try {
        const copies = this.opts.copiesFor?.(owner)
        if (copies === undefined) throw new Error('no folder is kept for the copy')
        toolkitFrom = copyOutOfAppImage(toolkitDir, copies)
      } catch (e) {
        const failed = failedEngine(said(e))
        this.keep(owner, failed)
        return failed.engine
      }
    }
    // Made by the person here, so that no runtime makes one as root.
    if (places.project !== null) makeOwn(places.project, '.molda', owner)
    mkdirSync(places.previews, { recursive: true })
    // The shelf's own folder, made empty where it is not yet, so that what is put on it later is seen.
    let shelf = places.shelf
    if (shelf !== null) {
      try {
        mkdirSync(shelf, { recursive: true })
      } catch {
        shelf = null
      }
    }
    const containerHome = join(places.cache, CONTAINER_HOME)
    mkdirSync(containerHome, { recursive: true })
    const mounts = mountsFor({ ...places, shelf, toolkitDir, ...(toolkitFrom === undefined ? {} : { toolkitFrom }), toolkitId: owner }, spec.reads, spec.writes)
    if (mounts.some(({ path, from }) => path.includes(':') || from?.includes(':'))) throw new Error("a folder the engine's container needs has a colon in its path, which no mount can name")
    const workdir = spec.cwd ?? toolkitDir
    if (!mounts.some(({ path }) => isUnder(path, workdir))) throw new Error("the engine's cwd is in no folder its container is given")
    const name = containerName(owner)
    const env = {
      HOME: containerHome,
      XDG_CONFIG_HOME: join(containerHome, '.config'),
      XDG_CACHE_HOME: join(containerHome, '.cache'),
      XDG_DATA_HOME: join(containerHome, '.local', 'share'),
      XDG_STATE_HOME: join(containerHome, '.local', 'state'),
      ...spec.env
    }
    const uid = process.getuid?.()
    const gid = process.getgid?.()
    const command = runArgs({
      runtime,
      name,
      runId: this.runId,
      user: uid === undefined || gid === undefined ? null : { uid, gid },
      offer,
      mounts,
      env,
      workdir,
      command: spec.command
    })
    const started = startEngine({ command }, this.inherited(), {
      missing: `${RUNTIME_WORDS[runtime.kind]} was not found on this computer.`,
      kill: () => this.killByName(runtime, name),
      killNow: () => this.killByNameDetached(runtime, name)
    })
    this.keep(owner, started)
    this.mounting.set(started, { project: places.project, ...(mark ? { mark } : {}) })
    void started.closed.then(() => this.mounting.delete(started))
    return started.engine
  }

  /**
   * Why `owner`'s image must not run its engine, in the words of the `image` check: it is here and was made from another
   * `uv.lock` than the one of the project a call last named, or the runtime could not be asked about it. Null where it
   * matches, where there is nothing to compare (no project named, no lock), and where the runtime says the image is not
   * here (`--pull never` then says why). It holds the app for one `image inspect`, as `runtimeNow` does, the first time
   * an image and a lock meet in a run: a match and a mismatch are both kept for the run by the image's digest and the
   * lock's hash, since neither can change under them. An inspect that failed is not kept.
   */
  private staleImage(owner: string, offer: ContainerOffer, toolkitDir: string, runtime: Runtime): string | null {
    const named = this.projects.get(owner) ?? this.markedProject(owner)
    const lock = named === undefined ? null : lockOf(toolkitDir, named)
    if (lock === null) return null
    const key = `${offer.ref}\0${lock}`
    if (this.matched.has(key)) return null
    if (this.mismatched.has(key)) return this.mismatched.get(key) ?? null
    const said = askRuntimeNow(runtime.command, ['image', 'inspect', offer.ref], this.inherited(), this.askMs)
    if (!said.ok) return saysNoImage(said.stderr, offer.ref) ? null : this.notAsked(runtime, said)
    const verdict = imageVerdict(said.stdout, this.platform(), [lock])
    if (verdict.made && !verdict.current) {
      this.mismatched.set(key, verdict.problem ?? null)
      return verdict.problem ?? null
    }
    if (verdict.current) this.matched.add(key)
    return null
  }

  /** What is said of an `image inspect` that was not answered. */
  private notAsked(runtime: Runtime, said: Said): string {
    const why = said.timedOut ? `it did not answer within ${this.askMs / 1000} s` : whyOf(said)
    return `MOLDA could not ask ${RUNTIME_WORDS[runtime.kind]} about the image: ${why}`
  }

  /** Kills a container by its name, and waits for at most `askMs`. */
  private async killByName(runtime: Runtime, name: string): Promise<void> {
    await askRuntime(runtime.command, ['kill', name], this.inherited(), this.askMs)
  }

  /** The same, for a quit that cannot wait: the kill goes on by itself, after the app too. */
  private killByNameDetached(runtime: Runtime, name: string): void {
    const [program, ...before] = runtime.command
    try {
      const child = spawn(program!, [...before, 'kill', name], { detached: true, stdio: 'ignore', env: this.inherited() })
      child.on('error', () => {})
      child.unref()
    } catch {
      // Nothing more can be done for it now: the next start's sweep removes it.
    }
  }

  /**
   * Ends the containers that mount no project or another than the one in `dir`, which has just opened: a container's
   * mounts are fixed when it starts, so such an engine would not see it. The toolkit starts a new one when it next asks.
   * It answers whose they were, as `projectClosed` does: one may have been under a readiness check, which is then run
   * again, since the host cannot tell such an engine from one that is kept. Those started under the mark of a build that
   * `goesOn` says goes on after its project was left stay; every other one, a toolkit's shared engine too, ends.
   */
  projectOpened(dir: string, goesOn: (mark: BuildMark) => boolean = () => false): Promise<string[]> {
    return this.endMounting(({ project, mark }) => project !== dir && !(mark !== undefined && project === mark.project.dir && goesOn(mark)))
  }

  /**
   * Ends the containers that mount the project in `dir`: one is started for the project that is open. Those started
   * under the mark of a build of it that goes on (`goesOn`) stay, as at another's open.
   */
  projectClosed(dir: string, goesOn: (mark: BuildMark) => boolean = () => false): Promise<string[]> {
    return this.endMounting(({ project, mark }) => project === dir && !(mark !== undefined && mark.project.dir === dir && goesOn(mark)))
  }

  private async endMounting(which: (mounted: { project: string | null; mark?: BuildMark }) => boolean): Promise<string[]> {
    const ended = [...this.mounting].filter(([, mounted]) => which(mounted)).map(([running]) => running)
    const owners: string[] = []
    for (const [owner, owned] of this.running) {
      for (const running of ended) if (owned.delete(running) && !owners.includes(owner)) owners.push(owner)
    }
    await Promise.all(ended.map((running) => running.dispose()))
    return owners
  }

  /**
   * Removes the containers an earlier run left, by their label: a run that crashed or failed to exit ends none. It
   * runs only where `wanted` says, so that a computer with no toolkit in a container is never asked of a runtime.
   */
  async sweep(): Promise<void> {
    const work = async (): Promise<void> => {
      const runtime = await this.runtime()
      if (!runtime) return
      const env = this.inherited()
      const names = async (filter: string): Promise<string[] | null> => {
        const said = await askRuntime(runtime.command, ['ps', '-a', '--filter', `label=${filter}`, '--format', '{{.Names}}'], env, this.askMs)
        return said.ok ? said.stdout.split('\n').map((line) => line.trim()).filter(Boolean) : null
      }
      const [all, ours] = [await names(RUN_LABEL), await names(`${RUN_LABEL}=${this.runId}`)]
      if (all === null || ours === null) return
      const left = all.filter((name) => !ours.includes(name))
      if (left.length > 0) await askRuntime(runtime.command, ['rm', '-f', ...left], env, this.askMs)
    }
    await within(work(), SWEEP_MS)
  }

  /** The runtime, looked for until one is found and then kept for the run: Docker first, then Podman. */
  async runtime(): Promise<Runtime | null> {
    if (this.found) return this.found
    for (const command of this.candidates()) {
      const said = await askRuntime(command, ['--version'], this.inherited(), RUNTIME_VERSION_MS)
      const known = said.ok ? runtimeOf(said.stdout) : null
      if (!known) continue
      const info = await askRuntime(command, ['info', '--format', INFO_FORMAT[known.kind]], this.inherited(), this.askMs)
      return this.keepRuntime(command, known, info)
    }
    return null
  }

  /** The same, holding the app: only before the first look, as `uvNow` does. */
  private runtimeNow(): Runtime | null {
    if (this.found) return this.found
    for (const command of this.candidates()) {
      const said = askRuntimeNow(command, ['--version'], this.inherited(), RUNTIME_VERSION_MS)
      const known = said.ok ? runtimeOf(said.stdout) : null
      if (!known) continue
      const info = askRuntimeNow(command, ['info', '--format', INFO_FORMAT[known.kind]], this.inherited(), this.askMs)
      return this.keepRuntime(command, known, info)
    }
    return null
  }

  private candidates(): string[][] {
    return this.opts.runtimeCommand ? [this.opts.runtimeCommand] : [['docker'], ['podman']]
  }

  /** Rootless Podman unless its info says otherwise, rootful Docker unless its info says rootless. */
  private keepRuntime(command: string[], known: { kind: Runtime['kind']; version?: string }, info: Said): Runtime {
    const rootless = info.ok ? rootlessIn(known.kind, info.stdout) : known.kind === 'podman'
    return (this.found = { kind: known.kind, command, rootless, ...(known.version ? { version: known.version } : {}) })
  }

  /** The runtime, and whether it answers now: its daemon runs, or Podman is set up. */
  async runtimeState(): Promise<RuntimeState> {
    const runtime = await this.runtime()
    if (!runtime) return { found: false }
    const info = await askRuntime(runtime.command, ['info', '--format', INFO_FORMAT[runtime.kind]], this.inherited(), this.askMs)
    if (info.ok) this.found = { ...runtime, rootless: rootlessIn(runtime.kind, info.stdout) }
    const base = { found: true as const, kind: runtime.kind, ...(runtime.version ? { version: runtime.version } : {}) }
    if (info.ok) return { ...base, usable: true }
    const name = RUNTIME_WORDS[runtime.kind]
    return { ...base, usable: false, problem: info.timedOut ? `${name} did not answer within ${this.askMs / 1000} s` : `${name} did not answer: ${whyOf(info)}` }
  }

  /**
   * `owner`'s environment as the SDK's `environment` answers it: the image where its engine runs in a container, made
   * when present for this platform and current when made from the lock of the project a pull or a call named. Before
   * any has, as at a toolkit's first check in a new profile, any lock the toolkit carries counts: a start compares with
   * the project's own.
   */
  async environmentOf(owner: string, toolkitDir: string, project?: string): Promise<ImageEnvironment> {
    const offer = this.offerOf(owner)
    if (!offer) return this.environment(owner, toolkitDir)
    const image = { ref: offer.ref, ...(offer.megabytes ? { megabytes: offer.megabytes } : {}) }
    const named = project ?? this.projects.get(owner) ?? this.markedProject(owner)
    const runtime = await this.runtime()
    // With no answer about the image, `made: false` is not "it is not here": `asked` says which.
    if (!runtime) return { made: false, current: false, dir: IMAGE_ENV, asked: false, problem: NO_RUNTIME, image }
    const said = await askRuntime(runtime.command, ['image', 'inspect', offer.ref], this.inherited(), this.askMs)
    if (!said.ok && !saysNoImage(said.stderr, offer.ref)) {
      return { made: false, current: false, dir: IMAGE_ENV, asked: false, problem: this.notAsked(runtime, said), image }
    }
    const lock = named === undefined ? null : lockOf(toolkitDir, named)
    const locks = named === undefined ? locksIn(toolkitDir) : lock === null ? [] : [lock]
    const verdict = imageVerdict(said.ok ? said.stdout : null, this.platform(), locks)
    return {
      made: verdict.made,
      current: verdict.current,
      dir: IMAGE_ENV,
      ...(verdict.asked === false ? { asked: verdict.asked } : {}),
      ...(verdict.problem ? { problem: verdict.problem } : {}),
      image: { ...image, ...(verdict.size !== undefined ? { bytes: verdict.size } : {}) }
    }
  }

  private platform(): ContainerPlatform | null {
    return this.opts.platform === undefined ? platformOf() : this.opts.platform
  }

  /** The project the last pull of `owner`'s image was for, as its marker says. */
  private markedProject(owner: string): string | undefined {
    try {
      const { project } = JSON.parse(readFileSync(join(this.environmentDir(owner), CONTAINER_MARKER), 'utf8')) as { project?: unknown }
      return typeof project === 'string' ? project : undefined
    } catch {
      return undefined
    }
  }

  /** Pulls `owner`'s image, the person's press: its lines are said as a sync's are, and `signal` ends it. */
  private async pull(owner: string, offer: ContainerOffer, toolkitDir: string, project: string, say: (line: string) => void, signal: AbortSignal, name: string): Promise<void> {
    const folder = projectIn(toolkitDir, project)
    this.notLeaving()
    const doing = 'getting the image'
    if (signal.aborted) throw cancelled(doing)
    if (this.syncing.has(owner)) throw new Error(`${name}'s image is being got already.`)
    if (hashOf(join(folder, LOCK)) === null) throw new Error(`${JSON.stringify(project)} has no ${LOCK} to compare the image with`)
    const runtime = await this.runtime()
    if (!runtime) throw new Error(`${NO_RUNTIME} Install one, then check again.`)
    this.projects.set(owner, project)
    const run = runSync([...runtime.command, 'pull', offer.ref], this.inherited(), (line) => this.guard(() => say(line)), { program: RUNTIME_WORDS[runtime.kind], doing })
    this.syncing.add(owner)
    this.keep(owner, run)
    const abort = (): void => run.kill()
    signal.addEventListener('abort', abort, { once: true })
    try {
      await run.done
      const dir = this.environmentDir(owner)
      mkdirSync(dir, { recursive: true })
      const marker = join(dir, CONTAINER_MARKER)
      writeFileSync(`${marker}.new`, JSON.stringify({ project, ref: offer.ref }))
      renameSync(`${marker}.new`, marker)
    } finally {
      signal.removeEventListener('abort', abort)
      this.syncing.delete(owner)
    }
    const now = await this.environmentOf(owner, toolkitDir, project)
    if (!now.made || !now.current) throw new Error(now.problem ?? 'The image is not as the toolkit needs it.')
    for (const listener of this.syncedListeners) this.guard(() => listener(owner))
  }

  /**
   * The folder of `owner`'s environment. It is made when a sync has ended well there and left its marker, whatever the
   * folder holds, and current while the lock that sync was of is as it was.
   */
  environment(owner: string, toolkitDir: string): { made: boolean; current: boolean; dir: string } {
    const dir = this.environmentDir(owner)
    let text: string
    try {
      text = readFileSync(join(dir, MARKER), 'utf8')
    } catch {
      return { made: false, current: false, dir }
    }
    try {
      const { project, lock } = JSON.parse(text) as Marker
      const now = hashOf(join(projectIn(toolkitDir, project), LOCK))
      return { made: true, current: now !== null && now === lock, dir }
    } catch {
      return { made: true, current: false, dir }
    }
  }

  /**
   * A `uv sync --frozen` of what the toolkit's project depends on, and not of the project, into `owner`'s environment.
   * `name`: what the person knows the owner by.
   */
  async sync(
    owner: string,
    toolkitDir: string,
    { project }: { project: string },
    say: (line: string) => void,
    signal: AbortSignal,
    name = owner
  ): Promise<void> {
    const offer = this.offerOf(owner)
    if (offer) return this.pull(owner, offer, toolkitDir, project, say, signal, name)
    const folder = projectIn(toolkitDir, project)
    this.notLeaving()
    if (signal.aborted) throw cancelled()
    if (this.syncing.has(owner)) throw new Error(`${name}'s Python environment is being made already.`)
    const lock = hashOf(join(folder, LOCK))
    if (lock === null) throw new Error(`${JSON.stringify(project)} has no ${LOCK} to sync from`)
    const dir = this.environmentDir(owner)
    const marker = join(dir, MARKER)
    const uv = this.uvNow()
    // Before uv touches anything: one that ends part way leaves what no marker should speak for.
    rmSync(marker, { force: true })
    const run = runSync(
      [uv, 'sync', '--frozen', '--no-install-project', '--project', folder],
      { ...this.inherited(), UV_PROJECT_ENVIRONMENT: dir, NO_COLOR: '1' },
      (line) => this.guard(() => say(line))
    )
    this.syncing.add(owner)
    this.keep(owner, run)
    const abort = (): void => run.kill()
    signal.addEventListener('abort', abort, { once: true })
    try {
      await run.done
      mkdirSync(dir, { recursive: true })
      // Renamed into its place: a marker is whole or not there.
      writeFileSync(`${marker}.new`, JSON.stringify({ project, lock } satisfies Marker))
      renameSync(`${marker}.new`, marker)
    } finally {
      signal.removeEventListener('abort', abort)
      this.syncing.delete(owner)
    }
    for (const listener of this.syncedListeners) this.guard(() => listener(owner))
  }

  /**
   * The uv to run, looked for now: the one on `PATH` when it says, in time, a version no older than the app's own;
   * else the app's own when there is one; else `uv`.
   */
  async uvCommand(): Promise<string> {
    return (await this.look()).command
  }

  /** Whether there is a uv to run, with the version it says, if it says one in time. It looks again at each call. */
  async uv(): Promise<{ found: boolean; version?: string; bundled?: true }> {
    const { command, onPath } = await this.look()
    const { found, version } = command === 'uv' && onPath ? onPath : await this.ask(command)
    return { found, ...(version ? { version } : {}), ...(found && command !== 'uv' ? { bundled: true as const } : {}) }
  }

  /** The choice, and what the uv on `PATH` said when it had to be asked: with no uv of the app's, there is no choice. */
  private async look(): Promise<{ command: string; onPath?: Asked }> {
    const bundled = this.opts.bundled?.() ?? null
    if (bundled === null) return { command: (this.chosen = 'uv') }
    const onPath = await this.ask('uv')
    return { command: (this.chosen = serves(onPath) ? 'uv' : bundled), onPath }
  }

  /**
   * The choice, for what cannot wait: `python` answers at once. It is the last one looked for; only before the first
   * look is uv asked here, which holds the app for as long as it takes to say its version.
   */
  private uvNow(): string {
    if (this.chosen !== undefined) return this.chosen
    const bundled = this.opts.bundled?.() ?? null
    if (bundled === null) return 'uv'
    const done = spawnSync('uv', ['--version'], this.asking())
    const code = (done.error as NodeJS.ErrnoException | undefined)?.code
    return (this.chosen = serves(answerOf(code, !done.error && done.status === 0, done.stdout)) ? 'uv' : bundled)
  }

  private asking(): { timeout: number; killSignal: 'SIGKILL'; env: Record<string, string> } {
    return { timeout: this.opts.uvMs ?? UV_MS, killSignal: 'SIGKILL', env: this.inherited() }
  }

  private ask(command: string): Promise<Asked> {
    return new Promise((resolve) => {
      const child = execFile(command, ['--version'], this.asking(), (error, stdout) =>
        resolve(answerOf((error as NodeJS.ErrnoException | null)?.code, !error, stdout))
      )
      child.stdin?.end()
    })
  }

  /** `name`: what the person knows the owner by. */
  python(owner: string, toolkitDir: string, spec: PythonSpec, name = owner): ReturnType<MainHost['engine']['python']> {
    const { project, module, args = [], sync = true, reads, writes } = spec
    const folder = projectIn(toolkitDir, project)
    if (!module || module.startsWith('-')) throw new Error(`${JSON.stringify(module)} is no name of a Python module`)
    const source = join(folder, 'src')
    if (this.offerOf(owner)) {
      // In the image: its own Python, and nothing of uv. There is nothing to sync, so `sync` says nothing here.
      this.projects.set(owner, project)
      return {
        command: [IMAGE_PYTHON, '-m', module, ...args],
        env: { PYTHONPATH: isFolder(source) ? source : folder },
        ...(reads ? { reads } : {}),
        ...(writes ? { writes } : {})
      }
    }
    const environment = this.environment(owner, toolkitDir)
    // Refused here: told to change nothing, uv still makes an empty environment where there is none.
    if (sync === false && !environment.made) {
      throw new Error(`${name}'s Python environment is not made: press Make it now in the Toolkits room.`)
    }
    const uv = this.uvNow()
    return {
      command:
        sync === false
          ? [uv, 'run', '--no-sync', '--project', folder, 'python', '-m', module, ...args]
          : ['/bin/sh', '-c', SYNC_THEN_RUN, uv, folder, module, ...args],
      env: {
        UV_PROJECT_ENVIRONMENT: environment.dir,
        // The project is not installed: Python finds the module here.
        PYTHONPATH: isFolder(source) ? source : folder,
        // With `sync: false`, `UV_OFFLINE` too: nothing run through that command reaches the network through uv.
        ...(sync === false ? { UV_OFFLINE: '1' } : {})
      }
    }
  }

  /** Outside the toolkit: its folder may be read only, and each computer has its own (`paths.ts`). */
  private environmentDir(owner: string): string {
    return join(this.opts.envs?.() ?? environmentsDir(), owner)
  }

  /** What a process started here inherits. */
  private inherited(): Record<string, string> {
    return withoutSession(this.opts.env ?? process.env)
  }

  private notLeaving(): void {
    if (this.leaving) throw new Error(`${APP_TITLE} is quitting: no engine is started now`)
  }

  /** Runs what a toolkit handed in, which must not end what is under way. */
  private guard(run: () => void): void {
    try {
      run()
    } catch (e) {
      console.error(said(e))
    }
  }

  private keep(owner: string, engine: Running): void {
    let owned = this.running.get(owner)
    if (!owned) this.running.set(owner, (owned = new Set()))
    owned.add(engine)
    this.all.add(engine)
    void engine.closed.then(() => {
      owned.delete(engine)
      this.all.delete(engine)
    })
  }

  /** Disposes what `owner` has now: one started for it afterwards is not touched. */
  async disposeOwner(owner: string): Promise<void> {
    const owned = this.running.get(owner)
    this.running.delete(owner)
    await Promise.all([...(owned ?? [])].map((engine) => engine.dispose()))
  }

  /** For a quit: none is started afterwards. */
  async disposeAll(): Promise<void> {
    this.leaving = true
    this.running.clear()
    await Promise.all([...this.all].map((engine) => engine.dispose()))
  }

  /** Ends every engine's group at once, for a quit that cannot wait. */
  killAll(): void {
    this.leaving = true
    for (const engine of this.all) engine.kill()
  }
}
