import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { MainHost, ToolkitManifest } from '@molda/sdk'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ToolkitState } from '../../shared/toolkits'
import { ACTIVATE_TIMEOUT_MS, DEACTIVATE_TIMEOUT_MS, Loader } from './loader'
import { locate } from './locate'

/** What the fixture toolkits say of themselves, and what they are told to wait for. */
interface Fixture {
  said: string[]
  hosts: Record<string, MainHost>
  gates: Record<string, Promise<void>>
}
const fixture = (): Fixture => (globalThis as unknown as { moldaFixture: Fixture }).moldaFixture

const realTimeout = setTimeout

let root: string
let released: string[]
let logged: string[]
let loader: Loader

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda loader-')))
  await mkdir(join(root, 'built-in'))
  await mkdir(join(root, 'installed'))
  Object.assign(globalThis, { moldaFixture: { said: [], hosts: {}, gates: {} } satisfies Fixture })
  released = []
  logged = []
  loader = new Loader({
    hostFor: (manifest: ToolkitManifest, dir: string) =>
      ({ toolkit: { id: manifest.id, dir, version: manifest.version } }) as MainHost,
    activated: () => {},
    released: (id) => {
      released.push(id)
      fixture().said.push(`released ${id}`)
    },
    log: (id, message) => logged.push(`${id}: ${message}`)
  })
})
afterEach(async () => {
  vi.useRealTimers()
  await rm(root, { recursive: true, force: true })
})

/** A main module that says when it is activated and deactivated; `body` and `leave` run inside the two. */
const mainOf = (body = '', leave = ''): string => `
const fixture = globalThis.moldaFixture
let id
export async function activate(host) {
  id = host.toolkit.id
  fixture.hosts[id] = host
  fixture.said.push('activate ' + id)
  ${body}
}
export async function deactivate() {
  fixture.said.push('deactivate ' + id)
  ${leave}
}
`

interface Written {
  manifest?: Partial<Record<keyof ToolkitManifest, unknown>>
  /** The text of main.mjs; null for a toolkit that names a main it does not have; undefined for the usual one. */
  main?: string | null
  folder?: string
  builtIn?: boolean
}

async function write(id: string, opts: Written = {}): Promise<string> {
  const dir = join(root, opts.builtIn ? 'built-in' : 'installed', opts.folder ?? id)
  await mkdir(dir, { recursive: true })
  const manifest = {
    id, name: id, version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', items: [], dependsOn: [],
    main: 'main.mjs', ...opts.manifest
  }
  await writeFile(join(dir, 'toolkit.json'), JSON.stringify(manifest))
  if (opts.main !== null) await writeFile(join(dir, 'main.mjs'), opts.main ?? mainOf())
  return dir
}

const loadAll = async (): Promise<void> => loader.loadAll(await locate({ builtIn: join(root, 'built-in'), installed: join(root, 'installed') }))

function state(id: string): ToolkitState {
  const found = loader.states().find((s) => s.id === id)
  if (!found) throw new Error(`no state of ${id}`)
  return found
}

/** A gate a fixture waits at, and the way to open it. */
function gate(name: string): () => void {
  let open!: () => void
  fixture().gates[name] = new Promise<void>((resolve) => (open = resolve))
  return open
}
const waitAt = (name: string): string => `await fixture.gates['${name}']`
/** Waits for a fixture to say `line`, by the real clock: it leaves a faked one where it is. */
async function heard(line: string): Promise<void> {
  for (let i = 0; i < 1000 && !fixture().said.includes(line); i++) await new Promise((r) => realTimeout(r, 5))
  expect(fixture().said).toContain(line)
}

test('loads in dependency order and hands each its own host', async () => {
  const a = await write('zed')
  await write('bee', { manifest: { dependsOn: ['zed'] } })
  await loadAll()
  expect(fixture().said).toEqual(['activate zed', 'activate bee'])
  expect(fixture().hosts.zed.toolkit).toEqual({ id: 'zed', dir: a, version: '1.0.0' })
  expect(fixture().hosts.bee.toolkit.id).toBe('bee')
})

test('a loaded toolkit has what its manifest says, and nothing yet of what the host adds', async () => {
  const dir = await write('one', { builtIn: true, manifest: { name: 'One', items: [{ kind: 'note', name: 'Note' }] } })
  await loadAll()
  expect(loader.states()).toEqual([{
    id: 'one', name: 'One', version: '1.0.0', description: 'A fixture', dir, builtIn: true, status: 'loaded',
    items: [{ kind: 'note', name: 'Note' }], dependsOn: [], tools: [], agents: [], agentProblems: [],
    readiness: { state: 'unknown', checks: [] }
  }])
})

test('states are by name, and a copy of what the loader holds', async () => {
  await write('aa', { manifest: { name: 'Zulu' } })
  await write('bb', { manifest: { name: 'alpha' } })
  await loadAll()
  expect(loader.states().map((s) => s.name)).toEqual(['alpha', 'Zulu'])
  loader.states()[0].tools.push('mine')
  loader.states()[0].readiness.checks.push({ id: 'x', label: 'X', ok: true })
  expect(loader.states()[0]).toMatchObject({ tools: [], readiness: { checks: [] } })
})

test('a state says startsOff where its manifest does, and nothing otherwise', async () => {
  await write('quiet', { manifest: { startsOff: true } })
  await write('usual', { manifest: { startsOff: false } })
  await write('plain')
  await loadAll()
  expect(state('quiet').startsOff).toBe(true)
  expect(state('usual')).not.toHaveProperty('startsOff')
  expect(state('plain')).not.toHaveProperty('startsOff')
})

test('a toolkit with no main is loaded with no code', async () => {
  await write('words', { manifest: { main: undefined, skill: 'skill' }, main: null })
  await loadAll()
  expect(state('words').status).toBe('loaded')
  await loader.unload('words')
  expect(released).toEqual(['words'])
})

test('a toolkit whose activate throws is failed with its message, and the others load', async () => {
  await write('bad', { main: mainOf(`throw new Error('boom')`) })
  await write('good')
  await loadAll()
  expect(state('bad')).toMatchObject({ status: 'failed', problem: expect.stringContaining('boom') })
  expect(state('good').status).toBe('loaded')
  expect(logged).toEqual(['bad: boom'])
})

test('a toolkit that throws something that is no Error is failed with it as text', async () => {
  await write('bad', { main: mainOf(`throw 'just words'`) })
  await write('worse', { main: mainOf(`throw Object.create(null)`) })
  await loadAll()
  expect(state('bad').problem).toBe('just words')
  expect(state('worse').status).toBe('failed')
})

test('a toolkit whose activate never returns is failed after ACTIVATE_TIMEOUT_MS', async () => {
  await write('slow', { main: mainOf(`await new Promise(() => {})`) })
  await write('tail')
  vi.useFakeTimers()
  const done = loadAll()
  await heard('activate slow')
  await vi.advanceTimersByTimeAsync(ACTIVATE_TIMEOUT_MS - 1000)
  expect(loader.states()).toEqual([])
  await vi.advanceTimersByTimeAsync(1000)
  await done
  expect(state('slow')).toMatchObject({ status: 'failed' })
  expect(state('slow').problem).toMatch(/did not finish starting in 10 s/)
  expect(state('tail').status).toBe('loaded')
  expect(released).toEqual(['slow'])
})

test('a main module that never finishes loading is failed in the same time', async () => {
  await write('stuck', { main: `globalThis.moldaFixture.said.push('importing')\nawait new Promise(() => {})\nexport function activate() {}\n` })
  vi.useFakeTimers()
  const done = loadAll()
  await heard('importing')
  await vi.advanceTimersByTimeAsync(ACTIVATE_TIMEOUT_MS)
  await done
  expect(state('stuck').problem).toMatch(/did not finish starting in 10 s/)
})

test('a toolkit that finishes starting after it was failed is deactivated and released again', async () => {
  await write('late', { main: mainOf(waitAt('late')) })
  const open = gate('late')
  vi.useFakeTimers()
  const done = loadAll()
  await heard('activate late')
  await vi.advanceTimersByTimeAsync(ACTIVATE_TIMEOUT_MS)
  await done
  vi.useRealTimers()
  open()
  await vi.waitFor(() => expect(fixture().said).toEqual(['activate late', 'released late', 'deactivate late', 'released late']))
  expect(state('late').status).toBe('failed')
})

test('one that finishes late after another took its id is deactivated, and nothing of the other is released', async () => {
  await write('late', { main: mainOf(waitAt('late')) })
  const open = gate('late')
  vi.useFakeTimers()
  const done = loadAll()
  await heard('activate late')
  await vi.advanceTimersByTimeAsync(ACTIVATE_TIMEOUT_MS)
  await done
  vi.useRealTimers()
  await loader.unload('late')
  await loader.loadOne(await write('late', { folder: 'again' }), false)
  released.length = 0
  open()
  await heard('deactivate late')
  expect(released).toEqual([])
  expect(state('late').status).toBe('loaded')
})

test('at a quit every loaded toolkit is deactivated, at once and once, and nothing is released', async () => {
  await write('one', { main: mainOf('', waitAt('one')) })
  await write('two')
  const open = gate('one')
  await loadAll()
  fixture().said.length = 0
  expect(loader.leaving).toBe(true)
  let left = false
  const done = loader.deactivateAll().then(() => (left = true))
  // The slow one holds the other up for nothing.
  await vi.waitFor(() => expect([...fixture().said].sort()).toEqual(['deactivate one', 'deactivate two']))
  expect(left).toBe(false)
  expect(loader.leaving).toBe(false)
  open()
  await done
  await loader.deactivateAll()
  await loader.unload('two')
  expect(fixture().said.filter((line) => line.startsWith('deactivate'))).toHaveLength(2)
})

test('at a quit a deactivate that never ends is waited on for 5 s and no more, and one that throws is logged', async () => {
  await write('stuck', { main: mainOf('', 'await new Promise(() => {})') })
  await write('broken', { main: mainOf('', "throw new Error('will not')") })
  await loadAll()
  vi.useFakeTimers()
  let left = false
  void loader.deactivateAll().then(() => (left = true))
  await vi.advanceTimersByTimeAsync(DEACTIVATE_TIMEOUT_MS - 1)
  expect(left).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(left).toBe(true)
  expect(logged).toEqual(expect.arrayContaining(['stuck: deactivate did not finish in 5 s', 'broken: deactivate failed: will not']))
  expect(released).toEqual([])
})

test.each([
  ['no export of that name', 'export const other = 1\n'],
  ['an activate that is no function', 'export const activate = 1\n']
])('a main module with %s is failed: "<main> exports no activate"', async (_what, main) => {
  await write('hollow', { main })
  await loadAll()
  expect(state('hollow')).toMatchObject({ status: 'failed', problem: 'main.mjs exports no activate' })
})

test('a main file that is not there is failed: says the path inside the toolkit, not the absolute path', async () => {
  await write('lost', { manifest: { main: 'dist/main.mjs' }, main: null })
  await loadAll()
  expect(state('lost')).toMatchObject({ status: 'failed', problem: 'dist/main.mjs is not there' })
})

test('a main that is a folder is failed', async () => {
  const dir = await write('hollow', { manifest: { main: 'dist' }, main: null })
  await mkdir(join(dir, 'dist'))
  await loadAll()
  expect(state('hollow').problem).toBe('dist is not a file')
})

test('a main that is a link out of the toolkit is failed, and its code is not run', async () => {
  const outside = join(root, 'outside.mjs')
  await writeFile(outside, `globalThis.moldaFixture.said.push('ran')\nexport function activate() {}\n`)
  const dir = await write('sly', { main: null })
  await symlink(outside, join(dir, 'main.mjs'))
  await loadAll()
  expect(state('sly')).toMatchObject({ status: 'failed', problem: "main.mjs is a link to a file outside the toolkit's folder" })
  expect(fixture().said).toEqual([])
})

test('a link to a folder out of the toolkit on the way to main is refused too', async () => {
  const outside = join(root, 'elsewhere')
  await mkdir(outside)
  await writeFile(join(outside, 'main.mjs'), mainOf())
  const dir = await write('sly', { manifest: { main: 'dist/main.mjs' }, main: null })
  await symlink(outside, join(dir, 'dist'))
  await loadAll()
  expect(state('sly').problem).toBe("dist/main.mjs is a link to a file outside the toolkit's folder")
})

test('a toolkit folder that is a link loads, and so does a main that is a link inside it', async () => {
  const dir = await write('mine', { folder: '../elsewhere/mine', main: null })
  await writeFile(join(dir, 'real.mjs'), mainOf())
  await symlink(join(dir, 'real.mjs'), join(dir, 'main.mjs'))
  await symlink(dir, join(root, 'installed', 'mine'))
  await loadAll()
  expect(state('mine').status).toBe('loaded')
})

test('what a main module cannot import is said by paths inside the toolkit', async () => {
  const dir = await write('torn', { main: `import './parts/gone.mjs'\nexport function activate() {}\n` })
  await loadAll()
  expect(state('torn').status).toBe('failed')
  expect(state('torn').problem).toContain('gone.mjs')
  expect(state('torn').problem).not.toContain(dirname(dir))
  // Nor with what the loader puts on the module's address.
  expect(state('torn').problem).not.toContain('?load=')
})

test('an SDK range the host does not satisfy is failed: "needs SDK ^9.0.0; this MOLDA has 1.5.0"', async () => {
  await write('future', { manifest: { sdk: '^9.0.0' } })
  await loadAll()
  expect(state('future')).toMatchObject({ status: 'failed', problem: 'needs SDK ^9.0.0; this MOLDA has 1.5.0' })
  expect(fixture().said).toEqual([])
})

test('a toolkit that depends on a missing or failed one is blocked: "needs a, which did not load"', async () => {
  await write('lone', { manifest: { dependsOn: ['absent'] } })
  await write('aa', { main: mainOf(`throw new Error('boom')`) })
  await write('bb', { manifest: { dependsOn: ['aa'] } })
  await write('cc', { manifest: { dependsOn: ['bb'] } })
  await loadAll()
  expect(state('lone')).toMatchObject({ status: 'blocked', problem: 'needs absent, which did not load' })
  expect(state('bb')).toMatchObject({ status: 'blocked', problem: 'needs aa, which did not load' })
  expect(state('cc')).toMatchObject({ status: 'blocked', problem: 'needs bb, which did not load' })
  expect(fixture().said).toEqual(['activate aa', 'released aa'])
})

test('every dependency that did not load is named', async () => {
  await write('lone', { manifest: { dependsOn: ['one', 'two', 'ok'] } })
  await write('ok')
  await loadAll()
  expect(state('lone').problem).toBe('needs one and two, which did not load')
})

test('a dependency cycle blocks both, and loadAll still resolves', async () => {
  await write('aa', { manifest: { dependsOn: ['cc'] } })
  await write('bb', { manifest: { dependsOn: ['aa'] } })
  await write('cc', { manifest: { dependsOn: ['bb'] } })
  await write('after', { manifest: { dependsOn: ['aa'] } })
  await write('free')
  await loadAll()
  for (const id of ['aa', 'bb', 'cc']) expect(state(id)).toMatchObject({ status: 'blocked', problem: 'is in a circle of dependencies: aa, bb, cc' })
  expect(state('after')).toMatchObject({ status: 'blocked', problem: 'needs aa, which did not load' })
  expect(fixture().said).toEqual(['activate free'])
})

test('what a failed toolkit registered before it threw is released', async () => {
  await write('bad', { main: mainOf(`throw new Error('boom')`) })
  await write('good')
  await loadAll()
  expect(released).toEqual(['bad'])
})

test('a released or a log that throws stops nothing', async () => {
  const angry = new Loader({
    hostFor: (m) => ({ toolkit: { id: m.id, dir: '', version: '' } }) as MainHost,
    activated: () => {},
    released: () => {
      throw new Error('no')
    },
    log: () => {
      throw new Error('no')
    }
  })
  await write('bad', { main: mainOf(`throw new Error('boom')`) })
  await write('good')
  const complained = vi.spyOn(console, 'error').mockImplementation(() => {})
  await angry.loadAll(await locate({ builtIn: join(root, 'built-in'), installed: join(root, 'installed') }))
  await angry.unload('good')
  expect(angry.states().map((s) => [s.id, s.status])).toEqual([['bad', 'failed']])
  expect(complained).toHaveBeenCalled()
  complained.mockRestore()
})

test('a host that cannot be made fails that toolkit alone', async () => {
  const picky = new Loader({
    hostFor: (m) => {
      if (m.id === 'bad') throw new Error('no host')
      return { toolkit: { id: m.id, dir: '', version: '' } } as MainHost
    },
    activated: () => {},
    released: () => {},
    log: () => {}
  })
  await write('bad')
  await write('good')
  await picky.loadAll(await locate({ builtIn: join(root, 'built-in'), installed: join(root, 'installed') }))
  expect(picky.states().map((s) => [s.id, s.status, s.problem])).toEqual([['bad', 'failed', 'no host'], ['good', 'loaded', undefined]])
})

test('unload calls deactivate, then released, and the state is gone', async () => {
  await write('one')
  await loadAll()
  await loader.unload('one')
  expect(fixture().said).toEqual(['activate one', 'deactivate one', 'released one'])
  expect(loader.states()).toEqual([])
})

test('unload of one that is not there does nothing, and of one that failed releases nothing twice', async () => {
  await write('bad', { main: mainOf(`throw new Error('boom')`) })
  await loadAll()
  await loader.unload('nobody')
  await loader.unload('bad')
  expect(fixture().said).toEqual(['activate bad', 'released bad'])
  expect(loader.states()).toEqual([])
})

test('a deactivate that throws is logged, and the toolkit is released and gone', async () => {
  await write('one', { main: mainOf('', `throw new Error('stays')`) })
  await loadAll()
  await loader.unload('one')
  expect(released).toEqual(['one'])
  expect(loader.states()).toEqual([])
  expect(logged).toEqual(['one: deactivate failed: stays'])
})

test('a deactivate that never returns is waited for DEACTIVATE_TIMEOUT_MS at most', async () => {
  await write('one', { main: mainOf('', `await new Promise(() => {})`) })
  await loadAll()
  vi.useFakeTimers()
  const done = loader.unload('one')
  await heard('deactivate one')
  await vi.advanceTimersByTimeAsync(DEACTIVATE_TIMEOUT_MS - 1000)
  expect(released).toEqual([])
  await vi.advanceTimersByTimeAsync(1000)
  await done
  expect(DEACTIVATE_TIMEOUT_MS).toBe(5000)
  expect(released).toEqual(['one'])
  expect(logged).toEqual(['one: deactivate did not finish in 5 s'])
})

test('unload first stops what depends on the toolkit, the last loaded first, and leaves it blocked', async () => {
  await write('aa')
  await write('bb', { manifest: { dependsOn: ['aa'] } })
  await write('cc', { manifest: { dependsOn: ['bb'] } })
  await loadAll()
  fixture().said.length = 0
  await loader.unload('aa')
  expect(fixture().said).toEqual(['deactivate cc', 'released cc', 'deactivate bb', 'released bb', 'deactivate aa', 'released aa'])
  expect(loader.states().map((s) => [s.id, s.status, s.problem])).toEqual([
    ['bb', 'blocked', 'needs aa, which did not load'],
    ['cc', 'blocked', 'needs bb, which did not load']
  ])
})

test('loadOne loads one while running, and then what was blocked for want of it', async () => {
  await write('bb', { manifest: { dependsOn: ['aa'] } })
  await write('cc', { manifest: { dependsOn: ['bb'] } })
  await loadAll()
  const dir = await write('aa')
  expect(await loader.loadOne(dir, false)).toMatchObject({ id: 'aa', status: 'loaded', dir, builtIn: false })
  expect(fixture().said).toEqual(['activate aa', 'activate bb', 'activate cc'])
  expect(loader.states().map((s) => [s.status, s.problem])).toEqual([['loaded', undefined], ['loaded', undefined], ['loaded', undefined]])
})

test('those a loadOne starts are told of once they are loaded: the one asked for, and what was blocked for want of it', async () => {
  await write('bb', { manifest: { dependsOn: ['aa'] } })
  await write('cc', { manifest: { dependsOn: ['zz'] } })
  const told: Array<[string, string[]]> = []
  loader.onStarted((id) => told.push([id, loader.loaded().map((one) => one.manifest.id)]))
  await loadAll()
  // At the start of the app no project is open, and there is no one to tell.
  expect(told).toEqual([])
  await loader.loadOne(await write('aa'), false)
  expect(told).toEqual([['aa', ['aa', 'bb']], ['bb', ['aa', 'bb']]])
})

test('loadOne of one whose dependency is not there answers blocked', async () => {
  expect(await loader.loadOne(await write('bb', { manifest: { dependsOn: ['aa'] } }), false)).toMatchObject({ status: 'blocked' })
})

test('loadOne of a folder with no toolkit.json answers failed', async () => {
  const dir = join(root, 'installed', 'bare')
  await mkdir(dir)
  expect(await loader.loadOne(dir, false)).toMatchObject({ id: 'bare', status: 'failed', problem: 'There is no toolkit.json in this folder.' })
})

/** Each state's id, version, whether it came with the app, and its others as version and whether they did. */
const listed = (): unknown[] => loader.states().map((s) => [s.id, s.version, s.builtIn, s.others?.map((o) => [o.version, o.builtIn])])

test('of two with one id the higher version runs, and the other is no state of its own', async () => {
  await write('kit', { builtIn: true })
  await write('kit', { manifest: { version: '1.1.0' } })
  await loadAll()
  expect(listed()).toEqual([['kit', '1.1.0', false, [['1.0.0', true]]]])
  expect(state('kit').others![0]!.why).toBe('1.0.0 came with MOLDA; 1.1.0, added, is in use')
  expect(fixture().said).toEqual(['activate kit'])
  expect(logged).toEqual(['kit: 1.0.0 came with MOLDA; 1.1.0, added, is in use'])
})

test('one for another SDK is listed beside the one that runs, which it does not hide', async () => {
  await write('kit', { builtIn: true })
  await write('kit', { manifest: { version: '2.0.0', sdk: '^2.0.0' } })
  await loadAll()
  expect(state('kit')).toMatchObject({ status: 'loaded', version: '1.0.0', builtIn: true, others: [{ version: '2.0.0', builtIn: false }] })
})

test('when none of an id can be loaded, one is listed with its problem and the rest beside it', async () => {
  await write('kit', { builtIn: true, manifest: { sdk: '^9.0.0' } })
  await write('kit', { manifest: { version: '2.0.0', sdk: '^2.0.0' } })
  await loadAll()
  expect(listed()).toEqual([['kit', '1.0.0', true, [['2.0.0', false]]]])
  expect(state('kit')).toMatchObject({ status: 'failed', problem: 'needs SDK ^9.0.0; this MOLDA has 1.5.0' })
})

test('unloading the added one loads the built-in one in its place', async () => {
  const own = await write('kit', { builtIn: true })
  await write('leans', { manifest: { dependsOn: ['kit'] } })
  await loadAll()
  const added = await write('kit', { manifest: { version: '1.1.0' } })
  // Through loadOne: the higher one takes the place of the one that runs, and what leaned on it starts again.
  expect(await loader.loadOne(added, false)).toMatchObject({ id: 'kit', version: '1.1.0', builtIn: false, status: 'loaded' })
  expect(loader.loaded().map((one) => one.dir)[0]).toBe(added)
  expect(state('leans').status).toBe('loaded')
  fixture().said.length = 0
  const told: string[] = []
  loader.onStarted((id) => told.push(id))
  await loader.unload('kit')
  expect(listed()).toEqual([['kit', '1.0.0', true, undefined], ['leans', '1.0.0', false, undefined]])
  expect(state('kit')).toMatchObject({ status: 'loaded', dir: own })
  expect(state('leans').status).toBe('loaded')
  expect(fixture().said).toEqual([
    'deactivate leans', 'released leans', 'deactivate kit', 'released kit', 'activate kit', 'activate leans'
  ])
  expect(told).toEqual(['kit', 'leans'])
})

test('a folder that is not in use is forgotten, and the one that runs is left alone', async () => {
  await write('kit', { builtIn: true })
  const old = await write('kit', { manifest: { version: '0.9.0' } })
  await loadAll()
  fixture().said.length = 0
  let changes = 0
  loader.onChange(() => changes++)
  await loader.forgetOther('kit', old)
  expect(listed()).toEqual([['kit', '1.0.0', true, undefined]])
  expect(changes).toBe(1)
  expect(fixture().said).toEqual([])
  await rm(old, { recursive: true })
  await loader.unload('kit')
  expect(loader.states()).toEqual([])
})

test('where the one chosen did not load, no other is said to be in use', async () => {
  await write('kit', { builtIn: true })
  await write('kit', { manifest: { version: '1.1.0' }, main: mainOf(`throw new Error('boom')`) })
  await loadAll()
  expect(state('kit').others!.map((other) => other.why)).toEqual(['1.0.0 came with MOLDA; 1.1.0, added, is the one chosen'])
})

test('one whose folder has gone meanwhile is not brought back', async () => {
  const own = await write('kit', { builtIn: true })
  await write('kit', { manifest: { version: '1.1.0' } })
  await loadAll()
  await rm(own, { recursive: true })
  await loader.unload('kit')
  expect(loader.states()).toEqual([])
})

test('loadOne of one that loses leaves the one that runs alone, and lists the new one beside it', async () => {
  await write('own', { builtIn: true })
  await write('mine')
  await loadAll()
  fixture().said.length = 0
  const told: string[] = []
  loader.onStarted((id) => told.push(id))
  let changes = 0
  loader.onChange(() => changes++)
  expect(await loader.loadOne(await write('own', { folder: 'fake' }), false)).toMatchObject({ id: 'own', status: 'loaded', builtIn: true })
  expect(await loader.loadOne(await write('mine', { folder: 'mine-2' }), false)).toMatchObject({ id: 'mine', status: 'loaded' })
  expect(fixture().said).toEqual([])
  expect(told).toEqual([])
  expect(changes).toBe(2)
  expect(listed()).toEqual([['mine', '1.0.0', false, [['1.0.0', false]]], ['own', '1.0.0', true, [['1.0.0', false]]]])
})

test('loadOne again of a folder that lost counts it once, as it is now', async () => {
  await write('kit', { builtIn: true })
  await loadAll()
  const dir = await write('kit', { manifest: { version: '0.9.0' } })
  await loader.loadOne(dir, false)
  await loader.loadOne(dir, false)
  expect(state('kit').others).toHaveLength(1)
  await write('kit', { manifest: { version: '1.1.0' } })
  await loader.loadOne(dir, false)
  expect(listed()).toEqual([['kit', '1.1.0', false, [['1.0.0', true]]]])
})

test('loadOne of the running folder, now of a lower version, gives the place to the other', async () => {
  await write('kit', { builtIn: true })
  const dir = await write('kit', { manifest: { version: '1.1.0' } })
  await loadAll()
  await write('kit', { manifest: { version: '0.9.0' } })
  await loader.loadOne(dir, false)
  expect(listed()).toEqual([['kit', '1.0.0', true, [['0.9.0', false]]]])
  expect(state('kit').status).toBe('loaded')
})

test('loadOne of the running folder, now with another id or none at all, brings the other of the old id back', async () => {
  await write('kit', { builtIn: true })
  const dir = await write('kit', { manifest: { version: '1.1.0' } })
  await loadAll()
  await write('new', { folder: 'kit' })
  await loader.loadOne(dir, false)
  expect(listed()).toEqual([['kit', '1.0.0', true, undefined], ['new', '1.0.0', false, undefined]])

  await write('kit', { folder: 'kit', manifest: { version: '1.1.0' } })
  await loader.loadOne(dir, false)
  await writeFile(join(dir, 'toolkit.json'), '{ nope')
  expect(await loader.loadOne(dir, false)).toMatchObject({ status: 'failed' })
  expect(loader.states().map((s) => [s.id, s.status, s.builtIn]).sort()).toEqual([['kit', 'loaded', true], ['kit~2', 'failed', false]])
})

test('loadOne of a folder that is there already starts it again, after stopping it', async () => {
  const dir = await write('one')
  await loadAll()
  await loader.loadOne(dir, false)
  expect(fixture().said).toEqual(['activate one', 'deactivate one', 'released one', 'activate one'])
  expect(loader.states()).toHaveLength(1)
})

test('loadOne runs the main module as it is now: of a folder loaded already, and of one taken out and added again', async () => {
  const dir = await write('one', { main: `export function activate() { globalThis.moldaFixture.said.push('first') }\n` })
  await loadAll()
  const rewrite = (word: string): Promise<void> => writeFile(join(dir, 'main.mjs'), `export function activate() { globalThis.moldaFixture.said.push('${word}') }\n`)
  await rewrite('second')
  await loader.loadOne(dir, false)
  await loader.unload('one')
  await rewrite('third')
  await loader.loadOne(dir, false)
  expect(fixture().said.filter((line) => !line.startsWith('released'))).toEqual(['first', 'second', 'third'])
})

test('a manifest with problems is listed as failed with every problem', async () => {
  const dir = await write('wrong', { manifest: { version: 'x', name: '' } })
  await loadAll()
  expect(state('wrong')).toMatchObject({ name: 'wrong', version: '', dir, status: 'failed', items: [], dependsOn: [] })
  expect(state('wrong').problem?.split('\n')).toEqual([expect.stringMatching(/^name /), expect.stringMatching(/^version /)])
})

test('no two states have one id: a folder that cannot be read keeps out of the way of a toolkit', async () => {
  await write('own', { builtIn: true })
  await write('other', { folder: 'own', manifest: { version: 'x' } })
  await loadAll()
  expect(loader.states().map((s) => [s.id, s.status])).toEqual([['own', 'loaded'], ['own~2', 'failed']])
  await loader.unload('own~2')
  expect(released).toEqual([])
  expect(loader.states().map((s) => s.id)).toEqual(['own'])
})

test('a toolkit that comes later takes its id from a folder that was listed under it', async () => {
  await write('other', { folder: 'mine', manifest: { version: 'x' } })
  await loadAll()
  await loader.loadOne(await write('mine', { folder: 'real' }), false)
  expect(loader.states().map((s) => [s.id, s.status]).sort()).toEqual([['mine', 'loaded'], ['mine~2', 'failed']])
})

test('calls made together run one after the other', async () => {
  await write('one', { main: mainOf(waitAt('one')) })
  const open = gate('one')
  const first = loadAll()
  await heard('activate one')
  const second = loader.unload('one')
  open()
  await Promise.all([first, second])
  expect(fixture().said).toEqual(['activate one', 'deactivate one', 'released one'])
  expect(loader.states()).toEqual([])
})

test('onChange is told of each toolkit as it settles and of one that goes, until it is unsubscribed', async () => {
  await write('aa')
  await write('bb')
  const seen: string[][] = []
  const complained = vi.spyOn(console, 'error').mockImplementation(() => {})
  loader.onChange(() => {
    throw new Error('a listener')
  })
  const stop = loader.onChange(() => seen.push(loader.states().map((s) => s.id)))
  await loadAll()
  await loader.unload('aa')
  stop()
  await loader.unload('bb')
  expect(seen).toEqual([['aa'], ['aa', 'bb'], ['bb']])
  expect(complained).toHaveBeenCalled()
  complained.mockRestore()
})

test('a loaded toolkit with a UI says where it is, its views, and which start of it this is', async () => {
  const views = [{ id: 'text', kind: 'note', name: 'Text' }]
  const dir = await write('seen', { manifest: { ui: 'dist/ui.js', items: [{ kind: 'note', name: 'Note' }], views } })
  await write('bare')
  await loadAll()
  const first = state('seen').uiModule!
  expect(first).toEqual({ path: 'dist/ui.js', views, panels: [], start: expect.any(Number) })
  expect(state('bare').uiModule).toBeUndefined()
  loader.setUi('seen', first.start, { state: 'loaded' })
  expect(state('seen').ui).toEqual({ state: 'loaded' })
  // Started again, it is another start, of which the window has said nothing yet.
  await loader.loadOne(dir, false)
  expect(state('seen').uiModule!.start).toBeGreaterThan(first.start)
  expect(state('seen').ui).toBeUndefined()
})

test("a loaded toolkit with a UI says its panels too", async () => {
  const panels = [{ id: 'lines', kind: 'note', name: 'Lines' }]
  await write('seen', { manifest: { ui: 'dist/ui.js', items: [{ kind: 'note', name: 'Note' }], panels } })
  await loadAll()
  expect(state('seen').uiModule!.panels).toEqual(panels)
})

test('a toolkit that stops being loaded has no UI to load, and nothing said of it', async () => {
  await write('base')
  await write('seen', { manifest: { ui: 'dist/ui.js', dependsOn: ['base'] } })
  await loadAll()
  loader.setUi('seen', state('seen').uiModule!.start, { state: 'loaded' })
  await loader.unload('base')
  expect(state('seen').status).toBe('blocked')
  expect(state('seen').uiModule).toBeUndefined()
  expect(state('seen').ui).toBeUndefined()
})
