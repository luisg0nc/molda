import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { HostDomain } from '../hostDomain'
import { Jobs } from '../jobs'
import { ToolRegistry } from '../mcp/registry'
import { UiCalls } from '../uiCalls'
import { Engines } from './engine'
import { Loader } from './loader'
import { locate } from './locate'
import { ToolCalls } from './calls'
import { activated, type HostParts, makeMainHost, release } from './mainHost'
import { ReadinessBook } from './readiness'
import { agentWords, sessionToolkits, stateLight, stateWords, toolkitStates } from './states'

let root: string
let parts: HostParts
let loader: Loader

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda states-')))
  parts = { calls: new ToolCalls(), cacheOf: (id) => id, jobs: new Jobs(), switchedOn: () => true, itemFrame: () => null, placeItem: async () => {}, builds:{ latest: () => [], request: () => {}, standing: (item) => ({ item, status: 'idle', number: null, stale: false }), current: async () => false, out: () => null, hold: async (_item, fn) => fn(new AbortController().signal) }, registry: new ToolRegistry(), readiness: new ReadinessBook(), project: () => undefined, sceneChanged: () => {}, items: () => [], domain: new HostDomain(), ui: new UiCalls({ name: (id) => id, project: () => null }), engines: new Engines(), log: () => {} }
  loader = new Loader({ hostFor: (manifest, dir) => makeMainHost(manifest, dir, parts), activated: (id) => activated(id, parts), released: (id) => release(id, parts), log: () => {} })
})
afterEach(() => rm(root, { recursive: true, force: true }))

async function put(path: string, text: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), text)
}

const MAIN = (ok: boolean): string => `export function activate(host) {
  for (const name of ['zip', 'add']) host.tools.register({ name, description: name, input: {}, run: () => ({ text: name }) })
  host.readiness.register(async () => [{ id: 'x', label: 'X', ok: ${ok} }])
}\n`

async function toolkit(id: string, extra: Record<string, unknown> = {}, main = MAIN(true)): Promise<void> {
  const manifest = { id, name: id.toUpperCase(), version: '1.0.0', sdk: '^1.0.0', description: `Makes ${id}.`, items: [], dependsOn: [], main: 'main.mjs', ...extra }
  await put(`kits/${id}/toolkit.json`, JSON.stringify(manifest))
  await put(`kits/${id}/main.mjs`, main)
}

const loadAll = async (): Promise<void> => loader.loadAll(await locate({ builtIn: join(root, 'kits'), installed: join(root, 'none') }))
const states = () => toolkitStates({ loader, ...parts })

test('lays the tools, the sub-agents and the readiness of each loaded toolkit over what the loader says', async () => {
  await toolkit('alpha', { agents: 'agents' })
  await put('kits/alpha/agents/counter.md', '---\nname: counter\ndescription: Counts.\nmodel: haiku\n---\nCount.\n')
  await put('kits/alpha/agents/bad.md', 'no frontmatter')
  await toolkit('beta', {}, MAIN(false))
  await toolkit('broken', { agents: 'agents' }, 'export const nothing = 1\n')
  await loadAll()
  await parts.readiness.runAll()
  const [alpha, beta, broken] = await states()
  expect(alpha).toMatchObject({
    tools: ['alpha_add', 'alpha_zip'],
    agents: [{ name: 'counter', description: 'Counts.', model: 'haiku' }],
    readiness: { state: 'ready', checks: [{ id: 'x', label: 'X', ok: true }] }
  })
  expect(alpha.agentProblems).toEqual([expect.stringMatching(/^bad\.md: /)])
  expect(Object.keys(alpha.agents[0])).toEqual(['name', 'description', 'model'])
  expect(beta).toMatchObject({ tools: ['beta_add', 'beta_zip'], agents: [], agentProblems: [], readiness: { state: 'needs' } })
  expect(broken).toMatchObject({ status: 'failed', tools: [], agents: [], agentProblems: [], readiness: { state: 'unknown', checks: [] } })
  expect([alpha, beta, broken].map(stateWords)).toEqual(['ready', 'not ready', 'did not load'])
})

test('the project tool says checking while the tools run for want of an answer: before the first, and during a run', async () => {
  await toolkit('alpha', {}, `export function activate(host) {
  host.tools.register({ name: 'add', description: 'add', input: {}, run: () => ({ text: 'added' }) })
  let runs = 0
  host.readiness.register(() => (runs++ ? new Promise(() => {}) : Promise.resolve([{ id: 'x', label: 'X', ok: false }])))
}\n`)
  await loadAll()
  const words = async (): Promise<string> => stateWords((await states())[0])
  const refusedNow = async (): Promise<boolean> => (await parts.registry.list()[0].run({}, { id: 'p', dir: root, name: 'p' })).isError === true
  expect([await words(), await refusedNow()]).toEqual(['checking', false])
  await parts.readiness.run('alpha')
  expect([await words(), await refusedNow()]).toEqual(['not ready', true])
  void parts.readiness.run('alpha')
  expect([await words(), await refusedNow()]).toEqual(['checking', false])
})

test('a check that did not answer is not ready in the project tool', async () => {
  await toolkit('alpha', {}, "export function activate(host) { host.readiness.register(async () => { throw new Error('boom') }) }\n")
  await loadAll()
  await parts.readiness.runAll()
  expect((await states()).map(stateWords)).toEqual(['not ready'])
})

test('one that waits only for first-run steps is not set up yet, and the project tool names what to press', async () => {
  const step = (id: string, label: string): string => `{ id: '${id}', label: '${label} is not made', ok: false, setup: true, action: { id: '${id}', label: '${label}' } }`
  const main = (checks: string): string => `export function activate(host) { host.readiness.register(async () => [${checks}]) }\n`
  await toolkit('alpha', {}, main(`${step('base', 'Make it now')}, { id: 'second', label: 'Second', ok: false, waitsFor: 'base' }`))
  await toolkit('beta', {}, main(`${step('base', 'Make it now')}, { id: 'second', label: 'Second', ok: false }`))
  await toolkit('gamma', {}, main(`${step('one', 'Fetch it')}, ${step('two', 'Make it now')}`))
  await loadAll()
  await parts.readiness.runAll()
  const all = await states()
  expect(all.map(stateWords)).toEqual(['not set up yet', 'not ready', 'not set up yet'])
  expect(all.map(agentWords)).toEqual([
    'not set up yet: ask the person to press "Make it now" in MOLDA\'s Toolkits room',
    'not ready',
    'not set up yet: ask the person to press "Fetch it" and "Make it now" in MOLDA\'s Toolkits room'
  ])
})

test('each has one light: green when ready, a warning for what is short of it, a failure for what did not start', () => {
  const check = (ok: boolean, more: object = {}) => ({ id: 'c', label: 'C', ok, ...more })
  const of = (status: 'loaded' | 'failed' | 'blocked', state: 'unknown' | 'checking' | 'ready' | 'needs' | 'no-answer', checks: object[] = []) =>
    stateLight({ status, readiness: { state, checks } } as unknown as Parameters<typeof stateLight>[0])
  expect(of('loaded', 'ready', [check(true), check(true, { optional: true })])).toBe('ok')
  // A failed optional check leaves it ready, and is still not nothing.
  expect(of('loaded', 'ready', [check(true), check(false, { optional: true })])).toBe('warn')
  expect(of('loaded', 'needs', [check(false, { setup: true, action: { id: 'a', label: 'Make it' } })])).toBe('warn')
  expect(of('loaded', 'needs', [check(false)])).toBe('warn')
  expect(of('loaded', 'no-answer')).toBe('fail')
  expect(of('failed', 'unknown')).toBe('fail')
  expect(of('blocked', 'unknown')).toBe('fail')
  // Nothing is known yet: neither well nor wrong.
  expect(of('loaded', 'unknown')).toBe('wait')
  expect(of('loaded', 'checking')).toBe('wait')
})

test('what a session is given: the plugin of the loaded toolkits, and a prompt that names them and their sub-agents', async () => {
  await toolkit('alpha', { agents: 'agents', skill: 'skill' })
  await put('kits/alpha/agents/counter.md', '---\nname: counter\ndescription: Counts.\nmodel: haiku\n---\nCount.\n')
  await put('kits/alpha/skill/notes/SKILL.md', '# Notes')
  await toolkit('broken', {}, 'export const nothing = 1\n')
  await loadAll()
  const into = join(root, 'agent', 'plugin')
  const on = ['alpha', 'broken']
  const given = await sessionToolkits(loader, into, { on, subagents: true })
  expect(given.plugin).toEqual({ dir: into, name: 'molda', skills: ['alpha-notes'], agents: ['molda:alpha:counter'] })
  expect(given.prompt).toContain('ALPHA: Makes alpha.')
  expect(given.prompt).not.toContain('BROKEN')
  expect(given.prompt).toContain('molda:alpha:counter: Counts.')
  const without = await sessionToolkits(loader, into, { on, subagents: false })
  expect(without.plugin?.agents).toEqual([])
  expect(without.prompt).not.toMatch(/sub-agent/i)
})

test('a session is given nothing of a toolkit that is switched off: no skill, no sub-agent, no line of the prompt', async () => {
  for (const id of ['alpha', 'beta']) {
    await toolkit(id, { agents: 'agents', skill: 'skill' })
    await put(`kits/${id}/agents/counter.md`, '---\nname: counter\ndescription: Counts.\nmodel: haiku\n---\nCount.\n')
    await put(`kits/${id}/skill/notes/SKILL.md`, '# Notes')
  }
  await loadAll()
  const given = await sessionToolkits(loader, join(root, 'agent', 'plugin'), { on: ['beta', 'gone'], subagents: true })
  expect(given.plugin).toMatchObject({ skills: ['beta-notes'], agents: ['molda:beta:counter'] })
  expect(given.prompt).toContain('BETA: Makes beta.')
  expect(given.prompt).not.toMatch(/alpha/i)
  const none = await sessionToolkits(loader, join(root, 'agent', 'plugin'), { on: [], subagents: true })
  expect(none.plugin).toBeUndefined()
  expect(none.prompt).not.toMatch(/alpha|beta/i)
  // They are loaded: it is the project that has them off.
  expect(none.prompt).toContain('Every loaded toolkit is switched off in this project.')
  expect(none.prompt).not.toContain('No toolkit is loaded.')
})

test('with nothing loaded, the prompt says so, not that the project switched anything off', async () => {
  await loadAll()
  const none = await sessionToolkits(loader, join(root, 'agent', 'plugin'), { on: [], subagents: true })
  expect(none.prompt).toContain('No toolkit is loaded.')
  expect(none.prompt).not.toContain('switched off')
})

test('a plugin that cannot be made is logged, and the session goes without it', async () => {
  await toolkit('alpha')
  await loadAll()
  await put('file', 'in the way')
  const logged: string[] = []
  const given = await sessionToolkits(loader, join(root, 'file', 'plugin'), { on: ['alpha'], subagents: true, log: (id, message) => logged.push(`${id}: ${message}`) })
  expect(given.plugin).toBeUndefined()
  expect(given.prompt).toContain('ALPHA: Makes alpha.')
  expect(logged).toEqual([expect.stringMatching(/^molda: the skills could not be made ready: /)])
})

test('a toolkit whose tool needs a check that is not optional does not load, and says why', async () => {
  await toolkit('alpha', {}, `export function activate(host) {
    host.readiness.register(async () => [{ id: 'x', label: 'X', ok: true }])
    host.tools.register({ name: 'zip', description: 'zip', input: {}, needs: ['x'], run: () => ({ text: 'zip' }) })
  }\n`)
  await loadAll()
  expect(await states()).toMatchObject([{ id: 'alpha', status: 'failed', problem: 'alpha_zip needs the check "x", which is not among the optional checks of ALPHA', tools: [] }])
  expect(parts.registry.list()).toEqual([])
})

test('where each loaded toolkit runs its engines is laid over it, where the room is told; one that did not load has none', async () => {
  await toolkit('alpha')
  await toolkit('broken', {}, 'export const nothing = 1\n')
  await loadAll()
  const [alpha, broken] = await toolkitStates({ loader, ...parts, engine: async (id) => ({ offers: id === 'alpha', where: 'native', runtime: null }) })
  expect(alpha!.engine).toEqual({ offers: true, where: 'native', runtime: null })
  expect(broken!.engine).toBeUndefined()
  expect((await states())[0]!.engine).toBeUndefined()
})
