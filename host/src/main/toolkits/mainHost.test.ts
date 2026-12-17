import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type BuildCause, type Frame, type MainHost,type RequirementCheckDef, type ToolDef, type ToolkitManifest } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { z } from 'zod'
import type { Entry } from '../../shared/brief'
import type { ProjectInfo } from '../../shared/project'
import { HostDomain } from '../hostDomain'
import { Jobs } from '../jobs'
import { ToolRegistry } from '../mcp/registry'
import { UiCalls } from '../uiCalls'
import type { Reply } from '../mcp/reply'
import { inBuild } from './asker'
import { Engines } from './engine'
import { Loader } from './loader'
import { locate } from './locate'
import { activated, cannotUse, captureOptionsOf, checkOf, checksOf, exportsOf, type HostParts, kindsOf, makeMainHost, release } from './mainHost'
import { librariesOf } from '../library/registry'
import { recognizersOf } from './hostParts/folders'
import { shelfKindsOf } from './hostParts/shelf'
import { ReadinessBook } from './readiness'
import { ToolCalls } from './calls'

const manifest: ToolkitManifest = {
  id: 'example', name: 'Example', version: '1.2.0', sdk: '^1.0.0', description: 'A fixture',
  items: [{ kind: 'note', name: 'Note' }], dependsOn: [], views: [{ id: 'text', kind: 'note', name: 'Text' }], panels: []
}

let root: string
let project: ProjectInfo
let parts: HostParts
let logged: string[]
/** What the host asked to have placed. */
let placed: Array<[string, string, Frame, string]>
/** What the window would be told of items whose content has changed. */
let changes: string[]
let host: MainHost
/** What the app was asked to picture and to show. */
let viewed: string[]
const picture = { data: new Uint8Array([1]), mimeType: 'image/png' as const, width: 1280, height: 800 }
/** What was asked of the project's builds. */
let buildCalls: string[]
/** The causes the app was asked builds with. */
let asked: Array<BuildCause | undefined>
const record = { item: 'todo', number: 1, status: 'ok' as const, startedAt: '', endedAt: '', verdict: 'Made.', problems: [], sources: {}, kept: false, counts: { error: 0, warning: 0, info: 0 } }
let dir: string

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda mainhost-')))
  dir = join(root, 'toolkit')
  await mkdir(dir)
  await mkdir(join(root, 'lamp'))
  project = { id: 'p000000000000', dir: join(root, 'lamp'), name: 'lamp' }
  logged = []
  changes = []
  buildCalls = []
  asked = []
  viewed = []
  parts = {
    builds: {
      latest: (item, most) => (buildCalls.push(`latest ${item} ${most}`), [record]),
      request: (item, why, cause) => void (buildCalls.push(`request ${item} ${why}`), asked.push(cause)),
      standing: (item) => (buildCalls.push(`standing ${item}`), { item, status: 'pending', number: 2, stale: true }),
      current: async (item, one) => (buildCalls.push(`current ${item} #${one.number}`), true),
      out: (item, number) => (buildCalls.push(`out ${item} #${number}`), number === 1 ? '/a/folder' : null),
      hold: async (item, fn) => (buildCalls.push(`hold ${item}`), fn(new AbortController().signal))
    },
    registry: new ToolRegistry(),
    readiness: new ReadinessBook(),
    domain: new HostDomain(),
    ui: new UiCalls({ name: (id) => id, project: () => project }),
    project: (id) => (id === project.id ? project : undefined),
    sceneChanged: (projectId, itemId) => changes.push(`${projectId} ${itemId}`),
    items: (open) => [
      { id: 'todo', toolkit: 'example', kind: 'note', dir: join(open.dir, 'todo') },
      { id: 'desk', toolkit: 'another', kind: 'drawing', dir: join(open.dir, 'desk') }
    ],
    engines: new Engines({ envs: () => join(root, 'envs') }),
    cacheOf: (id) => join(root, 'cache', 'toolkits', id),
    jobs: new Jobs(),
    calls: new ToolCalls(),
    viewing: {
      look: async (open, spec) => (viewed.push(`look ${open.id} ${spec.view}`), picture),
      show: async (open, spec, still) => {
        still()
        viewed.push(`show ${open.id} ${spec.view}`)
      }
    },
    switchedOn: () => true,
    itemFrame: (_open, itemId) => (itemId === 'todo' ? (placed.at(-1)?.[2] ?? null) : null),
    placeItem: async (open, itemId, frame, owner) => {
      if (itemId !== 'todo') throw new Error(`${itemId} is not an item of ${owner}`)
      placed.push([open.id, itemId, frame, owner])
    },
    log: (id, message) => logged.push(`${id}: ${message}`)
  }
  placed = []
  host = makeMainHost(manifest, dir, parts)
})

afterEach(async () => {
  await parts.engines.disposeAll()
  // A container that was just ended may still be writing its state here.
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

const echo = (run: ToolDef['run'] = (input) => ({ text: `You said: ${(input as { text: string }).text}` })): ToolDef => ({
  name: 'echo', description: 'Says it back', input: { text: z.string() }, run
})

const toolNames = (): string[] => parts.registry.list().map((t) => `${t.owner}_${t.name}`)

async function call(name = 'echo', input: unknown = { text: 'hi' }): Promise<Reply> {
  const tool = parts.registry.list().find((t) => t.name === name)
  if (!tool) throw new Error(`no tool ${name}`)
  return tool.run(input, project)
}
const said = async (name?: string): Promise<string> => (await call(name)).content.map((c) => ('text' in c ? c.text : `<${c.type}>`)).join('\n')

describe('the host a toolkit is handed', () => {
  test('says which toolkit it is', () => {
    expect(host.toolkit).toEqual({ id: 'example', dir, version: '1.2.0' })
  })

  describe('placing items', () => {
    const frame = { position: [1, 2, 3] as [number, number, number], rotation: [0, 0, 90] as [number, number, number] }

    test('items.place goes the way of item_place, saying whose the toolkit is, and items.frame asks where one stands', async () => {
      await host.items.place(project, 'todo', frame)
      expect(placed).toEqual([[project.id, 'todo', frame, 'example']])
      expect(host.items.frame(project, 'todo')).toEqual(frame)
      expect(host.items.frame(project, 'desk')).toBeNull()
    })

    test('items.place rejects as what places it does', async () => {
      await expect(host.items.place(project, 'desk', frame)).rejects.toThrow('desk is not an item of example')
    })

    test('a project that is not open is refused, and a released host says it is released', async () => {
      const closed = { ...project, id: 'p999' }
      await expect(host.items.place(closed, 'todo', frame)).rejects.toThrow('no project "p999" is open')
      expect(() => host.items.frame(closed, 'todo')).toThrow('no project "p999" is open')
      release('example', parts)
      await expect(host.items.place(project, 'todo', frame)).rejects.toThrow('has released the toolkit example')
      expect(() => host.items.frame(project, 'todo')).toThrow('has released the toolkit example')
      expect(placed).toEqual([])
    })
  })

  describe("a source of the toolkit's own item, read and changed for the person", () => {
    /** What the app was asked to read and write. */
    let done: string[]
    beforeEach(() => {
      done = []
      parts.sources = {
        read: async (item, kind, path) => (done.push(`read ${item.id} ${kind.kind} ${String(path)}`), { text: 'x', sha256: 'a'.repeat(64) }),
        write: async (open, item, kind, name, edit) => (done.push(`write ${open.id} ${item.id} ${kind.kind} ${name} ${JSON.stringify(edit)}`), { sha256: 'b'.repeat(64) })
      }
      host.items.registerKind({ kind: 'note', name: 'Note', sources: ['*.json'], build: async () => ({ ok: true, verdict: 'Made.' }) })
    })
    const edit = { path: 'a.json', text: '{}', was: 'a'.repeat(64) }
    const pressedCall = (pressed?: boolean) => parts.ui.call('example', 'write', null, pressed)

    test('readSource reads a source of its own item, whoever asks', async () => {
      expect(await host.items.readSource!(project, 'todo', 'a.json')).toEqual({ text: 'x', sha256: 'a'.repeat(64) })
      expect(done).toEqual(['read todo note a.json'])
    })

    test("writeSource is honoured in the toolkit's own UI handler that the person's press reached, while it runs", async () => {
      host.ui.handle('write', async () => host.items.writeSource!(project, 'todo', edit))
      expect(await pressedCall(true)).toEqual({ ok: true, value: { sha256: 'b'.repeat(64) } })
      expect(done).toEqual([`write ${project.id} todo note Example ${JSON.stringify(edit)}`])
    })

    test('writeSource hands the app a way to ask again, just before it writes, whether the press is still under way', async () => {
      let still: (() => boolean) | undefined
      parts.sources!.write = async (_open, _item, _kind, _name, _edit, pressed) => {
        still = pressed
        expect(pressed()).toBe(true)
        return { sha256: 'b'.repeat(64) }
      }
      host.ui.handle('write', async () => host.items.writeSource!(project, 'todo', edit))
      expect(await pressedCall(true)).toMatchObject({ ok: true })
      // The handler has answered: the press is over.
      expect(still?.()).toBe(false)
    })

    test('writeSource is refused in words from a call the window made outside a press, a tool, activate, a timer and what a call left behind', async () => {
      const words = "items.writeSource is for a change the person asked for with a press in Example's own panel"
      host.ui.handle('write', async () => host.items.writeSource!(project, 'todo', edit))
      expect(await pressedCall(false)).toMatchObject({ ok: false, problem: expect.stringContaining(words) })
      expect(await pressedCall()).toMatchObject({ ok: false, problem: expect.stringContaining(words) })

      // A tool's run.
      host.tools.register(echo(async () => (await host.items.writeSource!(project, 'todo', edit), { text: 'wrote' })))
      expect(await said()).toContain(words)

      // Not in any call, as activate and an engine's event are.
      await expect(host.items.writeSource!(project, 'todo', edit)).rejects.toThrow(words)

      // A timer set in a pressed handler, and what the handler left behind it.
      let late: Promise<unknown> = Promise.resolve()
      host.ui.handle('later', async () => {
        late = new Promise((resolve) => setTimeout(() => resolve(host.items.writeSource!(project, 'todo', edit).catch((e: Error) => e.message)), 0))
        return null
      })
      await parts.ui.call('example', 'later', null, true)
      expect(await late).toContain(words)
      expect(done).toEqual([])
    })

    test("writeSource is refused from another toolkit's pressed handler", async () => {
      const other = makeMainHost({ ...manifest, id: 'other', name: 'Other' }, dir, parts)
      other.ui.handle('write', async () => host.items.writeSource!(project, 'todo', edit))
      expect(await parts.ui.call('other', 'write', null, true)).toMatchObject({ ok: false, problem: expect.stringContaining("press in Example's own panel") })
      expect(done).toEqual([])
    })

    test("both refuse another toolkit's item, an unknown item, a kind with no sources and a project not open", async () => {
      host.ui.handle('write', async (body) => host.items.writeSource!((body as { project: typeof project }).project, (body as { item: string }).item, edit))
      const writes = (item: string, open: { id: string } = project) => parts.ui.call('example', 'write', { item, project: open }, true)
      await expect(host.items.readSource!(project, 'desk', 'a.json')).rejects.toThrow("desk is not Example's: a toolkit reads and changes the sources of its own items alone.")
      expect(await writes('desk')).toMatchObject({ problem: expect.stringContaining("desk is not Example's") })
      await expect(host.items.readSource!(project, 'nothing', 'a.json')).rejects.toThrow('The project lamp has no item "nothing".')
      expect(await writes('nothing')).toMatchObject({ problem: expect.stringContaining('has no item "nothing"') })
      await expect(host.items.readSource!({ ...project, id: 'p999' }, 'todo', 'a.json')).rejects.toThrow('no project "p999" is open')
      expect(await writes('todo', { id: 'p999' })).toMatchObject({ problem: expect.stringContaining('no project "p999" is open') })
      await expect(host.items.readSource!(project, '../x', 'a.json')).rejects.toThrow()
      expect(done).toEqual([])

      const bare = makeMainHost({ ...manifest, id: 'bare' }, dir, { ...parts, items: (open) => [{ id: 'todo', toolkit: 'bare', kind: 'note', dir: join(open.dir, 'todo') }] })
      bare.items.registerKind({ kind: 'note', name: 'Note', scene: async () => null })
      await expect(bare.items.readSource!(project, 'todo', 'a.json')).rejects.toThrow('todo is not built from sources')
    })

    test('a released host takes neither', async () => {
      release('example', parts)
      await expect(host.items.readSource!(project, 'todo', 'a.json')).rejects.toThrow('has released the toolkit example')
      await expect(host.items.writeSource!(project, 'todo', edit)).rejects.toThrow('has released the toolkit example')
    })
  })

  test('registerKind refuses a createInput that is no zod shape', () => {
    const kind = (createInput: unknown) => ({ kind: 'note', name: 'Note', createInput: createInput as never })
    for (const wrong of [z.object({ a: z.string() }), { a: 'string' }, 'a', null]) {
      expect(() => host.items.registerKind(kind(wrong))).toThrow("a kind's createInput is a zod shape")
    }
    expect(kindsOf('example', parts).size).toBe(0)
    expect(() => host.items.registerKind(kind({ a: z.string() }))).not.toThrow()
  })

  describe('registerKind and the members of 1.4', () => {
    const kind = (over: object) => ({ kind: 'note', name: 'Note', ...over }) as never

    test('drawsNothing is true alone, with no scene, and for a kind with a view of its own', () => {
      expect(() => host.items.registerKind(kind({ drawsNothing: true }))).not.toThrow()
      for (const wrong of [false, 'yes', 1, null]) {
        expect(() => host.items.registerKind(kind({ drawsNothing: wrong }))).toThrow("a kind's drawsNothing is true, or not there")
      }
      expect(() => host.items.registerKind(kind({ drawsNothing: true, scene: async () => null }))).toThrow('a kind that draws nothing has no scene')
      const bare = makeMainHost({ ...manifest, id: 'bare', views: [] }, dir, parts)
      expect(() => bare.items.registerKind(kind({ drawsNothing: true }))).toThrow('a kind that draws nothing needs a view of its own in toolkit.json')
      expect(() => bare.items.registerKind(kind({}))).not.toThrow()
    })

    test('needs and cardLine are functions', () => {
      expect(() => host.items.registerKind(kind({ needs: async () => [], cardLine: () => null }))).not.toThrow()
      for (const wrong of ['a', {}, null, true]) {
        expect(() => host.items.registerKind(kind({ needs: wrong }))).toThrow("a kind's needs is a function")
        expect(() => host.items.registerKind(kind({ cardLine: wrong }))).toThrow("a kind's cardLine is a function")
      }
    })
  })

  describe('the sizes of 1.5', () => {
    const kind = (over: object) => ({ kind: 'note', name: 'Note', ...over }) as never
    const check = { id: 'gap', kind: 'note', name: 'Gap', description: 'A fixture', input: { mm: z.number() }, run: async () => ({ state: 'passing' as const, words: 'Passing' }) }
    const size = { measure: 'distance' as const, a: { ref: 'todo/a' }, b: { ref: 'todo/b' }, value: 30, exact: false }

    test("a kind's surface is a function, or not there", () => {
      for (const wrong of ['a', {}, null, true]) {
        expect(() => host.items.registerKind(kind({ surface: wrong }))).toThrow("a kind's surface is a function")
      }
      expect(() => host.items.registerKind(kind({ surface: async () => null }))).not.toThrow()
    })

    test("a check's fromSize is held with it, and is called as its own definition's", () => {
      const def = { ...check, mm: 4, fromSize(this: { mm: number }, _size: unknown, held: { target: number }) { return { mm: held.target + this.mm } } }
      host.brief.registerCheck(def as never)
      expect(checkOf('example', parts, 'gap')!.fromSize!(size, { target: 30 })).toEqual({ mm: 34 })
    })

    test('a check with none is held with none', () => {
      host.brief.registerCheck(check)
      expect(checkOf('example', parts, 'gap')).not.toHaveProperty('fromSize')
    })

    test('a fromSize that is no function refuses the check', () => {
      expect(() => host.brief.registerCheck({ ...check, fromSize: {} } as never)).toThrow("the check gap's fromSize is a function")
      expect(checksOf('example', parts).size).toBe(0)
    })

    test('a toolkit that is released has its faces dropped', () => {
      const released: string[] = []
      const withDesk = { ...parts, sizes: { release: (id: string) => void released.push(id) } }
      makeMainHost(manifest, dir, withDesk)
      release('example', withDesk)
      expect(released).toEqual(['example'])
    })
  })

  describe('items.needs', () => {
    const answer = { build: 3, needs: [{ key: 'a', group: 'buy' as const, count: 1, name: 'A' }] }

    test('asks the desk of the open project, and rejects as get does for a project that is not open', async () => {
      const asked: unknown[] = []
      const desk = { ask: async (...args: unknown[]) => (asked.push(args), answer), release: () => undefined }
      const withDesk = makeMainHost(manifest, dir, { ...parts, needs: desk as never })
      expect(await withDesk.items.needs!(project, 'todo', 2)).toEqual(answer)
      expect(asked).toEqual([[project, 'todo', 2]])
      await expect(withDesk.items.needs!({ ...project, id: 'p999' }, 'todo')).rejects.toThrow('no project "p999" is open')
    })

    test('without a desk it is not answered yet, and a released host says it is released', async () => {
      await expect(host.items.needs!(project, 'todo')).rejects.toThrow('answers no needs yet.')
      const desk = { ask: async () => answer, release: () => undefined }
      const own = { ...parts, needs: desk as never }
      const withDesk = makeMainHost(manifest, dir, own)
      release('example', own)
      await expect(withDesk.items.needs!(project, 'todo')).rejects.toThrow('has released the toolkit example')
    })

    test("a toolkit's release is told to the desk", () => {
      const released: string[] = []
      const own = { ...parts, needs: { ask: async () => null, release: (id: string) => void released.push(id) } }
      makeMainHost(manifest, dir, own)
      release('example', own)
      expect(released).toEqual(['example'])
    })
  })

  describe('items.cardChanged', () => {
    const asked: string[] = []
    let withLines: MainHost
    beforeEach(() => {
      asked.length = 0
      const own = { ...parts, cardLines: { ask: (projectId: string, itemId: string) => void asked.push(`${projectId} ${itemId}`), release: () => undefined } }
      withLines = makeMainHost(manifest, dir, own)
    })

    test("asks the desk again for one of the toolkit's own items whose kind has a cardLine", () => {
      withLines.items.registerKind({ kind: 'note', name: 'Note', cardLine: () => 'x' })
      withLines.items.cardChanged!(project, 'todo')
      expect(asked).toEqual([`${project.id} todo`])
    })

    test('refuses a project that is not open, an item that is not there, another toolkit\'s item and a kind with no cardLine', () => {
      withLines.items.registerKind({ kind: 'note', name: 'Note', cardLine: () => 'x' })
      expect(() => withLines.items.cardChanged!({ ...project, id: 'p999' }, 'todo')).toThrow('no project "p999" is open')
      expect(() => withLines.items.cardChanged!(project, 'nothing')).toThrow('has no item "nothing"')
      expect(() => withLines.items.cardChanged!(project, 'desk')).toThrow("desk is not Example's: a toolkit has the line of its own items asked again.")
      const plain = makeMainHost(manifest, dir, { ...parts, cardLines: { ask: () => undefined, release: () => undefined } })
      plain.items.registerKind({ kind: 'note', name: 'Note' })
      expect(() => plain.items.cardChanged!(project, 'todo')).toThrow('has no card line')
      expect(asked).toEqual([])
    })

    test('says that the app answers none yet without a desk, and a released host says it is released', () => {
      host.items.registerKind({ kind: 'note', name: 'Note', cardLine: () => 'x' })
      expect(() => host.items.cardChanged!(project, 'todo')).toThrow('answers no card lines yet.')
      const own = { ...parts, cardLines: { ask: () => undefined, release: () => undefined } }
      const released = makeMainHost(manifest, dir, own)
      release('example', own)
      expect(() => released.items.cardChanged!(project, 'todo')).toThrow('has released the toolkit example')
    })

    test("a toolkit's release is told to the desk", () => {
      const gone: string[] = []
      const own = { ...parts, cardLines: { ask: () => undefined, release: (id: string) => void gone.push(id) } }
      makeMainHost(manifest, dir, own)
      release('example', own)
      expect(gone).toEqual(['example'])
    })
  })

  describe('registerKind and a createPick', () => {
    const pick = { key: 'source', title: 'A file', extensions: ['txt'] }
    const kind = (over: Record<string, unknown>) => ({ kind: 'note', name: 'Note', ...over }) as never

    test('takes one on a kind whose shape has that field as a string, required or not', () => {
      expect(() => host.items.registerKind(kind({ createInput: { source: z.string() }, createPick: pick }))).not.toThrow()
      expect(() => host.items.registerKind(kind({ createInput: { source: z.string().optional(), more: z.number().default(1) }, createPick: pick }))).not.toThrow()
      expect(() => host.items.registerKind(kind({ createInput: { source: z.string().min(1).transform((s) => s.trim()) }, createPick: { ...pick, extensions: [] } }))).not.toThrow()
    })

    test('is refused without a createInput, with a key the shape lacks, or with a key that is no string', () => {
      expect(() => host.items.registerKind(kind({ createPick: pick }))).toThrow("a kind's createPick needs a createInput")
      expect(() => host.items.registerKind(kind({ createInput: { other: z.string() }, createPick: pick }))).toThrow('a field "source"')
      expect(() => host.items.registerKind(kind({ createInput: { source: z.number() }, createPick: pick }))).toThrow('a field "source" that is a string')
      expect(kindsOf('example', parts).size).toBe(0)
    })

    test('is refused when it is not { key, title, extensions } as a pick of items.create is', () => {
      const input = { source: z.string() }
      for (const wrong of [null, 'source', { key: 'source' }, { ...pick, extensions: ['.txt'] }, { ...pick, title: '' }, { ...pick, extensions: 'txt' }]) {
        expect(() => host.items.registerKind(kind({ createInput: input, createPick: wrong }))).toThrow("a kind's createPick")
      }
      expect(kindsOf('example', parts).size).toBe(0)
    })
  })

  describe('shelf kinds', () => {
    const snippet = { kind: 'snippet', name: 'Snippet', into: ['note'], read: async () => null, place: () => 'shelf' }

    test('are held by their names until the toolkit is released', () => {
      host.shelf.registerKind(snippet)
      expect([...shelfKindsOf('example', parts).keys()]).toEqual(['snippet'])
      release('example', parts)
      expect(shelfKindsOf('example', parts).size).toBe(0)
      expect(() => host.shelf.registerKind(snippet)).toThrow('has released the toolkit example')
    })

    test('carry a preview, which is called as the kind has it', async () => {
      const seen: unknown[] = []
      host.shelf.registerKind({ ...snippet, preview: async function (this: unknown, dir: string, out: string) { seen.push(this === undefined ? 'none' : 'own', dir, out); return null } })
      const kind = shelfKindsOf('example', parts).get('snippet')!
      expect(await kind.preview!('/d', '/o', new AbortController().signal)).toBeNull()
      expect(seen).toEqual(['own', '/d', '/o'])
      expect(shelfKindsOf('example', parts).get('snippet')).toBe(kind)
    })

    test('with a preview that is no function are refused, and a kind with none has none', () => {
      expect(() => host.shelf.registerKind({ ...snippet, preview: 'draw' as never })).toThrow('a preview that is not a function')
      host.shelf.registerKind(snippet)
      expect(shelfKindsOf('example', parts).get('snippet')!.preview).toBeUndefined()
    })

    test.each([
      ['a name that is none', { kind: 'My Snippet' }, 'is no name of a shelf kind'],
      ['no name to read', { name: '' }, 'needs a name'],
      ["a kind of item that is not the toolkit's", { into: ['sheet'] }, 'toolkit.json does not list the item kind "sheet"'],
      ['no kind of item', { into: [] }, 'goes into'],
      ['no read', { read: undefined }, 'a read and a place'],
      ['no place', { place: 'shelf' }, 'a read and a place']
    ])('with %s are refused', (_what, over, why) => {
      expect(() => host.shelf.registerKind({ ...snippet, ...(over as object) })).toThrow(why)
      expect(shelfKindsOf('example', parts).size).toBe(0)
    })

    test('are registered once for each name', () => {
      host.shelf.registerKind(snippet)
      expect(() => host.shelf.registerKind(snippet)).toThrow('is called once for "snippet"')
    })
  })

  describe('libraries', () => {
    const screws = { id: 'screws', name: 'Screws', search: async () => ({ entries: [] }), describe: async () => ({ words: 'w', use: 'u' }) }

    test('are held by their ids until the toolkit is released, and are called as their own', async () => {
      const seen: string[] = []
      host.library.register({ ...screws, search: async function (this: unknown) { seen.push(this === undefined ? 'none' : 'own'); return { entries: [] } } })
      const held = librariesOf('example', parts).get('screws')!
      expect([...librariesOf('example', parts).keys()]).toEqual(['screws'])
      await held.search('', { limit: 50, signal: new AbortController().signal })
      expect(seen).toEqual(['own'])
      expect(held.preview).toBeUndefined()
      release('example', parts)
      expect(librariesOf('example', parts).size).toBe(0)
      expect(() => host.library.register(screws)).toThrow('has released the toolkit example')
    })

    test('with a preview carry it', () => {
      host.library.register({ ...screws, preview: async () => null })
      expect(librariesOf('example', parts).get('screws')!.preview).toBeTypeOf('function')
    })

    test.each([
      ['a bad id', { id: 'My Screws' }, 'is no id of a library'],
      ['no name', { name: ' ' }, 'needs a name'],
      ['no search', { search: undefined }, 'needs a search and a describe'],
      ['no describe', { describe: 'x' }, 'needs a search and a describe'],
      ['a preview that is none', { preview: 'draw' }, 'a preview that is not a function'],
      ['needs that are no ids', { needs: 'index' }, 'needs is a list of check ids']
    ])('with %s are refused', (_what, over, why) => {
      expect(() => host.library.register({ ...screws, ...(over as object) } as never)).toThrow(why)
      expect(librariesOf('example', parts).size).toBe(0)
    })

    test('are registered once for each id, and at most eight to a toolkit', () => {
      host.library.register(screws)
      expect(() => host.library.register(screws)).toThrow('is called once for "screws"')
      for (let n = 2; n <= 8; n++) host.library.register({ ...screws, id: `l${n}` })
      expect(() => host.library.register({ ...screws, id: 'ninth' })).toThrow('at most 8 libraries')
      expect(librariesOf('example', parts).size).toBe(8)
    })

    test('may need only the optional checks of the toolkit, as a tool does: held when `activate` returns', () => {
      host.readiness.register(async () => [], { optional: ['index'] })
      host.library.register({ ...screws, needs: ['index'] })
      host.library.register({ ...screws, id: 'nuts', needs: ['base'] })
      expect(() => activated('example', parts)).toThrow('the library nuts needs the check "base", which is not among the optional checks of Example')
    })

    test('cannot be used while a check it needs fails, in the words a refused tool call has; the others can', async () => {
      let ok = false
      host.readiness.register(async () => [{ id: 'index', label: 'The index is not made', ok, fix: 'Make the index.' }], { optional: ['index'] })
      host.library.register({ ...screws, needs: ['index'] })
      host.library.register({ ...screws, id: 'nuts' })
      activated('example', parts)
      await parts.readiness.run('example')
      const held = librariesOf('example', parts)
      expect(cannotUse('The library Screws', held.get('screws')!.needs, parts.readiness, 'example', 'Example')).toBe("The library Screws can't run: The index is not made. Make the index.")
      expect(cannotUse('The library Nuts', held.get('nuts')!.needs, parts.readiness, 'example', 'Example')).toBeNull()
      ok = true
      await parts.readiness.run('example')
      expect(cannotUse('The library Screws', held.get('screws')!.needs, parts.readiness, 'example', 'Example')).toBeNull()
    })

    test('cannot be used while the toolkit is not ready, whatever it needs', async () => {
      host.readiness.register(async () => [{ id: 'base', label: 'The base is not here', ok: false, fix: 'Fetch the base.' }])
      host.library.register(screws)
      activated('example', parts)
      await parts.readiness.run('example')
      expect(cannotUse('The library Screws', [], parts.readiness, 'example', 'Example')).toBe('Example is not ready: The base is not here. Fetch the base.')
    })

    test('after `activate`, a library that needs a check that is not optional is refused at once', () => {
      host.readiness.register(async () => [], { optional: ['index'] })
      activated('example', parts)
      expect(() => host.library.register({ ...screws, needs: ['base'] })).toThrow('which is not among the optional checks')
      host.library.register({ ...screws, needs: ['index'] })
      expect(librariesOf('example', parts).get('screws')!.needs).toEqual(['index'])
    })
  })

  describe('the recognizer of folders', () => {
    test("is held with the toolkit's name and kinds until it is released", async () => {
      const seen: string[] = []
      host.folders.recognize(async (folder) => (seen.push(folder), null))
      const [one] = recognizersOf(parts)
      expect(one).toMatchObject({ toolkit: 'example', name: 'Example', kinds: [{ kind: 'note', name: 'Note' }] })
      await one!.recognize('/a/folder', { signal: new AbortController().signal })
      expect(seen).toEqual(['/a/folder'])
      release('example', parts)
      expect(recognizersOf(parts)).toEqual([])
      expect(() => host.folders.recognize(async () => null)).toThrow('has released the toolkit example')
    })

    test('is registered once, and is a function', () => {
      expect(() => host.folders.recognize('no' as never)).toThrow('takes a function')
      host.folders.recognize(async () => null)
      expect(() => host.folders.recognize(async () => null)).toThrow('folders.recognize is called once')
    })
  })

  describe("a requirement check's refs", () => {
    const input = {
      a: z.string(),
      b: z.string().optional(),
      many: z.array(z.string()).default([]),
      maybe: z.array(z.string()).nullable(),
      size: z.number(),
      sizes: z.array(z.number()),
      nested: z.array(z.array(z.string())),
      one: z.object({ ref: z.string() })
    }
    const register = (refs: unknown): void =>
      host.brief.registerCheck({ id: 'near', kind: 'note', name: 'Near', description: 'A fixture', input, refs: refs as string[], run: async () => ({ state: 'passing', words: 'Passing' }) })

    test('name keys of its input that are a ref or a list of refs, optional ones too, and are held with it', () => {
      register(['a', 'b', 'many', 'maybe'])
      expect(checkOf('example', parts, 'near')?.refs).toEqual(['a', 'b', 'many', 'maybe'])
    })

    test.each(['nope', 'size', 'sizes', 'nested', 'one', 'toString'])('refuse "%s", and the check is not registered', (key) => {
      expect(() => register(['a', key])).toThrow(new Error(`refs names "${key}", which the input of near does not have as a ref or a list of refs`))
      expect(checkOf('example', parts, 'near')).toBeUndefined()
    })

    test('are a list of keys', () => {
      expect(() => register('a')).toThrow('refs is a list of keys of the input')
      expect(() => register([1])).toThrow('refs is a list of keys of the input')
      expect(checkOf('example', parts, 'near')).toBeUndefined()
    })
  })

  describe('scene.look and scene.show', () => {
    const NONE = 'scene.show is for a tool call of the session: example has none running.'

    test('look asks the app for a picture of the open project, in a call or out of one', async () => {
      await expect(host.scene.look(project, { view: 'todo' })).resolves.toBe(picture)
      expect(viewed).toEqual([`look ${project.id} todo`])
      await expect(host.scene.look({ ...project, id: 'p-other' }, { view: 'todo' })).rejects.toThrow('MOLDA has no view to give: no project "p-other" is open.')
      release('example', parts)
      await expect(host.scene.look(project, { view: 'todo' })).rejects.toThrow('has released the toolkit example')
    })

    test("show is refused with no call of one of the toolkit's tools running, and shows nothing", async () => {
      await expect(host.scene.show(project, { view: 'todo' })).rejects.toThrow(new Error(NONE))
      // A check the app runs is no call of the session's.
      host.brief.registerCheck({
        id: 'shows', kind: 'note', name: 'Shows', description: 'A fixture', input: {},
        run: async () => {
          await host.scene.show(project, { view: 'todo' })
          return { state: 'passing', words: 'Passing' }
        }
      })
      const run = checkOf('example', parts, 'shows')!.run
      await expect(run({ id: 'todo' } as never, {}, { project, signal: new AbortController().signal } as never)).rejects.toThrow(new Error(NONE))
      expect(viewed).toEqual([])
    })

    test('show inside a call of a tool of its own is taken to the app, and once the call is over it is refused again', async () => {
      host.tools.register(echo(async () => (await host.scene.show(project, { view: 'todo' }), { text: 'Shown.' })))
      await expect(call()).resolves.toMatchObject({ content: [{ text: 'Shown.' }] })
      expect(viewed).toEqual([`show ${project.id} todo`])
      await expect(host.scene.show(project, { view: 'todo' })).rejects.toThrow(new Error(NONE))
    })
  })

  describe('brief', () => {
    const check: RequirementCheckDef = {
      id: 'says-words', kind: 'note', name: 'Says words', description: 'A fixture', input: { words: z.string() },
      run: async () => ({ state: 'passing', words: 'Passing' })
    }
    const build = { number: 1, out: '/a/folder' }
    const todo = { id: 'todo', toolkit: 'example', kind: 'note', dir: '/projects/lamp/todo' }
    /** The check as the app runs it, with a signal of the app's own; the toolkit's `run` keeps the one it is handed. */
    const running = () => {
      const handed: AbortSignal[] = []
      let end!: () => void
      host.brief.registerCheck({
        ...check,
        run: (_item, _params, ctx) => (handed.push(ctx.signal), new Promise((done) => (end = () => done({ state: 'passing', words: 'Passing' }))))
      })
      const outer = new AbortController()
      const answer = checkOf('example', parts, 'says-words')!.run(todo, {}, { project, build, signal: outer.signal })
      return { handed, outer, answer, end: () => end() }
    }

    test('a check that is registered is the app’s to run, with what the toolkit gave it, until the toolkit is released', async () => {
      const seen: unknown[] = []
      host.brief.registerCheck({ ...check, run: async (item, params, ctx) => (seen.push([item, params, ctx]), { state: 'failing', words: 'No' }) })
      const found = checkOf('example', parts, 'says-words')!
      expect(found).toMatchObject({ id: 'says-words', kind: 'note', name: 'Says words', description: 'A fixture', input: check.input })
      expect([...checksOf('example', parts).keys()]).toEqual(['says-words'])
      expect(await found.run(todo, { words: 'x' }, { project, build, signal: new AbortController().signal })).toEqual({ state: 'failing', words: 'No' })
      expect(seen).toEqual([[todo, { words: 'x' }, { project, build, signal: expect.any(AbortSignal) }]])
      expect(checkOf('example', parts, 'other')).toBeUndefined()
      release('example', parts)
      expect(checkOf('example', parts, 'says-words')).toBeUndefined()
      expect(() => host.brief.registerCheck(check)).toThrow('has released the toolkit example')
      expect(() => host.brief.list(project, 'todo')).toThrow('has released the toolkit example')
      expect(() => host.brief.checkAgain(project, 'todo')).toThrow('has released the toolkit example')
    })

    test.each<[string, Partial<Record<keyof RequirementCheckDef, unknown>>, string]>([
      ['an id of another shape', { id: 'Says_words' }, '"Says_words" is no id of a check: small letters, digits and hyphens, a letter first'],
      ['a kind the manifest does not list', { kind: 'drawing' }, 'toolkit.json does not list the item kind "drawing"'],
      ['no name', { name: '' }, 'the check says-words needs a name, a description and a run'],
      ['no description', { description: undefined }, 'the check says-words needs a name, a description and a run'],
      ['no run', { run: undefined }, 'the check says-words needs a name, a description and a run'],
      ['an input that is no shape', { input: z.object({}) }, "the check says-words's input is a zod shape, and it was given something else"]
    ])('refuses a check with %s', (_what, over, why) => {
      expect(() => host.brief.registerCheck({ ...check, ...over } as never)).toThrow(why)
      expect(checksOf('example', parts).size).toBe(0)
    })

    test('refuses an id twice', () => {
      host.brief.registerCheck(check)
      expect(() => host.brief.registerCheck(check)).toThrow('brief.registerCheck is called once for "says-words"')
    })

    test.each<[string, (outer: AbortController) => void]>([
      ['the app aborts its own', (outer) => outer.abort()],
      ['the toolkit is released', () => release('example', parts)],
      ['the project closes', () => parts.calls.cancelProject(project.id)],
      ['the toolkit is switched off in the project', () => parts.calls.keepOwners(project.id, () => false)]
    ])("a run's signal aborts when %s", (_what, stop) => {
      const { handed, outer } = running()
      expect(handed[0].aborted).toBe(false)
      stop(outer)
      expect(handed[0].aborted).toBe(true)
    })

    test('a run that has answered hears of nothing after', async () => {
      const { handed, answer, end } = running()
      end()
      await answer
      parts.calls.cancelProject(project.id)
      expect(handed[0].aborted).toBe(false)
    })

    test('without the brief, what asks of it is not there yet, and says so', () => {
      expect(() => host.brief.list(project, 'todo')).toThrow('not yet')
      expect(() => host.brief.checkAgain(project, 'todo')).toThrow('not yet')
    })

    test("list hands the entries of the item and of its links, oldest first, without what is the host's", () => {
      const entry = (id: string, scope: Entry['scope'], more: Partial<Entry> = {}): Entry => ({ id, kind: 'decision', scope, text: id, by: 'agent', madeAt: '2026-01-01T00:00:00.000Z', ...more })
      const entries: Entry[] = [
        entry('E1', { on: 'link', link: 'desk-todo' }, { turn: { prompt: 'p' }, was: [{ text: 'before', at: 'then' }], from: { by: 'agent', at: 'then' } }),
        entry('E2', { on: 'project' }),
        entry('E3', { on: 'item', item: 'desk' }),
        entry('E4', { on: 'item', item: 'todo' }, { kind: 'question', question: { options: ['a', 'b'], multi: false, state: 'answered', answer: 'a', answeredAt: 'then', where: 'chat' } }),
        entry('E5', { on: 'link', link: 'todo-lid' }),
        entry('E6', { on: 'link', link: 'desk-lid' }),
        entry('E7', { on: 'link', link: 'gone' })
      ]
      const asked: string[] = []
      parts.brief = {
        list: (projectId) => (asked.push(projectId), entries),
        links: () => [{ id: 'desk-todo', a: 'desk', b: 'todo' }, { id: 'todo-lid', a: 'todo', b: 'lid' }, { id: 'desk-lid', a: 'desk', b: 'lid' }],
        checkAgain: () => {}
      }
      const got = host.brief.list(project, 'todo')
      expect(got.map((one) => one.id)).toEqual(['E1', 'E4', 'E5'])
      expect(Object.keys(got[0])).toEqual(['id', 'kind', 'scope', 'text', 'by', 'madeAt'])
      expect(got[1].question).toEqual({ options: ['a', 'b'], multi: false, state: 'answered', answer: 'a' })
      got[0].scope = { on: 'project' }
      expect(entries[0].scope).toEqual({ on: 'link', link: 'desk-todo' })
      expect(asked).toEqual([project.id])
    })

    test('list refuses a project that is not open, an item that is not there and what is no item id', () => {
      parts.brief = { list: () => [], links: () => [], checkAgain: () => {} }
      expect(() => host.brief.list({ ...project, id: 'other' }, 'todo')).toThrow('has no brief to give: no project "other" is open')
      expect(() => host.brief.list(project, 'lid')).toThrow('The project lamp has no item "lid".')
      expect(() => host.brief.list(project, '../x')).toThrow('is not an item id')
    })

    test('checkAgain is passed on for an item of the open project; for a project that is not open it is only logged', () => {
      const asked: string[] = []
      parts.brief = { list: () => [], links: () => [], checkAgain: (open, item) => asked.push(`${open.id} ${item}`) }
      host.brief.checkAgain(project, 'todo')
      expect(asked).toEqual([`${project.id} todo`])
      host.brief.checkAgain({ ...project, id: 'other' }, 'todo')
      expect(logged).toEqual(['example: brief.checkAgain of "todo" is not passed on: no project "other" is open'])
      expect(() => host.brief.checkAgain(project, 'lid')).toThrow('has no item "lid"')
      expect(asked).toHaveLength(1)
    })
  })

  test('a registered tool is in the registry as <id>_<name> and runs with the project', async () => {
    let got: unknown
    host.tools.register({ ...echo(), alwaysLoad: true, run: (input, ctx) => ((got = [input, ctx]), { text: 'done' }) })
    expect(toolNames()).toEqual(['example_echo'])
    expect(parts.registry.list()[0]).toMatchObject({ description: 'Says it back', alwaysLoad: true })
    expect(await call()).toEqual({ content: [{ type: 'text', text: 'done' }] })
    expect(got).toEqual([{ text: 'hi' }, { project, signal: expect.any(AbortSignal) }])
  })

  test('a tool the registry will not take is refused to the toolkit', () => {
    expect(() => host.tools.register({ ...echo(), name: 'Bad Name' })).toThrow(/is no tool name/)
  })

  test('a reply with refused is a refusal, and images go with the text', async () => {
    host.tools.register(echo(() => ({ text: 'not that', refused: true })))
    expect(await call()).toEqual({ content: [{ type: 'text', text: 'not that' }], isError: true })
    host.tools.register({ ...echo(() => ({ text: 'see', images: [{ data: new Uint8Array([1, 2, 3]), mimeType: 'image/png' }] })), name: 'show' })
    expect(await call('show')).toEqual({ content: [{ type: 'text', text: 'see' }, { type: 'image', data: 'AQID', mimeType: 'image/png' }] })
  })

  test('a tool that throws is answered as a refusal with its message', async () => {
    host.tools.register(echo(() => {
      throw new Error('boom')
    }))
    expect(await call()).toEqual({ content: [{ type: 'text', text: 'boom' }], isError: true })
    host.tools.register({ ...echo(async () => Promise.reject('just words')), name: 'later' })
    expect(await said('later')).toBe('just words')
  })

  test('a tool that returns undefined is answered "example_echo gave no answer MOLDA could read."', async () => {
    host.tools.register(echo(() => undefined as never))
    expect(await call()).toEqual({ content: [{ type: 'text', text: 'example_echo gave no answer MOLDA could read.' }], isError: true })
  })

  test.each([
    ['a text that is no string', { text: 4 }],
    ['a bare string', 'done'],
    ['images that are no list', { text: 'a', images: 'b' }],
    ['an image with no bytes', { text: 'a', images: [{ mimeType: 'image/png' }] }],
    ['an image of another kind', { text: 'a', images: [{ data: new Uint8Array(), mimeType: 'text/html' }] }]
  ])('a tool that answers %s gave no answer MOLDA could read', async (_what, answer) => {
    host.tools.register(echo(() => answer as never))
    expect(await said()).toBe('example_echo gave no answer MOLDA could read.')
    expect((await call()).isError).toBe(true)
  })

  test('a tool of a toolkit that is not ready is refused with the first failed check and its fix, and is not run', async () => {
    let ran = 0
    host.tools.register(echo(() => ((ran += 1), { text: 'ran' })))
    host.readiness.register(async () => [
      { id: 'node', label: 'Node is here', ok: true },
      { id: 'uv', label: 'uv was not found', ok: false, fix: 'Install uv, then check again.' },
      { id: 'other', label: 'Another', ok: false }
    ])
    await parts.readiness.run('example')
    const reply = await call()
    expect(reply.isError).toBe(true)
    expect(reply.content).toEqual([{ type: 'text', text: 'Example is not ready: uv was not found. Install uv, then check again.' }])
    expect(ran).toBe(0)
  })

  const make = { id: 'make', label: 'Make it now' }
  const STEP = 'It is a first-run step that has not been done, with nothing to repair: ask the person to press "Make it now" in MOLDA\'s Toolkits room.'

  test('of a toolkit that is not set up yet, the refusal says so and names the button to press', async () => {
    host.tools.register(echo())
    host.readiness.register(async () => [
      { id: 'base', label: 'The base is not made', ok: false, fix: 'It takes a while.', setup: true, action: make },
      { id: 'second', label: 'The second cannot be judged', ok: false, fix: 'Nothing to do for it.', waitsFor: 'base' }
    ])
    await parts.readiness.run('example')
    expect(await said()).toBe(`Example is not set up yet: The base is not made. It takes a while. ${STEP}`)
    expect((await call()).isError).toBe(true)
  })

  test('a refusal behind a waiting check gives the label and fix at the end of its chain', async () => {
    host.tools.register(echo())
    host.readiness.register(async () => [
      { id: 'third', label: 'The third cannot be judged', ok: false, fix: 'Not this.', waitsFor: 'second' },
      { id: 'second', label: 'The second cannot be judged', ok: false, waitsFor: 'base' },
      { id: 'base', label: 'The base was not found', ok: false, fix: 'Install the base.' }
    ])
    await parts.readiness.run('example')
    expect(await said()).toBe('Example is not ready: The base was not found. Install the base.')
  })

  test('with no fix, and with a check that did not answer, the refusal ends at the label', async () => {
    host.tools.register(echo())
    host.readiness.register(async () => {
      throw new Error('the probe broke.')
    })
    await parts.readiness.run('example')
    expect(await said()).toBe('Example is not ready: the probe broke.')
  })

  test('a tool runs while the checks have not said otherwise', async () => {
    host.tools.register(echo())
    host.readiness.register(() => new Promise(() => {}))
    expect(await said()).toBe('You said: hi')
    void parts.readiness.run('example')
    expect(await said()).toBe('You said: hi')
  })

  test('registerKind refuses a kind the manifest does not list', () => {
    expect(() => host.items.registerKind({ kind: 'note', name: 'Note' })).not.toThrow()
    expect(() => host.items.registerKind({ kind: 'drawing', name: 'Drawing' })).toThrow('toolkit.json does not list the item kind "drawing"')
  })

  test('registerKind keeps the whole kind, by toolkit, until the toolkit is released', () => {
    const kind = { kind: 'note', name: 'Note', describe: () => ({ label: 'A note', line: 'One note' }) }
    expect(kindsOf('example', parts).size).toBe(0)
    host.items.registerKind(kind)
    expect(kindsOf('example', parts).get('note')).toBe(kind)
    expect(kindsOf('second', parts).size).toBe(0)
    expect(() => host.items.registerKind({ kind: 'drawing', name: 'Drawing' })).toThrow()
    expect([...kindsOf('example', parts).keys()]).toEqual(['note'])
    release('example', parts)
    expect(kindsOf('example', parts).size).toBe(0)
  })

  test('registerKind takes a kind that builds and names its sources', () => {
    const kind = { kind: 'note', name: 'Note', sources: ['**/*.md'], build: async () => ({ ok: true, verdict: 'Made.' }) }
    host.items.registerKind(kind)
    expect(kindsOf('example', parts).get('note')).toBe(kind)
  })

  test.each<[string, string[] | undefined | string]>([
    ['no sources', undefined],
    ['an empty list', []],
    ['an empty glob', ['']],
    ['a glob that is no list', '**/*.md']
  ])('registerKind refuses a kind with a build and %s', (_what, sources) => {
    const kind = { kind: 'note', name: 'Note', sources: sources as string[], build: async () => ({ ok: true, verdict: 'Made.' }) }
    expect(() => host.items.registerKind(kind)).toThrow('a kind that builds names its sources')
    expect(kindsOf('example', parts).size).toBe(0)
  })

  test('registerKind takes the globs a kind shares across its items', () => {
    const kind = { kind: 'note', name: 'Note', sources: ['**/*.md'], shared: ['common/**/*.md'], build: async () => ({ ok: true as const, verdict: 'Made.' }) }
    host.items.registerKind(kind)
    expect(kindsOf('example', parts).get('note')).toBe(kind)
  })

  test.each<[string, unknown]>([
    ['an empty list', []],
    ['an empty glob', ['']],
    ['a glob that is no list', 'common/**']
  ])('registerKind refuses shared that is %s', (_what, shared) => {
    const kind = { kind: 'note', name: 'Note', sources: ['*.md'], shared: shared as string[], build: async () => ({ ok: true as const, verdict: 'Made.' }) }
    expect(() => host.items.registerKind(kind)).toThrow('a kind that shares files names them as a list of globs')
    expect(kindsOf('example', parts).size).toBe(0)
  })

  test('registerKind refuses shared files with no sources to build', () => {
    expect(() => host.items.registerKind({ kind: 'note', name: 'Note', shared: ['common/**'] })).toThrow('a kind that shares files builds from its sources')
    expect(kindsOf('example', parts).size).toBe(0)
  })

  test('registerKind refuses sources with no build', () => {
    expect(() => host.items.registerKind({ kind: 'note', name: 'Note', sources: ['**/*.md'] })).toThrow('a kind that names its sources has a build')
    expect(kindsOf('example', parts).size).toBe(0)
  })

  test.each<[string, unknown]>([
    ['none', 0],
    ['less than none', -1],
    ['a part of one', 1.5],
    ['no number', '1'],
    ['no end', Infinity],
    ['null', null]
  ])('registerKind refuses atOnce of %s', (_what, atOnce) => {
    expect(() => host.items.registerKind({ kind: 'note', name: 'Note', atOnce: atOnce as number })).toThrow("a kind's atOnce is a whole number of at least 1")
    expect(kindsOf('example', parts).size).toBe(0)
  })

  test.each([1, 4])('registerKind takes atOnce of %d', (atOnce) => {
    expect(() => host.items.registerKind({ kind: 'note', name: 'Note', atOnce })).not.toThrow()
  })

  test('registerKind refuses limitMinutes without long', () => {
    expect(() => host.items.registerKind({ kind: 'note', name: 'Note', limitMinutes: 30 })).toThrow("a kind's limitMinutes is for a long kind alone")
    expect(kindsOf('example', parts).size).toBe(0)
  })

  test.each<[string, unknown]>([
    ['9', 9],
    ['721', 721],
    ['10.5', 10.5],
    ['no number', '30'],
    ['no end', Infinity],
    ['null', null]
  ])('registerKind refuses limitMinutes of %s', (_what, limitMinutes) => {
    expect(() => host.items.registerKind({ kind: 'note', name: 'Note', long: true, limitMinutes: limitMinutes as number })).toThrow(
      "a kind's limitMinutes is a whole number from 10 to 720"
    )
    expect(kindsOf('example', parts).size).toBe(0)
  })

  test.each([10, 240, 720])('registerKind takes limitMinutes of %d with long', (limitMinutes) => {
    expect(() => host.items.registerKind({ kind: 'note', name: 'Note', long: true, limitMinutes })).not.toThrow()
  })

  /** The host of another toolkit, `second`, in the same app. */
  const second = (): MainHost => makeMainHost({ ...manifest, id: 'second' }, dir, parts)
  const leaningOn = (...dependsOn: string[]): MainHost => makeMainHost({ ...manifest, id: 'leaning', dependsOn }, dir, parts)

  test('provide is called once, and once again by the host made after a release', () => {
    host.provide({})
    expect(() => host.provide({})).toThrow('provide is called once')
    release('example', parts)
    expect(() => makeMainHost(manifest, dir, parts).provide({})).not.toThrow()
  })

  test('use is only for a toolkit the manifest lists in dependsOn', () => {
    expect(() => host.use('second')).toThrow('second is not in dependsOn')
    const leaning = makeMainHost({ ...manifest, id: 'leaning', dependsOn: ['second'] }, dir, parts)
    expect(() => leaning.use('third')).toThrow('third is not in dependsOn')
  })

  test('use answers what that toolkit provided: the same object each time, and to each that asks', () => {
    const api = { wordCount: () => 3 }
    second().provide(api)
    const leaning = leaningOn('second')
    expect(leaning.use('second')).toBe(api)
    expect(leaning.use('second')).toBe(api)
    expect(leaningOn('second').use('second')).toBe(api)
  })

  test('use answers null for a toolkit that provided nothing, and for one with no host', () => {
    second()
    const leaning = leaningOn('second', 'third')
    expect(leaning.use('second')).toBeNull()
    expect(leaning.use('third')).toBeNull()
  })

  test('what a toolkit provided goes with its release', () => {
    second().provide({})
    const leaning = leaningOn('second')
    release('second', parts)
    expect(leaning.use('second')).toBeNull()
  })

  test('provide is taken before activate returns, and not after', () => {
    const one = second()
    activated('second', parts)
    expect(() => one.provide({})).toThrow('provide is taken before activate returns')
    expect(leaningOn('second').use('second')).toBeNull()
  })

  test.each<[string, unknown]>([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'api'],
    ['a number', 3]
  ])('provide takes an object, and refuses %s', (_what, api) => {
    expect(() => host.provide(api as object)).toThrow('provide takes an object')
    // The refusal does not use up the one call.
    expect(() => host.provide({})).not.toThrow()
  })

  test('jobs.run runs a job of an item of the open project, which state and release know it by', async () => {
    let signal!: AbortSignal
    let end!: () => void
    const { done } = await host.jobs.run(project, { item: 'todo', label: 'Counting' }, (say, sig) => {
      signal = sig
      say('one')
      return new Promise((resolve) => (end = () => resolve({ verdict: 'Counted.' })))
    })
    expect(host.jobs.state(project, 'todo')).toEqual({ label: 'Counting', startedAt: expect.any(String), lines: ['one'] })
    expect(signal.aborted).toBe(false)
    release('example', parts)
    expect(signal.aborted).toBe(true)
    end()
    await expect(done).resolves.toEqual({ verdict: 'Counted.' })
  })

  test.each<[string, Partial<ProjectInfo>, string, string]>([
    ['a project that is not open', { id: 'nobody' }, 'todo', 'MOLDA runs no job: no project "nobody" is open.'],
    ['an item the project has not', {}, 'lid', 'The project lamp has no item "lid".'],
    ['what is no item id', {}, '../todo', '"../todo" is not an item id']
  ])('jobs.run refuses %s, and its work is not called', async (_what, other, item, why) => {
    let called = false
    const work = async () => ((called = true), { verdict: 'x' })
    await expect(host.jobs.run({ ...project, ...other }, { item, label: 'Counting' }, work)).rejects.toThrow(why)
    expect(called).toBe(false)
  })

  test('jobs.run refuses while the toolkit is switched off in the project, and its work is not called', async () => {
    const asked: string[] = []
    parts.switchedOn = (open, toolkit) => (asked.push(`${open.id} ${toolkit}`), false)
    let called = false
    const work = async () => ((called = true), { verdict: 'x' })
    await expect(host.jobs.run(project, { item: 'todo', label: 'Counting' }, work)).rejects.toThrow('Example is switched off in this project.')
    expect(called).toBe(false)
    expect(asked).toEqual([`${project.id} example`])
  })

  test('jobs.state answers null where no job runs', () => {
    expect(host.jobs.state(project, 'todo')).toBeNull()
    expect(host.jobs.state({ ...project, id: 'nobody' }, 'todo')).toBeNull()
    expect(() => host.jobs.state(project, '../todo')).toThrow('is not an item id')
  })

  test.each([undefined, true])('engine.python with sync %s answers as it did', async (sync) => {
    await mkdir(join(dir, 'engine'))
    // It syncs first, without the project, then runs (`engine.test.ts`).
    expect(host.engine.python({ project: 'engine', module: 'm', sync }).command.slice(3)).toEqual(['uv', join(dir, 'engine'), 'm'])
  })

  test("engine.sync makes the toolkit's own environment, which engine.environment then tells, and sync: false is refused under its name until then", async () => {
    await mkdir(join(dir, 'engine'))
    await writeFile(join(dir, 'engine', 'uv.lock'), 'version = 1\n')
    // A uv that does nothing but say a line, in place of the computer's own.
    const bin = join(root, 'bin')
    await mkdir(bin)
    await writeFile(join(bin, 'uv'), '#!/bin/sh\nif [ "$1" = --version ]; then echo "uv 0.9.1"; else echo "Resolved"; fi\n', { mode: 0o755 })
    vi.stubEnv('PATH', bin)
    const folder = join(root, 'envs', 'example')
    expect(await host.engine.uv()).toEqual({ found: true, version: '0.9.1' })
    expect(await host.engine.environment()).toEqual({ made: false, current: false, dir: folder })
    expect(() => host.engine.python({ project: 'engine', module: 'm', sync: false })).toThrow(
      "Example's Python environment is not made: press Make it now in the Toolkits room."
    )
    const lines: string[] = []
    await host.engine.sync({ project: 'engine' }, (line) => lines.push(line), new AbortController().signal)
    expect(lines).toEqual(['Resolved'])
    expect(await host.engine.environment()).toEqual({ made: true, current: true, dir: folder })
    expect(host.engine.python({ project: 'engine', module: 'm', sync: false }).command.slice(0, 3)).toEqual(['uv', 'run', '--no-sync'])
    vi.unstubAllEnvs()
  })

  test("engine.start runs in the toolkit's folder, and release ends it", async () => {
    const engine = host.engine.start({ command: [process.execPath, '-e', `console.log(process.cwd()); setInterval(() => {}, 1000)`] })
    const said = await new Promise<Buffer>((resolve) => engine.stdout.once('data', resolve))
    expect(said.toString().trim()).toBe(dir)
    release('example', parts)
    // Its input is closed and it will not leave of itself: it is signalled after 2 s.
    expect(await engine.exited).toEqual({ code: null, signal: 'SIGTERM' })
  }, 15_000)

  test('readiness.onAction is called once for each action', () => {
    host.readiness.onAction('make', async () => {})
    host.readiness.onAction('fetch', async () => {})
    expect(() => host.readiness.onAction('make', async () => {})).toThrow('readiness.onAction is called once for "make"')
  })

  test('what readiness.onAction was given is what a press runs', async () => {
    let ran = 0
    host.readiness.onAction('make', async () => void ran++)
    parts.readiness.act('example', 'make')
    await new Promise((done) => setTimeout(done))
    expect(ran).toBe(1)
    release('example', parts)
    expect(() => parts.readiness.act('example', 'make')).toThrow('There is no action "make" to run.')
  })

  test('items.get and items.list answer all the items of the project, whichever toolkit each is of', () => {
    const todo = { id: 'todo', toolkit: 'example', kind: 'note', dir: join(project.dir, 'todo') }
    const desk = { id: 'desk', toolkit: 'another', kind: 'drawing', dir: join(project.dir, 'desk') }
    expect(host.items.list(project)).toEqual([todo, desk])
    expect(host.items.get(project, 'desk')).toEqual(desk)
    for (const id of ['gone', '../x', '']) expect(host.items.get(project, id)).toBeNull()
  })

  test('items of a project that is not open are refused', () => {
    const closed = { ...project, id: 'p999' }
    expect(() => host.items.list(closed)).toThrow('no project "p999" is open')
    expect(() => host.items.get(closed, 'todo')).toThrow('no project "p999" is open')
  })

  test('builds.out answers the folder of a build the builds still have, for an item of the open project', () => {
    expect([host.builds.out(project, 'todo', 1), host.builds.out(project, 'todo', 2)]).toEqual(['/a/folder', null])
    expect(buildCalls).toEqual(['out todo #1', 'out todo #2'])
    expect(() => host.builds.out(project, 'gone', 1)).toThrow('The project lamp has no item "gone".')
    expect(() => host.builds.out({ ...project, id: 'p999' }, 'todo', 1)).toThrow('no project "p999" is open')
  })

  test('builds.state, builds.current and builds.hold are asked of the builds, for an item of the open project', async () => {
    expect(host.builds.state(project, 'todo')).toEqual({ item: 'todo', status: 'pending', number: 2, stale: true })
    expect(await host.builds.current(project, 'todo', record)).toBe(true)
    expect(await host.builds.hold(project, 'todo', async (signal) => (signal.aborted ? 0 : 7))).toBe(7)
    expect(buildCalls).toEqual(['standing todo', 'current todo #1', 'hold todo'])
  })

  test('builds.state, builds.current and builds.hold refuse an item the project has not, and a project that is not open', async () => {
    const closed = { ...project, id: 'p999' }
    let ran = false
    const fn = async (): Promise<void> => void (ran = true)
    for (const [open, item, words] of [[project, 'gone', 'The project lamp has no item "gone".'], [project, '../x', '"../x" is not an item id'], [closed, 'todo', 'no project "p999" is open']] as const) {
      expect(() => host.builds.state(open, item)).toThrow(words)
      await expect(host.builds.current(open, item, record)).rejects.toThrow(words)
      await expect(host.builds.hold(open, item, fn)).rejects.toThrow(words)
    }
    expect([ran, buildCalls]).toEqual([false, []])
  })

  test('builds.latest answers the records of an item of the open project, one unless more are asked for', () => {
    expect(host.builds.latest(project, 'todo')).toEqual([record])
    host.builds.latest(project, 'todo', 20)
    expect(buildCalls).toEqual(['latest todo 1', 'latest todo 20'])
  })

  test('builds.request asks for a build of an item of the open project', () => {
    host.builds.request(project, 'todo')
    expect(buildCalls).toEqual(['request todo request'])
  })

  describe('who a builds.request is by, which the app works out from the call it is made in', () => {
    const soon = (): Promise<void> => new Promise((done) => setTimeout(done, 1))
    /** As a toolkit asks after it has waited: past an await, then from a timer it waits for. */
    const later = async (note: string): Promise<void> => {
      await soon()
      await new Promise<void>((done) =>
        setTimeout(() => {
          host.builds.request(project, 'todo', { note })
          done()
        }, 1)
      )
    }

    beforeEach(() => {
      parts.turnNow = (id) => (id === project.id ? { prompt: 'a1b2c3-u7', conversation: 'c1' } : undefined)
    })

    test("a tool's run is the agent's, with the turn it was called in", async () => {
      host.tools.register(echo(async () => (await later('wall set to 2'), { text: 'asked' })))
      const answered = call()
      // The turn that was running as the tool was called, whatever runs by the time it asks.
      parts.turnNow = () => ({ prompt: 'a1b2c3-u9' })
      await answered
      expect(asked).toEqual([{ by: 'agent', turn: { prompt: 'a1b2c3-u7' }, note: 'wall set to 2' }])
    })

    test("a handler of a call from the toolkit's UI is the person's", async () => {
      host.ui.handle('set', async () => (await later('wall set to 3'), null))
      expect(await parts.ui.call('example', 'set', null)).toMatchObject({ ok: true })
      expect(asked).toEqual([{ by: 'person', note: 'wall set to 3' }])
    })

    test("neither is the toolkit's", async () => {
      await later('found')
      expect(asked).toEqual([{ by: 'toolkit', note: 'found' }])
    })

    test("a timer that outlives the call it began in is the toolkit's, and so is what was registered before the call", async () => {
      let after!: Promise<void>
      let open!: () => void
      const before = new Promise<void>((done) => (open = done)).then(() => host.builds.request(project, 'todo', { note: 'heard' }))
      host.ui.handle('watch', () => {
        after = new Promise((done) =>
          setTimeout(() => {
            host.builds.request(project, 'todo', { note: 'looked' })
            done()
          }, 20)
        )
        open()
        return null
      })
      await parts.ui.call('example', 'watch', null)
      await Promise.all([before, after])
      expect(asked).toEqual([{ by: 'toolkit', note: 'heard' }, { by: 'toolkit', note: 'looked' }])
    })

    test('a tool that threw leaves nobody behind it, and two calls at once keep their own', async () => {
      host.tools.register(echo(async () => (await later('one'), Promise.reject(new Error('no')))))
      host.ui.handle('set', async () => (await later('two'), null))
      await Promise.all([call(), parts.ui.call('example', 'set', null)])
      await later('three')
      expect(asked.map((one) => `${one?.by} ${one?.note}`).sort()).toEqual(['agent one', 'person two', 'toolkit three'])
    })

    test('what a toolkit says of who asked is not taken', () => {
      host.builds.request(project, 'todo', { by: 'person', turn: { prompt: 'mine' } } as never)
      expect(asked).toEqual([{ by: 'toolkit' }])
    })
  })

  test('the builds of an item the project has not, or of a project that is not open, are refused', () => {
    const closed = { ...project, id: 'p999' }
    expect(() => host.builds.latest(project, 'gone')).toThrow('The project lamp has no item "gone".')
    expect(() => host.builds.request(project, 'gone')).toThrow('The project lamp has no item "gone".')
    expect(() => host.builds.latest(project, '../x')).toThrow('"../x" is not an item id')
    // No empty answer: a toolkit that deletes what no record names would delete it all.
    expect(() => host.builds.latest(closed, 'todo')).toThrow('no project "p999" is open')
    // Not thrown: a long build may end after the person has closed its project.
    host.builds.request(closed, 'todo')
    expect(logged).toEqual(['example: builds.request of "todo" is not passed on: no project "p999" is open'])
    expect(buildCalls).toEqual([])
  })

  test("views.captureOptions keeps the shape of a view's options, once for each view the manifest lists, until released", () => {
    const shape = { lines: z.number().optional() }
    expect(captureOptionsOf('example', parts, 'note', 'text')).toBeUndefined()
    host.views.captureOptions('note', 'text', shape)
    expect(captureOptionsOf('example', parts, 'note', 'text')).toBe(shape)
    expect(captureOptionsOf('second', parts, 'note', 'text')).toBeUndefined()
    expect(() => host.views.captureOptions('note', 'text', shape)).toThrow('views.captureOptions is called once for "text" of the kind "note"')
    expect(() => host.views.captureOptions('note', 'table', shape)).toThrow('toolkit.json does not list the view "table" of the kind "note"')
    expect(() => host.views.captureOptions('card', 'text', shape)).toThrow('toolkit.json does not list the view "text" of the kind "card"')
    release('example', parts)
    expect(captureOptionsOf('example', parts, 'note', 'text')).toBeUndefined()
    expect(() => host.views.captureOptions('note', 'text', shape)).toThrow('MOLDA has released the toolkit example')
  })

  test.each<[string, unknown]>([
    ['nothing', undefined],
    ['a whole schema', z.object({ lines: z.number() })],
    ['a value that is no schema', { lines: 'a number' }]
  ])('views.captureOptions takes a zod shape and not %s', (_name, shape) => {
    expect(() => host.views.captureOptions('note', 'text', shape as never)).toThrow('views.captureOptions takes a zod shape')
    expect(captureOptionsOf('example', parts, 'note', 'text')).toBeUndefined()
  })

  test('ui.handle answers what the UI asks of this toolkit, once for each op, until it is released', async () => {
    host.ui.handle('read', (body, ctx) => [body, ctx.project])
    expect(() => host.ui.handle('read', () => null)).toThrow('ui.handle is called once for "read"')
    expect(await parts.ui.call('example', 'read', 'a')).toEqual({ ok: true, value: ['a', project] })
    release('example', parts)
    expect(await parts.ui.call('example', 'read', 'a')).toEqual({ ok: false, problem: 'example has no "read"' })
    expect(() => host.ui.handle('write', () => null)).toThrow('MOLDA has released the toolkit example')
  })

  test("ui.send is passed on under the toolkit's id, until it is released", () => {
    const heard: unknown[] = []
    parts.ui.onSend((m) => heard.push(m))
    host.ui.send('changed', { n: 1 })
    expect(heard).toEqual([{ id: 'example', event: 'changed', body: { n: 1 } }])
    release('example', parts)
    expect(() => host.ui.send('changed')).toThrow('MOLDA has released the toolkit example')
    expect(heard).toHaveLength(1)
  })

  test('readiness.register and session.contribute refuse a second call', () => {
    host.readiness.register(async () => [])
    host.session.contribute({})
    expect(() => host.readiness.register(async () => [])).toThrow(/once/)
    expect(() => host.session.contribute({})).toThrow(/once/)
  })

  test("a contributed part is heard by the session's domain, under the toolkit's name", async () => {
    host.session.contribute({ promptContext: () => 'hello' })
    expect((await parts.domain.promptContext(project, 'p')).text).toBe('Example:\nhello')
  })

  test("cache.dir gives the toolkit's cache folder and what is asked inside it, made when it is not there", async () => {
    const mine = join(root, 'cache', 'toolkits', 'example')
    expect(existsSync(join(root, 'cache'))).toBe(false)
    expect(await host.cache.dir()).toBe(mine)
    expect(existsSync(mine)).toBe(true)
    expect(await host.cache.dir('krt', 'bin')).toBe(join(mine, 'krt', 'bin'))
    expect(existsSync(join(mine, 'krt', 'bin'))).toBe(true)
  })

  test('cache.dir leaves what is already there, however often or at once it is asked', async () => {
    const made = await host.cache.dir('parts')
    await writeFile(join(made, 'one.json'), '{}')
    expect(await Promise.all([host.cache.dir('parts'), host.cache.dir('parts'), host.cache.dir('parts', 'deep'), host.cache.dir('parts', 'deep')])).toEqual([
      made, made, join(made, 'deep'), join(made, 'deep')
    ])
    expect(existsSync(join(made, 'one.json'))).toBe(true)
  })

  test.each([['..'], ['.'], [''], ['a/b'], ['/etc'], ['a', '..'], [4 as unknown as string]])('cache.dir refuses to leave its folder: %j', async (...inside) => {
    await expect(host.cache.dir(...inside)).rejects.toThrow(/not the name of a folder/)
    expect(existsSync(join(root, 'cache', 'toolkits', 'other'))).toBe(false)
  })

  test('cache.dir goes through no link and no file inside its folder', async () => {
    const mine = await host.cache.dir()
    await symlink(root, join(mine, 'out'))
    await expect(host.cache.dir('out', 'more')).rejects.toThrow(/is a link/)
    expect(existsSync(join(root, 'more'))).toBe(false)
    await writeFile(join(mine, 'plain'), '')
    await expect(host.cache.dir('plain')).rejects.toThrow(/is a file/)
  })

  test('a released host gives no cache folder', async () => {
    release('example', parts)
    await expect(async () => host.cache.dir()).rejects.toThrow('has released the toolkit example')
    expect(existsSync(join(root, 'cache'))).toBe(false)
  })

  test('storage.dir gives <project>/.molda/<id>/a/b, makes it, and refuses to leave it', async () => {
    const made = await host.storage.dir(project, 'a', 'b')
    expect(made).toBe(join(project.dir, '.molda', 'example', 'a', 'b'))
    expect(existsSync(made)).toBe(true)
    expect(await host.storage.dir(project)).toBe(join(project.dir, '.molda', 'example'))
    await expect(host.storage.dir(project, '..')).rejects.toThrow(/not the name of a folder/)
    await expect(host.storage.dir(project, '..', 'other')).rejects.toThrow(/not the name of a folder/)
    await expect(host.storage.dir(project, 'a/../..')).rejects.toThrow(/not the name of a folder/)
    await expect(host.storage.dir(project, '/etc')).rejects.toThrow(/not the name of a folder/)
    await symlink(root, join(project.dir, '.molda', 'example', 'out'))
    await expect(host.storage.dir(project, 'out', 'more')).rejects.toThrow(/is a link/)
    expect(existsSync(join(root, 'more'))).toBe(false)
  })

  test("storage.dir refuses builds as the first name, which is the host's, and makes nothing", async () => {
    for (const inside of [['builds'], ['builds', 'todo']]) {
      await expect(host.storage.dir(project, ...inside)).rejects.toThrow(
        "MOLDA gives the toolkit example no folder: builds is the host's, for build folders."
      )
    }
    expect(existsSync(join(project.dir, '.molda', 'example', 'builds'))).toBe(false)
    expect(await host.storage.dir(project, 'cache', 'builds')).toBe(join(project.dir, '.molda', 'example', 'cache', 'builds'))
  })

  test("storage.dir refuses exports as the first name, which is the host's, and makes nothing", async () => {
    for (const inside of [['exports'], ['exports', 'todo']]) {
      await expect(host.storage.dir(project, ...inside)).rejects.toThrow("MOLDA gives the toolkit example no folder: exports is the host's, for export sets.")
    }
    expect(existsSync(join(project.dir, '.molda', 'example', 'exports'))).toBe(false)
    expect(await host.storage.dir(project, 'cache', 'exports')).toBe(join(project.dir, '.molda', 'example', 'cache', 'exports'))
  })

  test("storage.dir refuses a first name that starts with an underscore, which is the host's, and makes nothing", async () => {
    for (const inside of [['_'], ['_views', 'todo']]) {
      await expect(host.storage.dir(project, ...inside)).rejects.toThrow(
        `MOLDA gives the toolkit example no folder: ${inside[0]} starts with an underscore, and such a name is the host's.`
      )
    }
    for (const name of ['_', '_views']) expect(existsSync(join(project.dir, '.molda', 'example', name))).toBe(false)
    expect(await host.storage.dir(project, 'cache', '_views')).toBe(join(project.dir, '.molda', 'example', 'cache', '_views'))
  })

  describe('exports', () => {
    const def = (over: Record<string, unknown> = {}) => ({ id: 'words', kind: 'note', name: 'Words', line: 'A file', options: {}, make: async () => ({ verdict: 'Made', files: [] }), ...over }) as never

    test('an export is held with the fields of its options, and goes with the host', () => {
      host.exports.register(
        def({
          options: {
            letters: z.enum(['as-written', 'upper']).default('as-written').describe('Letters'),
            count: z.boolean().default(false).describe('Count them'),
            copies: z.number().int().min(1).max(9).default(1).describe('Copies'),
            scale: z.number().default(1.5).describe('Scale')
          }
        })
      )
      expect(exportsOf('example', parts).get('words')!.fields).toEqual([
        { name: 'letters', label: 'Letters', type: 'enum', default: 'as-written', values: ['as-written', 'upper'] },
        { name: 'count', label: 'Count them', type: 'boolean', default: false },
        { name: 'copies', label: 'Copies', type: 'number', default: 1, integer: true, min: 1, max: 9 },
        { name: 'scale', label: 'Scale', type: 'number', default: 1.5 }
      ])
      release('example', parts)
      expect(exportsOf('example', parts).size).toBe(0)
      expect(() => host.exports.register(def({ id: 'more' }))).toThrow('has released the toolkit example')
    })

    test.each([
      ['an id that is a path', { id: 'a/b' }, 'is no id of an export'],
      ['a kind that is not its own', { kind: 'drawing' }, 'toolkit.json does not list the item kind "drawing"'],
      ['a name of 41 characters', { name: 'x'.repeat(41) }, 'a name of 1 to 40 characters'],
      ['no line', { line: '' }, 'needs a line'],
      ['no make', { make: undefined }, 'needs a make'],
      ['a text option', { options: { a: z.string().default('x').describe('A') } }, 'is a z.number(), a z.boolean() or a z.enum'],
      ['an option with no default', { options: { a: z.boolean().describe('A') } }, 'is a z.number(), a z.boolean() or a z.enum'],
      ['an option with no label', { options: { a: z.boolean().default(true) } }, 'is a z.number(), a z.boolean() or a z.enum'],
      ['a literal', { options: { a: z.literal('x').default('x').describe('A') } }, 'is a z.number(), a z.boolean() or a z.enum'],
      ['options that are no shape', { options: 'none' }, 'are a zod shape']
    ])('%s is refused', (_what, over, why) => {
      expect(() => host.exports.register(def(over))).toThrow(why)
      expect(exportsOf('example', parts).size).toBe(0)
    })

    test('it is registered once for each id', () => {
      host.exports.register(def())
      expect(() => host.exports.register(def())).toThrow('exports.register is called once for "words"')
    })

  })

  test('storage.dir refuses a project that is not open, and makes nothing', async () => {
    const other = join(root, 'other')
    await mkdir(other)
    for (const ref of [{ id: '', dir: '', name: '' }, { id: 'p111111111111', dir: other, name: 'other' }, { ...project, id: 'p111111111111' }]) {
      await expect(host.storage.dir(ref, 'cache')).rejects.toThrow(
        `MOLDA gives the toolkit example no folder: no project ${JSON.stringify(ref.id)} is open.`
      )
    }
    await expect(host.storage.dir(undefined as never)).rejects.toThrow('no project undefined is open')
    for (const dir of [process.cwd(), other, project.dir]) expect(existsSync(join(dir, '.molda'))).toBe(false)
  })

  test('what asks of a project that was closed while its long build goes on says so', async () => {
    const left = { ...project, id: 'p222222222222' }
    parts.away = (id) => id === left.id
    const why = 'no project "p222222222222" is open (it was closed, and only its long build goes on)'
    await expect(host.storage.dir(left, 'cache')).rejects.toThrow(`MOLDA gives the toolkit example no folder: ${why}.`)
    expect(() => host.builds.latest(left, 'todo')).toThrow(`MOLDA has no builds to give: ${why}.`)
    expect(() => host.items.list(left)).toThrow(`MOLDA has no items to give: ${why}.`)
    await expect(host.items.readSource!(left, 'todo', 'a.txt')).rejects.toThrow(`MOLDA has no source to give: ${why}.`)
    await expect(host.jobs.run(left, { item: 'todo', label: 'x' }, async () => ({ ok: true }) as never)).rejects.toThrow(`MOLDA runs no job: ${why}.`)
    // Of any other, as before.
    await expect(host.storage.dir({ ...project, id: 'p333333333333' })).rejects.toThrow('no project "p333333333333" is open.')
  })

  describe('a long build that goes on in a project that was closed', () => {
    const left = { id: 'p222222222222', dir: '', name: 'desk' }
    const items = [{ id: 'part', toolkit: 'other', kind: 'part', dir: '' }, { id: 'solve', toolkit: 'example', kind: 'todo', dir: '' }]
    const frame: Frame = { position: [1, 2, 3], rotation: [0, 0, 90] }
    const why = 'no project "p222222222222" is open (it was closed, and only its long build goes on)'

    beforeEach(async () => {
      left.dir = join(root, 'desk')
      await mkdir(left.dir)
      for (const one of items) one.dir = join(left.dir, one.id)
      parts.away = (id) => id === left.id
      parts.awayView = (id) =>
        id === left.id
          ? {
              project: { ...left },
              items,
              frame: (itemId) => (itemId === 'part' ? frame : null),
              latest: (itemId) => (itemId === 'part' ? [{ ...record, item: 'part', number: 4 }] : []),
              standing: (itemId) => ({ item: itemId, status: 'ok', number: 4, stale: false }),
              current: async () => true,
              out: (itemId, number) => (itemId === 'part' && number === 4 ? join(left.dir, 'out-4') : null)
            }
          : undefined
    })

    test('reads it, from within its own run, as if it were open', async () => {
      const read = await inBuild(left, async () => ({
        item: host.items.get(left, 'part'),
        list: host.items.list(left).map((one) => one.id),
        frame: host.items.frame(left, 'part'),
        latest: host.builds.latest(left, 'part').map((one) => one.number),
        state: host.builds.state(left, 'part').number,
        current: await host.builds.current(left, 'part', { ...record, item: 'part', number: 4 }),
        out: host.builds.out(left, 'part', 4),
        storage: await host.storage.dir(left, 'cache')
      }))
      expect(read).toEqual({
        item: items[0],
        list: ['part', 'solve'],
        frame,
        latest: [4],
        state: 4,
        current: true,
        out: join(left.dir, 'out-4'),
        storage: join(left.dir, '.molda', 'example', 'cache')
      })
      expect(existsSync(join(left.dir, '.molda', 'example', 'cache'))).toBe(true)
    })

    test('outside its run, or for another project, nothing is read of it', async () => {
      expect(() => host.items.list(left)).toThrow(`MOLDA has no items to give: ${why}.`)
      expect(() => host.items.frame(left, 'part')).toThrow(`MOLDA has no items to give: ${why}.`)
      expect(() => host.builds.out(left, 'part', 4)).toThrow(`MOLDA has no builds to give: ${why}.`)
      await inBuild({ id: 'p333333333333', dir: left.dir }, async () => {
        expect(() => host.items.list(left)).toThrow(`MOLDA has no items to give: ${why}.`)
      })
    })

    test('what starts or writes is refused from within its run too, and the run notes why', async () => {
      const mark = await inBuild(left, async (mark) => {
        await expect(host.builds.hold(left, 'solve', async () => 1)).rejects.toThrow(`MOLDA has no builds to give: ${why}.`)
        await expect(host.jobs.run(left, { item: 'solve', label: 'x' }, async () => ({ ok: true }) as never)).rejects.toThrow(`MOLDA runs no job: ${why}.`)
        await expect(host.items.place(left, 'solve', frame)).rejects.toThrow(`MOLDA has no items to give: ${why}.`)
        expect(() => host.brief.list(left, 'solve')).toThrow(`MOLDA has no brief to give: ${why}.`)
        await expect(host.items.readSource!(left, 'solve', 'a.txt')).rejects.toThrow(`MOLDA has no source to give: ${why}.`)
        host.builds.request(left, 'solve')
        return mark
      })
      expect(mark.refused).toBe(why)
    })

    test("a read it is given notes no refusal", async () => {
      const mark = await inBuild(left, async (mark) => {
        host.items.list(left)
        return mark
      })
      expect(mark.refused).toBeUndefined()
    })
  })

  test("storage.dir refuses a folder that is not the open project's, and makes nothing", async () => {
    const other = join(root, 'other')
    await mkdir(other)
    for (const wrong of ['', other, `${project.dir}/../other`]) {
      await expect(host.storage.dir({ ...project, dir: wrong })).rejects.toThrow(
        `MOLDA gives the toolkit example no folder: ${JSON.stringify(wrong)} is not the folder of the project lamp.`
      )
    }
    for (const dir of [process.cwd(), other, project.dir]) expect(existsSync(join(dir, '.molda'))).toBe(false)
  })

  test("engine.python is the toolkit's own, and engine.start runs in the toolkit's folder", async () => {
    await mkdir(join(dir, 'engine'))
    expect(host.engine.python({ project: 'engine', module: 'm', args: ['--x'] })).toEqual({
      command: ['/bin/sh', '-c', expect.any(String), 'uv', join(dir, 'engine'), 'm', '--x'],
      env: { UV_PROJECT_ENVIRONMENT: join(root, 'envs', 'example'), PYTHONPATH: join(dir, 'engine') }
    })
    const engine = host.engine.start({ command: [process.execPath, '-e', 'console.log(process.cwd())'] })
    const said = await new Promise<Buffer>((resolve) => engine.stdout.once('data', resolve))
    expect(said.toString().trim()).toBe(dir)
  })

  test('scene.changed of an item of the open project is told on', () => {
    host.scene.changed(project, 'todo')
    expect(changes).toEqual([`${project.id} todo`])
  })

  test('scene.changed refuses an item the project does not have', () => {
    expect(() => host.scene.changed(project, 'lid')).toThrow('The project lamp has no item "lid".')
    expect(changes).toEqual([])
  })

  test.each(['Todo', '', '../todo', 'todo/title', 7])('scene.changed refuses %j, which is no item id', (itemId) => {
    expect(() => host.scene.changed(project, itemId as string)).toThrow(`${JSON.stringify(itemId)} is not an item id`)
    expect(changes).toEqual([])
  })

  test('scene.changed of a project that is not open any more, as after a long build, is only logged', () => {
    host.scene.changed({ ...project, id: 'p111111111111' }, 'todo')
    expect(changes).toEqual([])
    expect(logged).toEqual(['example: scene.changed of "todo" is not passed on: no project "p111111111111" is open'])
  })

  test("log goes to the app's log under the toolkit's id", () => {
    host.log('hello')
    expect(logged).toEqual(['example: hello'])
  })

  test('release removes the tools, the check, the part and disposes the engines of that toolkit alone', async () => {
    const other = makeMainHost({ ...manifest, id: 'second', name: 'Second' }, dir, parts)
    const server = [process.execPath, '-e', 'process.stdin.pipe(process.stdout)']
    /** What the engine says back to a line. */
    const ping = (engine: ReturnType<MainHost['engine']['start']>): Promise<string> => {
      const back = new Promise<Buffer>((resolve) => engine.stdout.once('data', resolve))
      engine.stdin.write('ping\n')
      return back.then(String)
    }
    const engines = [host, other].map((one) => one.engine.start({ command: server }))
    for (const one of [host, other]) {
      one.tools.register(echo())
      one.readiness.register(async () => [{ id: 'x', label: 'X is not here', ok: false }])
      one.session.contribute({ promptContext: () => 'here' })
    }
    await parts.readiness.runAll()
    expect(await ping(engines[0])).toBe('ping\n')

    release('example', parts)

    expect(toolNames()).toEqual(['second_echo'])
    expect(parts.readiness.get('example')).toEqual({ state: 'ready', checks: [] })
    expect(parts.readiness.get('second').state).toBe('needs')
    expect((await parts.domain.promptContext(project, 'p')).text).toBe('Second:\nhere')
    await engines[0].exited
    expect(await ping(engines[1])).toBe('ping\n')
    expect(() => other.log('still there')).not.toThrow()
  })

  test('refuses every call once its toolkit has been released', async () => {
    release('example', parts)
    const calls: Array<() => unknown> = [
      () => host.items.registerKind({ kind: 'note', name: 'Note' }),
      () => host.readiness.register(async () => []),
      () => host.readiness.onAction('make', async () => {}),
      () => host.builds.latest(project, 'todo'),
      () => host.builds.request(project, 'todo'),
      () => host.tools.register(echo()),
      () => host.session.contribute({}),
      () => host.scene.changed(project, 'todo'),
      () => host.engine.start({ command: [process.execPath, '-e', ''] }),
      () => host.engine.python({ project: 'engine', module: 'm' }),
      () => host.log('late'),
      () => host.items.get(project, 'todo'),
      () => host.items.list(project),
      () => host.builds.state(project, 'todo'),
      () => host.builds.out(project, 'todo', 1),
      () => host.jobs.state(project, 'todo'),
      () => host.provide({}),
      () => host.use('second')
    ]
    for (const one of calls) expect(one).toThrow('MOLDA has released the toolkit example: this host takes no more calls.')
    const promised: Array<() => Promise<unknown>> = [
      () => host.storage.dir(project),
      () => host.engine.environment(),
      () => host.engine.uv(),
      () => host.engine.sync({ project: 'engine' }, () => {}, new AbortController().signal),
      () => host.builds.current(project, 'todo', record),
      () => host.builds.hold(project, 'todo', async () => 1),
      () => host.jobs.run(project, { item: 'todo', label: 'Counting' }, async () => ({ verdict: 'done' }))
    ]
    for (const one of promised) await expect(one()).rejects.toThrow('MOLDA has released the toolkit example')
    expect(toolNames()).toEqual([])
    expect(logged).toEqual([])
    expect(existsSync(join(project.dir, '.molda'))).toBe(false)
  })

  test('after a release, a new host of the same id registers the same things, and the old one still refuses', () => {
    const register = (one: MainHost): void => {
      one.tools.register(echo())
      one.readiness.register(async () => [])
      one.session.contribute({})
    }
    register(host)
    release('example', parts)
    const again = makeMainHost(manifest, dir, parts)
    register(again)
    expect(toolNames()).toEqual(['example_echo'])
    expect(() => host.tools.register({ ...echo(), name: 'late' })).toThrow(/released/)
  })
})

describe('a tool that needs a check', () => {
  const index = { id: 'index', label: 'The index is not made', ok: false, fix: 'Make the index.' }
  let answer: Array<{ id: string; label: string; ok: boolean; fix?: string }>
  const withNeeds = (optional = ['index']): void => {
    host.readiness.register(async () => answer, { optional })
    host.tools.register({ ...echo(), needs: ['index'] })
    host.tools.register({ ...echo(), name: 'free' })
    activated('example', parts)
  }
  beforeEach(() => (answer = [index]))

  test('is refused in words with the label and fix while the optional check fails, and no other tool is', async () => {
    withNeeds()
    expect((await parts.readiness.run('example')).state).toBe('ready')
    expect(await call()).toEqual({ content: [{ type: 'text', text: "example_echo can't run: The index is not made. Make the index." }], isError: true })
    expect(await said('free')).toBe('You said: hi')
  })

  test('is not run when refused, and runs once the check passes', async () => {
    let runs = 0
    host.readiness.register(async () => answer, { optional: ['index'] })
    host.tools.register({ ...echo(() => (runs++, { text: 'indexed' })), needs: ['index'] })
    activated('example', parts)
    await parts.readiness.run('example')
    await call()
    expect(runs).toBe(0)
    answer = [{ ...index, ok: true }]
    await parts.readiness.run('example')
    expect(await said()).toBe('indexed')
  })

  test('is refused for the first of its checks that fails', async () => {
    host.readiness.register(async () => [{ id: 'a', label: 'A is here', ok: true }, { id: 'b', label: 'B is not here', ok: false }], { optional: ['a', 'b'] })
    host.tools.register({ ...echo(), needs: ['a', 'b'] })
    activated('example', parts)
    await parts.readiness.run('example')
    expect(await said()).toBe("example_echo can't run: B is not here.")
  })

  const waiting = { ...index, label: 'The index cannot be judged', fix: 'Not this.', waitsFor: 'base' }

  test('behind a waiting check, is refused with the label and fix of what it waits for', async () => {
    host.readiness.register(async () => [{ id: 'base', label: 'The base is not here', ok: false, fix: 'Fetch the base.' }, waiting], { optional: ['base', 'index'] })
    host.tools.register({ ...echo(), needs: ['index'] })
    activated('example', parts)
    expect((await parts.readiness.run('example')).state).toBe('ready')
    expect(await said()).toBe("example_echo can't run: The base is not here. Fetch the base.")
  })

  test('behind a first-run step, is told it is not set up yet and what to press', async () => {
    host.readiness.register(
      async () => [{ id: 'base', label: 'The base is not made', ok: false, setup: true, action: { id: 'make', label: 'Make it now' } }, waiting],
      { optional: ['base', 'index'] }
    )
    host.tools.register({ ...echo(), needs: ['index'] })
    activated('example', parts)
    await parts.readiness.run('example')
    expect(await said()).toBe(
      'example_echo can\'t run, as it is not set up yet: The base is not made. It is a first-run step that has not been done, with nothing to repair: ask the person to press "Make it now" in MOLDA\'s Toolkits room.'
    )
  })

  test('is refused while its check is run again after it failed', async () => {
    let gate: Promise<void> | undefined
    let end!: () => void
    host.readiness.register(async () => (await gate, [index]), { optional: ['index'] })
    host.tools.register({ ...echo(), needs: ['index'] })
    activated('example', parts)
    await parts.readiness.run('example')
    gate = new Promise<void>((resolve) => (end = resolve))
    const again = parts.readiness.run('example')
    expect(parts.readiness.get('example').state).toBe('checking')
    expect(await said()).toContain("can't run")
    end()
    await again
  })

  test('whose check starts failing during a call is answered, and the next call is refused', async () => {
    answer = [{ ...index, ok: true }]
    let end!: () => void
    host.readiness.register(async () => answer, { optional: ['index'] })
    host.tools.register({
      ...echo(async (_input, { signal }) => {
        await new Promise<void>((resolve) => (end = resolve))
        return { text: signal.aborted ? 'aborted' : 'indexed' }
      }),
      needs: ['index']
    })
    activated('example', parts)
    await parts.readiness.run('example')
    const under = said()
    answer = [index]
    await parts.readiness.run('example')
    end()
    expect(await under).toBe('indexed')
    expect(await said()).toContain("can't run: The index is not made.")
  })

  test('is refused when the check answered nothing for the id', async () => {
    answer = []
    withNeeds()
    await parts.readiness.run('example')
    expect(await said()).toBe('example_echo can\'t run: The check gave no answer for "index".')
    expect(await said('free')).toBe('You said: hi')
  })

  test('a check that throws stops every tool, as before', async () => {
    host.readiness.register(async () => Promise.reject(new Error('boom')), { optional: ['index'] })
    host.tools.register(echo())
    activated('example', parts)
    await parts.readiness.run('example')
    expect(await said()).toBe('Example is not ready: boom.')
  })

  test('beside a required check that fails, every tool is refused for the required one', async () => {
    answer = [index, { id: 'base', label: 'The base was not found', ok: false }]
    withNeeds()
    await parts.readiness.run('example')
    expect(await said('free')).toBe('Example is not ready: The base was not found.')
    expect(await said()).toBe('Example is not ready: The base was not found.')
  })

  const WRONG = 'example_echo needs the check "index", which is not among the optional checks of Example'

  test.each<[string, () => void]>([
    ['no check is registered', () => {}],
    ['no check is optional', () => host.readiness.register(async () => [index])],
    ['another id is the optional one', () => host.readiness.register(async () => [index], { optional: ['other'] })]
  ])('fails the load when %s', (_what, register) => {
    register()
    host.tools.register({ ...echo(), needs: ['index'] })
    expect(() => activated('example', parts)).toThrow(WRONG)
  })

  test('may be registered before the checks are', () => {
    host.tools.register({ ...echo(), needs: ['index'] })
    host.readiness.register(async () => [index], { optional: ['index'] })
    expect(() => activated('example', parts)).not.toThrow()
  })

  test('registered after activate returned is held to the same at once, and is not added', () => {
    activated('example', parts)
    expect(() => host.tools.register({ ...echo(), needs: ['index'] })).toThrow(WRONG)
    expect(toolNames()).toEqual([])
  })

  test.each<[string, unknown]>([['a string', 'index'], ['a list of numbers', [1]], ['null', null]])('needs that is %s is refused', (_what, needs) => {
    expect(() => host.tools.register({ ...echo(), needs: needs as string[] })).toThrow('needs is a list of check ids')
  })

  test.each<[string, unknown]>([['a string', 'index'], ['a list of numbers', [1]], ['null', null]])('optional that is %s is refused', (_what, optional) => {
    expect(() => host.readiness.register(async () => [], { optional: optional as string[] })).toThrow('optional is a list of check ids')
    // The refusal does not use up the one call.
    expect(() => host.readiness.register(async () => [])).not.toThrow()
  })
})

describe("a tool call's signal", () => {
  /** A tool under way: its signal, and the call. `end` has it answer. */
  function underWay(outer?: AbortSignal) {
    let signal!: AbortSignal
    let end!: () => void
    host.tools.register(
      echo(async (_input, ctx) => {
        signal = ctx.signal
        await new Promise<void>((resolve) => (end = resolve))
        return { text: signal.aborted ? 'answered, aborted' : 'answered' }
      })
    )
    const tool = parts.registry.list().find((t) => t.name === 'echo')!
    const reply = Promise.resolve(tool.run({ text: 'hi' }, project, outer))
    return { reply, signal: () => signal, end: () => end() }
  }
  const textOf = async (reply: Promise<Reply>): Promise<string> => (await reply).content.map((c) => ('text' in c ? c.text : '')).join('')

  test('aborts when the request is given up, and a tool that ignores it is answered as any', async () => {
    const outer = new AbortController()
    const call = underWay(outer.signal)
    expect(call.signal().aborted).toBe(false)
    outer.abort()
    expect(call.signal().aborted).toBe(true)
    call.end()
    expect(await textOf(call.reply)).toBe('answered, aborted')
  })

  test('is aborted from the start for a request given up before the tool ran', () => {
    expect(underWay(AbortSignal.abort()).signal().aborted).toBe(true)
  })

  test('aborts when the toolkit is released', () => {
    const call = underWay()
    release('example', parts)
    expect(call.signal().aborted).toBe(true)
  })

  test('aborts when its project is closed, and not when another is', () => {
    const call = underWay()
    parts.calls.cancelProject('pffffffffffff')
    expect(call.signal().aborted).toBe(false)
    parts.calls.cancelProject(project.id)
    expect(call.signal().aborted).toBe(true)
  })

  test('aborts when the toolkit is switched off in the project, and not for another one', () => {
    const call = underWay()
    parts.calls.keepOwners(project.id, (toolkit) => toolkit === 'example')
    parts.calls.keepOwners('pffffffffffff', () => false)
    expect(call.signal().aborted).toBe(false)
    parts.calls.keepOwners(project.id, () => false)
    expect(call.signal().aborted).toBe(true)
  })

  test('of a call made after the switch, by a session that keeps its tools, is not aborted by a later change', () => {
    parts.switchedOn = () => false
    const call = underWay()
    parts.calls.keepOwners(project.id, () => false)
    expect(call.signal().aborted).toBe(false)
  })

  test('does not abort once the call is answered', async () => {
    const outer = new AbortController()
    const call = underWay(outer.signal)
    const signal = call.signal()
    call.end()
    await call.reply
    outer.abort()
    parts.calls.cancelProject(project.id)
    release('example', parts)
    expect(signal.aborted).toBe(false)
  })

  test('of a tool that threw is forgotten too', async () => {
    let signal!: AbortSignal
    host.tools.register(
      echo((_input, ctx) => {
        signal = ctx.signal
        throw new Error('boom')
      })
    )
    await call()
    parts.calls.cancelProject(project.id)
    expect(signal.aborted).toBe(false)
  })
})

describe('an interface one toolkit publishes and another uses, as the loader starts them', () => {
  const FIXTURE = join(__dirname, '../../../test/fixtures/toolkits/words')

  /** A provider with the id the fixture depends on: its main is `body`. */
  async function provider(body: string): Promise<void> {
    const at = join(root, 'found', 'example')
    await mkdir(at, { recursive: true })
    await writeFile(join(at, 'toolkit.json'), JSON.stringify({ ...manifest, main: 'main.mjs' }))
    await writeFile(join(at, 'main.mjs'), body)
  }

  async function load(): Promise<Loader> {
    await cp(FIXTURE, join(root, 'found', 'words'), { recursive: true })
    const loader = new Loader({
      hostFor: (one, at) => makeMainHost(one, at, parts),
      activated: (id) => activated(id, parts),
      released: (id) => release(id, parts),
      log: parts.log
    })
    await loader.loadAll(await locate({ builtIn: join(root, 'found'), installed: join(root, 'none') }))
    return loader
  }
  const statuses = (loader: Loader): string[] => loader.states().map((one) => `${one.id} ${one.status}`).sort()
  const count = async (): Promise<string> => {
    const tool = parts.registry.list().find((one) => one.owner === 'words' && one.name === 'count')!
    const reply = await tool.run({}, project)
    return reply.content.map((c) => ('text' in c ? c.text : '')).join('')
  }

  const COUNTS = `export async function activate(host) {
  await new Promise((done) => setTimeout(done, 20))
  host.provide({ wordCount: (text) => text.split(/\\s+/).filter(Boolean).length })
}
`

  test("a dependency's provide is there before its dependent activates, however late in its own activate it came", async () => {
    await provider(COUNTS)
    const loader = await load()
    expect(statuses(loader)).toEqual(['example loaded', 'words loaded'])
    expect(await count()).toBe('3 words')
  })

  test('a dependency that failed leaves its dependent blocked, and provides nothing', async () => {
    await provider(`export function activate(host) {
  host.provide({ wordCount: () => 0 })
  throw new Error('no counting today')
}
`)
    const loader = await load()
    expect(statuses(loader)).toEqual(['example failed', 'words blocked'])
    expect(loader.states().find((one) => one.id === 'words')!.problem).toBe('needs example, which did not load')
    expect(makeMainHost({ ...manifest, id: 'leaning', dependsOn: ['example'] }, dir, parts).use('example')).toBeNull()
  })

  test('a dependency with nothing to give leaves its dependent to say so', async () => {
    await provider('export function activate() {}\n')
    const loader = await load()
    expect(loader.states().find((one) => one.id === 'words')!.problem).toBe('the example publishes nothing')
  })

  test('once a toolkit has started, its provide is refused', async () => {
    await provider(`export function activate(host) {
  globalThis.moldaLate = () => host.provide({})
}
`)
    await rm(join(root, 'found', 'words'), { recursive: true, force: true })
    const loader = new Loader({ hostFor: (one, at) => makeMainHost(one, at, parts), activated: (id) => activated(id, parts), released: (id) => release(id, parts), log: parts.log })
    await loader.loadAll(await locate({ builtIn: join(root, 'found'), installed: join(root, 'none') }))
    expect((globalThis as unknown as { moldaLate: () => void }).moldaLate).toThrow('provide is taken before activate returns')
  })
})

describe('1.2: where its engines run', () => {
  const FAKE = join(__dirname, '../../../test/fake-container.mjs')
  const REF = `ghcr.io/someone/example-engine@sha256:${'a'.repeat(64)}`
  let book: string
  const contained = (): Engines =>
    new Engines({
      envs: () => join(root, 'envs'),
      env: { ...process.env, MOLDA_FAKE_CONTAINER_BOOK: book },
      runtimeCommand: [process.execPath, FAKE],
      containerFor: () => ({ ref: REF, network: false }),
      placesFor: () => ({ project: null, cache: join(root, 'cache', 'toolkits', 'example'), previews: join(root, 'cache', 'previews', '.working'), shelf: null }),
      home: join(root, 'home'),
      runId: 'r1'
    })
  const readBook = async () => JSON.parse(await import('node:fs/promises').then((fs) => fs.readFile(book, 'utf8'))) as { containers: Record<string, { mounts: Array<{ source: string }> }>; calls: string[][] }

  beforeEach(async () => {
    book = join(root, 'book.json')
    await writeFile(book, JSON.stringify({ images: { [REF]: {} } }))
    await mkdir(join(root, 'home'))
  })

  test('where() is native unless the engines say a container, and runtime() asks the runtime', async () => {
    expect(host.engine.where!()).toBe('native')
    await parts.engines.disposeAll()
    parts.engines = contained()
    const there = makeMainHost(manifest, dir, parts)
    expect(there.engine.where!()).toBe('container')
    expect(await there.engine.runtime!()).toEqual({ found: true, kind: 'docker', version: '27.3.1', usable: true })
  })

  test("reads and writes reach the engines: a start in a container mounts them, and the toolkit's folder", async () => {
    await parts.engines.disposeAll()
    parts.engines = contained()
    const there = makeMainHost(manifest, dir, parts)
    const picked = join(root, 'picked.txt')
    await writeFile(picked, 'x')
    const engine = there.engine.start({ command: [process.execPath, '-e', "process.stdout.write('up\\n'); process.stdin.resume()"], reads: [picked] })
    await new Promise((done) => engine.stdout.once('data', done))
    // The stand-in may write its book after the engine's first words are heard.
    let box: Awaited<ReturnType<typeof readBook>>['containers'][string] | undefined
    for (let tries = 0; !box && tries < 200; tries++) {
      ;[box] = Object.values((await readBook()).containers ?? {})
      if (!box) await new Promise((r) => setTimeout(r, 25))
    }
    expect(box!.mounts.map((one) => one.source)).toEqual([dir, join(root, 'cache', 'toolkits', 'example'), join(root, 'cache', 'previews', '.working'), picked])
    expect(() => there.engine.start({ command: ['x'], reads: [join(root, 'gone')] })).toThrow(/reads\[0\] is not there/)
    await engine.dispose()
  })

  test('a native start passes over reads and writes, even of what is not there', async () => {
    const engine = host.engine.start({ command: [process.execPath, '-e', ''], reads: [join(root, 'gone')], writes: ['relative'] })
    expect((await engine.exited).code).toBe(0)
  })
})
