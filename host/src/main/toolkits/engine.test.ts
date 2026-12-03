import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { chmod, cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Engine } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import pin from '../../../../scripts/uv.json'
import { BUNDLED_UV_VERSION, Engines } from './engine'

let root: string
let engines: Engines

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda engine-')))
  engines = new Engines({ envs: () => join(root, 'envs') })
})

afterEach(async () => {
  await engines.disposeAll()
  await rm(root, { recursive: true, force: true })
})

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    // A process that has ended and waits to be reaped is not running.
    return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8'))
  } catch {
    return false
  }
}

// An engine. Its first argument says what it does.
const RAW = `
import { spawn } from 'node:child_process'
const mode = process.argv[2]
if (mode === 'exits') process.stderr.write('starting\\nit would not start\\n', () => process.exit(3))
else if (mode === 'floods') {
  for (let i = 0; i < 20000; i++) process.stderr.write('line ' + i + '\\n')
  process.stderr.write('x'.repeat(3_000_000) + 'the end', () => process.exit(0))
} else {
  setInterval(() => {}, 1000)
  const child = mode === 'child' ? spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }).pid : undefined
  if (mode === 'deaf' || mode === 'shouts') process.on('SIGTERM', () => {})
  if (mode === 'shouts') process.stdout.write(Buffer.alloc(8_000_000))
  else process.stdout.write(JSON.stringify({ pid: process.pid, child, cwd: process.cwd(), env: { ...process.env } }) + '\\n')
  if (mode === 'echo') process.stdin.pipe(process.stdout)
}
`

describe('an engine', () => {
  let raw: string
  beforeEach(async () => {
    raw = join(root, 'raw.mjs')
    await writeFile(raw, RAW)
  })

  const startRaw = (mode = 'echo', owner = 'example', own: Engines = engines) =>
    own.start(owner, { command: [process.execPath, raw, mode], cwd: root })

  /** The line it says of itself when it has started. */
  const hello = (engine: Engine): Promise<{ pid: number; child?: number; cwd: string; env: Record<string, string> }> =>
    new Promise((resolve) => {
      let heard = ''
      const hear = (chunk: Buffer): void => {
        heard += chunk.toString()
        if (!heard.includes('\n')) return
        engine.stdout.removeListener('data', hear)
        engine.stdout.pause()
        resolve(JSON.parse(heard.slice(0, heard.indexOf('\n'))))
      }
      engine.stdout.on('data', hear)
    })

  test('start answers a raw engine with no framing', async () => {
    const engine = startRaw()
    await hello(engine)
    expect(Object.keys(engine).sort()).toEqual(['dispose', 'exited', 'stderrTail', 'stdin', 'stdout'])
    // Nothing is made of a line: what is written comes back as it was, half a line and all.
    const back = new Promise<Buffer>((resolve) => engine.stdout.once('data', resolve))
    engine.stdin.write('{"id":1')
    engine.stdout.resume()
    expect((await back).toString()).toBe('{"id":1')
  })

  test('a spec with framing is refused in words', () => {
    for (const framing of ['raw', 'lines']) {
      const spec = { command: [process.execPath, raw, 'echo'], framing }
      expect(() => engines.start('example', spec)).toThrow(
        new Error("engine.start takes no framing: an engine's pipes are the toolkit's to speak over. Leave `framing` out.")
      )
    }
    expect(engines.busy).toBe(false)
  })

  test('has pipes of its own, which carry bytes as they are', async () => {
    const engine = startRaw()
    await hello(engine)
    const sent = Buffer.from([0, 255, 10, 13, 0, 7])
    const back = new Promise<Buffer>((resolve) => engine.stdout.once('data', resolve))
    engine.stdin.write(sent)
    engine.stdout.resume()
    expect(await back).toEqual(sent)
  })

  test('is given the environment it is started with, in its folder, and nothing of a session of an outer app', async () => {
    const own = new Engines({ env: { PATH: process.env.PATH, MOLDA_SESSION: 'secret', KEPT: 'yes' } })
    const engine = own.start('example', { command: [process.execPath, raw, 'echo'], cwd: root, env: { ADDED: 'too' } })
    const said = await hello(engine)
    expect(said.cwd).toBe(root)
    expect([said.env.KEPT, said.env.ADDED, said.env.MOLDA_SESSION]).toEqual(['yes', 'too', undefined])
    await own.disposeAll()
  })

  test('one that exits at start says so, with its last words', async () => {
    const engine = startRaw('exits')
    expect(await engine.exited).toEqual({ code: 3, signal: null })
    expect(engine.stderrTail()).toBe('starting\nit would not start')
    await engine.dispose()
    expect(engines.busy).toBe(false)
  })

  test('a command that is not there has exited, and its tail says why', async () => {
    const engine = engines.start('example', { command: [join(root, 'nothing')] })
    expect(await engine.exited).toEqual({ code: null, signal: null })
    expect(engine.stderrTail()).toContain(`could not run ${join(root, 'nothing')}`)
    await engine.dispose()
    expect(engines.busy).toBe(false)
  })

  test('one that floods stderr is never held up, and only the end of what it said is kept', async () => {
    const engine = startRaw('floods')
    expect(await engine.exited).toEqual({ code: 0, signal: null })
    const lines = engine.stderrTail().split('\n')
    expect(lines).toHaveLength(200)
    expect(lines[0]).toBe('line 19801')
    // A line with no end is cut to its end.
    expect(lines.at(-1)).toHaveLength(2000)
    expect(lines.at(-1)!.endsWith('xthe end')).toBe(true)
  }, 15_000)

  test('one that never reads its stdin, and will not leave, is still ended by dispose', async () => {
    const engine = startRaw('deaf')
    const { pid } = await hello(engine)
    engine.stdin.write(Buffer.alloc(8_000_000))
    await engine.dispose()
    expect(alive(pid)).toBe(false)
    expect(await engine.exited).toEqual({ code: null, signal: 'SIGKILL' })
    await engine.dispose()
  }, 15_000)

  test('one whose stdout nobody reads is still ended by dispose', async () => {
    const engine = startRaw('shouts')
    await new Promise((done) => setTimeout(done, 300))
    await engine.dispose()
    expect(await engine.exited).toEqual({ code: null, signal: 'SIGKILL' })
    expect(engines.busy).toBe(false)
  }, 15_000)

  test('what is written to one that has gone is not heard, and nothing is thrown', async () => {
    const engine = startRaw('exits')
    await engine.exited
    expect(() => engine.stdin.write('late')).not.toThrow()
    await new Promise((done) => setTimeout(done, 50))
  })

  test('leads a group of its own, and what it started goes with it, when it is disposed and when it stops by itself', async () => {
    for (const end of ['dispose', 'kill']) {
      const engine = startRaw('child')
      const { pid, child } = await hello(engine)
      expect(readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ')[2]).toBe(String(pid))
      if (end === 'dispose') await engine.dispose()
      else process.kill(pid, 'SIGKILL')
      await engine.exited
      await vi.waitFor(() => expect([alive(pid), alive(child!)]).toEqual([false, false]), { timeout: 5000 })
    }
  }, 15_000)

  test("disposeOwner, as at a release, ends that owner's engines alone; disposeAll, as at a quit, the rest", async () => {
    const mine = startRaw('echo', 'mine')
    const theirs = startRaw('echo', 'theirs')
    const pids = [(await hello(mine)).pid, (await hello(theirs)).pid]
    expect(engines.busy).toBe(true)
    const gone = engines.disposeOwner('mine')
    // One started for the same owner meanwhile is not what was asked to go.
    const next = (await hello(startRaw('echo', 'mine'))).pid
    await gone
    expect([...pids, next].map(alive)).toEqual([false, true, true])
    await engines.disposeAll()
    expect([...pids, next].map(alive)).toEqual([false, false, false])
    expect(engines.busy).toBe(false)
  })

  test('killAll, as at a failed exit, ends it at once', async () => {
    const engine = startRaw('deaf')
    const { pid } = await hello(engine)
    engines.killAll()
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 1000 })
    expect(await engine.exited).toEqual({ code: null, signal: 'SIGKILL' })
  })

  // One that sees its engine go at a quit must not leave another behind it.
  test.each(['disposeAll', 'killAll'] as const)('no engine is started after %s', async (how) => {
    await engines[how]()
    expect(() => startRaw()).toThrow('MOLDA is quitting')
  })

  test('no command is refused', () => {
    expect(() => engines.start('example', { command: [] })).toThrow(/command/)
  })
})

describe("a Python engine's environment", () => {
  let toolkit: string
  let env: string
  /** Where the stand-in uv is, and where it writes what it was run with. */
  let bin: string
  beforeEach(async () => {
    toolkit = join(root, 'example')
    await mkdir(join(toolkit, 'engine'), { recursive: true })
    await writeFile(join(toolkit, 'engine', 'uv.lock'), 'version = 1\n')
    env = join(root, 'envs', 'example')
    bin = join(root, 'bin')
    await mkdir(bin)
    // The one thing the scripts run that the shell has not in it.
    await symlink('/bin/sleep', join(bin, 'sleep'))
  })

  const own: Engines[] = []
  afterEach(async () => {
    await Promise.all(own.splice(0).map((one) => one.disposeAll()))
  })

  /** Engines whose `uv` is a script of this body, and no other. */
  async function withUv(body?: string, more: Record<string, string> = {}, uvMs?: number): Promise<Engines> {
    if (body !== undefined) {
      await writeFile(join(bin, 'uv'), `#!/bin/sh\n${body}\n`)
      await chmod(join(bin, 'uv'), 0o755)
    }
    // That folder alone, so that a uv of the computer's own is never run.
    const one = new Engines({ envs: () => join(root, 'envs'), env: { PATH: bin, ...more }, uvMs })
    own.push(one)
    return one
  }

  const idle = (): AbortSignal => new AbortController().signal
  const sync = (one: Engines, say: (line: string) => void = () => {}, signal = idle()): Promise<void> =>
    one.sync('example', toolkit, { project: 'engine' }, say, signal, 'Example')
  const state = (one: Engines): { made: boolean; current: boolean; dir: string } => one.environment('example', toolkit)

  test('is not made until the host has synced it: what a folder holds says nothing', async () => {
    const one = await withUv('exit 0')
    expect(state(one)).toEqual({ made: false, current: false, dir: env })
    await mkdir(join(env, 'lib', 'python3.12', 'site-packages', 'thing-1.0.0.dist-info'), { recursive: true })
    await writeFile(join(env, 'pyvenv.cfg'), 'home = /usr/bin\n')
    expect(state(one)).toEqual({ made: false, current: false, dir: env })
    await sync(one)
    expect(state(one)).toEqual({ made: true, current: true, dir: env })
  })

  test('is made but not current once the lock is another, or cannot be read, and current again once synced', async () => {
    const one = await withUv('exit 0')
    await sync(one)
    await writeFile(join(toolkit, 'engine', 'uv.lock'), 'version = 2\n')
    expect(state(one)).toMatchObject({ made: true, current: false })
    await sync(one)
    expect(state(one)).toMatchObject({ made: true, current: true })
    await rm(join(toolkit, 'engine', 'uv.lock'))
    expect(state(one)).toMatchObject({ made: true, current: false })
  })

  test("the marker holds the SHA-256 of the lock it was synced from, as it was when the sync began", async () => {
    const one = await withUv(`echo "version = 9" > '${join(toolkit, 'engine', 'uv.lock')}'`)
    await sync(one)
    const marker = JSON.parse(readFileSync(join(env, 'molda-synced.json'), 'utf8'))
    expect(marker).toEqual({ project: 'engine', lock: createHash('sha256').update('version = 1\n').digest('hex') })
    expect(state(one)).toMatchObject({ made: true, current: false })
  })

  test('a marker that cannot be read leaves it made and not current', async () => {
    const one = await withUv('exit 0')
    await sync(one)
    await writeFile(join(env, 'molda-synced.json'), 'not JSON')
    expect(state(one)).toMatchObject({ made: true, current: false })
  })

  test("sync runs uv on the toolkit's project, frozen, into its environment, with nothing of a session", async () => {
    const one = await withUv('echo "$@"; echo "$UV_PROJECT_ENVIRONMENT ${MOLDA_SESSION:-none} $NO_COLOR $KEPT"', { MOLDA_SESSION: 'secret', KEPT: 'yes' })
    const lines: string[] = []
    await sync(one, (line) => lines.push(line))
    expect(lines).toEqual([`sync --frozen --no-install-project --project ${join(toolkit, 'engine')}`, `${env} none 1 yes`])
    expect(one.busy).toBe(false)
  })

  test('sync says each line uv prints, to either stream, without its colours', async () => {
    const one = await withUv('echo out; echo "Resolved 3 packages" >&2; printf "one\\rtwo\\n\\033[32mdone\\033[0m\\n\\nlast" >&2')
    const lines: string[] = []
    await sync(one, (line) => lines.push(line))
    // stdout and stderr are two pipes: each keeps its own order.
    expect(lines).toContain('out')
    expect(lines.filter((line) => line !== 'out')).toEqual(['Resolved 3 packages', 'one', 'two', 'done', 'last'])
  })

  test('a sync that ended well is told of, by its owner, once the environment is made; a failed one is not', async () => {
    const one = await withUv('exit 0')
    const told: Array<[string, boolean]> = []
    const off = one.onSynced((owner) => told.push([owner, state(one).made]))
    // A listener that throws takes nothing from the sync.
    one.onSynced(() => {
      throw new Error('boom')
    })
    await sync(one)
    expect(told).toEqual([['example', true]])
    await expect(sync(await withUv('exit 3'))).rejects.toThrow()
    off()
    await sync(await withUv('exit 0'))
    expect(told).toHaveLength(1)
  })

  test('a say that throws does not end the sync', async () => {
    const one = await withUv('echo one; echo two')
    await sync(one, () => {
      throw new Error('boom')
    })
    expect(state(one).made).toBe(true)
  })

  test('a sync that fails rejects with the last of what uv said, and leaves it not made, as it was marked before', async () => {
    await sync(await withUv('exit 0'))
    const one = await withUv('for i in 1 2 3 4 5; do echo "line $i" >&2; done; exit 2')
    await expect(sync(one)).rejects.toThrow(new Error('line 2\nline 3\nline 4\nline 5'))
    expect(state(one)).toMatchObject({ made: false, current: false })
    await expect(sync(await withUv('exit 3'))).rejects.toThrow('uv stopped with status 3')
  })

  test('the marker is gone before uv starts', async () => {
    await sync(await withUv('exit 0'))
    const one = await withUv(`if [ -e '${join(env, 'molda-synced.json')}' ]; then echo there; else echo gone; fi`)
    const lines: string[] = []
    await sync(one, (line) => lines.push(line))
    expect(lines).toEqual(['gone'])
  })

  test('with no uv it rejects saying uv could not be run', async () => {
    const one = await withUv()
    await expect(sync(one)).rejects.toThrow('could not run uv')
    expect(state(one).made).toBe(false)
    expect(one.busy).toBe(false)
  })

  test.each(['cancel', 'release', 'quit', 'failed exit'])('%s ends uv and what it started, and leaves no marker', async (how) => {
    const one = await withUv('sleep 30 & echo "child $!"; wait')
    const stop = new AbortController()
    const lines: string[] = []
    const refused = expect(sync(one, (line) => lines.push(line), stop.signal)).rejects.toThrow('making the environment was cancelled')
    await vi.waitFor(() => expect(lines).toHaveLength(1))
    expect(one.busy).toBe(true)
    if (how === 'cancel') stop.abort()
    else if (how === 'release') await one.disposeOwner('example')
    else if (how === 'quit') await one.disposeAll()
    else one.killAll()
    await refused
    const child = Number(lines[0].split(' ')[1])
    await vi.waitFor(() => expect(alive(child)).toBe(false), { timeout: 5000 })
    expect(state(one).made).toBe(false)
    await vi.waitFor(() => expect(one.busy).toBe(false))
  })

  test('a signal that has aborted already runs nothing, and leaves what is made as it is', async () => {
    await sync(await withUv('exit 0'))
    const one = await withUv(`echo ran > '${join(root, 'ran')}'`)
    await expect(sync(one, () => {}, AbortSignal.abort())).rejects.toThrow('cancelled')
    expect(existsSync(join(root, 'ran'))).toBe(false)
    expect(state(one).made).toBe(true)
  })

  test('one sync at a time for a toolkit', async () => {
    const one = await withUv('echo started; exec sleep 30')
    const stop = new AbortController()
    let started = false
    const first = expect(sync(one, () => (started = true), stop.signal)).rejects.toThrow('cancelled')
    await vi.waitFor(() => expect(started).toBe(true))
    await expect(sync(one)).rejects.toThrow("Example's Python environment is being made already.")
    stop.abort()
    await first
  })

  test('no sync is started once the app is quitting, of a project outside the toolkit, or of one with no lock', async () => {
    const one = await withUv(`echo ran > '${join(root, 'ran')}'`)
    for (const project of ['..', '/etc', 'missing']) {
      await expect(one.sync('example', toolkit, { project }, () => {}, idle())).rejects.toThrow(/inside the toolkit/)
    }
    await rm(join(toolkit, 'engine', 'uv.lock'))
    await expect(sync(one)).rejects.toThrow('"engine" has no uv.lock to sync from')
    await one.disposeAll()
    await expect(sync(one)).rejects.toThrow('MOLDA is quitting')
    expect(existsSync(join(root, 'ran'))).toBe(false)
    expect(existsSync(env)).toBe(false)
  })

  test('uv says whether it is there, and its version', async () => {
    expect(await (await withUv('echo "uv 0.9.1 (abc 2025-10-01)"')).uv()).toEqual({ found: true, version: '0.9.1' })
    expect(await (await withUv('exit 1')).uv()).toEqual({ found: true })
    await chmod(join(bin, 'uv'), 0o644)
    expect(await (await withUv()).uv()).toEqual({ found: false })
    await rm(join(bin, 'uv'))
    expect(await (await withUv()).uv()).toEqual({ found: false })
  })

  test('a uv that hangs is not waited for', async () => {
    const one = await withUv('exec sleep 30', {}, 200)
    const started = Date.now()
    expect(await one.uv()).toEqual({ found: true })
    expect(Date.now() - started).toBeLessThan(3000)
  })

  test.each([true, false])('sync: false has uv change nothing there, whether or not it is current (%s)', async (current) => {
    const one = await withUv('exit 0')
    await sync(one)
    if (!current) await writeFile(join(toolkit, 'engine', 'uv.lock'), 'version = 2\n')
    expect(one.python('example', toolkit, { project: 'engine', module: 'm', sync: false }, 'Example')).toEqual({
      command: ['uv', 'run', '--no-sync', '--project', join(toolkit, 'engine'), 'python', '-m', 'm'],
      env: { UV_PROJECT_ENVIRONMENT: env, PYTHONPATH: join(toolkit, 'engine'), UV_OFFLINE: '1' }
    })
  })

  test('sync: false keeps uv off the network, whatever the app inherited', async () => {
    const one = await withUv('echo "offline=$UV_OFFLINE"', { UV_OFFLINE: '0' })
    await sync(one)
    const { env: added } = one.python('example', toolkit, { project: 'engine', module: 'm', sync: false }, 'Example')
    // The engine is what runs uv, with what `python` answers added to what the app inherited.
    const engine = one.start('example', { command: ['uv'], cwd: toolkit, env: added })
    const said = await new Promise<Buffer>((resolve) => engine.stdout.once('data', resolve))
    expect(said.toString().trim()).toBe('offline=1')
  })

  test('sync: false with no environment is refused in words, and makes nothing', () => {
    expect(() => engines.python('example', toolkit, { project: 'engine', module: 'm', sync: false }, 'Example')).toThrow(
      new Error("Example's Python environment is not made: press Make it now in the Toolkits room.")
    )
    expect(existsSync(env)).toBe(false)
    expect(engines.python('example', toolkit, { project: 'engine', module: 'm', sync: true }, 'Example').command[0]).toBe('/bin/sh')
  })

  test('with sync left on, uv syncs without the project, says so on stderr alone, then runs the module with what it was given', async () => {
    // The stand-in says what it was run with; as `sync` it reads its input too, which must not be the engine's.
    const one = await withUv('echo "$@"; if [ "$1" = sync ]; then if read -r line; then echo "read $line"; fi; fi')
    const spec = one.python('example', toolkit, { project: 'engine', module: 'a.b', args: ['serve', 'two words', '$HOME'] })
    expect(spec.env).toEqual({ UV_PROJECT_ENVIRONMENT: env, PYTHONPATH: join(toolkit, 'engine') })
    const engine = one.start('example', { command: spec.command, cwd: toolkit, env: spec.env })
    let out = ''
    engine.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    engine.stdin.write('for the engine\n')
    expect(await engine.exited).toEqual({ code: 0, signal: null })
    const project = join(toolkit, 'engine')
    expect(out).toBe(`run --no-sync --project ${project} python -m a.b serve two words $HOME\n`)
    expect(engine.stderrTail()).toBe(`sync --no-install-project --inexact --project ${project}`)
  })

  test('with sync left on, a sync that fails runs nothing', async () => {
    const one = await withUv('echo "$1"; [ "$1" != sync ]')
    const spec = one.python('example', toolkit, { project: 'engine', module: 'm' })
    const engine = one.start('example', { command: spec.command, cwd: toolkit, env: spec.env })
    let out = ''
    engine.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    expect(await engine.exited).toEqual({ code: 1, signal: null })
    expect(out).toBe('')
  })
})

describe('which uv is run', () => {
  /** The `uv` on `PATH`, and the one that came with the app: scripts that say a version, and nothing else of the computer's. */
  let path: string
  let bundled: string
  beforeEach(async () => {
    for (const folder of ['path', 'bundled']) await mkdir(join(root, folder))
    await symlink('/bin/sleep', join(root, 'path', 'sleep'))
    path = join(root, 'path', 'uv')
    bundled = join(root, 'bundled', 'uv')
    await script(bundled, `echo "uv ${BUNDLED_UV_VERSION} (of the app)"`)
  })

  const own: Engines[] = []
  afterEach(async () => {
    await Promise.all(own.splice(0).map((one) => one.disposeAll()))
  })

  const script = async (file: string, body: string): Promise<void> => {
    await writeFile(file, `#!/bin/sh\n${body}\n`)
    await chmod(file, 0o755)
  }

  const engines_ = (with_: string | null = bundled, uvMs?: number): Engines => {
    const one = new Engines({ envs: () => join(root, 'envs'), env: { PATH: join(root, 'path') }, bundled: () => with_, uvMs })
    own.push(one)
    return one
  }

  /** The program of every spawn of uv: what `python` answers, and what `sync` runs. */
  const run = async (one: Engines): Promise<string> => {
    await mkdir(join(root, 'toolkit', 'engine'), { recursive: true })
    await writeFile(join(root, 'toolkit', 'engine', 'uv.lock'), 'version = 1\n')
    const command = one.python('example', join(root, 'toolkit'), { project: 'engine', module: 'm', sync: true }).command
    return command[3]
  }

  test('the version is the one scripts/uv.json pins', () => {
    expect(BUNDLED_UV_VERSION).toBe(pin.version)
    const targets = { 'linux-x64': 'x86_64-unknown-linux-musl', 'darwin-arm64': 'aarch64-apple-darwin' } as const
    expect(Object.keys(pin.platforms)).toEqual(Object.keys(targets))
    for (const [platform, target] of Object.entries(targets)) {
      const one = pin.platforms[platform as keyof typeof targets]
      expect(one.url).toBe(`https://github.com/astral-sh/uv/releases/download/${pin.version}/uv-${target}.tar.gz`)
      expect(one.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(one.binarySha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })

  test('a uv on PATH older than the bundled one is passed over', async () => {
    const [major, minor] = BUNDLED_UV_VERSION.split('.').map(Number)
    // Compared as numbers: 0.9 is older than 0.13, and later as text.
    for (const older of ['0.0.1', `${major}.${minor - 1}.999`, `0.9.99`]) {
      await script(path, `echo "uv ${older} (abc 2025-10-01)"`)
      const one = engines_()
      expect(await one.uvCommand(), older).toBe(bundled)
      expect(await one.uv()).toEqual({ found: true, version: BUNDLED_UV_VERSION, bundled: true })
      expect(await run(one)).toBe(bundled)
    }
  })

  test('one that does not answer in 3 s is passed over', async () => {
    await script(path, 'exec sleep 30')
    const one = engines_()
    const started = Date.now()
    expect(await one.uvCommand()).toBe(bundled)
    expect(Date.now() - started).toBeGreaterThanOrEqual(2900)
    expect(Date.now() - started).toBeLessThan(6000)
  }, 15_000)

  test('one that does not answer is passed over by a command asked for before anything has looked', async () => {
    await script(path, 'exec sleep 30')
    const one = engines_(bundled, 200)
    expect(await run(one)).toBe(bundled)
  })

  test.each(['exit 1', 'echo "uv 99.0.0"; exit 1', 'echo what', 'exit 0'])('one that fails or says no version is passed over (%s)', async (body) => {
    await script(path, body)
    expect(await engines_().uvCommand()).toBe(bundled)
    expect(await run(engines_())).toBe(bundled)
  })

  test('with no uv on PATH, the bundled one is run', async () => {
    const one = engines_()
    expect(await one.uvCommand()).toBe(bundled)
    expect(await one.uv()).toEqual({ found: true, version: BUNDLED_UV_VERSION, bundled: true })
    const lines: string[] = []
    await mkdir(join(root, 'toolkit', 'engine'), { recursive: true })
    await writeFile(join(root, 'toolkit', 'engine', 'uv.lock'), 'version = 1\n')
    await script(bundled, 'echo "the bundled one: $1"')
    await one.sync('example', join(root, 'toolkit'), { project: 'engine' }, (line) => lines.push(line), new AbortController().signal)
    expect(lines).toEqual(['the bundled one: sync'])
  })

  test('a newer one on PATH is used', async () => {
    for (const newer of [BUNDLED_UV_VERSION, '99.0.0', '0.100.0']) {
      await script(path, `echo "uv ${newer}"`)
      const one = engines_()
      expect(await one.uvCommand(), newer).toBe('uv')
      expect(await one.uv()).toEqual({ found: true, version: newer })
      expect(await run(one)).toBe('uv')
    }
  })

  test('with no bundled uv, uv on PATH is used', async () => {
    await script(path, 'echo "uv 0.0.1"')
    const one = engines_(null)
    expect(await one.uvCommand()).toBe('uv')
    expect(await one.uv()).toEqual({ found: true, version: '0.0.1' })
    expect(await run(one)).toBe('uv')
    await rm(path)
    expect(await one.uvCommand()).toBe('uv')
    expect(await one.uv()).toEqual({ found: false })
  })

  test('asking again looks again, so a uv installed meanwhile is found', async () => {
    const one = engines_()
    expect((await one.uv()).bundled).toBe(true)
    await script(path, 'echo "uv 99.0.0"')
    expect(await one.uv()).toEqual({ found: true, version: '99.0.0' })
    expect(await run(one)).toBe('uv')
  })

  test('a bundled uv that cannot be run is not found', async () => {
    await chmod(bundled, 0o644)
    expect(await engines_().uv()).toEqual({ found: false })
  })
})

/** The `uv` of the computer, where there is one. */
const hasUv = spawnSync('uv', ['--version']).status === 0

describe('a toolkit that has moved', () => {
  /** Every file under a folder that names `what`. Links are not followed: an environment's Python is a link. */
  const naming = (folder: string, what: string): string[] =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((file) => statSync(file).size < 1_000_000 && readFileSync(file, 'utf8').includes(what))

  test.skipIf(!hasUv)(
    'an engine synced in one folder starts with sync false after its toolkit is moved',
    async () => {
      // A home of its own, no network and no download: nothing of the computer's is written, and nothing is fetched.
      const env = {
        PATH: process.env.PATH,
        HOME: join(root, 'home'),
        UV_CACHE_DIR: join(root, 'uv-cache'),
        UV_NO_CONFIG: '1',
        UV_OFFLINE: '1',
        UV_PYTHON_DOWNLOADS: 'never'
      }
      const own = new Engines({ envs: () => join(root, 'envs'), env })
      const first = join(root, 'first', 'moved')
      const second = join(root, 'second', 'moved')
      const module = join(first, 'engine', 'src', 'moved_engine')
      await mkdir(module, { recursive: true })
      await writeFile(join(module, '__init__.py'), '')
      await writeFile(join(module, '__main__.py'), 'print(__file__)\n')
      // With a build backend, as the real engines have, so that uv would install the project were it asked to.
      await writeFile(
        join(first, 'engine', 'pyproject.toml'),
        '[project]\nname = "moved-engine"\nversion = "0.1.0"\nrequires-python = ">=3.8"\ndependencies = []\n\n' +
          '[build-system]\nrequires = ["hatchling"]\nbuild-backend = "hatchling.build"\n\n' +
          '[tool.hatch.build.targets.wheel]\npackages = ["src/moved_engine"]\n'
      )
      await writeFile(
        join(first, 'engine', 'uv.lock'),
        'version = 1\nrevision = 3\nrequires-python = ">=3.8"\n\n[[package]]\nname = "moved-engine"\nversion = "0.1.0"\nsource = { editable = "." }\n'
      )
      await own.sync('moved', first, { project: 'engine' }, () => {}, new AbortController().signal)
      await cp(first, second, { recursive: true })
      await rm(join(root, 'first'), { recursive: true })

      const dir = join(root, 'envs', 'moved')
      expect(naming(dir, join(root, 'first'))).toEqual([])
      expect(JSON.parse(readFileSync(join(dir, 'molda-synced.json'), 'utf8'))).toMatchObject({ project: 'engine' })
      expect(own.environment('moved', second)).toEqual({ made: true, current: true, dir })

      const spec = own.python('moved', second, { project: 'engine', module: 'moved_engine', sync: false })
      const engine = own.start('moved', { command: spec.command, cwd: second, env: spec.env })
      let out = ''
      engine.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
      expect(await engine.exited, engine.stderrTail()).toEqual({ code: 0, signal: null })
      await vi.waitFor(() => expect(out).toBe(`${join(second, 'engine', 'src', 'moved_engine', '__main__.py')}\n`))
      await own.disposeAll()
    },
    60_000
  )
})

describe('the command of a Python engine', () => {
  let toolkit: string
  beforeEach(async () => {
    toolkit = join(root, 'example')
    await mkdir(join(toolkit, 'engine'), { recursive: true })
  })

  test('python builds the uv command and the environment folder of that toolkit; a project outside the toolkit is refused', () => {
    const project_ = join(toolkit, 'engine')
    expect(engines.python('example', toolkit, { project: 'engine', module: 'm' })).toEqual({
      command: ['/bin/sh', '-c', expect.any(String), 'uv', project_, 'm'],
      env: { UV_PROJECT_ENVIRONMENT: join(root, 'envs', 'example'), PYTHONPATH: project_ }
    })
    for (const project of ['..', '../other', 'engine/../..', '/etc', '']) {
      expect(() => engines.python('example', toolkit, { project, module: 'm' })).toThrow(/inside the toolkit/)
    }
  })

  test('the arguments follow the module, and the toolkit folder itself may be the project', () => {
    expect(engines.python('example', toolkit, { project: '.', module: 'a.b', args: ['serve', '-v'] }).command.slice(3)).toEqual([
      'uv', toolkit, 'a.b', 'serve', '-v'
    ])
  })

  test("what is on PYTHONPATH is the project's src, or the project's folder when it has none", async () => {
    const path = (): string | undefined => engines.python('example', toolkit, { project: 'engine', module: 'm' }).env.PYTHONPATH
    expect(path()).toBe(join(toolkit, 'engine'))
    await writeFile(join(toolkit, 'engine', 'src'), 'a file, not a folder')
    expect(path()).toBe(join(toolkit, 'engine'))
    await rm(join(toolkit, 'engine', 'src'))
    await mkdir(join(toolkit, 'engine', 'src'))
    expect(path()).toBe(join(toolkit, 'engine', 'src'))
  })

  test('a project that a link takes outside the toolkit is refused, whether or not its folder is there', async () => {
    await mkdir(join(root, 'outside'))
    await symlink(join(root, 'outside'), join(toolkit, 'out'))
    await symlink(join(root, 'nowhere'), join(toolkit, 'dangling'))
    for (const project of ['out', 'out/missing', 'out/missing/deeper', 'dangling', 'dangling/missing']) {
      expect(() => engines.python('example', toolkit, { project, module: 'm' }), project).toThrow(/inside the toolkit/)
    }
  })

  test('a project that is no folder is refused', async () => {
    await writeFile(join(toolkit, 'file'), '')
    for (const project of ['missing', 'engine/missing', 'file', 'file/under']) {
      expect(() => engines.python('example', toolkit, { project, module: 'm' }), project).toThrow(/is no Python project inside the toolkit/)
    }
  })

  test('a module is a name, not an option', () => {
    expect(() => engines.python('example', toolkit, { project: 'engine', module: '-c' })).toThrow(/module/)
  })
})
