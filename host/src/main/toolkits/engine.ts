// The processes of the toolkits' own: their engines, whose pipes the toolkit speaks over itself, and their `uv sync`.
// Each leads a process group of its own, so that what it starts goes with it. Only a group of a process started here is
// ever signalled. Which uv is run is chosen here too: the one on `PATH`, or the one that comes with the app.
//
// Nothing an environment keeps names the toolkit's folder, which may be another at the next start (an AppImage is
// mounted at a new path each time): the engine's own project is never installed there, and is run from its source
// through `PYTHONPATH`.

import { type ChildProcessWithoutNullStreams, execFile, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Engine, MainHost } from '@molda/sdk'
import pinned from '../../../../scripts/uv.json'
import { APP, APP_TITLE } from '../../shared/app'
import { environmentsDir } from '../paths'
import { withoutSession } from '../sessions/agentEnv'
import { said, within } from '../../shared/within'

type Spec = { command: string[]; cwd?: string; env?: Record<string, string> }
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

/** Asks a child to go: its input is closed, then its group is asked to end, then it is killed. */
async function endGroup(child: ChildProcessWithoutNullStreams, closed: Promise<unknown>): Promise<void> {
  const goneWithin = async (ms: number): Promise<boolean> => (await within(closed.then(() => true), ms)) !== null
  child.stdin.end()
  if (await goneWithin(LEAVE_GRACE_MS)) return
  signalGroup(child, 'SIGTERM')
  if (await goneWithin(TERM_GRACE_MS)) return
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
function startEngine(spec: Spec, env: Record<string, string>): Running & { engine: Engine } {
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
    tail.add(`could not run ${command}: ${notStarted(command, e)}\n`)
    leave({ code: null, signal: null })
  })
  child.on('exit', (code, signal) => {
    // What it left in its group goes now, while the group's number is still its.
    signalGroup(child, 'SIGKILL')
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

  const dispose = (): Promise<void> => (disposing ??= hasExited ? closed : endGroup(child, closed))
  return {
    closed,
    dispose,
    kill: () => {
      if (!hasExited) signalGroup(child, 'SIGKILL')
    },
    engine: { stdin: child.stdin, stdout: child.stdout, stderrTail: () => tail.read(), exited, dispose }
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

const cancelled = (): Error => new Error('making the environment was cancelled')

/**
 * A run of `uv sync`, which says its lines as it goes and leads a group of its own. `done` settles when uv has gone:
 * it rejects with what uv last said when it failed, or with why it could not be run, and as cancelled when it was
 * ended, whatever it answered.
 */
function runSync(command: string[], env: Record<string, string>, say: (line: string) => void): Running & { done: Promise<void> } {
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
      if (stopped) reject(cancelled())
      else if (error) reject(error)
      else resolve()
    }
    const left = (code: number | null, signal: string | null): void =>
      end(code === 0 ? undefined : new Error(tail.join('\n') || (signal ? `uv was ended by ${signal}` : `uv stopped with status ${code}`)))
    child.once('error', (e) => {
      if (child.pid === undefined) end(new Error(`could not run uv: ${e.message}`))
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

/** The folder of the Python project `project` of the toolkit; one that is not inside it is refused. */
function projectIn(toolkitDir: string, project: string): string {
  const folder = resolve(toolkitDir, project)
  if (!project || isAbsolute(project) || !isUnder(resolve(toolkitDir), folder) || !isFolderIn(toolkitDir, folder)) {
    throw new Error(`${JSON.stringify(project)} is no Python project inside the toolkit's folder`)
  }
  return folder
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

  constructor(private readonly opts: EnginesOptions = {}) {}

  /** Told, by its owner, of each sync that ended well: the environment is as its lock says now. */
  onSynced(cb: (owner: string) => void): () => void {
    this.syncedListeners.add(cb)
    return () => void this.syncedListeners.delete(cb)
  }

  /** An engine has not gone yet. */
  get busy(): boolean {
    return this.all.size > 0
  }

  start(owner: string, spec: Spec): Engine {
    if (!Array.isArray(spec.command) || !spec.command[0] || !spec.command.every((part) => typeof part === 'string')) {
      throw new Error('an engine is started with a command: a list of strings, the program first')
    }
    // Refused, not passed over: a toolkit that asked for lines would wait for answers nothing reads.
    if ((spec as Spec & { framing?: unknown }).framing !== undefined) {
      throw new Error("engine.start takes no framing: an engine's pipes are the toolkit's to speak over. Leave `framing` out.")
    }
    this.notLeaving()
    const started = startEngine(spec, { ...this.inherited(), ...spec.env })
    this.keep(owner, started)
    return started.engine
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
  python(owner: string, toolkitDir: string, spec: PythonSpec, name = owner): { command: string[]; env: Record<string, string> } {
    const { project, module, args = [], sync = true } = spec
    const folder = projectIn(toolkitDir, project)
    if (!module || module.startsWith('-')) throw new Error(`${JSON.stringify(module)} is no name of a Python module`)
    const environment = this.environment(owner, toolkitDir)
    // Refused here: told to change nothing, uv still makes an empty environment where there is none.
    if (sync === false && !environment.made) {
      throw new Error(`${name}'s Python environment is not made: press Make it now in the Toolkits room.`)
    }
    const uv = this.uvNow()
    const source = join(folder, 'src')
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
