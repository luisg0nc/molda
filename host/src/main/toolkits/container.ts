// An engine in a container: what the manifest offers for this computer. What a run of the runtime is made of is here
// too, pure, so that it can be held whole by a test; `engine.ts` runs it.

import { randomBytes } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { ContainerPlatform, ToolkitManifest } from '@molda/sdk'

/** What a toolkit's engine runs in on this platform: its image by digest, and what the engine may reach. */
export interface ContainerOffer {
  /** `image@sha256:…`: never a tag. */
  ref: string
  network: boolean
  shm?: string
  /** About how much a pull downloads, as the manifest says it. */
  megabytes?: number
}

/** The platform of an image this computer runs: a Linux of its processor, a Mac's runtime too. Null for another. */
export function platformOf(arch: string = process.arch): ContainerPlatform | null {
  return arch === 'x64' ? 'linux/amd64' : arch === 'arm64' ? 'linux/arm64' : null
}

/** The image `manifest`'s engines run in on this computer: where the person chose a container for it, and it offers one. */
export function chosenContainer(engineIn: Readonly<Record<string, 'container'>> | undefined, manifest: ToolkitManifest, platform: ContainerPlatform | null): ContainerOffer | null {
  return engineIn?.[manifest.id] === 'container' ? containerOf(manifest, platform) : null
}

/** The image the manifest names for `platform`; null where it names none. */
export function containerOf(manifest: ToolkitManifest, platform: ContainerPlatform | null): ContainerOffer | null {
  const digest = platform === null ? undefined : manifest.container?.digests[platform]
  if (!manifest.container || digest === undefined) return null
  const { image, network = false, shm, megabytes } = manifest.container
  return { ref: `${image}@${digest}`, network, ...(shm ? { shm } : {}), ...(megabytes ? { megabytes } : {}) }
}


export type RuntimeKind = 'docker' | 'podman'

/** The runtime found, run by its CLI alone. `rootless`: the containers it starts run as the person, not as root. */
export interface Runtime {
  kind: RuntimeKind
  /** The program and any arguments before the verb: `['docker']`, or a stand-in's whole command line under test. */
  command: string[]
  rootless: boolean
  version?: string
}

/** A folder or a file of this computer, mounted at the same path inside. */
export interface Mount {
  /** Where it is inside the container, and on this computer too unless `from` says another. */
  path: string
  /**
   * What is mounted at `path` when that is a copy of it, which only the toolkit's own folder in an AppImage is: the
   * runtime's daemon may not enter the AppImage's mount, so a copy kept in the cache is mounted in its place.
   */
  from?: string
  mode: 'ro' | 'rw'
}

/** The label of every container MOLDA starts, whose value is the run that started it. */
export const RUN_LABEL = 'me.luisg.molda.run'
/** The label of an image: the SHA-256 of the `uv.lock` its environment was made from. */
export const LOCK_LABEL = 'me.luisg.molda.lock'

/** `molda-<toolkit id>-<8 hex>`: a new one at each start. */
export const containerName = (id: string): string => `molda-${id}-${randomBytes(4).toString('hex')}`

/** Which runtime said this to `--version`, and its version; null for one MOLDA does not know. */
export function runtimeOf(said: string): { kind: RuntimeKind; version?: string } | null {
  const kind = /\bpodman\b/i.test(said) ? 'podman' : /\bdocker\b/i.test(said) ? 'docker' : null
  if (kind === null) return null
  const version = /\b(\d+\.\d+\.\d+)\b/.exec(said)?.[1]
  return { kind, ...(version ? { version } : {}) }
}

/** Where an engine's container finds what it may see (the table of the guide's "Engines in a container"). */
export interface MountPlaces {
  toolkitDir: string
  /** A copy of the toolkit's folder that is mounted at `toolkitDir` in place of it, where the folder is in an AppImage. */
  toolkitFrom?: string
  /** The open project's folder; none with no project open. */
  project: string | null
  toolkitId: string
  /** The toolkit's cache folder (`host.cache`). */
  cache: string
  /** The previews' working folder, where a preview's `out` is. */
  previews: string
  /** The shelf's folder; none where it is not there. */
  shelf: string | null
}

/** What an engine's container mounts, in order: a folder under another comes after it. A path is mounted once. */
export function mountsFor(places: MountPlaces, reads: readonly string[] = [], writes: readonly string[] = []): Mount[] {
  const { toolkitDir, toolkitFrom, project, toolkitId, cache, previews, shelf } = places
  const all: Mount[] = [
    { path: toolkitDir, ...(toolkitFrom === undefined ? {} : { from: toolkitFrom }), mode: 'ro' },
    ...(project === null
      ? []
      : [
          { path: project, mode: 'ro' as const },
          { path: join(project, '.molda', toolkitId), mode: 'rw' as const }
        ]),
    { path: cache, mode: 'rw' },
    { path: previews, mode: 'rw' },
    ...(shelf === null ? [] : [{ path: shelf, mode: 'ro' as const }]),
    ...reads.map((path) => ({ path, mode: 'ro' as const })),
    ...writes.map((path) => ({ path, mode: 'rw' as const }))
  ]
  const seen = new Set<string>()
  return all
    .filter((mount) => {
      const key = `${mount.path}\0${mount.mode}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .flatMap((mount, at): Mount[] => {
      // Under the toolkit's copy, nothing is mounted from the folder it is a copy of: a read is covered by the copy's own
      // mount, and a write is the copy's.
      if (toolkitFrom === undefined || at === 0 || !isUnder(toolkitDir, mount.path)) return [mount]
      return mount.mode === 'ro' ? [] : [{ ...mount, from: join(toolkitFrom, relative(toolkitDir, mount.path)) }]
    })
}

/**
 * Whether `toolkitDir` is inside the AppImage's mount: `appDir` (`APPDIR`) is a whole path and the folder, as the disk
 * has it, is it or under it. No AppImage, and any other doubt, is no.
 */
export function inAppImage(appDir: string | undefined, toolkitDir: string): boolean {
  if (appDir === undefined || appDir === '' || !isAbsolute(appDir)) return false
  try {
    return isUnder(realpathSync(appDir), realpathSync(toolkitDir))
  } catch {
    return false
  }
}

/** Whether `path` is `folder` or under it. */
const isUnder = (folder: string, path: string): boolean => {
  const way = relative(folder, path)
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

/**
 * What is wrong with the paths a toolkit hands its engine's container (`reads` or `writes`); null for none. Each is a
 * whole path that is there with no link on the way, is not the home folder or what holds it (by its real path too), and
 * has no colon, which no mount can name. The words name no path: the toolkit or the person gave it, and it is said by
 * its place in the list.
 */
export function handedProblem(paths: unknown, field: 'reads' | 'writes', home: string): string | null {
  if (paths === undefined) return null
  if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string')) return `${field} must be a list of whole paths`
  // The home as the disk has it, where it is named through a link (a /home that is one).
  let realHome = home
  try {
    realHome = realpathSync(home)
  } catch {
    // No such folder: the home as named is all there is to compare.
  }
  for (const [at, path] of (paths as string[]).entries()) {
    const which = `${field}[${at}]`
    if (!isAbsolute(path)) return `${which} is no whole path`
    if (path.includes(':')) return `${which} has a colon, which a container's mount cannot name`
    let stat
    try {
      stat = lstatSync(path)
    } catch {
      return `${which} is not there, so the engine's container cannot be given it`
    }
    if (stat.isSymbolicLink()) return `${which} is a link, which would hand the container what it leads to: give the path it leads to`
    // A link earlier in the path is followed by the runtime as by lstat: the path must be its own real one.
    let real: string
    try {
      real = realpathSync(path)
    } catch {
      return `${which} is not there, so the engine's container cannot be given it`
    }
    if (real !== resolve(path)) return `${which} leads through a link, which would hand the container what it leads to: give the path it leads to`
    if (isUnder(real, realHome) || isUnder(path, home)) return `${which} is the home folder or holds it, which is not handed to a container whole`
  }
  return null
}

/** One run of an engine in its container. */
export interface RunSpec {
  runtime: Runtime
  name: string
  runId: string
  /** The person's; none where the computer has no uid. */
  user: { uid: number; gid: number } | null
  offer: ContainerOffer
  mounts: Mount[]
  /** Its environment inside, whole: nothing of the app's own goes in. */
  env: Record<string, string>
  workdir: string
  command: string[]
}

/**
 * The whole command line of a run. The image is never pulled by it (`--pull never`), it ends with its client's input
 * and is removed (`-i`, `--rm`), and a signal is passed to the engine by a small init. Files it writes are the person's:
 * Docker is told the person's user, rootless Podman to keep it, and with rootless Docker root inside is the person.
 * SELinux's labels are left as they are, so no folder of the person's is relabelled.
 */
export function runArgs(spec: RunSpec): string[] {
  const { runtime, name, runId, user, offer, mounts, env, workdir, command } = spec
  const asPerson =
    runtime.kind === 'podman' && runtime.rootless
      ? ['--userns=keep-id']
      : runtime.kind === 'docker' && runtime.rootless
        ? []
        : user === null
          ? []
          : ['--user', `${user.uid}:${user.gid}`]
  return [
    ...runtime.command,
    'run', '--rm', '-i', '--init', '--pull', 'never',
    '--name', name,
    '--label', `${RUN_LABEL}=${runId}`,
    ...asPerson,
    ...(offer.network ? [] : ['--network', 'none']),
    ...(offer.shm ? ['--shm-size', offer.shm] : []),
    '--security-opt', 'label=disable',
    ...mounts.flatMap(({ path, from, mode }) => ['-v', `${from ?? path}:${path}:${mode}`]),
    ...Object.keys(env).sort().flatMap((key) => ['-e', `${key}=${env[key]}`]),
    '--workdir', workdir,
    offer.ref,
    ...command
  ]
}

/**
 * Lines a runtime writes around its error that say nothing of it: its hint to run `--help` and the usage line before it,
 * an old Docker's word that it stopped waiting for the container (that reason alone: any other may be the error), and
 * the line `info --format` ends a failure with.
 */
const RUNTIME_NOISE = [
  /^(Run|See) '(docker|podman) [^']*--help'( for more information)?\.?$/,
  /^Usage:\s+(docker|podman) /,
  /^(ERRO\[\d+\] |time=\S+ level=error msg=")error waiting for container: context canceled"?$/,
  /^errors pretty printing info$/
]

const isNoise = (line: string): boolean => RUNTIME_NOISE.some((noise) => noise.test(line.trim()))

/** How many of the lines a runtime said are quoted to the person. */
const QUOTED_LINES = 3

/** What is said where the runtime gave no line that says why. */
export const NO_REASON = 'it gave no reason'

/**
 * The last lines of a container's run without what the runtime adds around its error, and without empty lines at the
 * end: a toolkit says why its engine did not start by the last line, which has to be the error. Where all that was said
 * is left out, that no reason was given. Where nothing was said, nothing: a toolkit then says how the engine ended.
 */
export function withoutRuntimeHint(tail: string): string {
  const all = tail.split('\n')
  const lines = all.filter((line) => !isNoise(line))
  while (lines.length > 0 && lines.at(-1)!.trim() === '') lines.pop()
  return lines.length === 0 && all.some(isNoise) ? NO_REASON : lines.join('\n')
}

/** What a runtime said of a failure, for the person: its last few lines that say something, in one. */
export function runtimeWords(said: string): string {
  return said
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !isNoise(line))
    .map((line) => line.replace(/^Error:\s*/, ''))
    .filter(Boolean)
    .slice(-QUOTED_LINES)
    .join(' ')
}

/** Whether a failed `image inspect` said that the image `ref` is not here: anything else is a question not answered. */
export function saysNoImage(said: string, ref: string): boolean {
  return /no such image|image not known/i.test(said) || said.split('\n').some((line) => line.includes(ref) && /not found/i.test(line))
}

/** What the image is to this toolkit: made where it is present for this platform, current where it was made from one of `locks`. */
export interface ImageVerdict {
  made: boolean
  current: boolean
  /** Nothing is known of the image: what was said of it cannot be read. */
  asked?: false
  /** Its size in bytes, as the runtime says it. */
  size?: number
  /** Why it is not made or not current, for the person. */
  problem?: string
}

/**
 * The answer of `image inspect` (null where the image is absent) against this platform and the hashes of the `uv.lock`
 * files the image may be made from.
 */
export function imageVerdict(inspected: string | null, platform: ContainerPlatform | null, locks: readonly string[]): ImageVerdict {
  if (inspected === null) return { made: false, current: false, problem: 'The image is not here yet: press Get the image.' }
  let image: { Os?: unknown; Architecture?: unknown; Size?: unknown; Config?: { Labels?: Record<string, unknown> | null } } | undefined
  try {
    image = (JSON.parse(inspected) as unknown[])[0] as typeof image
  } catch {
    image = undefined
  }
  if (!image) return { made: false, current: false, asked: false, problem: 'The runtime said something of the image that MOLDA cannot read.' }
  const size = typeof image.Size === 'number' ? { size: image.Size } : {}
  const its = `${String(image.Os)}/${String(image.Architecture)}`
  if (platform !== null && its !== platform) {
    return { made: false, current: false, ...size, problem: `The image here is for ${its}, not this computer's ${platform}: press Get the image.` }
  }
  const made = image.Config?.Labels?.[LOCK_LABEL]
  if (typeof made !== 'string' || !locks.includes(made)) {
    return { made: true, current: false, ...size, problem: "The image was made from another uv.lock than the toolkit's: update the toolkit, or get its image again." }
  }
  return { made: true, current: true, ...size }
}

/** What a test run asks for a runtime when it names no stand-in: no such command, so none is found. */
export const NO_RUNTIME_UNDER_TEST = '/nonexistent/molda-container-runtime'

/**
 * The runtime's command a run is given, or undefined for the one on `PATH` (`docker`, then `podman`). Under test it is
 * `MOLDA_CONTAINER_CMD`, a JSON list or words, and with none a command that is not there: a test never asks a real
 * Docker or Podman anything, since even `docker info` may start its daemon.
 */
export function runtimeCommandOf(env: Record<string, string | undefined>, test: boolean): string[] | undefined {
  if (!test) return undefined
  const given = env.MOLDA_CONTAINER_CMD?.trim()
  if (!given) return [NO_RUNTIME_UNDER_TEST]
  return given.startsWith('[') ? (JSON.parse(given) as string[]) : given.split(/\s+/)
}
