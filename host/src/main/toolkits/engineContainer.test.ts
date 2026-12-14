// `Engines` where the person chose a container for a toolkit: run through the stand-in runtime
// (`test/fake-container.mjs`), whose book says what a real one would have running. No test starts a real container.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { Engine } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { alive } from '../../test/processes'
import { type BuildMark, inBuild } from './asker'
import { type ContainerOffer, LOCK_LABEL } from './container'
import { Engines, type EnginesOptions } from './engine'

const FAKE = resolve(__dirname, '../../../test/fake-container.mjs')
const REF = `ghcr.io/someone/kit-engine@sha256:${'a'.repeat(64)}`
const OFFER: ContainerOffer = { ref: REF, network: false, megabytes: 1200 }

interface Contained {
  pid: number
  client: number
  ref: string
  labels: Record<string, string>
  user: string | null
  network: string | null
  shm: string | null
  workdir: string | null
  mounts: Array<{ source: string; target: string; mode: string }>
  env: Record<string, string>
  command: string[]
}
interface Book {
  registry?: Record<string, { labels?: Record<string, string>; platform?: string }>
  images?: Record<string, { labels?: Record<string, string>; platform?: string; size?: number }>
  containers?: Record<string, Contained>
  calls?: string[][]
}

let root: string
let toolkit: string
let project: string
let book: string
let engines: Engines
let lock: string
const made: Engines[] = []

const read = (): Book => (existsSync(book) ? (JSON.parse(readFileSync(book, 'utf8')) as Book) : {})
const seed = (value: Book): Promise<void> => writeFile(book, JSON.stringify(value))
const containers = (): Contained[] => Object.values(read().containers ?? {})

function enginesWith(more: Partial<EnginesOptions> = {}): Engines {
  const own = new Engines({
    envs: () => join(root, 'envs'),
    env: { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, MOLDA_FAKE_CONTAINER_PULL_MS: '30' },
    runtimeCommand: [process.execPath, FAKE],
    containerFor: () => OFFER,
    placesFor: () => ({ project, cache: join(root, 'cache', 'kit'), previews: join(root, 'cache', 'previews', '.working'), shelf: null }),
    runId: 'this-run',
    home: join(root, 'home'),
    platform: 'linux/amd64',
    ...more
  })
  made.push(own)
  return own
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda engine container-')))
  toolkit = join(root, 'kit')
  project = join(root, 'project')
  book = join(root, 'book.json')
  await mkdir(join(toolkit, 'engine', 'src'), { recursive: true })
  await writeFile(join(toolkit, 'engine', 'uv.lock'), 'version = 1\n')
  lock = createHash('sha256').update('version = 1\n').digest('hex')
  await writeFile(join(toolkit, 'serve.mjs'), RAW)
  await mkdir(project)
  await mkdir(join(root, 'home'))
  engines = enginesWith()
})

afterEach(async () => {
  for (const one of made.splice(0)) await one.disposeAll()
  for (const { pid } of containers()) {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {}
  }
  // A kill sent as a quit sends it is waited for by nobody, and its stand-in may still write its state here.
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

// An engine: says where it is and what it sees, echoes its input, and leaves when its input ends unless it is deaf.
const RAW = `
process.stdout.write(JSON.stringify({ pid: process.pid, cwd: process.cwd(), env: { ...process.env } }) + '\\n')
if (process.argv[2] === 'deaf') { process.on('SIGTERM', () => {}); setInterval(() => {}, 1000) }
else process.stdin.pipe(process.stdout)
`

// A runtime that is Docker, and whose run fails with its hint and nothing else.
const HINT_ALONE = `
const verb = process.argv[1]
if (verb === '--version') console.log('Docker version 27.3.1')
else if (verb !== 'info') {
  process.stderr.write("\\nRun 'docker run --help' for more information\\n")
  process.exit(125)
}
`

interface Hello {
  pid: number
  cwd: string
  env: Record<string, string>
}

/**
 * What the engine says as it starts, and, of one in a container, once the book lists it: the stand-in starts the command
 * before it writes it down, so what the engine says can arrive first. Natively there is no book.
 */
const hello = async (engine: Engine): Promise<Hello> => {
  const said = await new Promise<Hello>((done) => {
    let heard = ''
    const hear = (chunk: Buffer): void => {
      heard += chunk.toString()
      if (!heard.includes('\n')) return
      engine.stdout.removeListener('data', hear)
      done(JSON.parse(heard.slice(0, heard.indexOf('\n'))))
    }
    engine.stdout.on('data', hear)
  })
  if (existsSync(book)) await until(() => containers().some(({ pid }) => pid === said.pid))
  return said
}

const until = async (what: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms
  while (!what()) {
    if (Date.now() > end) throw new Error('waited too long')
    await new Promise((r) => setTimeout(r, 25))
  }
}

const serve = (mode = 'echo', more: { reads?: string[]; writes?: string[] } = {}, own = engines) =>
  own.start('kit', { command: [process.execPath, join(toolkit, 'serve.mjs'), mode], ...more }, toolkit)

describe('where an engine runs', () => {
  test("where() is the container where one is chosen and offered, and this computer where not", () => {
    expect(engines.where('kit')).toBe('container')
    expect(enginesWith({ containerFor: () => null }).where('kit')).toBe('native')
    expect(new Engines().where('kit')).toBe('native')
  })
})

describe('python in a container', () => {
  test('answers the module run by the image\'s Python, from the source in the toolkit, with nothing of uv; sync is passed over', () => {
    for (const sync of [true, false, undefined]) {
      expect(engines.python('kit', toolkit, { project: 'engine', module: 'kit_engine', args: ['--serve'], ...(sync === undefined ? {} : { sync }) })).toEqual({
        command: ['/opt/venv/bin/python', '-m', 'kit_engine', '--serve'],
        env: { PYTHONPATH: join(toolkit, 'engine', 'src') }
      })
    }
  })

  test('hands on reads and writes for start, and refuses a project outside the toolkit as natively', () => {
    expect(engines.python('kit', toolkit, { project: 'engine', module: 'm', reads: ['/a'], writes: ['/b'] })).toMatchObject({ reads: ['/a'], writes: ['/b'] })
    expect(() => engines.python('kit', toolkit, { project: '..', module: 'm' })).toThrow(/no Python project inside/)
  })
})

describe('start in a container', () => {
  test('runs the command through the runtime, with its pipes, as the person, with no network and every mount at its own path', async () => {
    await seed({ images: { [REF]: {} } })
    const engine = serve()
    const said = await hello(engine)
    const [box] = containers()
    expect(box).toMatchObject({
      ref: REF,
      labels: { 'me.luisg.molda.run': 'this-run' },
      user: `${process.getuid!()}:${process.getgid!()}`,
      network: 'none',
      workdir: toolkit
    })
    expect(box!.mounts).toEqual([
      { source: toolkit, target: toolkit, mode: 'ro' },
      { source: project, target: project, mode: 'ro' },
      { source: join(project, '.molda', 'kit'), target: join(project, '.molda', 'kit'), mode: 'rw' },
      { source: join(root, 'cache', 'kit'), target: join(root, 'cache', 'kit'), mode: 'rw' },
      { source: join(root, 'cache', 'previews', '.working'), target: join(root, 'cache', 'previews', '.working'), mode: 'rw' }
    ])
    // Its home is under the toolkit's cache, and nothing of the app's own environment goes in.
    expect(said.env.HOME).toBe(join(root, 'cache', 'kit', '_home'))
    expect(said.env.XDG_CONFIG_HOME).toBe(join(root, 'cache', 'kit', '_home', '.config'))
    expect(said.env.MOLDA_FAKE_CONTAINER_BOOK).toBeUndefined()
    const back = new Promise<Buffer>((done) => engine.stdout.once('data', done))
    engine.stdin.write('ping\n')
    expect((await back).toString()).toBe('ping\n')
    await engine.dispose()
    expect(containers()).toEqual([])
  })

  test("python's answer, passed to start, runs in the image with its env and reads", async () => {
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: lock } } } })
    const picked = join(root, 'scan.stl')
    await writeFile(picked, 'solid')
    const spec = engines.python('kit', toolkit, { project: 'engine', module: 'kit_engine', reads: [picked] })
    // The stand-in runs /opt/venv/bin/python as python3: here the command that matters is what the runtime was told.
    engines.start('kit', spec, toolkit)
    await until(() => (read().calls ?? []).some((call) => call[0] === 'run'))
    const run = read().calls!.find((call) => call[0] === 'run')!
    expect(run.slice(-3)).toEqual(['/opt/venv/bin/python', '-m', 'kit_engine'])
    expect(run).toContain(`${picked}:${picked}:ro`)
    expect(run).toContain(`PYTHONPATH=${join(toolkit, 'engine', 'src')}`)
  })

  test('the network and shm the manifest asks for', async () => {
    await seed({ images: { [REF]: {} } })
    const own = enginesWith({ containerFor: () => ({ ...OFFER, network: true, shm: '1g' }) })
    await hello(serve('echo', {}, own))
    expect(containers()[0]).toMatchObject({ network: null, shm: '1g' })
  })

  test('reads and writes are mounted, and one that is not there, a link or the home folder is refused before the runtime runs', async () => {
    await seed({ images: { [REF]: {} } })
    const out = join(root, 'out')
    await mkdir(out)
    await hello(serve('echo', { writes: [out] }))
    expect(containers()[0]!.mounts.at(-1)).toEqual({ source: out, target: out, mode: 'rw' })
    const before = read().calls!.length
    expect(() => serve('echo', { reads: [join(root, 'gone')] })).toThrow(/reads\[0\] is not there/)
    expect(() => serve('echo', { writes: [join(root, 'home')] })).toThrow(/writes\[0\] is the home folder/)
    expect(read().calls!.length).toBe(before)
  })

  test('an image that is not present is never pulled by a run: the engine ends, and says why', async () => {
    await seed({ registry: { [REF]: {} } })
    const engine = serve()
    const how = await engine.exited
    expect(how.code).not.toBe(0)
    expect(engine.stderrTail()).toMatch(/No such image/)
    expect(read().images).toEqual({})
  })

  // A toolkit says why its engine did not start by the last line of this: it has to be the runtime's error.
  test("a run the runtime refuses ends with the runtime's error, without its hint to run --help", async () => {
    await seed({ images: { [REF]: {} } })
    const own = enginesWith({ env: { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, MOLDA_FAKE_CONTAINER_UNREACHABLE: toolkit } })
    const engine = serve('echo', {}, own)
    expect((await engine.exited).code).toBe(125)
    expect(engine.stderrTail()).toBe(`docker: Error response from daemon: error while creating mount source path '${toolkit}': mkdir ${toolkit}: file exists`)
  })

  test('a run that says nothing but the hint is not answered with an empty line', async () => {
    const own = enginesWith({ runtimeCommand: [process.execPath, '-e', HINT_ALONE, '--'] })
    const engine = serve('echo', {}, own)
    await engine.exited
    expect(engine.stderrTail()).toBe('it gave no reason')
  })

  test("a runtime that does not answer is quoted by what it said, not by its last line alone", async () => {
    const own = enginesWith({ env: { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, MOLDA_FAKE_CONTAINER_DOWN: '1' } })
    expect(await own.runtimeState()).toMatchObject({
      usable: false,
      problem: 'Docker did not answer: Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?'
    })
  })

  // The guide's word: the engine never runs on another environment than its uv.lock's without the person knowing.
  test('an image made from another uv.lock than the project python named runs nothing: the engine ends, and says why as the check does', async () => {
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: 'b'.repeat(64) } } } })
    const engine = engines.start('kit', engines.python('kit', toolkit, { project: 'engine', module: 'kit_engine' }), toolkit)
    expect((await engine.exited).code).toBeNull()
    expect(engine.stderrTail()).toBe("The image was made from another uv.lock than the toolkit's: update the toolkit, or get its image again.")
    expect((read().calls ?? []).filter((call) => call[0] === 'run')).toEqual([])
  })

  test("the image's label is asked once a run while it matches, and a uv.lock changed since is refused at the next start", async () => {
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: lock } } } })
    const runs = (): number => (read().calls ?? []).filter((call) => call[0] === 'run').length
    const asked = (): number => (read().calls ?? []).filter((call) => call[0] === 'image' && call[1] === 'inspect').length
    const spec = engines.python('kit', toolkit, { project: 'engine', module: 'kit_engine' })
    await engines.start('kit', spec, toolkit).exited
    await engines.start('kit', spec, toolkit).exited
    expect([runs(), asked()]).toEqual([2, 1])
    await writeFile(join(toolkit, 'engine', 'uv.lock'), 'version = 2\n')
    const refused = engines.start('kit', spec, toolkit)
    await refused.exited
    expect(refused.stderrTail()).toMatch(/^The image was made from another uv\.lock/)
    expect(runs()).toBe(2)
  })

  test('an image made from another uv.lock is asked once a run too, since the same digest and lock can never come to match', async () => {
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: 'b'.repeat(64) } } } })
    const asked = (): number => (read().calls ?? []).filter((call) => call[0] === 'image' && call[1] === 'inspect').length
    const spec = engines.python('kit', toolkit, { project: 'engine', module: 'kit_engine' })
    const first = engines.start('kit', spec, toolkit)
    await first.exited
    const second = engines.start('kit', spec, toolkit)
    await second.exited
    expect(second.stderrTail()).toBe(first.stderrTail())
    expect(second.stderrTail()).toMatch(/^The image was made from another uv\.lock/)
    expect(asked()).toBe(1)
  })

  test('with no runtime, the engine ends at once and says so', async () => {
    const own = enginesWith({ runtimeCommand: undefined, env: { PATH: join(root, "empty") } })
    const engine = serve('echo', {}, own)
    expect((await engine.exited).code).toBeNull()
    expect(engine.stderrTail()).toMatch(/no Docker or Podman/i)
  })

  test('a native start of a toolkit with no container ignores reads and writes', async () => {
    const own = enginesWith({ containerFor: () => null })
    const engine = serve('echo', { reads: [join(root, 'gone')] }, own)
    expect((await hello(engine)).cwd).toBe(toolkit)
    expect(read().calls ?? []).toEqual([])
  })
})

describe('ending a container', () => {
  test('dispose of an engine that will not leave kills its container by name after the grace', async () => {
    await seed({ images: { [REF]: {} } })
    const engine = serve('deaf')
    const { pid } = await hello(engine)
    const [{ client }] = containers() as [Contained]
    await engine.dispose()
    expect(read().calls!.some((call) => call[0] === 'kill')).toBe(true)
    expect(containers()).toEqual([])
    expect(alive(pid)).toBe(false)
    expect(alive(client)).toBe(false)
  }, 15_000)

  test('a client killed by SIGKILL leaves its container, which is killed by name', async () => {
    await seed({ images: { [REF]: {} } })
    const engine = serve()
    const { pid } = await hello(engine)
    process.kill(containers()[0]!.client, 'SIGKILL')
    await engine.exited
    await until(() => containers().length === 0)
    await until(() => !alive(pid))
  })

  test('killAll kills each container by name, as a quit that cannot wait does', async () => {
    await seed({ images: { [REF]: {} } })
    const [a, b] = [serve(), serve()]
    const pids = (await Promise.all([hello(a), hello(b)])).map(({ pid }) => pid)
    engines.killAll()
    await until(() => containers().length === 0)
    await until(() => pids.every((pid) => !alive(pid)))
  })

  test('closing a project ends the containers that mount it, and leaves those of no project', async () => {
    await seed({ images: { [REF]: {} } })
    const kept = enginesWith({ placesFor: () => ({ project: null, cache: join(root, 'cache', 'kit'), previews: join(root, 'cache', 'previews', '.working'), shelf: null }) })
    await hello(serve('echo', {}, kept))
    await hello(serve())
    expect(await Promise.all([engines.projectClosed(project), kept.projectClosed(project)])).toEqual([['kit'], []])
    expect(containers()).toHaveLength(1)
    expect(containers()[0]!.mounts.map((m) => m.source)).not.toContain(project)
  })

  test('opening a project ends the containers that mount none or another, since a mount is fixed when it starts', async () => {
    await seed({ images: { [REF]: {} } })
    const blind = enginesWith({ placesFor: () => ({ project: null, cache: join(root, 'cache', 'kit'), previews: join(root, 'cache', 'previews', '.working'), shelf: null }) })
    await hello(serve('echo', {}, blind))
    await hello(serve())
    // Whose containers were ended is told, once each: what a check of theirs found with one may no longer hold.
    await hello(serve('echo', {}, blind))
    expect(await Promise.all([engines.projectOpened(project), blind.projectOpened(project)])).toEqual([[], ['kit']])
    expect(containers()).toHaveLength(1)
    expect(containers()[0]!.mounts.map((m) => m.source)).toContain(project)
  })

  test('an engine a build starts is mounted with that build\'s project: one whose long build goes on, while another is open', async () => {
    await seed({ images: { [REF]: {} } })
    const left = join(root, 'left')
    await mkdir(left)
    const own = enginesWith({ goesOn: (dir) => dir === left })
    const mark = await inBuild({ id: 'p1', dir: left }, async (mark) => {
      await hello(serve('echo', {}, own))
      return mark
    })
    const sources = containers()[0]!.mounts.map((m) => m.source)
    expect(sources).toContain(left)
    expect(sources).not.toContain(project)
    expect(existsSync(join(left, '.molda', 'kit'))).toBe(true)
    // It is that build's: while it goes on, neither another's open nor a close of its project ends it; then a close does.
    expect(await own.projectOpened(project, (one) => one === mark)).toEqual([])
    expect(await own.projectClosed(left, (one) => one === mark)).toEqual([])
    expect(await own.projectClosed(left)).toEqual(['kit'])
  })

  test("where a build's project is neither open nor building on, its engine is refused in words, and nothing runs", async () => {
    await seed({ images: { [REF]: {} } })
    const gone = join(root, 'gone')
    await mkdir(gone)
    expect(() => inBuild({ id: 'p2', dir: gone }, () => serve())).toThrow(
      "This engine is for a build of a project that is not open, and no build of it goes on: it is not started."
    )
    expect(containers()).toHaveLength(0)
    // The open project's own build is mounted with it, as any engine is.
    await inBuild({ id: 'p0', dir: project }, () => hello(serve()))
    expect(containers()[0]!.mounts.map((m) => m.source)).toContain(project)
  })

  test("of a project whose long build goes on, only the containers started under that build's mark are kept", async () => {
    await seed({ images: { [REF]: {} } })
    // A toolkit's shared engine, started outside any build, and one the long build started.
    await hello(serve())
    const mark = await inBuild({ id: 'p0', dir: project }, async (mark) => {
      await hello(serve())
      return mark
    })
    const goesOn = (one: BuildMark): boolean => one === mark
    expect(containers()).toHaveLength(2)
    // The shared one ends at the close, as before; the build's stays, through another project's open too.
    expect(await engines.projectClosed(project, goesOn)).toEqual(['kit'])
    expect(containers()).toHaveLength(1)
    expect(await engines.projectOpened(join(root, 'another'), goesOn)).toEqual([])
    expect(containers()).toHaveLength(1)
    // Once nothing goes on under it, the next open ends it.
    expect(await engines.projectOpened(join(root, 'another'))).toEqual(['kit'])
    expect(containers()).toHaveLength(0)
  })

  test("a shelf folder that is not there yet is made before it is mounted, so the engine sees what is put on it later", async () => {
    await seed({ images: { [REF]: {} } })
    const shelf = join(root, 'shelf-to-be')
    const later = enginesWith({ placesFor: () => ({ project, cache: join(root, 'cache', 'kit'), previews: join(root, 'cache', 'previews', '.working'), shelf }) })
    await hello(serve('echo', {}, later))
    expect(containers()[0]!.mounts.find((m) => m.source === shelf)).toMatchObject({ mode: 'ro' })
  })

  test("sweep removes what an earlier run left, and none of this run's", async () => {
    await seed({ images: { [REF]: {} } })
    await hello(serve())
    const stale = enginesWith({ runId: 'old-run' })
    const left = serve('echo', {}, stale)
    await hello(left)
    // A crash leaves it: its client is gone and nothing ends it.
    process.kill(containers().find((one) => one.labels['me.luisg.molda.run'] === 'old-run')!.client, 'SIGKILL')
    made.splice(made.indexOf(stale), 1)
    await engines.sweep()
    expect(containers().map((one) => one.labels['me.luisg.molda.run'])).toEqual(['this-run'])
  })
})

describe('the image', () => {
  test('environment answers by the image and its lock label: absent, present and current, made from another lock, of another platform', async () => {
    expect(await engines.environmentOf('kit', toolkit, 'engine')).toMatchObject({ made: false, current: false, problem: expect.stringMatching(/Get the image/), image: { ref: REF, megabytes: 1200 } })
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: lock }, size: 5_000_000 } } })
    expect(await engines.environmentOf('kit', toolkit, 'engine')).toEqual({ made: true, current: true, dir: '/opt/venv', image: { ref: REF, megabytes: 1200, bytes: 5_000_000 } })
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: 'e'.repeat(64) } } } })
    expect(await engines.environmentOf('kit', toolkit, 'engine')).toMatchObject({ made: true, current: false, problem: expect.stringMatching(/another uv\.lock/) })
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: lock }, platform: 'linux/arm64' } } })
    expect(await engines.environmentOf('kit', toolkit, 'engine')).toMatchObject({ made: false, problem: expect.stringMatching(/linux\/arm64/) })
  })

  // What the runtime answered, whatever it said, is no question left open: the field is there only when one is.
  test('an answer about the image says nothing of asked', async () => {
    const answered = async (): Promise<object> => engines.environmentOf('kit', toolkit, 'engine')
    expect(await answered()).not.toHaveProperty('asked')
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: 'e'.repeat(64) } } } })
    expect(await answered()).not.toHaveProperty('asked')
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: lock }, platform: 'linux/arm64' } } })
    expect(await answered()).not.toHaveProperty('asked')
  })

  test('environment with no runtime says so', async () => {
    const own = enginesWith({ runtimeCommand: undefined, env: { PATH: join(root, "empty") } })
    expect(await own.environmentOf('kit', toolkit, 'engine')).toMatchObject({ made: false, current: false, asked: false, problem: expect.stringMatching(/no Docker or Podman/i) })
  })

  // A toolkit's first check asks before anything has named its Python project: a new profile, with the image here from
  // before.
  test('before python or sync has named a project, an image made from a uv.lock of the toolkit is current', async () => {
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: lock } } } })
    expect(await engines.environmentOf('kit', toolkit)).toMatchObject({ made: true, current: true })
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: 'e'.repeat(64) } } } })
    expect(await engines.environmentOf('kit', toolkit)).toMatchObject({ made: true, current: false, problem: expect.stringMatching(/another uv\.lock/) })
  })

  test("of those uv.lock files, each of the toolkit's own counts and none of node_modules, of a hidden folder or behind a link", async () => {
    const put = async (folder: string, text: string): Promise<string> => {
      await mkdir(folder, { recursive: true })
      await writeFile(join(folder, 'uv.lock'), text)
      return createHash('sha256').update(text).digest('hex')
    }
    const current = async (of: string): Promise<boolean> => {
      await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: of } } } })
      return (await engines.environmentOf('kit', toolkit)).current
    }
    expect(await current(await put(join(toolkit, 'python', 'second'), 'second'))).toBe(true)
    expect(await current(await put(join(toolkit, 'node_modules', 'other'), 'not ours'))).toBe(false)
    expect(await current(await put(join(toolkit, '.venv', 'other'), 'hidden'))).toBe(false)
    const outside = await put(join(root, 'outside'), 'outside')
    symlinkSync(join(root, 'outside'), join(toolkit, 'linked'))
    expect(await current(outside)).toBe(false)
  })

  const lockIn = async (folder: string, text: string): Promise<string> => {
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'uv.lock'), text)
    return createHash('sha256').update(text).digest('hex')
  }
  const currentWith = async (of: string): Promise<boolean> => {
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: of } } } })
    return (await engines.environmentOf('kit', toolkit)).current
  }
  const many = async (folder: string, count: number): Promise<void> => {
    await mkdir(folder, { recursive: true })
    for (let at = 0; at < count; at++) writeFileSync(join(folder, `a${at}`), '')
  }

  test('they are looked for three folders down and no further', async () => {
    expect(await currentWith(await lockIn(join(toolkit, 'a', 'b', 'c'), 'third'))).toBe(true)
    expect(await currentWith(await lockIn(join(toolkit, 'a', 'b', 'c', 'd'), 'fourth'))).toBe(false)
  })

  test('at most 2000 entries are looked at', async () => {
    await many(toolkit, 2000)
    expect(await currentWith(await lockIn(join(toolkit, 'zz'), 'beyond'))).toBe(false)
  })

  // The folders are gone through level by level, so what one of them holds hides no other beside it.
  test("a folder full of data hides no other folder's uv.lock", async () => {
    await many(join(toolkit, 'data'), 2500)
    expect(await currentWith(lock)).toBe(true)
  })

  test('a uv.lock that is a link is read, with no project named as with one', async () => {
    await writeFile(join(root, 'the-lock'), 'linked\n')
    await mkdir(join(toolkit, 'linked-lock'))
    symlinkSync(join(root, 'the-lock'), join(toolkit, 'linked-lock', 'uv.lock'))
    const linked = createHash('sha256').update('linked\n').digest('hex')
    expect(await currentWith(linked)).toBe(true)
    expect((await engines.environmentOf('kit', toolkit, 'linked-lock')).current).toBe(true)
  })

  test('once a project is named, only its uv.lock counts', async () => {
    await mkdir(join(toolkit, 'other'))
    await writeFile(join(toolkit, 'other', 'uv.lock'), 'other\n')
    await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: createHash('sha256').update('other\n').digest('hex') } } } })
    expect(await engines.environmentOf('kit', toolkit, 'engine')).toMatchObject({ current: false })
    engines.python('kit', toolkit, { project: 'engine', module: 'm' })
    expect(await engines.environmentOf('kit', toolkit)).toMatchObject({ current: false })
  })

  describe('an image inspect that fails', () => {
    const asking = async (more: Record<string, string>, askMs?: number) => {
      await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: lock } } } })
      const own = enginesWith({ env: { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, ...more }, ...(askMs === undefined ? {} : { askMs }) })
      return own.environmentOf('kit', toolkit, 'engine')
    }

    test.each([
      ['with a reason', 'permission denied while trying to connect to the Docker daemon socket', 'permission denied while trying to connect to the Docker daemon socket'],
      ['with no reason', '', 'it gave no reason'],
      // Something that was not found, and not the image.
      ['of a context that is not found', 'context "far" does not exist: not found', 'context "far" does not exist: not found']
    ])('%s says that the runtime could not be asked', async (_what, said, quoted) => {
      expect(await asking({ MOLDA_FAKE_CONTAINER_INSPECT_FAILS: said })).toEqual({
        made: false,
        current: false,
        dir: '/opt/venv',
        asked: false,
        problem: `MOLDA could not ask Docker about the image: ${quoted || 'it gave no reason'}`,
        image: { ref: REF, megabytes: 1200 }
      })
    })

    test('for being slow says how long was waited', async () => {
      expect(await asking({ MOLDA_FAKE_CONTAINER_INSPECT_MS: '20000' }, 1500)).toMatchObject({
        made: false,
        current: false,
        asked: false,
        problem: 'MOLDA could not ask Docker about the image: it did not answer within 1.5 s'
      })
    }, 15_000)

    test('for an image the runtime names as not found, the image is not here', async () => {
      const environment = await asking({ MOLDA_FAKE_CONTAINER_INSPECT_FAILS: `image "${REF}": not found` })
      expect(environment).toMatchObject({ made: false, problem: expect.stringMatching(/not here yet/) })
      expect(environment).not.toHaveProperty('asked')
    })

    // An image that could not be checked does not run, and nothing is kept against it: the next start asks again.
    test('at a start refuses the run, in the same words, and is not remembered', async () => {
      await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: 'b'.repeat(64) } } } })
      const env: Record<string, string | undefined> = { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, MOLDA_FAKE_CONTAINER_INSPECT_FAILS: 'no answer' }
      const own = enginesWith({ env })
      const spec = own.python('kit', toolkit, { project: 'engine', module: 'm' })
      const refused = own.start('kit', spec, toolkit)
      expect((await refused.exited).code).toBeNull()
      expect(refused.stderrTail()).toBe('MOLDA could not ask Docker about the image: no answer')
      expect((read().calls ?? []).some((call) => call[0] === 'run')).toBe(false)
      delete env.MOLDA_FAKE_CONTAINER_INSPECT_FAILS
      const next = own.start('kit', spec, toolkit)
      await next.exited
      expect(next.stderrTail()).toMatch(/^The image was made from another uv\.lock/)
    })

    test('at a start that waited too long refuses the run too', async () => {
      await seed({ images: { [REF]: { labels: { [LOCK_LABEL]: lock } } } })
      const own = enginesWith({ askMs: 1500, env: { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, MOLDA_FAKE_CONTAINER_INSPECT_MS: '20000' } })
      const refused = own.start('kit', own.python('kit', toolkit, { project: 'engine', module: 'm' }), toolkit)
      await refused.exited
      expect(refused.stderrTail()).toBe('MOLDA could not ask Docker about the image: it did not answer within 1.5 s')
      expect((read().calls ?? []).some((call) => call[0] === 'run')).toBe(false)
    }, 15_000)

    test('at a start of an image that is not here lets the run say so', async () => {
      const engine = engines.start('kit', engines.python('kit', toolkit, { project: 'engine', module: 'm' }), toolkit)
      expect((await engine.exited).code).toBe(125)
      expect(engine.stderrTail()).toBe(`docker: Error response from daemon: No such image: ${REF}`)
    })
  })

  test('sync pulls the image with its lines, which then is current, and tells who listens', async () => {
    await seed({ registry: { [REF]: { labels: { [LOCK_LABEL]: lock } } } })
    const lines: string[] = []
    const synced: string[] = []
    engines.onSynced((owner) => synced.push(owner))
    await engines.sync('kit', toolkit, { project: 'engine' }, (line) => lines.push(line), new AbortController().signal)
    expect(lines.length).toBeGreaterThan(3)
    expect(read().calls!.filter((call) => call[0] === 'pull')).toEqual([['pull', REF]])
    expect(synced).toEqual(['kit'])
    // The project is known now, from the pull, without a python call.
    expect(await enginesWith().environmentOf('kit', toolkit)).toMatchObject({ made: true, current: true })
  })

  test('a pull of an image made from another lock rejects in words', async () => {
    await seed({ registry: { [REF]: { labels: { [LOCK_LABEL]: 'e'.repeat(64) } } } })
    await expect(engines.sync('kit', toolkit, { project: 'engine' }, () => {}, new AbortController().signal)).rejects.toThrow(/another uv\.lock/)
  })

  test('a pull can be cancelled: it rejects as cancelled and the image is not there', async () => {
    await seed({ registry: { [REF]: { labels: { [LOCK_LABEL]: lock } } } })
    const own = enginesWith({ env: { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, MOLDA_FAKE_CONTAINER_PULL_MS: '2000' } })
    const stop = new AbortController()
    const pulling = own.sync('kit', toolkit, { project: 'engine' }, () => stop.abort(), stop.signal)
    await expect(pulling).rejects.toThrow(/cancelled/)
    expect(read().images).toEqual({})
  })
})

// Where the toolkit's folder is inside an AppImage's mount, which a daemon running as root cannot enter: a copy of it
// that MOLDA keeps in its cache is mounted at the toolkit's own path. The stand-in refuses a mount from that folder.
describe('a toolkit inside an AppImage', () => {
  let app: string
  let appKit: string
  let copies: string
  const manifest = (version = '1.0.0', more: Record<string, unknown> = {}): string => JSON.stringify({ id: 'kit', version, ...more })
  const folderOf = (text: string, version = '1.0.0'): string => join(copies, `${version}-${createHash('sha256').update(text).digest('hex').slice(0, 12)}`)

  const inApp = (more: Partial<EnginesOptions> = {}): Engines =>
    enginesWith({
      appDir: app,
      copiesFor: () => copies,
      env: { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, MOLDA_FAKE_CONTAINER_PULL_MS: '30', MOLDA_FAKE_CONTAINER_UNREACHABLE: app, MOLDA_FAKE_CONTAINER_COPIES: copies },
      ...more
    })
  const startIn = (own: Engines, more: { reads?: string[]; writes?: string[] } = {}): Engine =>
    own.start('kit', { command: [process.execPath, join(appKit, 'serve.mjs'), 'echo'], ...more }, appKit)

  beforeEach(async () => {
    app = join(root, 'app')
    appKit = join(app, 'resources', 'toolkits', 'kit')
    copies = join(root, 'cache', 'containers', 'kit')
    await mkdir(join(appKit, 'engine', 'src'), { recursive: true })
    await mkdir(join(appKit, 'data'))
    await mkdir(join(appKit, 'scratch'))
    await writeFile(join(appKit, 'toolkit.json'), manifest())
    await writeFile(join(appKit, 'serve.mjs'), RAW)
    await writeFile(join(appKit, 'engine', 'src', 'mod.py'), 'x = 1\n')
    await seed({ images: { [REF]: {} } })
  })

  test("mounts a copy of the toolkit's folder at the toolkit's own path, with all its files, and nothing from the AppImage", async () => {
    const engine = startIn(inApp())
    await hello(engine)
    const copy = folderOf(manifest())
    const [box] = containers()
    expect(box!.mounts[0]).toEqual({ source: copy, target: appKit, mode: 'ro' })
    expect(box!.mounts.filter(({ source }) => source.startsWith(app))).toEqual([])
    expect(readFileSync(join(copy, 'serve.mjs'), 'utf8')).toBe(RAW)
    expect(readFileSync(join(copy, 'toolkit.json'), 'utf8')).toBe(manifest())
    expect(readFileSync(join(copy, 'engine', 'src', 'mod.py'), 'utf8')).toBe('x = 1\n')
    expect(statSync(join(copy, 'data')).isDirectory()).toBe(true)
    expect(readdirSync(copies)).toEqual([basename(copy)])
    await engine.dispose()
  })

  test('a second start, by this run or the next, copies nothing', async () => {
    const first = startIn(inApp())
    await hello(first)
    const copy = folderOf(manifest())
    writeFileSync(join(copy, 'marker'), 'mine')
    const was = statSync(copy).ino
    const second = startIn(inApp())
    await hello(second)
    expect(containers().map((box) => box.mounts[0]!.source)).toEqual([copy, copy])
    expect(readFileSync(join(copy, 'marker'), 'utf8')).toBe('mine')
    expect(statSync(copy).ino).toBe(was)
    expect(readdirSync(copies)).toEqual([basename(copy)])
  })

  test('a changed toolkit.json, or a new version, is another folder, and the others are deleted', async () => {
    const first = startIn(inApp())
    await hello(first)
    await first.dispose()
    const changed = manifest('1.0.0', { note: 'changed' })
    await writeFile(join(appKit, 'toolkit.json'), changed)
    const second = startIn(inApp())
    await hello(second)
    expect(readdirSync(copies)).toEqual([basename(folderOf(changed))])
    expect(containers()[0]!.mounts[0]!.source).toBe(folderOf(changed))
    await second.dispose()
    const newer = manifest('1.1.0')
    await writeFile(join(appKit, 'toolkit.json'), newer)
    const third = startIn(inApp())
    await hello(third)
    expect(readdirSync(copies)).toEqual([basename(folderOf(newer, '1.1.0'))])
  })

  test('what a copy left half made is deleted with the old ones, and no link is followed or copied', async () => {
    const outside = join(root, 'outside')
    await mkdir(outside)
    await writeFile(join(outside, 'secret'), 'no')
    symlinkSync(join(outside, 'secret'), join(appKit, 'to-file'))
    symlinkSync(outside, join(appKit, 'to-folder'))
    symlinkSync('serve.mjs', join(appKit, 'inner'))
    await mkdir(copies, { recursive: true })
    await mkdir(join(copies, '.making-left'))
    const engine = startIn(inApp())
    await hello(engine)
    const copy = folderOf(manifest())
    expect(readdirSync(copies)).toEqual([basename(copy)])
    expect(readdirSync(copy).sort()).toEqual(['data', 'engine', 'scratch', 'serve.mjs', 'toolkit.json'])
    for (const name of ['to-file', 'to-folder', 'inner']) expect(() => lstatSync(join(copy, name))).toThrow()
    await engine.dispose()
  })

  test('two starts at once make one copy', async () => {
    const own = inApp()
    const a = startIn(own)
    const b = startIn(own)
    await Promise.all([hello(a), hello(b)])
    const copy = folderOf(manifest())
    expect(containers().map((box) => box.mounts[0]!.source)).toEqual([copy, copy])
    expect(readdirSync(copies)).toEqual([basename(copy)])
  })

  test("reads under the toolkit are covered by its mount, a write under it is the copy's, and others are as before", async () => {
    const out = join(root, 'out')
    await mkdir(out)
    const engine = startIn(inApp(), { reads: [join(appKit, 'data'), out], writes: [join(appKit, 'scratch')] })
    await hello(engine)
    const copy = folderOf(manifest())
    const mounts = containers()[0]!.mounts
    expect(mounts.filter(({ target }) => target.startsWith(appKit))).toEqual([
      { source: copy, target: appKit, mode: 'ro' },
      { source: join(copy, 'scratch'), target: join(appKit, 'scratch'), mode: 'rw' }
    ])
    expect(mounts).toContainEqual({ source: out, target: out, mode: 'ro' })
    expect(mounts.filter(({ source }) => source.startsWith(app))).toEqual([])
    await engine.dispose()
  })

  test('a copy that cannot be made ends the engine, in words, and mounts nothing from the AppImage', async () => {
    await writeFile(join(root, 'a-file'), 'x')
    const engine = startIn(inApp({ copiesFor: () => join(root, 'a-file', 'containers') }))
    await engine.exited
    expect(engine.stderrTail()).toMatch(/could not be copied out of the AppImage for its container: /)
    expect(containers()).toEqual([])
    expect((read().calls ?? []).some((call) => call[0] === 'run')).toBe(false)
  })

  test('a toolkit with no toolkit.json cannot be copied either, and says why', async () => {
    await rm(join(appKit, 'toolkit.json'))
    const engine = startIn(inApp())
    await engine.exited
    expect(engine.stderrTail()).toMatch(/could not be copied out of the AppImage for its container: .*toolkit\.json/)
    expect(containers()).toEqual([])
    expect(existsSync(copies)).toBe(false)
  })

  test.each([
    ['no AppImage', undefined],
    ['an empty APPDIR', ''],
    ['an APPDIR that is no whole path', 'app']
  ])('with %s the toolkit\'s folder is mounted as it is, and nothing is copied', async (_what, appDir) => {
    const own = enginesWith({ copiesFor: () => copies, ...(appDir === undefined ? {} : { appDir }) })
    const engine = startIn(own)
    await hello(engine)
    expect(containers()[0]!.mounts[0]).toEqual({ source: appKit, target: appKit, mode: 'ro' })
    expect(existsSync(copies)).toBe(false)
    await engine.dispose()
  })

  test('a toolkit outside the AppImage, one the person added, is mounted as it is', async () => {
    const engine = serve('echo', {}, inApp())
    await hello(engine)
    expect(containers()[0]!.mounts[0]).toEqual({ source: toolkit, target: toolkit, mode: 'ro' })
    expect(existsSync(copies)).toBe(false)
    await engine.dispose()
  })

  test('a folder that only starts with the AppImage\'s name is not inside it', async () => {
    const engine = serve('echo', {}, inApp({ appDir: join(root, 'k') }))
    await hello(engine)
    expect(containers()[0]!.mounts[0]).toEqual({ source: toolkit, target: toolkit, mode: 'ro' })
    expect(existsSync(copies)).toBe(false)
    await engine.dispose()
  })
})
