import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type BuildRecord, ORIGIN } from '@molda/sdk'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { z, type ZodRawShape } from 'zod'
import type { BlockedItem } from '../../shared/builds'
import type { CompareAnswer } from '../../shared/compare'
import type { ItemState } from '../../shared/items'
import type { JobState } from '../../shared/jobs'
import type { EndedJob } from '../jobs'
import type { LookRequest } from '../../shared/look'
import type { ProjectInfo } from '../../shared/project'
import { notRef } from '../../shared/ref'
import type { ShowAnswer, ShowRequest } from '../../shared/views'
import type { UnderWay } from '../builds'
import { inGltfSpace, square, testGlb } from '../../test/glb'
import { toolsOver } from '../../test/mcp'
import { MarkStore } from '../marks'
import { pngOf } from '../../test/png'
import { NoAnswer } from '../window'
import { type HostToolDeps, registerHostTools } from './hostTools'
import { ToolRegistry } from './registry'
import { text, TOOL_TEXT_LIMIT } from './reply'

const project: ProjectInfo = { id: 'p0123456789ab', dir: '/work/sim-panel', name: 'sim-panel' }

let registry: ToolRegistry
let toolkits: Array<{ id: string; name: string; state: string }>
let selected: Array<[string, string[], string]>
let selection: { ok: true } | { ok: false; problem: string }
let listed: ItemState[]
let switchedOn: string[]
/** What the window was asked to show, and what it answers. */
let shown: ShowRequest[]
let showAnswer: () => Promise<ShowAnswer>
/** What the window was asked to picture, and what it answers. */
let looked: LookRequest[]
let lookAnswer: (request: LookRequest) => Promise<unknown>
/** The options the toolkits registered for their views' capture, by `<toolkit>/<kind>/<view id>`. */
let captureShapes: Map<string, ZodRawShape>
/** The refs the items do not know. */
let unknown: string[]
/** What the running session was given of the toolkits. */
let session: ReadonlySet<string> | undefined
/** The requirement checks the toolkits offer. */
let offered: HostToolDeps['checks']
/** The mode of the running session. */
let mode: string | undefined
let inputs: ReturnType<HostToolDeps['items']['inputs']>
/** What was asked of the items. */
let asked: unknown[]
/** The records of each item, newest first, what runs, what the latest build printed, and who waits for records. */
let kept: Map<string, BuildRecord[]>
let running: UnderWay[]
let stuck: BlockedItem[]
let printed: Map<string, string>
let waiters: Set<(projectId: string, record: BuildRecord) => void>
/** What has happened by the time the kind of a new item has said what it reads. */
let answered: (itemId: string) => void
let jobsRunning: JobState[]
let jobsEnded: EndedJob[]
let compared: unknown[][]
let compareAnswer: CompareAnswer
/** What `builds` is told of the exports that follow an item's builds. */
let following: (itemId?: string) => string[]
const jobs: HostToolDeps['jobs'] = {
  running: (projectId) => (projectId === project.id ? jobsRunning : []),
  last: (projectId) => (projectId === project.id ? jobsEnded : [])
}
const builds: HostToolDeps['builds'] = {
  latest: (id, most = 1) => (kept.get(id) ?? []).slice(0, most),
  asked: async (_projectId, itemId) => answered(itemId),
  output: (id) => printed.get(id),
  underWay: (projectId) => (projectId === project.id ? running : []),
  blocked: (projectId) => (projectId === project.id ? stuck : []),
  onRecord: (fn) => (waiters.add(fn), () => void waiters.delete(fn))
}
/** A record of build `number`, which ended that many seconds into the minute. */
const record = (itemId: string, number: number, second: number, more: Partial<BuildRecord> = {}): BuildRecord => ({
  item: itemId, number, status: 'ok', verdict: `made ${number}`, problems: [], sources: {}, kept: false, counts: { error: 0, warning: 0, info: 0 },
  startedAt: `2026-03-01T10:00:${String(second - 2).padStart(2, '0')}.000Z`,
  endedAt: `2026-03-01T10:00:${String(second).padStart(2, '0')}.000Z`,
  ...more
})
const items: HostToolDeps['items'] = {
  list: async () => listed,
  switchedOn: () => switchedOn,
  create: async (_project, spec) => {
    asked.push(['create', spec])
    if (spec.id === 'taken') throw new Error('The id "taken" is taken.')
    return item(spec.id, { frame: null })
  },
  place: async (_project, id, frame) => void asked.push(['place', id, frame]),
  setReference: async (_project, id, reference) => {
    asked.push(['reference', id, reference])
    if (id === 'gone') throw new Error('There is no item "gone". The items are todo.')
  },
  inputs: () => inputs,
  describe: async (_project, ref) => ({ label: 'A title', line: `The line of ${ref}` }),
  knows: async (_project, ref) => !unknown.includes(ref)
}
const item = (id: string, more: Partial<ItemState> = {}): ItemState => ({
  id, toolkit: 'example', kind: 'note', kindName: 'Note', frame: ORIGIN, placedWith: null, state: 'ready', views: [{ id: 'text', name: 'Text' }], ...more
})
let mcp: Awaited<ReturnType<typeof toolsOver>>
let marks: MarkStore
let marksDir: string
/** What the scene draws of an item: for `todo`, a title off the middle; for any other, nothing. */
const drawing: HostToolDeps['scene']['drawing'] = async (_project, itemId) =>
  itemId === 'todo'
    ? {
        ok: true,
        glb: Buffer.from(testGlb([{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }], [[square(40, 0)], [square(10, 4, 0, 10)]])),
        refs: { format: 1, nodes: { body: 'body', title: 'title' }, ranges: [] }
      }
    : { ok: false, problem: 'its kind draws nothing' }
/** What the scene is asked of: `drawing`, unless a test puts another file there. */
let drawingOf = drawing

beforeEach(async () => {
  marksDir = await mkdtemp(join(tmpdir(), 'molda-tools-'))
  marks = new MarkStore({ project: () => project, items: async () => listed, notices: { notify: () => {} } })
  await marks.open({ ...project, dir: marksDir })
  registry = new ToolRegistry()
  toolkits = []
  selected = []
  selection = { ok: true }
  listed = []
  switchedOn = []
  asked = []
  session = undefined
  offered = () => []
  mode = undefined
  inputs = []
  kept = new Map()
  running = []
  stuck = []
  printed = new Map()
  waiters = new Set()
  answered = () => {}
  jobsRunning = []
  jobsEnded = []
  compared = []
  compareAnswer = { ok: true, from: 1, to: 2, lines: [], data: null }
  following = () => []
  shown = []
  unknown = []
  looked = []
  captureShapes = new Map()
  lookAnswer = async ({ size }) => ({ picture: { data: pngOf(size.width, size.height), mimeType: 'image/png', ...size } })
  showAnswer = async () => ({ outcome: 'shown' })
  registerHostTools(registry, {
    toolkits: () => toolkits,
    checks: (...args) => offered(...args),
    itemRemoval: {
      remove: async (_project, id, who) => {
        asked.push(['remove', id, who])
        if (id === 'theirs') throw new Error("The item theirs has 1 entry of the person's: ask them before it goes.")
      }
    },
    items,
    builds,
    jobs,
    compare: async (...args) => (compared.push(args), compareAnswer),
    show: (request) => (shown.push(request), showAnswer()),
    look: (request) => (looked.push(request), lookAnswer(request)),
    captureOptions: (toolkit, kind, viewId) => captureShapes.get(`${toolkit}/${kind}/${viewId}`),
    sessionToolkits: (id) => (id === project.id ? session : undefined),
    sessionMode: (id) => (id === project.id ? mode : undefined),
    followingExports: (_project, itemId) => following(itemId),
    marks,
    scene: { drawing: (...args) => drawingOf(...args) },
    selection: { set: (id, refs, from) => (selected.push([id, refs, from]), selection) }
  })
  mcp = await toolsOver({ project: (id) => (id === project.id ? project : undefined), registry, instructions: () => 'about' }, project.id)
})

afterEach(async () => {
  await mcp.close()
  await rm(marksDir, { recursive: true, force: true })
})

describe("MOLDA's own tools", () => {
  test("they are project, loaded up front and taking nothing, the items' three, the builds' three, jobs, compare, look, select, show and the marks' three", async () => {
    const tools = await mcp.list()
    expect(tools.map((t) => t.name)).toEqual(['build_sources', 'build_wait', 'builds', 'compare', 'describe', 'item_new', 'item_place', 'item_reference', 'item_remove', 'jobs', 'look', 'mark_add', 'mark_resolve', 'marks', 'project', 'select', 'show'])
    const own = tools.find((t) => t.name === 'project')!
    expect(own._meta?.['anthropic/alwaysLoad']).toBe(true)
    expect(own.inputSchema.properties).toEqual({})
  })

  test('project says the name, the folder and the toolkits', async () => {
    toolkits = [{ id: 'example', name: 'Example', state: 'ready' }]
    expect(await mcp.call('project')).toMatch(/Project sim-panel in .*\/sim-panel\. Toolkits: example \(ready\)\./)
  })

  test('each toolkit is said with its state, as it is when asked', async () => {
    toolkits = [{ id: 'example', name: 'Example', state: 'ready' }]
    await mcp.call('project')
    toolkits = [{ id: 'example', name: 'Example', state: 'not ready' }, { id: 'second', name: 'Second', state: 'did not load' }]
    expect((await mcp.call('project')).split('\n')[0]).toBe('Project sim-panel in /work/sim-panel. Toolkits: example (not ready), second (did not load).')
  })

  test('with no toolkit it says "Toolkits: none."', async () => {
    expect(await mcp.call('project')).toBe('Project sim-panel in /work/sim-panel. Toolkits: none.\nSwitched on: none.\nItems: none.')
  })

  test('a call for the id of no open project is refused in words', async () => {
    expect(await mcp.call('project', {}, 'p000000000000')).toMatch(/No project p000000000000 is open in MOLDA\./)
    expect((await mcp.result('project', {}, 'p000000000000')).isError).toBe(true)
  })

  test('a tool added to the registry after the server was mounted is listed by the next request', async () => {
    const own = ['build_sources', 'build_wait', 'builds', 'compare', 'describe', 'item_new', 'item_place', 'item_reference', 'item_remove', 'jobs', 'look','mark_add', 'mark_resolve', 'marks', 'project', 'select', 'show']
    expect((await mcp.list()).map((t) => t.name)).toEqual(own)
    registry.add({ owner: 'example', name: 'echo', description: 'Says it back', input: {}, run: () => text('echo') })
    expect((await mcp.list()).map((t) => t.name)).toEqual([...own, 'example_echo'])
    expect(await mcp.call('example_echo')).toBe('echo')
    registry.removeOwner('example')
    expect((await mcp.list()).map((t) => t.name)).toEqual(own)
  })
})

describe('the items', () => {
  test('project, describe and item_new ask with the toolkits the session was given', async () => {
    session = new Set(['example'])
    const given: unknown[] = []
    const real = { ...items }
    items.list = async (p, on) => (given.push(['list', on]), real.list(p))
    items.switchedOn = (p, on) => (given.push(['switchedOn', on]), real.switchedOn(p))
    items.describe = async (p, ref, on) => (given.push(['describe', on]), real.describe(p, ref))
    items.create = async (p, spec, on) => (given.push(['create', on]), real.create(p, spec))
    try {
      await mcp.call('project')
      await mcp.call('describe', { ref: 'todo' })
      await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 'todo' })
    } finally {
      Object.assign(items, real)
    }
    expect(given).toEqual([['switchedOn', session], ['list', session], ['describe', session], ['create', session], ['list', session]])
  })

  test('project says the toolkits switched on and each item with its kind, state, place and views', async () => {
    switchedOn = ['example', 'second']
    listed = [
      item('todo', { views: [{ id: 'scene', name: '3D' }, { id: 'text', name: 'Text' }] }),
      item('ideas', {
        frame: { position: [60, 0, 0], rotation: [0, 0, 90] }, state: 'folder-missing', problem: 'The folder ideas is not there.', views: []
      })
    ]
    expect((await mcp.call('project')).split('\n').slice(1)).toEqual([
      'Switched on: example, second.',
      'Items:',
      '- todo: Note of example, ready. At [0, 0, 0] mm, turned [0, 0, 0] degrees. Views: scene, text.',
      '- ideas: Note of example, folder-missing (The folder ideas is not there.). At [60, 0, 0] mm, turned [0, 0, 90] degrees. Views: none.'
    ])
  })

  test("project lists the checks an item's requirement may name, by the kind they are of, with their params", async () => {
    switchedOn = ['example']
    listed = [item('todo')]
    session = new Set(['example'])
    const given: unknown[] = []
    offered = (_project, on) => (
      given.push(on),
      [{ toolkit: 'example', def: { id: 'says-words', kind: 'note', name: 'Says words', description: 'The note\nholds these words.', input: { words: z.string(), twice: z.boolean().optional() }, run: async () => ({ state: 'passing' as const, words: 'Yes' }) } }]
    )
    expect((await mcp.call('project')).split('\n').slice(4)).toEqual([
      "Checks a requirement of an item may have (the `check` of mcp__molda__entry_add):",
      '- example_says-words, for a note of example: Says words. The note holds these words. params: words (string), twice (boolean, optional).'
    ])
    expect(given).toEqual([session])
  })

  test('project says of an item that has no place that it is not placed, and names those after the list', async () => {
    switchedOn = ['example']
    listed = [item('todo'), item('lid', { frame: null })]
    expect((await mcp.call('project')).split('\n').slice(3)).toEqual([
      '- todo: Note of example, ready. At [0, 0, 0] mm, turned [0, 0, 0] degrees. Views: text.',
      '- lid: Note of example, ready. Not placed in the Assembly yet. Views: text.',
      'Not placed in the Assembly yet: lid. mcp__molda__item_place places one.'
    ])
  })

  test('project says of an item whose kind draws nothing that it has no place, and does not name it as not placed', async () => {
    switchedOn = ['example']
    listed = [item('todo'), item('sum', { frame: null, drawsNothing: true }), item('lid', { frame: null })]
    expect((await mcp.call('project')).split('\n').slice(3)).toEqual([
      '- todo: Note of example, ready. At [0, 0, 0] mm, turned [0, 0, 0] degrees. Views: text.',
      '- sum: Note of example, ready. Draws nothing, so it has no place in the Assembly. Views: text.',
      '- lid: Note of example, ready. Not placed in the Assembly yet. Views: text.',
      'Not placed in the Assembly yet: lid. mcp__molda__item_place places one.'
    ])
    listed = [item('sum', { frame: null, drawsNothing: true })]
    expect((await mcp.call('project')).split('\n').slice(3)).toEqual(['- sum: Note of example, ready. Draws nothing, so it has no place in the Assembly. Views: text.'])
  })

  test('item_place places one that had no place with no rotation, unless one is given', async () => {
    listed = [item('lid', { frame: null })]
    expect(await mcp.call('item_place', { item: 'lid', position: [60, 0, 0] })).toBe('Placed lid at [60, 0, 0] mm, turned [0, 0, 0] degrees.')
    expect(asked).toEqual([['place', 'lid', { position: [60, 0, 0], rotation: [0, 0, 0] }]])
  })

  test('project says what an item placed with another stands on, and does not offer to place it', async () => {
    switchedOn = ['example']
    listed = [item('todo'), item('s1', { placedWith: 'todo' }), item('lid', { frame: null }), item('s2', { frame: null, placedWith: 'lid' })]
    expect((await mcp.call('project')).split('\n').slice(3)).toEqual([
      '- todo: Note of example, ready. At [0, 0, 0] mm, turned [0, 0, 0] degrees. Views: text.',
      '- s1: Note of example, ready. Stands on todo and moves with it, at [0, 0, 0] mm, turned [0, 0, 0] degrees. Views: text.',
      '- lid: Note of example, ready. Not placed in the Assembly yet. Views: text.',
      '- s2: Note of example, ready. Stands on lid and moves with it, which is not placed in the Assembly yet. Views: text.',
      'Not placed in the Assembly yet: lid. mcp__molda__item_place places one.'
    ])
  })

  test('item_place of an item that stands on another is refused with the words the items give', async () => {
    const words = 's1 stands on bracket and moves with it: move bracket instead.'
    const real = items.place
    items.place = async () => {
      throw new Error(words)
    }
    try {
      const refused = await mcp.result('item_place', { item: 's1', position: [0, 0, 0] })
      expect(refused.isError).toBe(true)
      expect(refused.content[0].text).toContain(words)
    } finally {
      items.place = real
    }
  })

  test('describe answers the label and the line of a ref', async () => {
    expect(await mcp.call('describe', { ref: 'todo/title' })).toBe('todo/title: A title\nThe line of todo/title')
  })

  test('describe takes many refs and answers one line for each, in their order, asking for each in turn', async () => {
    const real = items.describe
    const calls: string[] = []
    items.describe = async (project, ref, on) => (calls.push(ref), real(project, ref, on))
    try {
      expect(await mcp.call('describe', { refs: ['todo/title', 'todo/body'] })).toBe(
        'todo/title: A title · The line of todo/title\ntodo/body: A title · The line of todo/body'
      )
      expect(calls).toEqual(['todo/title', 'todo/body'])
    } finally {
      items.describe = real
    }
  })

  test('one ref of many that cannot be described says why on its own line, and the others are answered; all of them is a refusal', async () => {
    const real = items.describe
    items.describe = async (project, ref, on) => {
      if (ref.startsWith('gone')) throw new Error('There is no item "gone".\nItems: todo.')
      return real(project, ref, on)
    }
    try {
      const some = await mcp.result('describe', { refs: ['gone/a', 'todo'] })
      expect(some.isError).toBeFalsy()
      expect(some.content[0].text).toBe('gone/a: There is no item "gone". Items: todo.\ntodo: A title · The line of todo')
      expect((await mcp.result('describe', { refs: ['gone/a', 'gone/b'] })).isError).toBe(true)
    } finally {
      items.describe = real
    }
  })

  test('50 refs with long lines are all answered, each cut to its share of the text', async () => {
    const real = items.describe
    items.describe = async (_project, ref) => ({ label: 'L'.repeat(200), line: ref === 'todo/p0' ? 'short' : 'w'.repeat(500) })
    try {
      const said = await mcp.call('describe', { refs: Array.from({ length: 50 }, (_, i) => `todo/p${i}`) })
      const lines = said.split('\n')
      expect(lines).toHaveLength(50)
      expect(said.length).toBeLessThanOrEqual(TOOL_TEXT_LIMIT)
      lines.forEach((line, i) => expect(line.startsWith(`todo/p${i}: L`)).toBe(true))
      expect(lines[49]!.endsWith('…')).toBe(true)
    } finally {
      items.describe = real
    }
  })

  test.each<[string, Record<string, unknown>]>([
    ['neither a ref nor refs', {}],
    ['both', { ref: 'todo', refs: ['todo'] }]
  ])('describe given %s says what to give', async (_what, input) => {
    const answer = await mcp.result('describe', input)
    expect(answer.isError).toBe(true)
    expect(answer.content[0].text).toBe('Give `ref`, or `refs` with up to 50 of them, not both.')
  })

  test.each([[[]], [Array.from({ length: 51 }, () => 'todo')]])('describe refuses refs it cannot take: %#', async (refs) => {
    expect((await mcp.result('describe', { refs })).isError).toBe(true)
  })

  test('builds says which exports follow an item, whether or not it has builds', async () => {
    listed = [item('todo')]
    following = (itemId) => (itemId === 'lid' ? [] : ['Export that follows todo: S1, Words (from #1).'])
    expect(await mcp.call('builds', { item: 'todo' })).toContain('Export that follows todo: S1, Words (from #1).')
    expect(await mcp.call('builds')).toContain('Export that follows todo: S1, Words (from #1).')
  })

  test('item_new makes the item and says where, and a refusal is said in its words', async () => {
    expect(await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 'todo' })).toBe(
      'Made todo, a Note of example, in the folder todo. molda.json lists it. It is not placed in the Assembly yet: mcp__molda__item_place places it.'
    )
    expect(asked).toEqual([['create', { toolkit: 'example', kind: 'note', id: 'todo' }]])
    const refused = await mcp.result('item_new', { toolkit: 'example', kind: 'note', id: 'taken' })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toBe('The id "taken" is taken.')
  })

  test.each<[string, Partial<ItemState>, string]>([
    ['an item that is placed', { placedWith: 'lid' }, 'It stands on lid and moves with it.'],
    ['one that is not placed yet', { placedWith: 'lid', frame: null }, 'It stands on lid and moves with it, which is not placed in the Assembly yet.']
  ])('item_new waits for what the new item is placed with, and never says to place one placed with %s', async (_what, then, words) => {
    // The kind answers after `create` has: what the item is listed as then is what is said.
    answered = () => void (listed = [item('s1', then)])
    expect(await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 's1' })).toBe(`Made s1, a Note of example, in the folder s1. molda.json lists it. ${words}`)
  })

  test('item_new passes input on,and says in its description where the fields are listed', async () => {
    await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 'todo', input: { source: '/a/b.txt', times: 2 } })
    expect(asked).toEqual([['create', { toolkit: 'example', kind: 'note', id: 'todo', input: { source: '/a/b.txt', times: 2 } }]])
    const tool = (await mcp.list()).find((one) => one.name === 'item_new')!
    expect(tool.description).toContain('`input`, whose fields `project` lists')
  })

  test('project lists the input each kind takes, each field with what it is, for the toolkits the session was given', async () => {
    session = new Set(['example'])
    const given: unknown[] = []
    const real = items.inputs
    inputs = [{ toolkit: 'example', kind: 'note', fields: [{ name: 'source', description: 'The file\nto start from' }, { name: 'times' }] }]
    items.inputs = (p, on) => (given.push(on), real(p, on))
    try {
      expect(await mcp.call('project')).toContain(
        '\nInput a new item takes (the `input` of mcp__molda__item_new):\n- example, kind note: source (The file to start from); times.'
      )
    } finally {
      items.inputs = real
    }
    expect(given).toEqual([session])
  })

  test('item_new makes nothing while the session is in plan mode, whoever let the call through', async () => {
    mode = 'plan'
    const refused = await mcp.result('item_new', { toolkit: 'example', kind: 'note', id: 'todo' })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toBe('No item was made: this chat is in the mode Plan first, which changes nothing. Make it once the person has approved the plan or chosen another mode.')
    expect(asked).toEqual([])
    mode = 'acceptEdits'
    await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 'todo' })
    expect(asked).toHaveLength(1)
  })

  describe('reference items', () => {
    test("item_new's `reference` is handed to the items beside the kind and the id, and says so in the reply", async () => {
      const real = items.create
      items.create = async (_project, spec) => (asked.push(['create', spec]), item(spec.id, { frame: null, reference: true }))
      try {
        expect(await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 'rig', reference: true })).toBe(
          'Made rig, a Note of example, in the folder rig. molda.json lists it. It is a reference: it exists and is not made here. It is not placed in the Assembly yet: mcp__molda__item_place places it.'
        )
        expect(asked).toEqual([['create', { toolkit: 'example', kind: 'note', id: 'rig', reference: true }]])
        asked = []
        await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 'lid', reference: false })
        expect(asked).toEqual([['create', { toolkit: 'example', kind: 'note', id: 'lid', reference: false }]])
        asked = []
        await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 'bare' })
        // Not given: the kind's `startsAsReference` says, and the call does not.
        expect(asked).toEqual([['create', { toolkit: 'example', kind: 'note', id: 'bare' }]])
      } finally {
        items.create = real
      }
    })

    test('item_new says that the kind made a reference even when the call did not ask for one', async () => {
      const real = items.create
      items.create = async (_project, spec) => item(spec.id, { frame: null, reference: true })
      try {
        expect(await mcp.call('item_new', { toolkit: 'example', kind: 'note', id: 'room' })).toContain('It is a reference')
      } finally {
        items.create = real
      }
    })

    test('item_reference sets and clears it, and says which', async () => {
      listed = [item('todo')]
      expect(await mcp.call('item_reference', { item: 'todo', reference: true })).toBe('todo is a reference now: the Assembly draws it only when its switch is on.')
      expect(await mcp.call('item_reference', { item: 'todo', reference: false })).toBe('todo is not a reference now.')
      expect(asked).toEqual([['reference', 'todo', true], ['reference', 'todo', false]])
    })

    test('item_reference of an item that is not there is refused in the words the items give', async () => {
      const refused = await mcp.result('item_reference', { item: 'gone', reference: true })
      expect(refused.isError).toBe(true)
      expect(refused.content[0].text).toContain('There is no item "gone". The items are todo.')
    })

    test('item_reference changes nothing while the session is in plan mode, whoever let the call through', async () => {
      mode = 'plan'
      const refused = await mcp.result('item_reference', { item: 'todo', reference: true })
      expect(refused.isError).toBe(true)
      expect(refused.content[0].text).toBe('Nothing was changed: this chat is in the mode Plan first, which changes nothing. Change it once the person has approved the plan or chosen another mode.')
      expect(asked).toEqual([])
      mode = 'acceptEdits'
      await mcp.call('item_reference', { item: 'todo', reference: true })
      expect(asked).toEqual([['reference', 'todo', true]])
    })

    test('project says which items are references, and one that is not placed is still named as not placed', async () => {
      switchedOn = ['example']
      listed = [item('todo'), item('rig', { reference: true }), item('room', { reference: true, frame: null })]
      expect((await mcp.call('project')).split('\n').slice(3)).toEqual([
        '- todo: Note of example, ready. At [0, 0, 0] mm, turned [0, 0, 0] degrees. Views: text.',
        '- rig: Note of example, ready. A reference. At [0, 0, 0] mm, turned [0, 0, 0] degrees. Views: text.',
        '- room: Note of example, ready. A reference. Not placed in the Assembly yet. Views: text.',
        'Not placed in the Assembly yet: room. mcp__molda__item_place places one.'
      ])
    })

    test("item_new's description says what a reference is, and item_reference's says who the change is for", async () => {
      const tools = await mcp.list()
      expect(tools.find((one) => one.name === 'item_new')!.inputSchema.properties).toHaveProperty('reference')
      expect(tools.find((one) => one.name === 'item_reference')!.inputSchema.properties).toEqual({ item: expect.anything(), reference: expect.anything() })
      expect(tools.find((one) => one.name === 'item_reference')!.description).toContain('exists and is not made')
    })
  })

  test('item_remove removes the item as the agent, says the folder stays, and a refusal is said in its words', async () => {
    expect(await mcp.call('item_remove', { item: 'todo' })).toBe(
      'Removed todo from molda.json, with its links and the entries that went with them. Its folder todo and the files in it are untouched.'
    )
    expect(asked).toEqual([['remove', 'todo', { by: 'agent' }]])
    const refused = await mcp.result('item_remove', { item: 'theirs' })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toBe("The item theirs has 1 entry of the person's: ask them before it goes.")
  })

  test('item_remove takes the item of this strict shape alone, and its description says the person is asked', async () => {
    expect((await mcp.result('item_remove', { item: 'todo', id: 'x' })).isError).toBe(true)
    const tool = (await mcp.list()).find((one) => one.name === 'item_remove')!
    expect(tool.description).toContain('The person is asked first')
    expect(tool.description).toContain('folder and its files are not deleted')
  })

  test('item_remove removes nothing while the session is in plan mode, whoever let the call through', async () => {
    mode = 'plan'
    const refused = await mcp.result('item_remove', { item: 'todo' })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toBe('No item was removed: this chat is in the mode Plan first, which changes nothing. Remove it once the person has approved the plan or chosen another mode.')
    expect(asked).toEqual([])
    mode = 'acceptEdits'
    await mcp.call('item_remove', { item: 'todo' })
    expect(asked).toHaveLength(1)
  })

  test('item_place places an item, keeping its rotation when none is given', async () => {
    listed = [item('todo', { frame: { position: [1, 2, 3], rotation: [0, 0, 45] } })]
    expect(await mcp.call('item_place', { item: 'todo', position: [60, 0, 0] })).toBe('Placed todo at [60, 0, 0] mm, turned [0, 0, 45] degrees.')
    await mcp.call('item_place', { item: 'todo', position: [0, 0, 0], rotation: [90, 0, 0] })
    expect(asked).toEqual([
      ['place', 'todo', { position: [60, 0, 0], rotation: [0, 0, 45] }],
      ['place', 'todo', { position: [0, 0, 0], rotation: [90, 0, 0] }]
    ])
  })

  test('item_place of a position that is not three numbers is refused and places nothing', async () => {
    expect((await mcp.result('item_place', { item: 'todo', position: [60, 0] })).isError).toBe(true)
    expect(asked).toEqual([])
  })
})

describe('select', () => {
  test('takes a list of refs and nothing else', async () => {
    const tool = (await mcp.list()).find((t) => t.name === 'select')!
    expect(tool.inputSchema).toMatchObject({ properties: { refs: { type: 'array', items: { type: 'string' }, maxItems: 50 } }, required: ['refs'], additionalProperties: false })
    expect((await mcp.result('select', {})).isError).toBe(true)
    expect((await mcp.result('select', { refs: Array.from({ length: 51 }, () => 'box') })).isError).toBe(true)
    expect(selected).toEqual([])
  })

  test('selects them in the open project, and says what is selected', async () => {
    expect(await mcp.call('select', { refs: ['box/F12', 'buttons'] })).toBe('Selected box/F12, buttons.')
    expect(await mcp.call('select', { refs: ['box', 'box'] })).toBe('Selected box.')
    expect(await mcp.call('select', { refs: [] })).toBe('Nothing is selected now.')
    expect(selected).toEqual([[project.id, ['box/F12', 'buttons'], 'agent'], [project.id, ['box', 'box'], 'agent'], [project.id, [], 'agent']])
  })

  test('a selection that is refused is answered in its words', async () => {
    selection = { ok: false, problem: 'There is no item "lid".' }
    const answer = await mcp.result('select', { refs: ['lid'] })
    expect(answer.isError).toBe(true)
    expect(answer.content[0].text).toBe('There is no item "lid".')
  })
})

describe('show', () => {
  const views = [{ id: 'scene', name: '3D' }, { id: 'text', name: 'Text' }]
  beforeEach(() => {
    listed = [item('todo', { views }), item('ideas', { views: [{ id: 'text', name: 'Text' }] }), item('bare', { views: [] })]
  })
  const refusal = async (args: Record<string, unknown>): Promise<string> => {
    const answer = await mcp.result('show', args)
    expect(answer.isError).toBe(true)
    expect(shown).toEqual([])
    return answer.content[0].text!
  }

  test('takes a view, and a ref beside it', async () => {
    const tool = (await mcp.list()).find((t) => t.name === 'show')!
    expect(tool.inputSchema).toMatchObject({ properties: { view: { type: 'string' }, ref: { type: 'string' } }, required: ['view'], additionalProperties: false })
  })

  test.each([
    [{ view: 'lid' }, 'There is no item "lid". The items are todo, ideas, bare.'],
    [{ view: 'lid/text' }, 'There is no item "lid". The items are todo, ideas, bare.'],
    [{ view: 'todo/plan' }, 'todo has no view "plan". Its views are scene, text.'],
    [{ view: 'ideas/scene' }, 'ideas has no view "scene". Its views are text.'],
    [{ view: 'bare/text' }, 'bare has no view "text". It has no views.'],
    [{ view: 'assembly', ref: 'lid/x' }, 'There is no item "lid". The items are todo, ideas, bare.'],
    [{ view: 'todo', ref: 'ideas/title' }, "ideas/title is not one of todo's."],
    [{ view: 'todo/text', ref: 'lid' }, "lid is not one of todo's."]
  ])('refuses %o in words', async (args, words) => {
    expect(await refusal(args)).toBe(words)
  })

  test.each<[string, Partial<ItemState>, string, string]>([
    ['has no views to name', { state: 'toolkit-missing', problem: 'The toolkit "other" is not here.', views: [] }, 'lost/text', 'lost/text cannot be shown: The toolkit "other" is not here.'],
    ['does not list the view asked for', { state: 'toolkit-off', problem: 'Example is switched off in this project.', views }, 'lost/plan', 'lost/plan cannot be shown: Example is switched off in this project.'],
    ['says no more than its state', { state: 'toolkit-failed', views: [] }, 'lost/text', 'lost/text cannot be shown: toolkit-failed']
  ])('says why a view of an item that is not ready and %s cannot be shown', async (_what, more, view, words) => {
    listed = [item('lost', more)]
    expect(await refusal({ view })).toBe(words)
  })

  describe("with a problem of the item's last ended job", () => {
    beforeEach(() => {
      jobsEnded = [
        ended('todo', 40, {
          problems: [{ message: 'placed', at: { view: 'todo/text', data: { line: 7 } } }, { message: 'named', ref: 'todo/title' }, { message: 'nowhere' }]
        })
      ]
      // A build with problems of its own, which are not the ones asked for.
      kept.set('todo', [record('todo', 4, 30, { problems: [{ message: 'of the build', ref: 'todo/old' }] })])
    })

    test('is asked for with `job` beside its number', async () => {
      const tool = (await mcp.list()).find((t) => t.name === 'show')!
      expect(tool.inputSchema).toMatchObject({ properties: { job: { type: 'boolean' } } })
      expect(tool.description).toContain('`job: true`')
    })

    test.each(['todo', 'todo/text'])('that says a place, asked with %s, shows its view and passes it its data', async (view) => {
      expect(await mcp.call('show', { view, problem: 1, job: true })).toBe('Showing todo/text at problem 1 of Counting for todo.')
      expect(shown).toEqual([{ projectId: project.id, view: 'todo/text', ref: null, how: 'select', at: { data: { line: 7 } } }])
    })

    test('that says a ref shows it', async () => {
      expect(await mcp.call('show', { view: 'todo', problem: 2, job: true })).toBe('Showing todo with todo/title framed.')
      expect(shown).toEqual([{ projectId: project.id, view: 'todo', ref: 'todo/title', how: 'frame' }])
    })

    test("without `job`, or with it false, is the build's", async () => {
      await mcp.call('show', { view: 'todo', problem: 1 })
      await mcp.call('show', { view: 'todo', problem: 1, job: false })
      expect(shown.map((one) => one.ref)).toEqual(['todo/old', 'todo/old'])
    })

    test.each<[Record<string, unknown>, string]>([
      [{ view: 'todo', job: true }, '`job` goes with `problem`: say which.'],
      [{ view: 'assembly', problem: 1, job: true }, "A job is of an item: name the item, or a view of it."],
      [{ view: 'ideas', problem: 1, job: true }, 'ideas has no ended job.'],
      [{ view: 'todo', problem: 4, job: true }, 'Counting for todo, its last ended job, has no problem 4: it has 3.'],
      [{ view: 'todo', problem: 3, job: true }, 'Problem 3 of Counting for todo says no place: it has no ref and no view.']
    ])('is refused for %o in words', async (args, words) => {
      expect(await refusal(args)).toBe(words)
    })

    test('whose place is in a view the item has not is refused', async () => {
      jobsEnded = [ended('todo', 40, { problems: [{ message: 'm', at: { view: 'todo/plan', data: 1 } }] })]
      expect(await refusal({ view: 'todo', problem: 1, job: true })).toBe(
        'Problem 1 of Counting for todo cannot be shown. "todo/plan" is not a view of todo a mark can be in. Those are todo/text.'
      )
    })
  })

  describe('with a problem of the latest build', () => {
    const place = { view: 'todo/text', data: { line: 3 } }
    beforeEach(() => {
      kept.set('todo', [
        record('todo', 4, 30, {
          problems: [
            { message: 'placed', at: place },
            { message: 'named', ref: 'todo/title' },
            { message: 'both', ref: 'todo/title', at: place },
            { message: 'nowhere' }
          ]
        }),
        record('todo', 3, 20, { problems: Array.from({ length: 9 }, () => ({ message: 'old', ref: 'todo/old' })) })
      ])
    })
    const asks = (view: string, ref: string | null, how: ShowRequest['how'], at?: { data: unknown }) =>
      [{ projectId: project.id, view, ref, how, ...(at ? { at } : {}) }]

    test('takes its number, from 1', async () => {
      const tool = (await mcp.list()).find((t) => t.name === 'show')!
      expect(tool.inputSchema).toMatchObject({ properties: { problem: { type: 'integer', minimum: 1 } } })
      expect((await mcp.result('show', { view: 'todo', problem: 0 })).isError).toBe(true)
    })

    test.each(['todo', 'todo/text'])('that says a place, asked with %s, shows the view of the place and passes it its data', async (view) => {
      expect(await mcp.call('show', { view, problem: 1 })).toBe('Showing todo/text at problem 1 of todo #4.')
      expect(shown).toEqual(asks('todo/text', null, 'select', { data: { line: 3 } }))
    })

    test('with a place and a ref goes to the place', async () => {
      await mcp.call('show', { view: 'todo', problem: 3 })
      expect(shown).toEqual(asks('todo/text', null, 'select', { data: { line: 3 } }))
    })

    test.each<[string, number, ShowRequest['how']]>([
      ['todo', 2, 'frame'],
      ['todo/scene', 2, 'frame'],
      ['todo/text', 2, 'select'],
      // A view that is not the one of its place: its ref is shown there.
      ['todo/scene', 3, 'frame']
    ])('that says a ref, asked with %s (problem %i), shows that view with the ref, to %s it', async (view, problem, how) => {
      expect(await mcp.call('show', { view, problem })).toBe(`Showing ${view} with todo/title framed.`)
      expect(shown).toEqual(asks(view, 'todo/title', how))
    })

    test('says that a person who is busy was offered it, by the view of the place', async () => {
      showAnswer = async () => ({ outcome: 'offered' })
      expect(await mcp.call('show', { view: 'todo', problem: 1 })).toBe(
        'The person is busy in the view; it is offered to them: "Claude wants to show todo/text".'
      )
    })

    test.each<[Record<string, unknown>, string]>([
      [{ view: 'todo', problem: 1, ref: 'todo/title' }, 'Give a ref or a problem, not both.'],
      [{ view: 'assembly', problem: 1 }, "A problem is one of an item's builds: name the item, or a view of it."],
      [{ view: 'ideas', problem: 1 }, 'ideas has no builds yet.'],
      [{ view: 'todo', problem: 5 }, 'todo #4, its latest build, has no problem 5: it has 4.'],
      [{ view: 'todo', problem: 4 }, 'Problem 4 of todo #4 says no place: it has no ref and no view.'],
      [{ view: 'todo/scene', problem: 1 }, 'Problem 1 of todo #4 is a place in todo/text: show todo, or that view.']
    ])('is refused for %o in words', async (args, words) => {
      expect(await refusal(args)).toBe(words)
    })

    test('of a build with none is refused', async () => {
      kept.set('ideas', [record('ideas', 1, 10)])
      expect(await refusal({ view: 'ideas', problem: 1 })).toBe('ideas #1, its latest build, has no problems.')
    })

    test('whose ref the item does not know is refused', async () => {
      unknown = ['todo/title']
      expect(await refusal({ view: 'todo', problem: 2 })).toBe("todo/title is not one of todo's.")
    })

    // A record is read from a file in the project, and a toolkit named the view.
    test.each<[string, unknown, string]>([
      ['a view the item has not', { view: 'todo/plan', data: 1 }, '"todo/plan" is not a view of todo a mark can be in. Those are todo/text.'],
      ['a view of another item', { view: 'ideas/text', data: 1 }, '"ideas/text" is not a view of todo a mark can be in. Those are todo/text.'],
      ['the 3D view, whose places are refs', { view: 'todo/scene', data: 1 }, '"todo/scene" is not a view of todo a mark can be in. Those are todo/text.'],
      ['more than 4 KB', { view: 'todo/text', data: 'x'.repeat(4097) }, "A view anchor's data is at most 4 KB of JSON, and this is more."]
    ])('whose place is in %s is refused', async (_what, at, why) => {
      kept.set('todo', [record('todo', 4, 30, { problems: [{ message: 'm', at: at as { view: string; data: unknown } }] })])
      expect(await refusal({ view: 'todo', problem: 1 })).toBe(`Problem 1 of todo #4 cannot be shown. ${why}`)
    })
  })

  test('refuses what is no ref', async () => {
    expect(await refusal({ view: 'assembly', ref: 'a b' })).toBe(
      '"a b" is not a ref: a ref is an item\'s id, or the id, "/" and a rest with no white space, 200 characters at most.'
    )
  })

  test("refuses a ref its item does not know", async () => {
    unknown = ['todo/lid']
    expect(await refusal({ view: 'todo/text', ref: 'todo/lid' })).toBe("todo/lid is not one of todo's.")
    expect(await refusal({ view: 'assembly', ref: 'todo/lid' })).toBe("todo/lid is not one of todo's.")
  })

  test.each<[string, string | undefined, ShowRequest['how']]>([
    ['assembly', 'todo/title', 'frame'],
    ['todo/scene', 'todo/title', 'frame'],
    // An item's page opens on its first view.
    ['todo', 'todo/title', 'frame'],
    ['ideas', 'ideas/title', 'select'],
    ['todo/text', 'todo/title', 'select'],
    ['map', 'todo', 'select'],
    ['map', undefined, 'select']
  ])('asks the window for %s with %s, to %s it', async (view, ref, how) => {
    expect(await mcp.call('show', ref === undefined ? { view } : { view, ref })).toBe(
      ref === undefined ? `Showing ${view}.` : `Showing ${view} with ${ref} framed.`
    )
    expect(shown).toEqual([{ projectId: project.id, view, ref: ref ?? null, how }])
  })

  test('says nothing is framed when the window drew nothing of the ref, and the usual words when it did or does not say', async () => {
    showAnswer = async () => ({ outcome: 'shown', nothingDrawn: true })
    expect(await mcp.call('show', { view: 'todo', ref: 'todo/title' })).toBe(
      'Showing todo. todo/title has nothing the 3D view can draw, so nothing is framed.'
    )
    expect(await mcp.call('show', { view: 'map' })).toBe('Showing map.')
    showAnswer = async () => ({ outcome: 'shown', nothingDrawn: false })
    expect(await mcp.call('show', { view: 'todo', ref: 'todo/title' })).toBe('Showing todo with todo/title framed.')
  })

  test('says that a person who is busy was offered it', async () => {
    showAnswer = async () => ({ outcome: 'offered' })
    expect(await mcp.call('show', { view: 'todo/text', ref: 'todo/title' })).toBe(
      'The person is busy in the view; it is offered to them: "Claude wants to show todo/text".'
    )
  })

  test('is refused in words when the window does not answer, or answers nonsense', async () => {
    showAnswer = async () => {
      throw new Error('the window did not answer in 10 s')
    }
    const silent = await mcp.result('show', { view: 'assembly' })
    expect(silent.isError).toBe(true)
    expect(silent.content[0].text).toBe('The window did not show assembly: the window did not answer in 10 s.')
    showAnswer = async () => ({}) as ShowAnswer
    expect((await mcp.result('show', { view: 'assembly' })).content[0].text).toBe('The window did not show assembly: it answered nothing that can be read.')
  })
})

describe('the marks', () => {
  beforeEach(() => {
    listed = [item('todo'), item('ideas')]
  })

  test("mark_add pins the centre of a ref as the agent's, and says where", async () => {
    expect(await mcp.call('mark_add', { ref: 'todo/title', note: 'here' })).toBe('Put mark #1 on todo/title: a pin at [0, 10, 4] mm in the frame of todo.')
    await mcp.call('mark_add', { ref: 'todo', note: 'all of it' })
    expect(marks.list(project.id)).toMatchObject([
      { item: 'todo', status: 'sent', by: 'agent', note: 'here', anchor: { in: 'scene', ref: 'todo/title', point: [0, 10, 4] } },
      { item: 'todo', anchor: { in: 'scene', ref: 'todo', point: [0, 0, 2] } }
    ])
  })

  test("mark_add pins in millimetres, Z up, on a file in the glTF standard's space", async () => {
    const real = drawingOf
    drawingOf = async () => ({ ok: true, glb: Buffer.from(testGlb([{ name: 'title', mesh: 0 }], [[inGltfSpace(square(10, 4, 0, 10))]])), refs: { format: 1, nodes: { title: 'title' }, ranges: [] }, space: 'gltf' })
    try {
      expect(await mcp.call('mark_add', { ref: 'todo/title', note: 'here' })).toBe('Put mark #1 on todo/title: a pin at [0, 10, 4] mm in the frame of todo.')
    } finally {
      drawingOf = real
    }
  })

  test('mark_add refuses in words what no pin can be put on, and puts none', async () => {
    const refused = async (ref: string): Promise<string> => {
      const answer = await mcp.result('mark_add', { ref, note: 'x' })
      expect(answer.isError).toBe(true)
      return answer.content[0].text!
    }
    expect(await refused('a b')).toBe('"a b" is not a ref: a ref is an item\'s id, or the id, "/" and a rest with no white space, 200 characters at most.')
    expect(await refused('lid/x')).toBe('There is no item "lid". The items are todo, ideas.')
    expect(await refused('ideas')).toBe('No pin can be put on ideas: ideas draws nothing in 3D (its kind draws nothing).')
    expect(await refused('todo/lid')).toBe('The 3D view draws nothing of todo that is todo/lid, so no pin can be put on it. It draws todo/body, todo/title.')
    expect((await mcp.result('mark_add', { ref: 'todo', note: 'x'.repeat(2001) })).isError).toBe(true)
    expect(marks.list(project.id)).toEqual([])
  })

  test('mark_add says why no pin is put where the file asks for too much work', async () => {
    const many = Array.from({ length: 200_001 }, () => ({}))
    const real = drawingOf
    drawingOf = async () => ({ ok: true, glb: Buffer.from(testGlb(many, [])), refs: { format: 1, nodes: {}, ranges: [] } })
    try {
      const answer = await mcp.result('mark_add', { ref: 'todo', note: 'x' })
      expect(answer.isError).toBe(true)
      expect(answer.content[0].text).toBe('No pin can be put on todo: its 3D file has over 200000 nodes and primitives to walk.')
    } finally {
      drawingOf = real
    }
    expect(marks.list(project.id)).toEqual([])
  })

  test('marks lists them with where each is, who put it and how it stands', async () => {
    expect(await mcp.call('marks')).toBe('No marks.')
    await mcp.call('mark_add', { ref: 'todo/title', note: 'say "hi"' })
    await marks.add(project.id, { item: 'todo', anchor: { in: 'view', view: 'todo/text', data: { line: 2 } }, note: '', by: 'person' })
    await marks.add(project.id, { item: 'ideas', anchor: { in: 'scene', ref: null, point: [1, 2, 3] }, note: 'gone soon', by: 'person' })
    await marks.resolve(project.id, '3', 'done with it')
    listed = [item('todo')]
    expect((await mcp.call('marks')).split('\n')).toEqual([
      '#1 sent, by the agent, on todo/title, at [0, 10, 4] mm in the frame of todo: "say \\"hi\\""',
      '#2 draft, by the person, on todo/text, in that view: ""',
      '#3 resolved, by the person, on ideas (missing item), at [1, 2, 3] mm in the frame of ideas: "gone soon" Resolved: "done with it"'
    ])
    expect(await mcp.call('marks', { status: 'draft' })).toMatch(/^#2 [^\n]*$/)
    expect(await mcp.call('marks', { item: 'ideas' })).toMatch(/^#3 [^\n]*$/)
    expect(await mcp.call('marks', { item: 'todo', status: 'resolved' })).toBe('No marks match.')
    expect((await mcp.result('marks', { status: 'open' })).isError).toBe(true)
  })

  test('marks leaves out the oldest of too many to say, and says how many', async () => {
    for (let i = 0; i < 12; i++) await mcp.call('mark_add', { ref: 'todo', note: 'n'.repeat(1000) })
    const said = await mcp.call('marks')
    expect(said.length).toBeLessThanOrEqual(8000)
    expect(said).toMatch(/^\d+ older ones are left out: ask for one item or one status\.\n/)
    expect(said).toContain('#12 sent')
    expect(said).not.toContain('#1 sent')
    expect(said).not.toContain('(cut:')
  })

  test('mark_resolve resolves one, with a note of what was done, and refuses in words', async () => {
    await mcp.call('mark_add', { ref: 'todo', note: 'x' })
    expect(await mcp.call('mark_resolve', { id: '1', note: 'fixed' })).toBe('Resolved mark #1.')
    expect(marks.list(project.id)[0]).toMatchObject({ status: 'resolved', resolution: 'fixed' })
    const again = await mcp.result('mark_resolve', { id: '#1' })
    expect(again.isError).toBe(true)
    expect(again.content[0].text).toBe('Mark #1 is resolved already.')
  })
})

describe('look', () => {
  const scene = { id: 'scene', name: '3D' }
  const textView = { id: 'text', name: 'Text' }
  beforeEach(() => {
    listed = [
      item('todo', { views: [scene, textView] }),
      item('ideas', { views: [textView] }),
      item('gone', { state: 'folder-missing', problem: 'The folder gone is not there.', views: [scene, textView] }),
      item('lost', { state: 'toolkit-missing', problem: 'The toolkit "other" is not here.', views: [] })
    ]
  })

  /** The words of a refusal, which asked the window nothing. */
  const refusal = async (args: Record<string, unknown>): Promise<string> => {
    const result = await mcp.result('look', args)
    expect(result.isError).toBe(true)
    expect(looked).toEqual([])
    return result.content[0].text!
  }

  describe('an alternate', () => {
    const alternates = [
      { name: 'printables', label: 'As printed', content: { glb: '/out/p.glb', version: '1' } },
      { name: 'open', label: 'Opened up', content: { glb: '/out/o.glb', version: '1' } }
    ]
    const picture = { data: pngOf(1280, 800), mimeType: 'image/png', width: 1280, height: 800 }
    beforeEach(() => {
      // The newest good build is the one drawn, behind a later failure too.
      kept.set('todo', [record('todo', 2, 2, { status: 'failed' }), record('todo', 1, 1, { alternates, kept: true })])
    })

    test("is asked of the window by its name, for an item's 3D view, and the line says which it is", async () => {
      const camera = { position: [0, -100, 50], target: [0, 0, 0] }
      const result = await mcp.result('look', { view: 'todo/scene', alternate: 'printables', camera })
      expect(result.content[0].text).toBe('todo/scene, the alternate "As printed", 1280x800.')
      expect(looked[0]).toMatchObject({ view: 'todo/scene', alternate: 'printables', camera })
    })

    test('an item alone that opens in its 3D view takes one too', async () => {
      expect((await mcp.result('look', { view: 'todo', alternate: 'open' })).content[0].text).toBe('todo/scene, the alternate "Opened up", 1280x800.')
    })

    test.each<[string, Record<string, unknown>, string]>([
      ['the Assembly', { view: 'assembly', alternate: 'open' }, "assembly is not an item's 3D view: only that draws an alternate."],
      ["a toolkit's view", { view: 'todo/text', alternate: 'open' }, "todo/text is not an item's 3D view: only that draws an alternate."],
      ['one with a ref', { view: 'todo/scene', alternate: 'open', ref: 'todo/title' }, 'An alternate has no refs: give no ref.'],
      ['a name the build has not', { view: 'todo/scene', alternate: 'flat' }, 'todo has no alternate "flat": its newest good build has printables, open.']
    ])('is refused in %s', async (_what, args, words) => {
      expect(await refusal(args)).toBe(words)
    })

    test('is refused for an item whose newest good build answered none, or whose folder is gone', async () => {
      kept.set('todo', [record('todo', 1, 1, { kept: true })])
      expect(await refusal({ view: 'todo/scene', alternate: 'open' })).toBe('todo has no alternate "open": its newest good build has none.')
      kept.set('todo', [record('todo', 1, 1, { alternates, kept: false })])
      expect(await refusal({ view: 'todo/scene', alternate: 'open' })).toBe('todo has no alternate "open": its newest good build has none.')
    })

    test('with none asked, the main content is pictured, and the line says which alternate the person is looking at', async () => {
      lookAnswer = async () => ({ picture, looking: 'printables' })
      const result = await mcp.result('look', { view: 'todo/scene' })
      expect(result.content[0].text).toBe('todo/scene, 1280x800.\nThe person is looking at As printed (alternate "printables").')
      expect(looked[0]).not.toHaveProperty('alternate')
    })

    test.each([['a name the build has not', { view: 'todo/scene' }, 'flat'], ['what is no name', { view: 'todo/scene' }, 7], ['the Assembly', { view: 'assembly' }, 'printables']])(
      'says nothing of the person for %s from the window',
      async (_what, args, looking) => {
        lookAnswer = async () => ({ picture, looking })
        expect((await mcp.result('look', args)).content[0].text).not.toContain('The person is looking')
      }
    )
  })

  test('answers one PNG and a line saying what it is of', async () => {
    const result = await mcp.result('look', { view: 'assembly' })
    expect(result.isError).toBeFalsy()
    expect(result.content).toEqual([
      { type: 'text', text: 'assembly, 1280x800.' },
      { type: 'image', data: Buffer.from(pngOf(1280, 800)).toString('base64'), mimeType: 'image/png' }
    ])
    expect(looked).toEqual([
      { projectId: project.id, view: 'assembly', ref: null, camera: null, size: { width: 1280, height: 800 }, options: {}, own: true, timeoutMs: expect.any(Number) }
    ])
    expect(looked[0].timeoutMs).toBeGreaterThan(14_000)
    expect(looked[0].timeoutMs).toBeLessThanOrEqual(15_000)
  })

  test('frames a ref, or looks from a camera, at the size asked', async () => {
    expect((await mcp.result('look', { view: 'assembly', ref: 'todo/title', size: 400 })).content[0].text).toBe('assembly, todo/title framed, 400x250.')
    const camera = { position: [0, -100, 50], target: [0, 0, 0] }
    expect((await mcp.result('look', { view: 'todo/scene', camera, size: 2000 })).content[0].text).toBe('todo/scene, 2000x1250.')
    expect(looked.map(({ view, ref, camera, size }) => ({ view, ref, camera, size }))).toEqual([
      { view: 'assembly', ref: 'todo/title', camera: null, size: { width: 400, height: 250 } },
      { view: 'todo/scene', ref: null, camera, size: { width: 2000, height: 1250 } }
    ])
  })

  test('says of a picture of the Assembly which items are not placed, so not in it', async () => {
    listed = [item('todo', { views: [scene] }), item('lid', { views: [scene], frame: null })]
    expect((await mcp.result('look', { view: 'assembly' })).content[0].text).toBe('assembly, 1280x800.\nNot placed, so not in the Assembly: lid.')
  })

  test('a picture of the Assembly does not name an item that draws nothing as not placed', async () => {
    listed = [item('todo', { views: [scene] }), item('sum', { frame: null, drawsNothing: true }), item('lid', { views: [scene], frame: null })]
    expect((await mcp.result('look', { view: 'assembly' })).content[0].text).toBe('assembly, 1280x800.\nNot placed, so not in the Assembly: lid.')
  })

  test('frames no ref of an item that draws nothing in the Assembly', async () => {
    listed = [item('sum', { frame: null, drawsNothing: true })]
    expect(await refusal({ view: 'assembly', ref: 'sum/title' })).toBe('sum draws nothing, so it is not in the Assembly: look at sum instead.')
  })

  test('frames nothing in the Assembly of an item that is not placed, and pictures that item alone', async () => {
    listed = [item('todo', { views: [scene], frame: null })]
    expect(await refusal({ view: 'assembly', ref: 'todo/title' })).toBe('todo is not placed in the Assembly yet: place it with mcp__molda__item_place, or look at todo/scene.')
    expect((await mcp.result('look', { view: 'todo/scene' })).content[0].text).toBe('todo/scene, 1280x800.')
  })

  test("an item alone is its first view, as show opens it", async () => {
    expect((await mcp.result('look', { view: 'ideas' })).content[0].text).toBe('ideas/text, 1280x800.')
    expect(looked[0].view).toBe('ideas/text')
  })

  test.each([399, 2001, 800.5])('a size of %s is refused', async (size) => {
    expect(await refusal({ view: 'assembly', size })).toContain('size')
  })

  test.each<[string, Record<string, unknown>, string]>([
    ['the Map', { view: 'map' }, 'map cannot be pictured yet.'],
    ['no item', { view: 'nothing/text' }, 'There is no item "nothing". The items are todo, ideas, gone, lost.'],
    ['no view', { view: 'ideas/scene' }, 'ideas has no view "scene". Its views are text.'],
    ['a view of an item that is not ready', { view: 'gone/text' }, 'gone/text cannot be pictured: The folder gone is not there.'],
    ['an item that has no views', { view: 'lost' }, 'lost cannot be pictured: The toolkit "other" is not here.'],
    ['a view of an item that has none to name', { view: 'lost/text' }, 'lost/text cannot be pictured: The toolkit "other" is not here.'],
    ['a view an item that is not ready does not list', { view: 'gone/plan' }, 'gone/plan cannot be pictured: The folder gone is not there.'],
    ['what is no ref', { view: 'assembly', ref: 'Not A Ref' }, notRef('Not A Ref')],
    ['a ref of no item', { view: 'assembly', ref: 'nothing/title' }, 'There is no item "nothing". The items are todo, ideas, gone, lost.'],
    ["a ref of another item in an item's 3D view", { view: 'todo/scene', ref: 'ideas/title' }, "ideas/title is not one of todo's."],
    ['a ref in a view that is not 3D', { view: 'todo/text', ref: 'todo/title' }, 'todo/text is not a 3D view: it takes no ref and no camera.'],
    ['a camera in a view that is not 3D', { view: 'todo/text', camera: { position: [1, 1, 1], target: [0, 0, 0] } }, 'todo/text is not a 3D view: it takes no ref and no camera.'],
    ['both a ref and a camera', { view: 'assembly', ref: 'todo', camera: { position: [1, 1, 1], target: [0, 0, 0] } }, 'Give a ref to frame or a camera, not both.'],
    ['a camera at its own target', { view: 'assembly', camera: { position: [1, 2, 3], target: [1, 2, 3] } }, "The camera's position and its target are the same point."]
  ])('refuses %s in words', async (_name, args, words) => {
    expect(await refusal(args)).toBe(words)
  })

  test('refuses a ref the kind does not know', async () => {
    unknown = ['todo/nothing']
    expect(await refusal({ view: 'assembly', ref: 'todo/nothing' })).toBe("todo/nothing is not one of todo's.")
  })

  test("checks a view's options against the shape its main registered, in zod's words", async () => {
    captureShapes.set('example/note/text', { lines: z.number().int().min(1).max(40).optional() })
    for (const options of [{ lines: 41 }, { lines: 'three' }, { colour: 'red' }]) {
      const parsed = z.strictObject(captureShapes.get('example/note/text')!).safeParse(options)
      expect(await refusal({ view: 'todo/text', options })).toBe(`The options of todo/text are wrong:\n${z.prettifyError(parsed.error!)}`)
    }
    await mcp.result('look', { view: 'todo/text', options: { lines: 3 } })
    expect(looked[0].options).toEqual({ lines: 3 })
  })

  test('hands the view the options as the shape reads them', async () => {
    captureShapes.set('example/note/text', { lines: z.number().default(7) })
    await mcp.result('look', { view: 'todo/text' })
    expect(looked[0].options).toEqual({ lines: 7 })
  })

  test.each(['todo/text', 'assembly', 'todo/scene'])('%s takes no option when none is registered for it', async (view) => {
    captureShapes.set('example/note/other', { lines: z.number() })
    expect(await refusal({ view, options: { lines: 1 } })).toContain('Unrecognized key: "lines"')
  })

  test("passes on the window's own words when it gives no picture", async () => {
    // As `askWindow` gives an answer of `{ error }`.
    lookAnswer = () => Promise.reject(new Error('todo/text cannot be pictured.'))
    const result = await mcp.result('look', { view: 'todo/text' })
    expect(result).toMatchObject({ isError: true, content: [{ type: 'text', text: 'todo/text cannot be pictured.' }] })
  })

  test('says the window gave none when it could not be asked', async () => {
    lookAnswer = () => Promise.reject(new NoAnswer('there is no window'))
    expect(await mcp.call('look', { view: 'assembly' })).toBe('assembly was not pictured: there is no window.')
  })

  test.each<[string, unknown, string]>([
    ['a JPEG', { picture: { data: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]), mimeType: 'image/jpeg', width: 1280, height: 800 } }, 'it is not a PNG'],
    ['another size', { picture: { data: pngOf(100, 100), mimeType: 'image/png', width: 100, height: 100 } }, 'it is 100x100, not 1280x800'],
    ['nothing that can be read', undefined, 'it is not a PNG']
  ])('takes no %s from the window for a picture', async (_name, answer, why) => {
    lookAnswer = async () => answer
    const result = await mcp.result('look', { view: 'todo/text' })
    expect(result).toMatchObject({ isError: true, content: [{ type: 'text', text: `todo/text gave no picture MOLDA can pass on: ${why}.` }] })
  })

  const picture = { data: pngOf(1280, 800), mimeType: 'image/png', width: 1280, height: 800 }

  test('names on a second line the items the Assembly could not draw, each with why', async () => {
    lookAnswer = async () => ({
      picture,
      notDrawn: [
        { id: 'gone', problem: 'The folder gone is not there' },
        { id: 'lost', problem: 'The toolkit "other"\nis not here.' }
      ]
    })
    const result = await mcp.result('look', { view: 'assembly' })
    expect(result.content[0].text).toBe('assembly, 1280x800.\nNot drawn: gone (The folder gone is not there), lost (The toolkit "other" is not here).')
    expect(result.content).toHaveLength(2)
  })

  test('counts the items past ten, and cuts a long reason', async () => {
    lookAnswer = async () => ({ picture, notDrawn: Array.from({ length: 13 }, (_, i) => ({ id: `box-${i}`, problem: 'x'.repeat(500) })) })
    const [, line] = (await mcp.result('look', { view: 'assembly' })).content[0].text!.split('\n')
    expect(line).toContain(`box-0 (${'x'.repeat(199)}…), box-1 (`)
    expect(line).toContain('box-9 (')
    expect(line).not.toContain('box-10')
    expect(line.endsWith('), and 3 more.')).toBe(true)
  })

  test.each<[string, unknown]>([
    ['an empty list', []],
    ['what is no list', 'gone'],
    ['entries that are none', [null, { id: 'Not An Item', problem: 'x' }, { id: 'gone' }]]
  ])('adds no line for %s from the window', async (_name, notDrawn) => {
    lookAnswer = async () => ({ picture, notDrawn })
    expect((await mcp.result('look', { view: 'assembly' })).content[0].text).toBe('assembly, 1280x800.')
  })

  const failedAt = (itemId: string, number: number): BuildRecord => record(itemId, number, 20, { status: 'failed', verdict: 'it broke' })
  const drawnAt = (itemId: string, number: number): BuildRecord => record(itemId, number, 10, { kept: true, scene: { glb: 'a.glb', refs: 'a.json', version: '1' } })
  const lineOf = async (view: string): Promise<string> => (await mcp.result('look', { view })).content[0].text!

  test.each(['assembly', 'todo/scene', 'todo'])('says in a picture of %s that the item it draws is stale', async (view) => {
    listed = [item('todo', { views: [scene, textView] })]
    kept.set('todo', [failedAt('todo', 12), drawnAt('todo', 11), drawnAt('todo', 10)])
    expect((await lineOf(view)).split('\n').slice(1)).toEqual(['Stale: todo (#12 failed, #11 drawn)'])
  })

  test('finds the build that is drawn behind several that failed', async () => {
    kept.set('todo', [failedAt('todo', 4), failedAt('todo', 3), drawnAt('todo', 2)])
    expect(await lineOf('assembly')).toBe('assembly, 1280x800.\nStale: todo (#4 failed, #2 drawn)')
  })

  test('names each stale item of the Assembly on one line, after those it left out, which it does not call stale', async () => {
    listed = ['todo', 'ideas', 'box', 'lid'].map((id) => item(id, { views: [scene] }))
    for (const one of listed) kept.set(one.id, [failedAt(one.id, 2), drawnAt(one.id, 1)])
    lookAnswer = async () => ({ picture, notDrawn: [{ id: 'box', problem: 'the .glb is not there' }] })
    expect((await lineOf('assembly')).split('\n').slice(1)).toEqual([
      'Not drawn: box (the .glb is not there).',
      'Stale: todo (#2 failed, #1 drawn), ideas (#2 failed, #1 drawn), lid (#2 failed, #1 drawn)'
    ])
    // An item's 3D view is of that item alone.
    lookAnswer = async () => ({ picture })
    expect(await lineOf('ideas/scene')).toBe('ideas/scene, 1280x800.\nStale: ideas (#2 failed, #1 drawn)')
  })

  test('of an item that stands on another, calls it stale only where the window says the Assembly drew it', async () => {
    listed = [item('box', { views: [scene] }), item('s1', { views: [scene], placedWith: 'box' }), item('s2', { views: [scene], placedWith: 'box' })]
    for (const one of listed) kept.set(one.id, [failedAt(one.id, 2), drawnAt(one.id, 1)])
    lookAnswer = async () => ({ picture, followers: ['s2'] })
    expect((await lineOf('assembly')).split('\n')[1]).toBe('Stale: box (#2 failed, #1 drawn), s2 (#2 failed, #1 drawn)')
    // None switched on, or a window that says what is no list.
    lookAnswer = async () => ({ picture })
    expect((await lineOf('assembly')).split('\n')[1]).toBe('Stale: box (#2 failed, #1 drawn)')
    lookAnswer = async () => ({ picture, followers: 's1' })
    expect((await lineOf('assembly')).split('\n')[1]).toBe('Stale: box (#2 failed, #1 drawn)')
    // Its own view is of it.
    expect((await lineOf('s1/scene')).split('\n')[1]).toBe('Stale: s1 (#2 failed, #1 drawn)')
  })

  test('of the Assembly names the items the person switched off there, and calls none of them stale', async () => {
    listed = [item('box', { views: [scene] }), item('lid', { views: [scene] })]
    for (const one of listed) kept.set(one.id, [failedAt(one.id, 2), drawnAt(one.id, 1)])
    lookAnswer = async () => ({ picture, hidden: ['lid', 'not-an-item'] })
    expect((await lineOf('assembly')).split('\n').slice(1)).toEqual([
      'Switched off in the Assembly by the person, so not in the picture: lid.',
      'Stale: box (#2 failed, #1 drawn)'
    ])
    lookAnswer = async () => ({ picture, hidden: 'lid' })
    expect((await lineOf('assembly')).split('\n')[1]).toBe('Stale: box (#2 failed, #1 drawn), lid (#2 failed, #1 drawn)')
  })

  test("asks the window for the person's view tools, and says what it drew of them: the Explode of the Assembly alone", async () => {
    listed = [item('box', { views: [scene] }), item('lid', { views: [scene] })]
    lookAnswer = async () => ({ picture, tools: { exploded: 'middle', section: { axis: 'z', at: 5, flip: false, whole: ['lid'] }, sizes: ['Wall of box/F1: ≈ 2.0 mm'] } })
    expect((await lineOf('assembly')).split('\n').slice(1)).toEqual([
      'The person has the Assembly exploded: the items that stand by themselves are moved out from the middle of their places, with what stands on each, so the picture is not of their places.',
      "The person's Section cuts the picture across Z at 5.0 mm, taking away what lies on its higher Z side. Left whole by it: lid.",
      'Sizes the person took here, not drawn in the picture: Wall of box/F1: ≈ 2.0 mm.'
    ])
    expect(looked.at(-1)!.own).toBe(true)
    lookAnswer = async () => ({ picture, exploded: true, tools: 'yes' })
    expect((await lineOf('assembly')).split('\n')).toHaveLength(1)
    lookAnswer = async () => ({ picture, tools: { exploded: 'x', apart: ['box'] } })
    expect((await lineOf('box/scene')).split('\n').slice(1)).toEqual(['The person has the parts of box moved apart (Explode), so they are not drawn where they stand.'])
  })

  test('of the Assembly names the references in it, which begin off, and calls stale only those that are drawn', async () => {
    listed = [item('box', { views: [scene] }), item('rig', { views: [scene], reference: true }), item('room', { views: [scene], reference: true })]
    for (const one of listed) kept.set(one.id, [failedAt(one.id, 2), drawnAt(one.id, 1)])
    // The window says which it drew; a reference it does not name is not in the picture.
    lookAnswer = async () => ({ picture, references: ['rig'] })
    expect((await lineOf('assembly')).split('\n').slice(1)).toEqual([
      'References in the picture: rig. Those that exist and are not made here are drawn only while their switch is on.',
      'Stale: box (#2 failed, #1 drawn), rig (#2 failed, #1 drawn)'
    ])
    lookAnswer = async () => ({ picture })
    expect((await lineOf('assembly')).split('\n').slice(1)).toEqual(['Stale: box (#2 failed, #1 drawn)'])
    // What is no list, or names what is not a reference, says nothing.
    lookAnswer = async () => ({ picture, references: 'rig' })
    expect((await lineOf('assembly')).split('\n')[1]).toBe('Stale: box (#2 failed, #1 drawn)')
    lookAnswer = async () => ({ picture, references: ['box', 'nothing'] })
    expect((await lineOf('assembly')).split('\n')[1]).toBe('Stale: box (#2 failed, #1 drawn)')
    // Its own view is of it.
    expect((await lineOf('rig/scene')).split('\n')[1]).toBe('Stale: rig (#2 failed, #1 drawn)')
  })

  test('counts the stale items past ten', async () => {
    listed = Array.from({ length: 12 }, (_, i) => item(`box-${i}`, { views: [scene] }))
    for (const one of listed) kept.set(one.id, [failedAt(one.id, 2), drawnAt(one.id, 1)])
    const line = (await lineOf('assembly')).split('\n')[1]
    expect(line).toContain('box-9 (#2 failed, #1 drawn), and 2 more')
    expect(line).not.toContain('box-10')
  })

  test.each<[string, BuildRecord[]]>([
    ['whose last build is good', [drawnAt('todo', 2), failedAt('todo', 1)]],
    ['that failed with no good build', [failedAt('todo', 1)]],
    ['whose last good build left nothing to draw', [failedAt('todo', 3), record('todo', 2, 10, { scene: null }), drawnAt('todo', 1)]],
    ['whose drawn build has lost its folder', [failedAt('todo', 2), { ...drawnAt('todo', 1), kept: false }]],
    ['with no builds', []]
  ])('says nothing of an item %s', async (_name, records) => {
    kept.set('todo', records)
    expect(await lineOf('assembly')).toBe('assembly, 1280x800.')
  })

  test('says nothing of stale items for a view that is not 3D, or for an item that is not ready', async () => {
    kept.set('todo', [failedAt('todo', 2), drawnAt('todo', 1)])
    kept.set('gone', [failedAt('gone', 2), drawnAt('gone', 1)])
    expect(await lineOf('todo/text')).toBe('todo/text, 1280x800.')
    listed = listed.filter((one) => one.id !== 'todo')
    expect(await lineOf('assembly')).toBe('assembly, 1280x800.')
  })

  test('gives a picture 15 s, the whole of it', async () => {
    let asked!: () => void
    const underWay = new Promise<void>((done) => (asked = done))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      lookAnswer = () => (asked(), new Promise(() => {}))
      let result: Awaited<ReturnType<typeof mcp.result>> | undefined
      const tool = registry.list().find((one) => one.name === 'look')!
      const running = Promise.resolve(tool.run({ view: 'todo/text' }, project)).then((reply) => (result = reply as never))
      await underWay
      await vi.advanceTimersByTimeAsync(14_999)
      expect(result).toBeUndefined()
      await vi.advanceTimersByTimeAsync(1)
      await running
      expect(result).toMatchObject({ isError: true, content: [{ type: 'text', text: 'todo/text did not give a picture in 15 s.' }] })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('builds', () => {
  test('with nothing built it says so, for all and for one item', async () => {
    listed = [item('box')]
    expect(await mcp.call('builds')).toBe('No builds yet.')
    expect(await mcp.call('builds', { item: 'box' })).toBe('box has no builds yet.')
  })

  test('an item that is not there is refused in words', async () => {
    const answer = await mcp.result('builds', { item: 'lid' })
    expect(answer.isError).toBe(true)
    expect(answer.content[0].text).toBe('There is no item "lid".')
  })

  test('says the records of every item, newest first, with their verdicts and problems, and what runs', async () => {
    listed = [item('box'), item('lid')]
    kept.set('box', [record('box', 2, 30, { status: 'failed', verdict: 'It broke', problems: [{ message: 'line 3', ref: 'box/side' }, { message: 'and more' }] }), record('box', 1, 10)])
    kept.set('lid', [record('lid', 1, 20)])
    running = [{ item: 'lid', number: 2, startedAt: '2026-03-01T10:00:40.000Z' }]
    printed.set('box', 'noise')
    expect((await mcp.call('builds')).split('\n')).toEqual([
      'Building: lid #2',
      'box #2 failed, ended 2026-03-01T10:00:30.000Z after 2 s: It broke',
      '  - problem 1: line 3 (box/side)',
      '  - problem 2: and more',
      'lid #1 ok, ended 2026-03-01T10:00:20.000Z after 2 s: made 1',
      'box #1 ok, ended 2026-03-01T10:00:10.000Z after 2 s: made 1'
    ])
    expect((await mcp.call('builds', { most: 1 })).split('\n')).toHaveLength(4)
  })

  test('says what a build read, which items wait for another, and why one is blocked', async () => {
    listed = [item('box'), item('lid'), item('rim')]
    kept.set('lid', [record('lid', 1, 20, { reads: { box: 3, rim: 2 } })])
    running = [
      { item: 'box', number: 4, startedAt: '2026-03-01T10:00:40.000Z' },
      { item: 'lid', number: 2, startedAt: null, waitsFor: ['box'] }
    ]
    stuck = [{ item: 'rim', words: 'Not built: box has no good build yet' }]
    expect((await mcp.call('builds')).split('\n')).toEqual([
      'Building: box #4',
      'lid #2 waits for box',
      // What is blocked has no number: no build of it is on its way.
      'rim: Not built: box has no good build yet',
      'lid #1 ok, read box #3, rim #2, ended 2026-03-01T10:00:20.000Z after 2 s: made 1'
    ])
    expect((await mcp.call('builds', { item: 'rim' })).split('\n')).toEqual(['rim: Not built: box has no good build yet', 'rim has no builds yet.'])
    expect(await mcp.call('build_wait', { item: 'rim' })).toBe('No build of rim is running.\nrim: Not built: box has no good build yet')
  })

  test('says a build made with errors by its counts, in builds and in build_wait', async () => {
    listed = [item('box')]
    const problems = [{ message: 'w', severity: 'warning' as const }, { message: 'e' }]
    kept.set('box', [record('box', 12, 30, { problems, counts: { error: 1, warning: 1, info: 0 } })])
    const lines = ['  - problem 2: e', '  - problem 1: warning: w']
    expect((await mcp.call('builds')).split('\n')).toEqual(['box #12 made, 1 error, 1 warning, ended 2026-03-01T10:00:30.000Z after 2 s: made 12', ...lines])
    expect((await mcp.call('build_wait', { item: 'box' })).split('\n')).toEqual([
      'No build of box is running. The last one:',
      'Build box #12 made, 1 error, 1 warning: made 12',
      ...lines
    ])
  })

  test('for one item it says that item alone, and what its latest build printed', async () => {
    listed = [item('box'), item('lid')]
    kept.set('box', [record('box', 2, 30), record('box', 1, 10)])
    kept.set('lid', [record('lid', 1, 20)])
    running = [{ item: 'lid', number: 2, startedAt: null }]
    printed.set('box', 'first line\nlast line')
    expect((await mcp.call('builds', { item: 'box' })).split('\n')).toEqual([
      'box #2 ok, ended 2026-03-01T10:00:30.000Z after 2 s: made 2',
      'box #1 ok, ended 2026-03-01T10:00:10.000Z after 2 s: made 1',
      'What box #2, its latest build, printed:',
      'first line',
      'last line'
    ])
  })

  test('gives 10 unless asked, and at most 20', async () => {
    listed = [item('box')]
    kept.set('box', Array.from({ length: 30 }, (_, i) => record('box', 30 - i, 30)))
    expect((await mcp.call('builds')).split('\n')).toHaveLength(10)
    expect((await mcp.call('builds', { most: 20 })).split('\n')).toHaveLength(20)
    expect((await mcp.result('builds', { most: 21 })).isError).toBe(true)
    expect((await mcp.result('builds', { most: 0 })).isError).toBe(true)
  })

  test('long records leave out the oldest, and long output keeps its end: neither takes the other', async () => {
    listed = [item('box')]
    const problems = Array.from({ length: 30 }, () => ({ message: 'm'.repeat(2000) }))
    kept.set('box', Array.from({ length: 20 }, (_, i) => record('box', 20 - i, 30, { status: 'failed', verdict: 'v'.repeat(500), problems })))
    printed.set('box', `start${'.'.repeat(8100)}the end`)
    const answer = await mcp.call('builds', { item: 'box', most: 20 })
    expect(answer.length).toBeLessThanOrEqual(8000)
    expect(answer.startsWith('box #20 failed')).toBe(true)
    expect(answer).toContain('  - and 25 more')
    expect(answer).toMatch(/\n\d+ older ones are left out\.\n/)
    expect(answer.endsWith('the end')).toBe(true)
    expect(answer).not.toContain('start.')
    expect(answer).not.toContain('(cut: ')
  })
})

/** A job of an item that ended at that second of the minute. */
const ended = (itemId: string, second: number, more: Partial<EndedJob> = {}): EndedJob => ({
  item: itemId, label: 'Counting', verdict: 'Counted.', problems: [],
  startedAt: '2026-03-01T10:00:00.000Z', endedAt: `2026-03-01T10:00:${String(second).padStart(2, '0')}.000Z`,
  ...more
})
const runningJob = (itemId: string, more: Partial<JobState> = {}): JobState => ({
  item: itemId, label: 'Sorting', startedAt: '2026-03-01T10:00:05.000Z', line: 'Sorted 3.', cancelling: false, ...more
})

describe('jobs', () => {
  test('with none it says so, for all and for one item', async () => {
    listed = [item('box')]
    expect(await mcp.call('jobs')).toBe('No jobs.')
    expect(await mcp.call('jobs', { item: 'box' })).toBe('box has no jobs.')
  })

  test('lists those that run, each with its last line, and the last ended one of each item with its problems', async () => {
    listed = [item('box'), item('lid')]
    jobsRunning = [runningJob('box'), runningJob('lid', { line: null, cancelling: true })]
    jobsEnded = [ended('box', 40, { problems: [{ message: 'w', severity: 'warning' }, { message: 'e', severity: 'error', ref: 'box/side' }] }), ended('pin', 20)]
    expect((await mcp.call('jobs')).split('\n')).toEqual([
      'Running: Sorting for box, since 2026-03-01T10:00:05.000Z. Last line: Sorted 3.',
      'Running: Sorting for lid, since 2026-03-01T10:00:05.000Z, being cancelled. It has said nothing.',
      'Counting for box ended 2026-03-01T10:00:40.000Z: Counted.',
      '  - problem 2: e (box/side)',
      '  - problem 1: warning: w',
      'Counting for pin ended 2026-03-01T10:00:20.000Z: Counted.'
    ])
  })

  test('for one item says its own alone, and refuses an item that is not there', async () => {
    listed = [item('box'), item('lid')]
    jobsRunning = [runningJob('box')]
    jobsEnded = [ended('lid', 20)]
    expect(await mcp.call('jobs', { item: 'lid' })).toBe('Counting for lid ended 2026-03-01T10:00:20.000Z: Counted.')
    const answer = await mcp.result('jobs', { item: 'pin' })
    expect(answer.isError).toBe(true)
    expect(answer.content[0].text).toBe('There is no item "pin".')
  })

  test('long ones leave out the oldest ended', async () => {
    jobsEnded = Array.from({ length: 40 }, (_, i) => ended(`box-${i}`, 59 - i, { verdict: 'v'.repeat(500) }))
    const answer = await mcp.call('jobs')
    expect(answer.length).toBeLessThanOrEqual(8000)
    expect(answer.startsWith('Counting for box-0 ended')).toBe(true)
    expect(answer).toMatch(/\n\d+ older ones are left out\.$/)
  })

  test('builds says the job an item runs: its label, since when and its last line', async () => {
    listed = [item('box'), item('lid')]
    jobsRunning = [runningJob('box'), runningJob('lid', { line: null })]
    kept.set('box', [record('box', 1, 10)])
    expect((await mcp.call('builds', { item: 'box' })).split('\n')).toEqual([
      'Job running on box: Sorting, since 2026-03-01T10:00:05.000Z. Last line: Sorted 3.',
      'box #1 ok, ended 2026-03-01T10:00:10.000Z after 2 s: made 1'
    ])
    expect((await mcp.call('builds', { item: 'lid' })).split('\n')).toEqual(['Job running on lid: Sorting, since 2026-03-01T10:00:05.000Z. It has said nothing.', 'lid has no builds yet.'])
    expect((await mcp.call('builds')).split('\n').slice(0, 2)).toEqual([expect.stringMatching(/^Job running on box/), expect.stringMatching(/^Job running on lid/)])
  })

  test('builds keeps to its length with a long line of every job there is', async () => {
    listed = Array.from({ length: 30 }, (_, i) => item(`box-${i}`))
    jobsRunning = listed.map((one) => runningJob(one.id, { line: 'y'.repeat(2000) }))
    for (const one of listed) kept.set(one.id, [record(one.id, 1, 10, { verdict: 'v'.repeat(500) })])
    const answer = await mcp.call('builds', { most: 20 })
    expect(answer.length).toBeLessThanOrEqual(8000)
    expect(answer).toContain('And 25 more running: call mcp__molda__jobs.')
    expect(answer).toMatch(/older ones are left out\.$/)
    expect(answer).not.toContain('(cut: ')
  })
})

describe('compare', () => {
  test('answers the lines of what changed between the two builds, under which two they are', async () => {
    compareAnswer = { ok: true, from: 1, to: 3, lines: ['Added: lid', 'box: faces 6 → 8'], data: { not: 'said' } }
    expect(await mcp.call('compare', { item: 'box' })).toBe('box, from #1 to #3:\nAdded: lid\nbox: faces 6 → 8')
    expect(compared).toEqual([[project, { item: 'box' }, undefined]])
  })

  test("takes the builds it is told, and goes by the session's toolkits", async () => {
    session = new Set(['kit'])
    await mcp.call('compare', { item: 'box', from: 2, to: 5 })
    expect(compared).toEqual([[project, { item: 'box', from: 2, to: 5 }, session]])
  })

  test('with no lines says there are none', async () => {
    compareAnswer = { ok: true, from: 1, to: 2, lines: [], data: null }
    expect(await mcp.call('compare', { item: 'box' })).toBe('box, from #1 to #2:\nIt has nothing to say of what changed.')
  })

  test('refuses in the words it is refused with', async () => {
    compareAnswer = { ok: false, problem: '#7 is no longer kept: the newest 5 and the newest good one are' }
    const answer = await mcp.result('compare', { item: 'box', from: 7 })
    expect(answer.isError).toBe(true)
    expect(answer.content[0].text).toBe('#7 is no longer kept: the newest 5 and the newest good one are')
  })

  test('takes no build below 1', async () => {
    expect((await mcp.result('compare', { item: 'box', from: 0 })).isError).toBe(true)
    expect(compared).toEqual([])
  })
})

describe('build_wait', () => {
  const lands = (one: BuildRecord): void => {
    running = running.filter((other) => other.item !== one.item)
    kept.set(one.item, [one, ...(kept.get(one.item) ?? [])])
    for (const waiter of waiters) waiter(project.id, one)
  }

  test('answers what ended, with the problems of one that failed, once nothing runs', async () => {
    listed = [item('box'), item('lid')]
    running = [{ item: 'box', number: 2, startedAt: null }, { item: 'lid', number: 5, startedAt: null }]
    const answered = mcp.call('build_wait')
    await vi.waitFor(() => expect(waiters.size).toBe(1))
    lands(record('box', 2, 30))
    lands(record('lid', 5, 31, { status: 'failed', verdict: 'No', problems: [{ message: 'why' }] }))
    expect((await answered).split('\n')).toEqual(['Build box #2 ok: made 2', 'Build lid #5 failed: No', '  - problem 1: why'])
    expect(waiters.size).toBe(0)
  })

  test('when its seconds are over it says what still runs', async () => {
    listed = [item('box')]
    running = [{ item: 'box', number: 2, startedAt: '2026-03-01T10:00:00.000Z' }]
    expect(await mcp.call('build_wait', { seconds: 1 })).toBe('Still running: box #2. Call mcp__molda__build_wait again.')
  })

  test('of one that is not long it says the progress it gave', async () => {
    listed = [item('box'), item('lid')]
    running = [
      { item: 'box', number: 2, startedAt: '2026-03-01T10:00:00.000Z', progress: { line: 'solving', fraction: 0.5, since: '2026-03-01T10:00:00.000Z' } },
      { item: 'lid', number: 3, startedAt: null }
    ]
    expect(await mcp.call('build_wait', { seconds: 1 })).toBe('Still running: box #2: solving (50%); lid #3. Call mcp__molda__build_wait again.')
    expect((await mcp.call('builds')).split('\n')[0]).toBe('Building: box #2: solving (50%); lid #3')
  })

  test('of a long one it ends by saying to call it again, and builds says the same of it', async () => {
    listed = [item('box'), item('s1'), item('s2')]
    const startedAt = new Date(Date.now() - 150_000).toISOString()
    running = [
      { item: 'box', number: 2, startedAt: null },
      { item: 's1', number: 3, startedAt, long: true, progress: { line: 'solving', fraction: 0.5, since: startedAt } },
      { item: 's2', number: 1, startedAt: null, long: true }
    ]
    expect((await mcp.call('build_wait', { seconds: 1 })).split('\n')).toEqual([
      'Still running: box #2. Call mcp__molda__build_wait again.',
      'Building: s1 #3, 2 min in: solving (50%).',
      'Building: s2 #1, waiting to start.',
      'Still building: call mcp__molda__build_wait again to keep waiting.'
    ])
    expect((await mcp.call('builds')).split('\n').slice(0, 2)).toEqual([
      'Building: box #2, s2 #1',
      'Building: s1 #3, 2 min in: solving (50%). It is a long build: call mcp__molda__build_wait again to keep waiting (120 s each), or go on; the next prompt says how it ended.'
    ])
  })

  test('with nothing running it says so, and for one item how its last build ended', async () => {
    listed = [item('box'), item('lid')]
    running = [{ item: 'lid', number: 2, startedAt: null }]
    expect(await mcp.call('build_wait', { item: 'box' })).toBe('No build of box is running.')
    kept.set('box', [record('box', 3, 30)])
    expect(await mcp.call('build_wait', { item: 'box' })).toBe('No build of box is running. The last one:\nBuild box #3 ok: made 3')
    running = []
    expect(await mcp.call('build_wait')).toBe('No build is running.')
  })

  test('takes 1 to 120 seconds, and an item that is there', async () => {
    expect((await mcp.result('build_wait', { seconds: 0 })).isError).toBe(true)
    expect((await mcp.result('build_wait', { seconds: 121 })).isError).toBe(true)
    const answer = await mcp.result('build_wait', { item: 'lid' })
    expect(answer.content[0].text).toBe('There is no item "lid".')
  })
})

describe('build_sources', () => {
  const was = project.dir
  const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
  /** Puts bytes in the project's history, as a build does. */
  const kept_ = async (bytes: Uint8Array): Promise<string> => {
    const hash = hashOf(bytes)
    const folder = join(project.dir, '.molda', 'history', 'files', hash.slice(0, 2))
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, hash), bytes)
    return hash
  }
  const utf8 = (said: string): Uint8Array => new TextEncoder().encode(said)

  beforeEach(() => {
    project.dir = marksDir
    listed = [item('box')]
  })
  afterEach(() => void (project.dir = was))

  test('says that only the person goes back, and what going back never does', async () => {
    const tool = (await mcp.list()).find((one) => one.name === 'build_sources')!
    expect(tool.description).toContain('Only the person goes back to a build')
    expect(tool.description).toContain('Go back never destroys bytes MOLDA cannot give back')
  })

  test("lists the paths of a build's sources", async () => {
    kept.set('box', [record('box', 13, 30), record('box', 12, 20, { sources: { 'lib/hinge.py': 'b'.repeat(64), 'box.py': 'a'.repeat(64) } })])
    expect(await mcp.call('build_sources', { item: 'box', build: 12 })).toBe('The sources of box #12:\n- box.py\n- lib/hinge.py')
    expect(await mcp.call('build_sources', { item: 'box', build: 13 })).toBe('box #13 has no sources.')
  })

  test("lists the shared files of a build apart from its sources, and gives one's text with `shared`", async () => {
    const text = await kept_(utf8('pin = 2\n'))
    kept.set('box', [record('box', 12, 20, { sources: { 'box.py': 'a'.repeat(64) }, shared: { 'common/p1s.py': text } })])
    expect(await mcp.call('build_sources', { item: 'box', build: 12 })).toBe('The sources of box #12:\n- box.py\n\nShared files, by their paths from the project folder:\n- common/p1s.py')
    expect(await mcp.call('build_sources', { item: 'box', build: 12, path: 'common/p1s.py', shared: true })).toBe('pin = 2\n')
    // A path means one thing: an item's source, or with `shared` a shared file.
    expect((await mcp.result('build_sources', { item: 'box', build: 12, path: 'common/p1s.py' })).isError).toBe(true)
    expect((await mcp.result('build_sources', { item: 'box', build: 12, path: 'box.py', shared: true })).isError).toBe(true)
  })

  test('a build with only shared files says so', async () => {
    kept.set('box', [record('box', 12, 20, { sources: {}, shared: { 'common/p1s.py': 'a'.repeat(64) } })])
    expect(await mcp.call('build_sources', { item: 'box', build: 12 })).toBe('box #12 has no sources.\n\nShared files, by their paths from the project folder:\n- common/p1s.py')
  })

  test("gives a file's text whole, however long a tool's own words may be", async () => {
    const long = 'line é\n'.repeat(3000)
    kept.set('box', [record('box', 12, 20, { sources: { 'box.py': await kept_(utf8(long)) } })])
    expect(await mcp.call('build_sources', { item: 'box', build: 12, path: 'box.py' })).toBe(long)
  })

  test('says so of a file the history lacks, and why when it was too large', async () => {
    kept.set('box', [record('box', 12, 20, { sources: { 'box.py': 'a'.repeat(64), 'lid.step': 'c'.repeat(64) }, skipped: [{ path: 'lid.step', why: 'larger than 2 MiB, not kept' }] })])
    const lacks = await mcp.result('build_sources', { item: 'box', build: 12, path: 'box.py' })
    expect(lacks.isError).toBe(true)
    expect(lacks.content[0].text).toBe("#12's box.py was not kept: the history does not have it")
    expect((await mcp.result('build_sources', { item: 'box', build: 12, path: 'lid.step' })).content[0].text).toBe("#12's lid.step was not kept: it is over 2 MiB")
  })

  test("says why a file was not kept of the source or of the shared file of that path, whichever was asked", async () => {
    const hash = 'a'.repeat(64)
    const why = 'larger than 2 MiB, not kept'
    kept.set('box', [record('box', 12, 20, { sources: { 'common/p.py': hash }, shared: { 'common/p.py': hash }, skipped: [{ path: 'common/p.py', why, shared: true }] })])
    const asked = async (shared: boolean) => (await mcp.result('build_sources', { item: 'box', build: 12, path: 'common/p.py', shared })).content[0].text
    expect(await asked(true)).toBe("#12's common/p.py was not kept: it is over 2 MiB")
    expect(await asked(false)).toBe("#12's common/p.py was not kept: the history does not have it")
  })

  test('refuses what is not text, or is over 256 KiB', async () => {
    kept.set('box', [
      record('box', 12, 20, {
        sources: {
          'nul.bin': await kept_(new Uint8Array([97, 0, 98])),
          'latin.txt': await kept_(new Uint8Array([0xe9, 0x20])),
          'large.py': await kept_(utf8('x'.repeat(256 * 1024 + 1))),
          'full.py': await kept_(utf8('x'.repeat(256 * 1024)))
        }
      })
    ])
    for (const path of ['nul.bin', 'latin.txt', 'large.py']) {
      const answer = await mcp.result('build_sources', { item: 'box', build: 12, path })
      expect(answer.isError, path).toBe(true)
      expect(answer.content[0].text).toBe(`${path} is not text, or is over 256 KiB`)
    }
    expect(await mcp.call('build_sources', { item: 'box', build: 12, path: 'full.py' })).toHaveLength(256 * 1024)
  })

  test('refuses an item, a build and a path that are not there', async () => {
    kept.set('box', [record('box', 12, 20, { sources: { 'box.py': 'a'.repeat(64) } })])
    expect((await mcp.result('build_sources', { item: 'lid', build: 1 })).content[0].text).toBe('There is no item "lid".')
    expect((await mcp.result('build_sources', { item: 'box', build: 3 })).content[0].text).toBe("#3 is not in box's records.")
    for (const path of ['other.py', 'constructor']) {
      expect((await mcp.result('build_sources', { item: 'box', build: 12, path })).content[0].text).toBe(`box #12 has no source ${JSON.stringify(path)}.`)
    }
  })
})
