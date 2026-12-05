// Behind the Toolkits room, with the real loader and what a toolkit is really handed.
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { ToolkitDownload, ToolkitQuestion } from '../../shared/toolkits'
import { HostDomain } from '../hostDomain'
import { Jobs } from '../jobs'
import { ToolRegistry } from '../mcp/registry'
import { UiCalls } from '../uiCalls'
import { Engines } from './engine'
import { ToolCalls } from './calls'
import { Loader } from './loader'
import { locate } from './locate'
import { activated, type HostParts, makeMainHost, release } from './mainHost'
import { ReadinessBook } from './readiness'
import { type ToolkitsDesk, toolkitsDesk } from './room'

let root: string
let into: string
let parts: HostParts
let loader: Loader
let desk: ToolkitsDesk
let picked: string | null
let pickedFile: string | null
let asked: ToolkitQuestion[]
/** What the person answers each question; undefined leaves it unanswered. */
let say: boolean | undefined

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda room-')))
  into = join(root, 'installed')
  const log = (): void => {}
  parts = { cacheOf: (id) => id, jobs: new Jobs(), calls: new ToolCalls(), switchedOn: () => true, itemFrame: () => null, placeItem: async () => {}, builds:{ latest: () => [], request: () => {}, standing: (item) => ({ item, status: 'idle', number: null, stale: false }), current: async () => false, out: () => null, hold: async (_item, fn) => fn(new AbortController().signal) }, registry: new ToolRegistry(), readiness: new ReadinessBook(), project: () => undefined, sceneChanged: () => {}, items: () => [], domain: new HostDomain({ log }), ui: new UiCalls({ name: (id) => id, project: () => null }), engines: new Engines(), log }
  loader = new Loader({ hostFor: (manifest, dir) => makeMainHost(manifest, dir, parts), activated: (id) => activated(id, parts), released: (id) => release(id, parts), log })
  picked = null
  asked = []
  say = true
  pickedFile = null
  desk = toolkitsDesk({ loader, registry: parts.registry, readiness: parts.readiness, into, downloads: join(root, 'cache', 'downloads'), pickFolder: async () => picked, pickFile: async () => pickedFile, notify: () => {} })
  desk.onAsk((question) => {
    asked.push(question)
    if (say !== undefined) desk.answer(question.ask, say)
  })
})
/** Asks to add the toolkit in a folder, as the specs' hook does. */
const addFolder = (folder: string) => desk.addFrom({ folder })
afterEach(() => rm(root, { recursive: true, force: true }))

const MAIN = `
export function activate(host) {
  host.readiness.register(async () => [{ id: 'a', label: 'A is here', ok: true }])
  host.tools.register({ name: 'ping', description: 'Pings', input: {}, run: () => ({ text: 'pong' }) })
}
`

async function write(where: string, id: string, manifest: Record<string, unknown> = {}, main = MAIN, mainAt = 'main.mjs'): Promise<string> {
  const dir = join(root, where, id)
  const files = {
    'toolkit.json': JSON.stringify({ id, name: id.toUpperCase(), version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', items: [], dependsOn: [], main: 'main.mjs', ...manifest }),
    [mainAt]: main
  }
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true })
    await writeFile(join(dir, path), text)
  }
  return dir
}

const loadAll = async (): Promise<void> => loader.loadAll(await locate({ builtIn: join(root, 'built-in'), installed: into }))
const installed = (): Promise<string[]> => readdir(into).catch(() => [])
const tools = (): string[] => parts.registry.list().map((t) => `${t.owner}_${t.name}`)
const stateOf = async (id: string) => (await desk.list()).find((t) => t.id === id)
const ready = async (id: string): Promise<void> => {
  for (let tries = 0; (await stateOf(id))?.readiness.state !== 'ready'; tries++) {
    if (tries > 200) throw new Error(`${id} did not become ready`)
    await new Promise((done) => setTimeout(done, 5))
  }
}

test('what a cut short swap left is back once the desk has swept, before any toolkit is looked for, and what cannot go back is told', async () => {
  await write('installed', 'kit')
  await rename(join(into, 'kit'), join(into, '.gone-abc'))
  await mkdir(join(into, '.gone-def'))
  const told: string[] = []
  const next = toolkitsDesk({ loader, registry: parts.registry, readiness: parts.readiness, into, downloads: join(root, 'cache', 'downloads'), pickFolder: async () => null, pickFile: async () => null, notify: (id) => void told.push(id) })
  await next.swept
  await loadAll()
  expect(tools()).toEqual(['kit_ping'])
  expect(told).toEqual([`gone:${join(into, '.gone-def')}`])
})

test('adding nothing: no folder chosen, and no file', async () => {
  expect(await desk.add()).toBeNull()
  expect(await desk.add('file')).toBeNull()
  expect(asked).toEqual([])
})

/** The toolkit in this folder, packed as `molda-pack` packs it. */
async function pack(folder: string): Promise<string> {
  const out = await mkdtemp(join(root, 'packed-'))
  // The fixtures' main module is beside the manifest, and an archive's is in dist/.
  execFileSync(process.execPath, [resolve(__dirname, '../../../../sdk/bin/molda-pack.mjs'), '--out', out], { cwd: folder })
  return join(out, (await readdir(out))[0]!)
}
const packable = (where: string, id: string, version: string, main = MAIN): Promise<string> =>
  write(where, id, { version, main: 'dist/main.mjs' }, main, 'dist/main.mjs')

test('a file the dialog gives is asked about with where it is from and its sha256, added and loaded', async () => {
  pickedFile = await pack(await packable('sources', 'kit', '1.0.0'))
  expect(await desk.add('file')).toEqual({ ok: true, id: 'kit' })
  expect(asked).toEqual([
    { ask: expect.any(Number), id: 'kit', name: 'KIT', version: '1.0.0', from: pickedFile, bytes: expect.any(Number), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }
  ])
  await ready('kit')
  expect(tools()).toEqual(['kit_ping'])
})

test('an address is downloaded and asked about; one that is not https is refused in words', async () => {
  const file = await pack(await packable('sources', 'kit', '1.0.0'))
  const fetcher: typeof fetch = async () => new Response(await readFile(file))
  const other = toolkitsDesk({ loader, registry: parts.registry, readiness: parts.readiness, into, downloads: join(root, 'cache', 'downloads'), pickFolder: async () => null, pickFile: async () => null, fetcher, notify: () => {} })
  other.onAsk((question) => (asked.push(question), other.answer(question.ask, true)))
  expect(await other.add({ url: 'http://example.test/kit.tgz' })).toEqual({ ok: false, problem: 'Only an https address can be downloaded.' })
  expect(await other.add({ url: 'https://example.test/kit.tgz?key=secret' })).toEqual({ ok: true, id: 'kit' })
  expect(asked).toMatchObject([{ from: 'https://example.test/kit.tgz' }])
})

test('a replace unloads, swaps and loads', async () => {
  const said = (word: string) => `
    export function activate(host) {
      globalThis.moldaRoomSaid.push('${word} on')
      host.readiness.register(async () => [{ id: 'a', label: 'A is here', ok: true }])
      host.tools.register({ name: '${word}', description: 'Says', input: {}, run: () => ({ text: '${word}' }) })
    }
    export function deactivate() { globalThis.moldaRoomSaid.push('${word} off') }
  `
  const heard = ((globalThis as { moldaRoomSaid?: string[] }).moldaRoomSaid = [] as string[])
  // One that comes with the app, older than both, which must not be started in between.
  await write('built-in', 'kit', { version: '0.9.0' }, said('builtin'))
  await loadAll()
  await addFolder(await write('sources', 'kit', { version: '1.0.0' }, said('first')))
  await ready('kit')
  heard.length = 0
  asked.length = 0
  expect(await addFolder(await write('again', 'kit', { version: '2.0.0' }, said('second')))).toEqual({ ok: true, id: 'kit' })
  expect(asked).toMatchObject([{ replaces: '1.0.0', version: '2.0.0', stops: { version: '1.0.0', builtIn: false, replaced: true } }])
  expect(asked[0]).not.toHaveProperty('behind')
  expect(heard).toEqual(['first off', 'second on'])
  expect(tools()).toEqual(['kit_second'])
  expect(await installed()).toEqual(['kit'])
  await ready('kit')
  expect(await stateOf('kit')).toMatchObject({ version: '2.0.0', dir: join(into, 'kit'), others: [{ version: '0.9.0', builtIn: true }] })
})

test('replacing one that is not in use leaves the one running alone', async () => {
  const on = (word: string) => `export function activate() { globalThis.moldaRoomSaid.push('${word} on') }\nexport function deactivate() { globalThis.moldaRoomSaid.push('${word} off') }`
  const heard = ((globalThis as { moldaRoomSaid?: string[] }).moldaRoomSaid = [] as string[])
  await write('built-in', 'kit', { version: '3.0.0' }, on('builtin'))
  await write('installed', 'kit', { version: '1.0.0' }, on('first'))
  await loadAll()
  heard.length = 0
  expect(await addFolder(await write('sources', 'kit', { version: '2.0.0' }, on('second')))).toEqual({ ok: true, id: 'kit' })
  expect(heard).toEqual([])
  expect(await stateOf('kit')).toMatchObject({ version: '3.0.0', builtIn: true, others: [{ version: '2.0.0', builtIn: false, dir: join(into, 'kit') }] })
  expect(asked.at(-1)).toMatchObject({ replaces: '1.0.0', behind: { version: '3.0.0', builtIn: true } })
  expect(asked.at(-1)).not.toHaveProperty('stops')
})

/** What the question about adding this version of `kit` says will happen. */
async function foreseen(version: string, manifest: Record<string, unknown> = {}): Promise<Pick<ToolkitQuestion, 'replaces' | 'stops' | 'behind'>> {
  say = false
  asked.length = 0
  expect(await addFolder(await write(`asking-${version}`, 'kit', { version, ...manifest }))).toBeNull()
  const { replaces, stops, behind } = asked[0]!
  return JSON.parse(JSON.stringify({ replaces, stops, behind }))
}

test('one that nothing else is beside is said to stop nothing', async () => {
  expect(await foreseen('1.0.0')).toEqual({})
})

test('against one that comes with the app: a higher one takes its place and stops it, a lower one or the same is kept behind it', async () => {
  await write('built-in', 'kit', { version: '1.2.0' })
  await loadAll()
  expect(await foreseen('1.3.0')).toEqual({ stops: { version: '1.2.0', builtIn: true, replaced: false } })
  for (const version of ['1.1.0', '1.2.0']) expect(await foreseen(version)).toEqual({ behind: { version: '1.2.0', builtIn: true } })
})

test('a higher one that needs another SDK is kept behind the one that can run', async () => {
  await write('built-in', 'kit', { version: '1.2.0' })
  await loadAll()
  expect(await foreseen('2.0.0', { sdk: '^2.0.0' })).toEqual({ behind: { version: '1.2.0', builtIn: true } })
})

test('replacing one that is not in use, with one that goes ahead of the one that is, stops that one', async () => {
  await write('built-in', 'kit', { version: '1.2.0' })
  await write('installed', 'kit', { version: '1.0.0' })
  await loadAll()
  expect(await foreseen('1.3.0')).toEqual({ replaces: '1.0.0', stops: { version: '1.2.0', builtIn: true, replaced: false } })
})

test('nothing is said to be stopped of one that did not start', async () => {
  const broken = 'export function activate() { throw new Error("no luck") }'
  await write('built-in', 'kit', { version: '1.2.0' }, broken)
  await loadAll()
  expect(await foreseen('1.3.0')).toEqual({})
  await write('installed', 'other', {}, broken)
  await loader.loadOne(join(into, 'other'), false)
  asked.length = 0
  await addFolder(await write('asking-other', 'other', { version: '2.0.0' }))
  expect(asked[0]).toMatchObject({ replaces: '1.0.0' })
  expect(asked[0]).not.toHaveProperty('stops')
})

/** A desk whose downloads come from this fetcher, answering yes to what it asks. */
function downloading(fetcher: typeof fetch): { desk: ToolkitsDesk; heard: ToolkitDownload[]; downloads: string } {
  const downloads = join(root, 'cache', 'downloads')
  const other = toolkitsDesk({ loader, registry: parts.registry, readiness: parts.readiness, into, downloads, pickFolder: async () => null, pickFile: async () => null, fetcher, notify: () => {} })
  other.onAsk((question) => (asked.push(question), other.answer(question.ask, true)))
  const heard: ToolkitDownload[] = []
  other.onDownload((now) => heard.push(now))
  return { desk: other, heard, downloads }
}

/** An answer whose body gives these bytes and then nothing, for ever. */
const stalling = (bytes: number, total: number): typeof fetch => async () =>
  new Response(new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array(bytes)) }), { headers: { 'content-length': String(total) } })

const until = async (is: () => boolean): Promise<void> => {
  for (let tries = 0; !is(); tries++) {
    if (tries > 400) throw new Error('never came')
    await new Promise((done) => setTimeout(done, 5))
  }
}

test('a download is told as it goes, with the whole where the answer says it, and then as over before the question', async () => {
  const file = await pack(await packable('sources', 'kit', '1.0.0'))
  const bytes = await readFile(file)
  const { desk: other, heard } = downloading(async () => new Response(bytes, { headers: { 'content-length': String(bytes.length) } }))
  let overWhenAsked = false
  other.onAsk((question) => ((overWhenAsked = 'over' in heard.at(-1)!), other.answer(question.ask, true)))
  expect(await other.add({ url: 'https://example.test/kit.tgz?key=secret' })).toEqual({ ok: true, id: 'kit' })
  expect(overWhenAsked).toBe(true)
  const { download } = heard[0]!
  expect(heard[0]).toEqual({ download, from: 'https://example.test/kit.tgz', bytes: 0 })
  expect(heard.at(-1)).toEqual({ download, over: true })
})

test('what has come so far is told while no more comes', async () => {
  const { desk: other, heard } = downloading(stalling(1000, 5000))
  const adding = other.add({ url: 'https://example.test/kit.tgz' })
  await until(() => heard.some((one) => 'bytes' in one && one.bytes === 1000))
  expect(heard.at(-1)).toMatchObject({ bytes: 1000, total: 5000 })
  other.cancelDownload(heard[0]!.download)
  expect(await adding).toBeNull()
})

test('a cancelled download adds nothing, asks nothing and leaves nothing behind; another number cancels nothing', async () => {
  const { desk: other, heard, downloads } = downloading(stalling(1000, 5000))
  let settled = false
  const adding = other.add({ url: 'https://example.test/kit.tgz' }).finally(() => (settled = true))
  await until(() => heard.length > 0)
  const { download } = heard[0]!
  other.cancelDownload(download + 1)
  await new Promise((done) => setTimeout(done, 30))
  expect(settled).toBe(false)
  other.cancelDownload(download)
  expect(await adding).toBeNull()
  expect(heard.at(-1)).toEqual({ download, over: true })
  expect(asked).toEqual([])
  expect(await installed()).toEqual([])
  expect(await readdir(downloads)).toEqual([])
  // Nothing is left to cancel.
  other.cancelDownload(download)
})

test('a replace whose swap fails brings the old one back', async () => {
  await addFolder(await write('sources', 'kit'))
  const failing = toolkitsDesk({
    loader, registry: parts.registry, readiness: parts.readiness, into, downloads: join(root, 'cache', 'downloads'), pickFolder: async () => null, pickFile: async () => null, notify: () => {},
    rename: (from, to) => (String(from).includes('.adding-') ? Promise.reject(Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })) : rename(from, to))
  })
  failing.onAsk((question) => failing.answer(question.ask, true))
  expect(await failing.addFrom({ folder: await write('again', 'kit', { version: '2.0.0' }) })).toMatchObject({ ok: false, problem: expect.stringContaining('ENOSPC') })
  await ready('kit')
  expect(await stateOf('kit')).toMatchObject({ status: 'loaded', version: '1.0.0' })
  expect(tools()).toEqual(['kit_ping'])
  expect(await installed()).toEqual(['kit'])
})

test('a chosen folder is asked about by name and version, copied, loaded at once and checked', async () => {
  picked = await write('sources', 'kit', { version: '2.1.0' })
  expect(await desk.add()).toEqual({ ok: true, id: 'kit' })
  expect(asked).toEqual([{ ask: expect.any(Number), id: 'kit', name: 'KIT', version: '2.1.0', from: picked, bytes: expect.any(Number) }])
  expect(await installed()).toEqual(['kit'])
  expect(tools()).toEqual(['kit_ping'])
  await ready('kit')
  expect(await stateOf('kit')).toMatchObject({ status: 'loaded', builtIn: false, dir: join(into, 'kit'), tools: ['kit_ping'] })
})

test('a folder named outright is asked about the same way, and no dialog is opened', async () => {
  const from = await write('sources', 'kit')
  expect(await addFolder(from)).toEqual({ ok: true, id: 'kit' })
  expect(asked).toHaveLength(1)
})

test('Cancel adds nothing and runs nothing', async () => {
  say = false
  const from = await write('sources', 'kit', {}, 'export function activate() { globalThis.moldaRoomRan = true }')
  expect(await addFolder(from)).toBeNull()
  expect(await installed()).toEqual([])
  expect(await desk.list()).toEqual([])
  expect((globalThis as { moldaRoomRan?: boolean }).moldaRoomRan).toBeUndefined()
})

test('one question at a time: a new one puts away the one before', async () => {
  say = undefined
  const first = addFolder(await write('sources', 'one'))
  while (asked.length < 1) await new Promise((done) => setTimeout(done, 5))
  const second = addFolder(await write('sources', 'two'))
  expect(await first).toBeNull()
  while (asked.length < 2) await new Promise((done) => setTimeout(done, 5))
  // An answer to the question that is gone is nobody's.
  desk.answer(asked[0]!.ask, true)
  desk.answer(asked[1]!.ask, true)
  expect(await second).toEqual({ ok: true, id: 'two' })
  expect(await installed()).toEqual(['two'])
})

test('a bad manifest is said in words, with no question, and adds nothing', async () => {
  const from = await write('sources', 'kit', { version: 'one' })
  expect(await addFolder(from)).toEqual({ ok: false, problem: expect.stringContaining('version must be a semver version') })
  expect(asked).toEqual([])
  expect(await installed()).toEqual([])
})

test('a version already added is refused before the question', async () => {
  await addFolder(await write('sources', 'kit'))
  asked.length = 0
  expect(await addFolder(await write('again', 'kit'))).toEqual({ ok: false, problem: 'kit 1.0.0 is already added.' })
  expect(await addFolder(await write('older', 'kit', { version: '0.5.0' }))).toEqual({ ok: false, problem: 'kit 1.0.0 is added, which is newer: remove it first.' })
  expect(asked).toEqual([])
  expect(await installed()).toEqual(['kit'])
})

test('the id of one that comes with the app is no refusal: the higher version runs', async () => {
  await write('built-in', 'own')
  await loadAll()
  expect(await addFolder(await write('sources', 'own', { version: '1.1.0' }))).toEqual({ ok: true, id: 'own' })
  expect(asked[0]).not.toHaveProperty('replaces')
  expect(asked[0]).toMatchObject({ stops: { version: '1.0.0', builtIn: true, replaced: false } })
  await ready('own')
  expect(await stateOf('own')).toMatchObject({ version: '1.1.0', builtIn: false, others: [{ version: '1.0.0', builtIn: true }] })
})

test('a copy that is refused is answered in words', async () => {
  const from = await write('sources', 'kit')
  await mkdir(join(into, 'kit'), { recursive: true })
  expect(await addFolder(from)).toEqual({ ok: false, problem: expect.stringContaining('A folder named kit is among the added toolkits already') })
})

test('one that does not start is added all the same, and the list says why', async () => {
  const from = await write('sources', 'kit', {}, 'export function activate() { throw new Error("no luck") }')
  expect(await addFolder(from)).toEqual({ ok: true, id: 'kit' })
  expect(await stateOf('kit')).toMatchObject({ status: 'failed', problem: 'no luck' })
})

test('what was blocked for want of the new one starts, and is checked too', async () => {
  await write('installed', 'leans', { dependsOn: ['base'] })
  await loadAll()
  expect((await stateOf('leans'))?.status).toBe('blocked')
  await addFolder(await write('sources', 'base'))
  await ready('base')
  await ready('leans')
})

test('check runs the readiness check again', async () => {
  const from = await write(
    'sources',
    'kit',
    {},
    'let runs = 0\nexport function activate(host) { host.readiness.register(async () => [{ id: "a", label: "Run " + ++runs, ok: true }]) }'
  )
  await addFolder(from)
  await ready('kit')
  await desk.check('kit')
  expect((await stateOf('kit'))?.readiness.checks).toEqual([{ id: 'a', label: 'Run 2', ok: true }])
  await desk.check('nobody')
})

test('removing unloads it and deletes its folder, and leaves its environment and each project alone', async () => {
  await addFolder(await write('sources', 'kit'))
  for (const kept of ['envs/kit/marker', 'project/.molda/kit/notes.txt']) {
    await mkdir(dirname(join(root, kept)), { recursive: true })
    await writeFile(join(root, kept), 'x')
  }
  await desk.remove('kit')
  expect(await installed()).toEqual([])
  expect(await desk.list()).toEqual([])
  expect(tools()).toEqual([])
  expect((await readdir(root, { recursive: true })).filter((p) => p.endsWith('marker') || p.endsWith('notes.txt'))).toHaveLength(2)
  // And it can be added again.
  expect(await addFolder(join(root, 'sources', 'kit'))).toEqual({ ok: true, id: 'kit' })
})

test('removing an added one brings back the one that came with the app, and checks it', async () => {
  await write('built-in', 'kit')
  await write('installed', 'kit', { version: '1.1.0' })
  await loadAll()
  expect(await stateOf('kit')).toMatchObject({ version: '1.1.0', builtIn: false })
  await desk.remove('kit')
  expect(await installed()).toEqual([])
  await ready('kit')
  expect(await stateOf('kit')).toMatchObject({ version: '1.0.0', builtIn: true, status: 'loaded' })
  expect(tools()).toEqual(['kit_ping'])
})

test('an added one that is not in use is removed by its folder, and what runs is left alone', async () => {
  await write('built-in', 'kit', { version: '1.2.0' })
  const old = await write('installed', 'kit', { version: '1.1.0' })
  await loadAll()
  expect((await stateOf('kit'))!.others).toMatchObject([{ version: '1.1.0', builtIn: false, dir: old }])
  await desk.removeOther('kit', old)
  expect(await installed()).toEqual([])
  expect(await stateOf('kit')).toMatchObject({ version: '1.2.0', builtIn: true, status: 'loaded' })
  expect((await stateOf('kit'))!.others).toBeUndefined()
  expect(tools()).toEqual(['kit_ping'])
})

test('of the others, only an added one that is listed is removed', async () => {
  const own = await write('built-in', 'kit')
  await write('installed', 'kit', { version: '1.1.0' })
  const apart = await write('installed', 'apart')
  await loadAll()
  await expect(desk.removeOther('kit', own)).rejects.toThrow('comes with MOLDA')
  // A folder the window names that is no other of that toolkit is nobody's to delete.
  await expect(desk.removeOther('kit', apart)).rejects.toThrow('did not add')
  await expect(desk.removeOther('kit', join(into, 'kit'))).rejects.toThrow('did not add')
  await desk.removeOther('nobody', apart)
  expect((await installed()).sort()).toEqual(['apart', 'kit'])
  expect(await readdir(own)).toContain('toolkit.json')
})

test('removing one whose folder has another name, or whose manifest is not read, deletes that folder', async () => {
  await write('installed', 'misnamed', { id: 'kit' })
  const broken = await write('installed', 'broken', { version: 'one' })
  await loadAll()
  await desk.remove('kit')
  await desk.remove('broken')
  expect(await installed()).toEqual([])
  expect(broken).toBe(join(into, 'broken'))
})

test('a toolkit that comes with the app is not removed', async () => {
  const dir = await write('built-in', 'own')
  await loadAll()
  await expect(desk.remove('own')).rejects.toThrow('OWN comes with MOLDA')
  expect(await readdir(dir)).toContain('toolkit.json')
  expect(tools()).toEqual(['own_ping'])
})

test('what is not a folder among the added ones is not deleted', async () => {
  // The folder of the added toolkits that could not be read is listed as itself.
  await writeFile(join(root, 'other'), 'x')
  await loader.loadAll([{ dir: into, builtIn: false, problems: ['could not be read'] }])
  await mkdir(into)
  await expect(desk.remove('installed')).rejects.toThrow('did not add')
  expect(await readdir(root)).toContain('installed')
  await desk.remove('nobody')
})

test('a change of the toolkits, and of their readiness, is told', async () => {
  let told = 0
  const off = desk.onChange(() => told++)
  await addFolder(await write('sources', 'kit'))
  await ready('kit')
  expect(told).toBeGreaterThan(0)
  const before = told
  await desk.check('kit')
  // Checking, then what it found.
  expect(told - before).toBe(2)
  off()
  await desk.remove('kit')
  expect(told - before).toBe(2)
})

const VIEWS = { ui: 'dist/ui.js', items: [{ kind: 'note', name: 'Note' }], views: [{ id: 'text', kind: 'note', name: 'Text' }] }

test("what the window says of a toolkit's UI is listed with it, and told as a change", async () => {
  await write('installed', 'kit', VIEWS)
  await loadAll()
  const { start } = (await stateOf('kit'))!.uiModule!
  let changes = 0
  desk.onChange(() => changes++)
  desk.uiState({ id: 'kit', start, ui: { state: 'failed', problem: 'it threw' } })
  expect((await stateOf('kit'))!.ui).toEqual({ state: 'failed', problem: 'it threw' })
  expect(changes).toBe(1)
  // The same word again changes nothing: the window reads the list after each change, and would say it for ever.
  desk.uiState({ id: 'kit', start, ui: { state: 'failed', problem: 'it threw' } })
  expect(changes).toBe(1)
  desk.uiState({ id: 'kit', start, ui: { state: 'loaded' } })
  expect((await stateOf('kit'))!.ui).toEqual({ state: 'loaded' })
  expect(changes).toBe(2)
})

test('a word about a UI that is not the one running, or that is no word at all, is dropped', async () => {
  await write('installed', 'kit', VIEWS)
  await write('installed', 'plain')
  await loadAll()
  const { start } = (await stateOf('kit'))!.uiModule!
  for (const report of [
    { id: 'kit', start: start + 1000, ui: { state: 'loaded' } },
    { id: 'plain', start, ui: { state: 'loaded' } },
    { id: 'nothing', start, ui: { state: 'loaded' } },
    { id: 'kit', start, ui: { state: 'melted' } },
    { id: 'kit', start },
    null,
    'kit'
  ]) desk.uiState(report)
  expect((await stateOf('kit'))!.ui).toBeUndefined()
  expect((await stateOf('plain'))!.ui).toBeUndefined()
})

test("a problem the window words is held to a length, and to text", async () => {
  await write('installed', 'kit', VIEWS)
  await loadAll()
  const { start } = (await stateOf('kit'))!.uiModule!
  desk.uiState({ id: 'kit', start, ui: { state: 'failed', problem: 'x'.repeat(5000) } })
  expect((await stateOf('kit'))!.ui!.problem).toHaveLength(1000)
  desk.uiState({ id: 'kit', start, ui: { state: 'failed', problem: { no: true } } })
  expect((await stateOf('kit'))!.ui).toEqual({ state: 'failed', problem: 'no reason was given' })
})

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"/>'
const ICON = { light: 'mark.svg', small: { light: 'mark-small.svg' } }

/** A fixture with these files beside its manifest and main module. */
async function drawn(where: string, id: string, manifest: Record<string, unknown> = {}, files: Record<string, string> = { 'mark.svg': SVG, 'mark-small.svg': SVG }, main = MAIN): Promise<string> {
  const dir = await write(where, id, { icon: ICON, ...manifest }, main)
  for (const [path, text] of Object.entries(files)) await writeFile(join(dir, path), text)
  return dir
}

test('a toolkit with good icon files is listed with them, under its id, and warns of nothing', async () => {
  const dir = await drawn('installed', 'kit')
  await loadAll()
  const state = (await stateOf('kit'))!
  expect(state.icon).toEqual({ ...ICON, id: 'kit', stamp: expect.any(Number) })
  expect(state.manifestWarnings).toBeUndefined()
  expect(desk.icons('kit')).toEqual({ dir, files: ['mark.svg', 'mark-small.svg'] })
})

test('a manifest with a key this MOLDA does not know loads, and its warning is listed before the icon’s', async () => {
  await drawn('installed', 'kit', { colour: 'red' }, { 'mark-small.svg': SVG })
  await loadAll()
  expect(await stateOf('kit')).toMatchObject({
    status: 'loaded',
    manifestWarnings: ['colour is not known to this MOLDA and is left out', 'icon.light: mark.svg is not there']
  })
})

test('one that names no icon has none, no warning, and no file to be served', async () => {
  await write('installed', 'kit')
  await loadAll()
  expect(await stateOf('kit')).not.toHaveProperty('icon')
  expect(await stateOf('kit')).not.toHaveProperty('manifestWarnings')
  expect(desk.icons('kit')?.files ?? []).toEqual([])
  expect(desk.icons('nobody')).toBeUndefined()
})

test.each<[string, Record<string, unknown>, Record<string, string>, string]>([
  ['is not there', {}, {}, 'icon.light: mark.svg is not there'],
  ['is too large', {}, { 'mark.svg': SVG.padEnd(64 * 1024, ' ') }, 'icon.light: mark.svg is 64 KB or more'],
  ['is no SVG', {}, { 'mark.svg': 'PNG' }, 'icon.light: mark.svg does not start as an SVG'],
  ['is named by no .svg path', { icon: { light: 'main.mjs' } }, {}, 'icon.light must be the relative path of a .svg file inside the toolkit, with / and no ".."'],
  ['is no object', { icon: 'mark.svg' }, {}, 'icon must be an object with a light file']
])('an icon that %s never stops the toolkit: it loads, the warning is listed, and it has no icon', async (_what, manifest, files, warning) => {
  await drawn('installed', 'kit', manifest, files)
  await loadAll()
  const state = (await stateOf('kit'))!
  expect(state).toMatchObject({ status: 'loaded', manifestWarnings: [warning] })
  expect(state.problem).toBeUndefined()
  expect(state.icon).toBeUndefined()
})

test('an icon that is a link out of the folder is warned about, and nothing of it is served', async () => {
  const dir = await drawn('installed', 'kit', {}, {})
  await writeFile(join(root, 'outside.svg'), SVG)
  await symlink(join(root, 'outside.svg'), join(dir, 'mark.svg'))
  await loadAll()
  expect((await stateOf('kit'))!.manifestWarnings).toEqual(["icon.light: mark.svg is a link that leads out of the toolkit's folder"])
  expect(desk.icons('kit')?.files).toEqual([])
})

test('a bad icon does not stop adding', async () => {
  const from = await drawn('sources', 'kit', {}, {})
  expect(await addFolder(from)).toEqual({ ok: true, id: 'kit' })
  expect(asked[0]!.icon).toBeUndefined()
  expect((await stateOf('kit'))!.manifestWarnings).toHaveLength(1)
})

test('a question about a toolkit whose id is loaded carries no icon: that address serves the one that runs', async () => {
  await drawn('built-in', 'kit')
  await loadAll()
  expect(await addFolder(await drawn('sources', 'kit', { version: '1.1.0' }))).toEqual({ ok: true, id: 'kit' })
  expect(asked[0]!.icon).toBeUndefined()
})

test('one that failed to load, and one that is blocked, still show their icons', async () => {
  const failed = await drawn('installed', 'broken', {}, undefined, 'export function activate() { throw new Error("no luck") }')
  const blocked = await drawn('installed', 'leans', { dependsOn: ['base'] })
  const old = await drawn('installed', 'old', { sdk: '^0.1.0' })
  await loadAll()
  for (const [id, status, dir] of [['broken', 'failed', failed], ['leans', 'blocked', blocked], ['old', 'failed', old]] as const) {
    expect(await stateOf(id)).toMatchObject({ status, icon: { ...ICON, id } })
    expect(desk.icons(id)).toEqual({ dir, files: ['mark.svg', 'mark-small.svg'] })
  }
  await desk.remove('broken')
  expect(desk.icons('broken')).toBeUndefined()
})

test('each load of a toolkit gives its icon another stamp, so the window asks for the files anew', async () => {
  const dir = await drawn('installed', 'kit')
  await loadAll()
  const first = (await stateOf('kit'))!.icon!.stamp
  await loader.loadOne(dir, false)
  expect((await stateOf('kit'))!.icon!.stamp).not.toBe(first)
})

test('the question before one is added carries its icon, which is served from the staged copy while the question is open and no longer', async () => {
  say = undefined
  const from = await drawn('sources', 'kit')
  const adding = addFolder(from)
  while (asked.length < 1) await new Promise((done) => setTimeout(done, 5))
  expect(asked[0]!.icon).toEqual({ ...ICON, id: 'kit', stamp: expect.any(Number) })
  const served = desk.icons('kit')!
  expect(served.files).toEqual(['mark.svg', 'mark-small.svg'])
  expect(served.dir.startsWith(join(into, '.adding-'))).toBe(true)
  expect(await readdir(served.dir)).toContain('mark.svg')
  desk.answer(asked[0]!.ask, false)
  expect(await adding).toBeNull()
  expect(desk.icons('kit')).toBeUndefined()
})

test('a question put away by a new one leaves the new one’s icon to be served', async () => {
  say = undefined
  const first = addFolder(await drawn('sources', 'one'))
  while (asked.length < 1) await new Promise((done) => setTimeout(done, 5))
  const from = await drawn('sources', 'two')
  const second = addFolder(from)
  expect(await first).toBeNull()
  while (asked.length < 2) await new Promise((done) => setTimeout(done, 5))
  expect(desk.icons('one')).toBeUndefined()
  expect(desk.icons('two')?.files).toEqual(['mark.svg', 'mark-small.svg'])
  desk.answer(asked[1]!.ask, false)
  await second
})
