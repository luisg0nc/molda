// A toolkit bundles its own zod into its main module, and the host reads the shapes that copy made with its own: what
// the SDK's peer range promises is held here. The fixture is bundled as a toolkit is, once with the lowest zod the SDK
// takes and once with the newest, and each of what the host does with a shape is done to it.

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { KindDef, MainHost, ToolkitManifest } from '@molda/sdk'
import { build } from 'esbuild'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { toolsOver } from '../../test/mcp'
import { briefDesk, type BriefDeskDeps } from '../brief/desk'
import { Exporter } from '../exports/run'
import { Items } from '../items'
import { checkLines } from '../mcp/briefTools'
import { ToolRegistry } from '../mcp/registry'
import { Notices } from '../notices'
import { ProjectBook } from '../projectFile'
import { ToolCalls } from './calls'
import { activated, captureOptionsOf, checksOf, exportsOf, type HostParts, kindsOf, makeMainHost, release } from './mainHost'
import { ReadinessBook } from './readiness'

const HOST_DIR = resolve(__dirname, '../../..')
const FIXTURE = join(HOST_DIR, 'test/fixtures/zod-copy/main.mjs')

/** The versions, by the names `package.json` installs them under. The first is the lowest of the SDK's peer range. */
const COPIES = [
  ['the lowest the SDK takes', 'zod-lowest', '4.1.13'],
  ['the newest', 'zod-newest', '4.6.7']
] as const

const manifest: ToolkitManifest = {
  id: 'copy', name: 'Copy', version: '1.0.0', sdk: '^1.0.0', description: 'A fixture',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], views: [{ id: 'text', kind: 'note', name: 'Text' }], panels: []
}

interface Fixture {
  zodVersion: string
  ran: unknown[]
  activate(host: MainHost): void
  registerBadRefs(host: MainHost): void
}

describe.each(COPIES)('a toolkit whose bundle carries %s zod', (_which, alias, version) => {
  let root: string
  let fixture: Fixture
  let host: MainHost
  let parts: HostParts
  let project: ProjectInfo
  const registry = new ToolRegistry()
  const logged: string[] = []

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'molda-zod-')))
    const outfile = join(root, 'main.mjs')
    await build({ absWorkingDir: HOST_DIR, entryPoints: [FIXTURE], outfile, bundle: true, format: 'esm', platform: 'node', alias: { zod: alias }, logLevel: 'silent' })
    fixture = (await import(/* @vite-ignore */ pathToFileURL(outfile).href)) as Fixture
    mkdirSync(join(root, 'lamp'))
    project = { id: 'p000000000000', dir: join(root, 'lamp'), name: 'lamp' }
    // What registering and calling ask of the app, and no more.
    parts = {
      registry,
      readiness: new ReadinessBook(),
      domain: { remove: () => {} },
      ui: { remove: () => {} },
      jobs: { cancelOwner: () => {} },
      engines: { disposeOwner: async () => {} },
      calls: new ToolCalls(),
      project: (id: string) => (id === project.id ? project : undefined),
      switchedOn: () => true,
      log: (id: string, message: string) => logged.push(`${id}: ${message}`)
    } as unknown as HostParts
    host = makeMainHost(manifest, root, parts)
    fixture.activate(host)
    activated(manifest.id, parts)
  })

  afterAll(() => {
    release(manifest.id, parts)
    rmSync(root, { recursive: true, force: true })
  })

  it('carries that version, whatever the host has', () => {
    expect(fixture.zodVersion).toBe(version)
    // A copy of its own in the bundle, not an import of the host's.
    expect(readFileSync(join(root, 'main.mjs'), 'utf8')).not.toMatch(/from ["']zod/)
  })

  it('has its tool listed with all the shape says, and run with arguments its shape has read', async () => {
    const mcp = await toolsOver({ project: () => project, registry, instructions: () => '' }, project.id)
    try {
      const [tool] = await mcp.list()
      const schema = tool!.inputSchema as { properties: Record<string, Record<string, unknown>>; required?: string[]; additionalProperties?: unknown }
      expect(tool!.name).toBe('copy_shapes')
      expect(schema.additionalProperties).toBe(false)
      expect(schema.required).toEqual(['text'])
      expect(schema.properties.text).toMatchObject({ type: 'string', maxLength: 10, description: 'What to say' })
      expect(schema.properties.times).toMatchObject({ type: 'integer', minimum: 1, maximum: 5, default: 2, description: 'How often' })
      expect(schema.properties.style).toMatchObject({ enum: ['plain', 'list'] })
      expect(schema.properties.at).toMatchObject({ type: 'object', properties: { x: { type: 'number' }, y: { default: 0 } } })
      expect(schema.properties.tags).toMatchObject({ type: 'array', default: [] })
      expect(schema.properties.shout).toMatchObject({ type: 'string' })

      const answered = await mcp.result('copy_shapes', { text: 'hi', at: { x: 1 }, even: 4, shout: 'go' })
      expect(answered.isError ?? false).toBe(false)
      expect(fixture.ran.at(-1)).toEqual({ text: 'hi', times: 2, at: { x: 1, y: 0 }, tags: [], even: 4, shout: 'GO' })

      const before = fixture.ran.length
      for (const [wrong, names] of [
        [{ text: 'hi', more: 1 }, /more/],
        [{ text: 'far too long to say' }, /text/],
        [{ text: 'hi', times: 9 }, /times/],
        [{ text: 'hi', even: 3 }, /must be even/]
      ] as const) {
        const refused = await mcp.result('copy_shapes', wrong)
        expect(refused.isError).toBe(true)
        expect(refused.content.map((one) => one.text).join(' ')).toMatch(names)
      }
      expect(fixture.ran).toHaveLength(before)
    } finally {
      await mcp.close()
    }
  })

  it("has a new item's input told field by field, and read before `create`", async () => {
    const book = await ProjectBook.open(project, { notices: new Notices(() => {}), loadedToolkits: () => [manifest.id] })
    const state = {
      id: manifest.id, name: manifest.name, version: manifest.version, description: manifest.description, dir: root, builtIn: true,
      status: 'loaded' as const, items: manifest.items, dependsOn: [], tools: [], agents: [], agentProblems: [], readiness: { state: 'ready' as const, checks: [] }
    }
    const items = new Items({
      book: () => book,
      toolkits: { states: () => [state], loaded: () => [{ manifest, dir: root }] },
      kinds: (id): ReadonlyMap<string, KindDef> => kindsOf(id, parts),
      log: (id, message) => logged.push(`${id}: ${message}`)
    })
    expect(items.inputs(project, new Set([manifest.id]))).toEqual([
      { toolkit: 'copy', kind: 'note', fields: [{ name: 'title', description: 'Its title' }, { name: 'lines', description: 'How many lines' }] }
    ])
    const on = new Set([manifest.id])
    await items.create(project, { toolkit: 'copy', kind: 'note', id: 'todo', input: { title: 'Shopping' } }, on)
    expect(fixture.ran.at(-1)).toEqual({ title: 'Shopping', lines: 3 })
    await expect(items.create(project, { toolkit: 'copy', kind: 'note', id: 'other', input: { title: '' } }, on)).rejects.toThrow(/input of a new Note of Copy is wrong[\s\S]*title/)
    await expect(items.create(project, { toolkit: 'copy', kind: 'note', id: 'other', input: { title: 'x', more: 1 } }, on)).rejects.toThrow(/more/)
    expect(logged).toEqual([])
  })

  it("has its check's params told, its refs read through their wrappers, and the params read", async () => {
    const def = checksOf(manifest.id, parts).get('near')!
    expect(def.refs).toEqual(['at', 'also'])
    expect(() => fixture.registerBadRefs(host)).toThrow('refs names "mm"')
    const told = checkLines([{ toolkit: manifest.id, def }]).join('\n')
    expect(told).toContain('at (string)')
    expect(told).toContain('also (array, optional)')
    expect(told).toContain('mm (number, optional)')

    const added: unknown[] = []
    const desk = briefDesk({
      project: () => project,
      linkList: () => [],
      itemKind: () => ({ toolkit: manifest.id, kind: 'note' }),
      checks: () => [{ toolkit: manifest.id, def }],
      brief: { add: async (_id: string, entry: unknown) => (added.push(entry), { id: 'E1' }) },
      checker: { soon: () => {} }
    } as unknown as BriefDeskDeps)
    const entry = (params: Record<string, unknown>) =>
      desk.add(project.id, { kind: 'requirement', scope: { on: 'item', item: 'todo' }, text: 'Near', check: { test: 'toolkit', toolkit: manifest.id, check: 'near', params } })
    await entry({ at: 'todo/title', also: ['todo/body'] })
    expect(added).toHaveLength(1)
    await expect(entry({ at: 'todo/title', mm: -1 })).rejects.toThrow(/do not fit: mm/)
    await expect(entry({ at: 'todo/title', more: 1 })).rejects.toThrow(/more/)
    await expect(entry({})).rejects.toThrow(/do not fit: at/)
    expect(added).toHaveLength(1)
  })

  it("has a field drawn for each of its export's options, and the options read", () => {
    const held = exportsOf(manifest.id, parts).get('words')!
    expect(held.fields).toEqual([
      { name: 'capitals', label: 'In capitals', type: 'boolean', default: false },
      { name: 'times', label: 'Times', type: 'number', default: 2, integer: true, min: 1, max: 5 },
      { name: 'width', label: 'Width', type: 'number', default: 1.5 },
      { name: 'style', label: 'Style', type: 'enum', default: 'plain', values: ['plain', 'list'] }
    ])
    const exporter = new Exporter({} as ConstructorParameters<typeof Exporter>[0])
    expect(exporter.options(held, { times: 3 })).toEqual({ capitals: false, times: 3, width: 1.5, style: 'plain' })
    expect(() => exporter.options(held, { times: 9 })).toThrow(/times/)
    expect(() => exporter.options(held, { more: 1 })).toThrow(/more/)
  })

  it('has the shape of its capture options taken', () => {
    expect(Object.keys(captureOptionsOf(manifest.id, parts, 'note', 'text')!)).toEqual(['lines'])
  })
})
