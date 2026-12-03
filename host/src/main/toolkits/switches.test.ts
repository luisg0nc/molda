import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { ToolkitState } from '../../shared/toolkits'
import { Notices } from '../notices'
import { ProjectBook } from '../projectFile'
import { projectToolkitsDesk, SessionSwitches } from './switches'

let dir: string
let book: ProjectBook | null
let running: boolean
let switches: SessionSwitches

const state = (id: string, over: Partial<ToolkitState> = {}): ToolkitState => ({
  id, name: id.toUpperCase(), version: '1.0.0', description: '', dir: '/kits', builtIn: true, status: 'loaded', items: [], dependsOn: [], tools: [], agents: [], agentProblems: [],
  readiness: { state: 'ready', checks: [] },
  ...over
})
const states = [state('alpha'), state('beta', { status: 'failed' })]

const project = () => ({ id: 'p1', dir, name: 'lamp' })
const onDisk = async (): Promise<string[]> => (JSON.parse(await readFile(join(dir, 'molda.json'), 'utf8')) as { toolkits: string[] }).toolkits
const given = () => switches.of('p1')
const desk = () => projectToolkitsDesk({ book: () => book, states: async () => states, running: () => running, given })
/** What the list says of each toolkit in the chat that runs: nothing for one it holds as the file has it. */
const inChat = async (): Promise<Array<[string, string | undefined]>> => (await desk().list()).map((one) => [one.id, one.chat])

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'molda-switches-')))
  book = await ProjectBook.open(project(), { notices: new Notices(() => {}), loadedToolkits: () => ['alpha'] })
  running = false
  switches = new SessionSwitches({ file: (id) => (id === 'p1' ? book?.get().toolkits : undefined), running: () => running })
})
afterEach(() => rm(dir, { recursive: true, force: true }))

test('with no session, what is on is what the file says now', async () => {
  expect(switches.of('p1')).toEqual(new Set(['alpha']))
  await desk().set('alpha', false)
  expect(switches.of('p1')).toEqual(new Set())
  expect(switches.of('other')).toBeUndefined()
})

test('a running session keeps what it was given at its start, until the next one starts', async () => {
  expect(switches.take('p1')).toEqual(['alpha'])
  running = true
  await desk().set('alpha', false)
  expect(switches.of('p1')).toEqual(new Set(['alpha']))
  expect(switches.take('p1')).toEqual([])
  expect(switches.of('p1')).toEqual(new Set())
  running = false
  await desk().set('beta', true)
  expect(switches.of('p1')).toEqual(new Set(['beta']))
})

test('a session of no open project is given none', () => {
  book = null
  expect(switches.take('p1')).toEqual([])
})

test('the list is every toolkit there is, and those on that are not here, each with whether it is on and its state', async () => {
  await writeFile(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['gone', 'beta'], items: [] }))
  book = await ProjectBook.open(project(), { notices: new Notices(() => {}), loadedToolkits: () => [] })
  expect(await desk().list()).toEqual([
    { id: 'alpha', name: 'ALPHA', on: false, state: 'ready', light: 'ok' },
    { id: 'beta', name: 'BETA', on: true, state: 'did not load', light: 'fail' },
    // As the Map has an item whose toolkit is not here: a warning.
    { id: 'gone', name: 'gone', on: true, state: 'not found', light: 'warn' }
  ])
})

test('the list says of the running chat what differs from the file: switched on since it began, or off', async () => {
  switches.take('p1')
  running = true
  expect(await inChat()).toEqual([['alpha', undefined], ['beta', undefined]])
  await desk().set('alpha', false)
  await desk().set('beta', true)
  // `kept`: the chat has its tools until it ends. `next`: it has none of them, and the next chat will.
  expect(await inChat()).toEqual([['alpha', 'kept'], ['beta', 'next']])
  // Asked of what the session was given, not remembered from the presses: back as it was, nothing is said.
  await desk().set('alpha', true)
  await desk().set('beta', false)
  expect(await inChat()).toEqual([['alpha', undefined], ['beta', undefined]])
})

test('a file changed by hand is said too, and with no chat running nothing is', async () => {
  switches.take('p1')
  running = true
  await writeFile(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['beta'], items: [] }))
  book = await ProjectBook.open(project(), { notices: new Notices(() => {}), loadedToolkits: () => [] })
  expect(await inChat()).toEqual([['alpha', 'kept'], ['beta', 'next']])
  running = false
  expect(await inChat()).toEqual([['alpha', undefined], ['beta', undefined]])
})

test('setting one writes the file, and says to restart only while a session runs', async () => {
  expect(await desk().set('beta', true)).toEqual({ restart: false })
  expect(await onDisk()).toEqual(['alpha', 'beta'])
  running = true
  expect(await desk().set('alpha', false)).toEqual({ restart: true })
  expect(await onDisk()).toEqual(['beta'])
})

test('one that is switched on is told of once the file has it, and one switched off or left as it was is not', async () => {
  const told: Array<[string, string[]]> = []
  const withWord = projectToolkitsDesk({ book: () => book, states: async () => states, running: () => running, given, switchedOn: (id) => told.push([id, [...book!.get().toolkits]]) })
  await withWord.set('beta', true)
  await withWord.set('beta', true)
  await withWord.set('alpha', false)
  expect(told).toEqual([['beta', ['alpha', 'beta']]])
})

test('setting one to what it is writes nothing', async () => {
  running = true
  expect(await desk().set('alpha', true)).toEqual({ restart: false })
  await expect(onDisk()).rejects.toThrow('ENOENT')
})

test('a toolkit there is none of is refused, and with no project open so is every call', async () => {
  await expect(desk().set('nothing', true)).rejects.toThrow('There is no toolkit "nothing".')
  await expect(onDisk()).rejects.toThrow('ENOENT')
  book = null
  await expect(desk().list()).rejects.toThrow('No project is open')
  await expect(desk().set('alpha', false)).rejects.toThrow('No project is open')
})

test('a file MOLDA may not write refuses the change in its words', async () => {
  await writeFile(join(dir, 'molda.json'), 'not json')
  book = await ProjectBook.open(project(), { notices: new Notices(() => {}), loadedToolkits: () => ['alpha'] })
  await expect(desk().set('alpha', false)).rejects.toThrow(/molda\.json in \S+ cannot be read/)
})

test('a file fixed by hand since it was refused is the one a switch is set in', async () => {
  await writeFile(join(dir, 'molda.json'), 'not json')
  book = await ProjectBook.open(project(), { notices: new Notices(() => {}), loadedToolkits: () => [] })
  await writeFile(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['alpha'], items: [] }))
  // The refused file showed nothing on, so without a new read "off" would look like nothing to do.
  await desk().set('alpha', false)
  expect(await onDisk()).toEqual([])
})

test('each in the list has its icon, when it has one', async () => {
  const icon = { light: 'mark.svg', id: 'alpha', stamp: 1 }
  const list = await projectToolkitsDesk({ book: () => book, states: async () => [state('alpha', { icon }), state('beta')], running: () => false, given }).list()
  expect(list.map((one) => one.icon)).toEqual([icon, undefined])
  expect(list[1]).not.toHaveProperty('icon')
})
