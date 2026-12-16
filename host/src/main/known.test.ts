import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { MAX_KNOWN, configOf, knownArchived, knownWith, knownWithout, listed } from './known'

const made: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'molda-known-')))
  made.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const AT = new Date('2026-01-01T00:00:00Z')

test('a project opened again moves to the front, once', () => {
  const a = knownWith([], '/w/a', new Date('2026-01-01T00:00:00Z'))
  const b = knownWith(knownWith(a, '/w/b', new Date('2026-01-02T00:00:00Z')), '/w/a', new Date('2026-01-03T00:00:00Z'))
  expect(b.map((p) => p.dir)).toEqual(['/w/a', '/w/b'])
  expect(b[0].openedAt).toBe('2026-01-03T00:00:00.000Z')
})

test('the list holds MAX_KNOWN at most and drops the oldest', () => {
  expect(MAX_KNOWN).toBe(200)
  let list = knownWith([], '/w/p0', AT)
  for (let i = 1; i <= MAX_KNOWN; i++) list = knownWith(list, `/w/p${i}`, AT)
  expect(list).toHaveLength(MAX_KNOWN)
  expect(list[0].dir).toBe('/w/p200')
  expect(list.map((p) => p.dir)).not.toContain('/w/p0')
})

test('a folder and a link to it are one project', () => {
  const dir = temp()
  mkdirSync(join(dir, 'real'))
  symlinkSync(join(dir, 'real'), join(dir, 'link'))
  const list = knownWith(knownWith([], join(dir, 'real'), AT), join(dir, 'link'), AT)
  expect(list.map((p) => p.dir)).toEqual([join(dir, 'link')])
  expect(knownWithout(list, join(dir, 'real'))).toEqual([])
})

test('knownWithout forgets a folder, one that is gone too, and leaves the list it was given', () => {
  const list = knownWith(knownWith([], '/w/a', AT), '/w/b', AT)
  expect(knownWithout(list, '/w/a').map((p) => p.dir)).toEqual(['/w/b'])
  expect(knownWithout(list, '/w/x')).toEqual(list)
  expect(list).toHaveLength(2)
})

test("a project keeps its Map's zoom when it is opened again, by whichever of its paths", () => {
  const dir = temp()
  mkdirSync(join(dir, 'real'))
  symlinkSync(join(dir, 'real'), join(dir, 'link'))
  const list = [{ dir: join(dir, 'real'), openedAt: 'then', zoom: 0.5 }]
  expect(knownWith(list, join(dir, 'link'), AT)).toEqual([{ dir: join(dir, 'link'), openedAt: AT.toISOString(), zoom: 0.5 }])
  expect(knownWith(list, join(dir, 'other'), AT)[0]).not.toHaveProperty('zoom')
})

test("configOf takes a known project's zoom, and leaves one that is none out of it", () => {
  const entry = (zoom: unknown) => configOf({ projects: [{ dir: '/a', openedAt: 'x', zoom }] }).projects[0]
  expect(entry(0.2)).toEqual({ dir: '/a', openedAt: 'x', zoom: 0.2 })
  for (const bad of [0.1, 2, '0.5', null]) expect(entry(bad)).toEqual({ dir: '/a', openedAt: 'x' })
})

test('configOf keeps whole entries only', () => {
  expect(configOf({ projects: [{ dir: '/a', openedAt: 'x' }, { dir: 7 }, 'b'], last: 3 })).toEqual({ projects: [{ dir: '/a', openedAt: 'x' }], theme: 'system' })
  expect(configOf(null)).toEqual({ projects: [], theme: 'system' })
})

test('configOf keeps the model and effort chosen last, and leaves out what the CLI could not be given', () => {
  expect(configOf({ agentModel: 'claude-opus-4-5[1m]', agentEffort: 'high' })).toEqual({ projects: [], theme: 'system', agentModel: 'claude-opus-4-5[1m]', agentEffort: 'high' })
  for (const bad of [{ agentModel: '--bare', agentEffort: 'most' }, { agentModel: 4, agentEffort: null }, { agentModel: '' }]) expect(configOf(bad)).toEqual({ projects: [], theme: 'system' })
})

test('configOf reads nothing from what is not a config', () => {
  for (const value of [undefined, 'text', 4, [], { projects: 'no' }, { projects: [null, { dir: '/a' }, { openedAt: 'x' }] }]) {
    expect(configOf(value)).toEqual({ projects: [], theme: 'system' })
  }
})

test('configOf takes whole paths only, each once, MAX_KNOWN at most, and no other field', () => {
  const projects = [
    { dir: 'relative', openedAt: 'x' },
    { dir: '', openedAt: 'x' },
    { dir: '/a', openedAt: 'new', extra: 1 },
    { dir: '/a', openedAt: 'old' }
  ]
  expect(configOf({ projects, last: '/a', other: true })).toEqual({ projects: [{ dir: '/a', openedAt: 'new' }], last: '/a', theme: 'system' })
  expect(configOf({ projects: [], last: 'relative' })).toEqual({ projects: [], theme: 'system' })
  const many = Array.from({ length: MAX_KNOWN + 5 }, (_, i) => ({ dir: `/p${i}`, openedAt: 'x' }))
  expect(configOf({ projects: many }).projects).toHaveLength(MAX_KNOWN)
})

test('listed marks a folder that is gone as missing and keeps it', async () => {
  const dir = temp()
  mkdirSync(join(dir, 'here'))
  mkdirSync(join(dir, 'gone'))
  writeFileSync(join(dir, 'file'), '')
  const list = ['here', 'gone', 'file'].map((name) => ({ dir: join(dir, name), openedAt: name }))
  rmSync(join(dir, 'gone'), { recursive: true })
  expect(await listed(list)).toEqual([
    { dir: join(dir, 'here'), name: 'here', openedAt: 'here', missing: false, archived: false },
    { dir: join(dir, 'gone'), name: 'gone', openedAt: 'gone', missing: true, archived: false },
    // No longer a folder.
    { dir: join(dir, 'file'), name: 'file', openedAt: 'file', missing: true, archived: false }
  ])
})

test('listed says which projects are archived', async () => {
  const dir = temp()
  mkdirSync(join(dir, 'a'))
  mkdirSync(join(dir, 'b'))
  const list = [{ dir: join(dir, 'a'), openedAt: 'x', archived: true as const }, { dir: join(dir, 'b'), openedAt: 'y' }]
  expect((await listed(list)).map((one) => one.archived)).toEqual([true, false])
})

test("configOf takes a known project's archived, only as true", () => {
  const entry = (archived: unknown) => configOf({ projects: [{ dir: '/a', openedAt: 'x', archived }] }).projects[0]
  expect(entry(true)).toEqual({ dir: '/a', openedAt: 'x', archived: true })
  for (const bad of [false, 'true', 1, null]) expect(entry(bad)).toEqual({ dir: '/a', openedAt: 'x' })
})

test("knownArchived marks a folder's entry, by whichever of its paths, and taking it back leaves no key", () => {
  const dir = temp()
  mkdirSync(join(dir, 'real'))
  symlinkSync(join(dir, 'real'), join(dir, 'link'))
  const other = { dir: '/w/other', openedAt: 'z' }
  const list = [{ dir: join(dir, 'real'), openedAt: 'then', zoom: 0.5 }, other]
  const archived = knownArchived(list, join(dir, 'link'), true)
  expect(archived).toEqual([{ dir: join(dir, 'real'), openedAt: 'then', zoom: 0.5, archived: true }, other])
  const back = knownArchived(archived, join(dir, 'real'), false)
  expect(back).toEqual(list)
  expect(back[0]).not.toHaveProperty('archived')
  // A folder that is not on the list is not put on.
  expect(knownArchived(list, '/w/gone', true)).toEqual(list)
})

test('a project opened again is back on the wall, and keeps its zoom', () => {
  const list = [{ dir: '/w/a', openedAt: 'then', zoom: 0.5, archived: true as const }]
  expect(knownWith(list, '/w/a', AT)).toEqual([{ dir: '/w/a', openedAt: AT.toISOString(), zoom: 0.5 }])
})

test("configOf reads the chat's width, and leaves out one that is none", () => {
  expect(configOf({ projects: [], chatWidth: 460 }).chatWidth).toBe(460)
  for (const chatWidth of [undefined, null, '460', 12, 100_000, 460.5]) expect(configOf({ projects: [], chatWidth })).toEqual({ projects: [], theme: 'system' })
})

test("configOf reads how an item's columns are laid out, and leaves out what is none", () => {
  const file = { projects: [], panelsWidth: 300, foldedPanels: ['example/note/lines', 'no', 3, 'example/note/lines'], applies: 'folded' }
  expect(configOf(file)).toEqual({ projects: [], theme: 'system', panelsWidth: 300, foldedPanels: ['example/note/lines'], applies: 'folded' })
  for (const none of [{ panelsWidth: 12 }, { panelsWidth: '300' }, { foldedPanels: 'example/note/lines' }, { foldedPanels: [] }, { applies: 'shut' }]) {
    expect(configOf({ projects: [], ...none })).toEqual({ projects: [], theme: 'system' })
  }
})

// An earlier MOLDA kept whether the Map's words card was folded.
test('configOf reads an older config that holds a key it no longer has, and leaves the key out', () => {
  expect(configOf({ projects: [], chatWidth: 460, wordsFolded: true })).toEqual({ projects: [], theme: 'system', chatWidth: 460 })
})

test('configOf reads which kinds have their strip of builds open, and leaves out what is none', () => {
  const file = { projects: [], openStrips: ['example/note', 'no', 3, 'a/b/c', 'example/note'] }
  expect(configOf(file)).toEqual({ projects: [], theme: 'system', openStrips: ['example/note'] })
  for (const none of [{ openStrips: 'example/note' }, { openStrips: [] }]) expect(configOf({ projects: [], ...none })).toEqual({ projects: [], theme: 'system' })
})

test('configOf reads what the person chose of a 3D view, only what differs from the app\'s', () => {
  expect(configOf({ projects: [], display: { ground: 'plain', style: 'edges', others: 'hidden' } })).toEqual({ projects: [], theme: 'system', display: { ground: 'plain', others: 'hidden' } })
  // A value this MOLDA does not know is the app's, and the rest of the file stands.
  expect(configOf({ projects: [], chatWidth: 460, display: { ground: 'x', style: 'wireframe' } })).toEqual({ projects: [], theme: 'system', chatWidth: 460, display: { style: 'wireframe' } })
  for (const display of [undefined, null, 'plain', [], {}, { ground: 'floor', style: 'edges', others: 'ghosts' }, { ground: 3 }]) {
    expect(configOf({ projects: [], display })).toEqual({ projects: [], theme: 'system' })
  }
})

test("configOf reads the shelf's folder by its whole path, and leaves out what is none", () => {
  expect(configOf({ projects: [], shelf: '/srv/shelf' }).shelf).toBe('/srv/shelf')
  for (const shelf of [undefined, null, 'shelf', 12]) expect(configOf({ projects: [], shelf })).toEqual({ projects: [], theme: 'system' })
})

// It is written by hand and no setting writes it: one that were left out would be gone at the next save.
test('configOf keeps requireSandbox when it is true, and nothing else under that name', () => {
  expect(configOf({ projects: [], requireSandbox: true })).toEqual({ projects: [], theme: 'system', requireSandbox: true })
  for (const requireSandbox of [undefined, null, false, 'true', 1]) expect(configOf({ projects: [], requireSandbox })).toEqual({ projects: [], theme: 'system' })
})

test('configOf reads the theme, and one it does not know as system', () => {
  expect(configOf({ projects: [], theme: 'dark' }).theme).toBe('dark')
  expect(configOf({ projects: [], theme: 'light' }).theme).toBe('light')
  expect(configOf({ projects: [], theme: 'sepia' }).theme).toBe('system')
})

test("listed names each project as its molda.json does, and by its folder's name where that has none or cannot be read, through no link", async () => {
  const dir = temp()
  const file = (name: unknown): string => JSON.stringify({ format: 1, name, toolkits: [], items: [] })
  for (const one of ['named', 'none', 'broken', 'linked']) mkdirSync(join(dir, one))
  writeFileSync(join(dir, 'named', 'molda.json'), file('Desk lamp'))
  writeFileSync(join(dir, 'broken', 'molda.json'), 'not json')
  writeFileSync(join(dir, 'elsewhere.json'), file('From elsewhere'))
  symlinkSync(join(dir, 'elsewhere.json'), join(dir, 'linked', 'molda.json'))
  const list = ['named', 'none', 'broken', 'linked'].map((one) => ({ dir: join(dir, one), openedAt: one }))
  expect((await listed(list)).map((one) => one.name)).toEqual(['Desk lamp', 'none', 'broken', 'linked'])
})

test("configOf keeps where each toolkit's engine runs on this computer: 'container' alone, for any toolkit's id", () => {
  expect(configOf({ engineIn: { torn: 'container', gone: 'container' } })).toEqual({ projects: [], theme: 'system', engineIn: { torn: 'container', gone: 'container' } })
  expect(configOf({ engineIn: { a1: 'native', b2: true, Bad: 'container', c3: 'container' } })).toEqual({ projects: [], theme: 'system', engineIn: { c3: 'container' } })
  for (const bad of [{ engineIn: { a1: 'native' } }, { engineIn: 'container' }, { engineIn: ['container'] }, { engineIn: null }]) expect(configOf(bad)).toEqual({ projects: [], theme: 'system' })
})
