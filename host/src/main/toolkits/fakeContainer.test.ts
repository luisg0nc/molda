// The stand-in for a container runtime (`test/fake-container.mjs`), which the engines' tests and the e2e specs run in
// place of docker or podman: it must refuse what a real runtime would make wrong, and behave as one where it matters.
import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

const FAKE = resolve(__dirname, '../../../test/fake-container.mjs')
const REF = `ghcr.io/someone/kit-engine@sha256:${'a'.repeat(64)}`
const RUN = 'me.luisg.molda.run'

let folder: string
let book: string
const started: ChildProcess[] = []
beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'molda fake container-')))
  book = join(folder, 'book.json')
})
afterEach(() => {
  for (const child of started) if (child.exitCode === null) child.kill('SIGKILL')
  for (const name of Object.keys(read().containers ?? {})) call(['kill', name])
  // A container that was just ended may still be writing its state here.
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

interface Book {
  registry?: Record<string, object>
  images?: Record<string, object>
  containers?: Record<string, { pid: number; labels: Record<string, string>; mounts: Array<{ source: string; target: string; mode: string }>; command: string[]; user: string | null; userns: string | null; network: string | null }>
  calls?: string[][]
}
const read = (): Book => (existsSync(book) ? (JSON.parse(readFileSync(book, 'utf8')) as Book) : {})
const seed = (value: Book): void => writeFileSync(book, JSON.stringify(value))

const env = (more: Record<string, string> = {}) => ({ ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book, MOLDA_FAKE_CONTAINER_PULL_MS: '5', ...more })

function call(args: string[], more: Record<string, string> = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done) => {
    execFile(process.execPath, [FAKE, ...args], { env: env(more) }, (error, stdout, stderr) =>
      done({ code: error ? Number((error as { code?: number }).code ?? 1) : 0, stdout, stderr })
    )
  })
}

/** A run whose command waits until its input ends, and says `up` once it has begun. */
function runArgs(extra: string[] = []): string[] {
  return ['run', '--rm', '-i', '--init', '--pull', 'never', '--name', 'molda-kit-0123abcd', '--label', `${RUN}=r1`, '--user', '1000:1000', '--network', 'none', '-v', `${folder}:${folder}:ro`, ...extra, REF, process.execPath, '-e', "process.stdout.write('up\\n'); process.stdin.resume(); process.stdin.on('end', () => process.exit(3))"]
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const until = async (what: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms
  while (!what()) {
    if (Date.now() > end) throw new Error('waited too long')
    await new Promise((r) => setTimeout(r, 20))
  }
}

function start(args: string[], more: Record<string, string> = {}): { child: ChildProcess; out: () => string } {
  const child = spawn(process.execPath, [FAKE, ...args], { env: env(more), stdio: 'pipe' })
  started.push(child)
  let text = ''
  child.stdout!.on('data', (d: Buffer) => (text += d.toString()))
  child.stderr!.on('data', (d: Buffer) => (text += d.toString()))
  return { child, out: () => text }
}

/** Waits for a run's `up` and for its line in the book: the stand-in writes it after it has started the command. */
const running = (out: () => string): Promise<void> => until(() => out().includes('up') && read().containers?.['molda-kit-0123abcd'] !== undefined)

test('--version answers as Docker, or as Podman when told', async () => {
  expect((await call(['--version'])).stdout).toMatch(/^Docker version \d+\.\d+\.\d+/)
  expect((await call(['--version'], { MOLDA_FAKE_CONTAINER_AS: 'podman' })).stdout).toMatch(/^podman version \d+\.\d+\.\d+/)
})

test('info answers, or fails as a daemon that does not answer; Podman says it is rootless', async () => {
  expect((await call(['info', '--format', '{{.ServerVersion}}'])).code).toBe(0)
  expect(await call(['info', '--format', '{{.ServerVersion}}'], { MOLDA_FAKE_CONTAINER_DOWN: '1' })).toMatchObject({ code: 1, stderr: expect.stringMatching(/Cannot connect/) })
  expect((await call(['info', '--format', '{{.Host.Security.Rootless}}'], { MOLDA_FAKE_CONTAINER_AS: 'podman' })).stdout.trim()).toBe('true')
})

test('image inspect answers an image present with its labels and platform, and fails for one absent', async () => {
  seed({ images: { [REF]: { labels: { 'me.luisg.molda.lock': 'abc' }, platform: 'linux/arm64', size: 42 } } })
  const [image] = JSON.parse((await call(['image', 'inspect', REF])).stdout) as Array<{ Os: string; Architecture: string; Size: number; Config: { Labels: Record<string, string> } }>
  expect(image).toMatchObject({ Os: 'linux', Architecture: 'arm64', Size: 42, Config: { Labels: { 'me.luisg.molda.lock': 'abc' } } })
  expect(await call(['image', 'inspect', `${REF}x`])).toMatchObject({ code: 1, stderr: expect.stringMatching(/No such image/) })
})

test("pull says its lines and makes the registry's image present; one the registry lacks fails and adds nothing", async () => {
  seed({ registry: { [REF]: { labels: { 'me.luisg.molda.lock': 'abc' } } } })
  const pulled = await call(['pull', REF])
  expect(pulled.code).toBe(0)
  expect(pulled.stdout.split('\n').length).toBeGreaterThan(3)
  expect(read().images).toEqual({ [REF]: { labels: { 'me.luisg.molda.lock': 'abc' } } })
  expect((await call(['pull', `${REF}x`])).code).toBe(1)
  expect(Object.keys(read().images!)).toEqual([REF])
})

test('run starts the command with its pipes, keeps the container in the book while it runs, and takes it out at its end', async () => {
  seed({ images: { [REF]: {} } })
  const { child, out } = start(runArgs())
  await running(out)
  const container = read().containers!['molda-kit-0123abcd']!
  expect(container).toMatchObject({ labels: { [RUN]: 'r1' }, user: '1000:1000', network: 'none', mounts: [{ source: folder, target: folder, mode: 'ro' }] })
  expect(alive(container.pid)).toBe(true)
  child.stdin!.end()
  const code = await new Promise((done) => child.once('exit', done))
  expect(code).toBe(3)
  expect(read().containers).toEqual({})
})

test.each([
  ['no --rm', (a: string[]) => a.filter((one) => one !== '--rm')],
  ['no -i', (a: string[]) => a.filter((one) => one !== '-i')],
  ['no --pull never', (a: string[]) => a.filter((one, i) => one !== '--pull' && a[i - 1] !== '--pull')],
  ['a bad name', (a: string[]) => a.map((one) => (one === 'molda-kit-0123abcd' ? 'kit' : one))],
  ['no run label', (a: string[]) => a.filter((one, i) => one !== '--label' && a[i - 1] !== '--label')],
  ['no user', (a: string[]) => a.filter((one, i) => one !== '--user' && a[i - 1] !== '--user')],
  ['a mount at another path', (a: string[]) => a.map((one) => (one === `${folder}:${folder}:ro` ? `${folder}:/work:ro` : one))],
  ['a mount of what is not there', (a: string[]) => a.map((one) => (one === `${folder}:${folder}:ro` ? `${folder}/gone:${folder}/gone:ro` : one))]
])('run refuses %s, loudly, and starts nothing', async (_what, change) => {
  seed({ images: { [REF]: {} } })
  const done = await call(change(runArgs()))
  expect(done.code).toBe(125)
  expect(done.stderr).toMatch(/refuses this run/)
  expect(read().containers).toEqual({})
})

test('run of an image that is not present fails and pulls nothing', async () => {
  seed({ registry: { [REF]: {} } })
  expect(await call(runArgs())).toMatchObject({ code: 125, stderr: expect.stringMatching(/No such image/) })
  expect(read().images).toEqual({})
})

test('Podman takes --userns=keep-id in place of a user, and Docker refuses it', async () => {
  seed({ images: { [REF]: {} } })
  const keepId = runArgs().filter((one, i, a) => one !== '--user' && a[i - 1] !== '--user')
  keepId.splice(1, 0, '--userns=keep-id')
  const podman = start(keepId, { MOLDA_FAKE_CONTAINER_AS: 'podman' })
  await running(podman.out)
  expect(read().containers!['molda-kit-0123abcd']).toMatchObject({ userns: 'keep-id', user: null })
  podman.child.stdin!.end()
  await new Promise((done) => podman.child.once('exit', done))
  expect((await call(keepId)).code).toBe(125)
})

test("a SIGKILL of the client leaves the container and its command, as a real runtime's does; kill by name ends both", async () => {
  seed({ images: { [REF]: {} } })
  const { child, out } = start(runArgs())
  await running(out)
  const { pid } = read().containers!['molda-kit-0123abcd']!
  child.kill('SIGKILL')
  await new Promise((done) => child.once('exit', done))
  expect(Object.keys(read().containers!)).toEqual(['molda-kit-0123abcd'])
  expect(alive(pid)).toBe(true)
  expect(await call(['kill', 'molda-kit-0123abcd'])).toMatchObject({ code: 0 })
  await until(() => !alive(pid))
  expect(read().containers).toEqual({})
  expect((await call(['kill', 'molda-kit-0123abcd'])).code).toBe(1)
})

test('a SIGTERM of the client is passed on: the command ends and the container goes', async () => {
  seed({ images: { [REF]: {} } })
  const { child, out } = start(runArgs())
  await running(out)
  const { pid } = read().containers!['molda-kit-0123abcd']!
  child.kill('SIGTERM')
  await new Promise((done) => child.once('exit', done))
  await until(() => !alive(pid))
  expect(read().containers).toEqual({})
})

test('ps lists the names by label, with or without its value, and rm -f ends each', async () => {
  const pids = [1, 2, 3].map(() => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' }))
  for (const child of pids) started.push(child)
  const box = (n: number, run: string) => ({ pid: pids[n]!.pid!, labels: { [RUN]: run }, mounts: [], command: [], user: null, userns: null, network: null })
  seed({ containers: { 'molda-a-00000001': box(0, 'old'), 'molda-b-00000002': box(1, 'now'), 'other': { ...box(2, 'x'), labels: {} } } })
  expect((await call(['ps', '-a', '--filter', `label=${RUN}`, '--format', '{{.Names}}'])).stdout.split('\n').filter(Boolean).sort()).toEqual(['molda-a-00000001', 'molda-b-00000002'])
  expect((await call(['ps', '-a', '--filter', `label=${RUN}=now`, '--format', '{{.Names}}'])).stdout.trim()).toBe('molda-b-00000002')
  expect((await call(['rm', '-f', 'molda-a-00000001'])).code).toBe(0)
  expect(Object.keys(read().containers!).sort()).toEqual(['molda-b-00000002', 'other'])
  await until(() => !alive(pids[0]!.pid!))
})

test('every call is written down', async () => {
  await call(['--version'])
  await call(['image', 'inspect', REF])
  expect(read().calls).toEqual([['--version'], ['image', 'inspect', REF]])
})
