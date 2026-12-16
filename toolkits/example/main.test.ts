import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import type { BuildAnswer, Engine, ExportDef,ItemInfo, JobEnd, KindDef, LibraryDef, MainHost, Picture, ReadinessCheck, RequirementCheckDef, SessionPart, ShelfKindDef, ToolDef } from '@molda/sdk'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { z, type ZodRawShape } from 'zod'
import { activate, deactivate, withTitle } from './main/index'
import { lineEngine } from './main/lines'
import { noteAssets } from './noteAssets.mjs'
import manifest from './toolkit.json'

const project = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }

/** What the app hands a tool beside its input. */
const call = () => ({ project, signal: new AbortController().signal })

/** A raw engine with no process behind it: the test reads what is written to `stdin` and says what comes out. */
function pipedEngine() {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  let leave!: (how: { code: number | null; signal: string | null }) => void
  const exited = new Promise<{ code: number | null; signal: string | null }>((done) => (leave = done))
  const said = { stderr: '' }
  const engine: Engine = { stdin, stdout, stderrTail: () => said.stderr, exited, dispose: async () => leave({ code: 0, signal: null }) }
  return { engine, stdin, stdout, said, leave }
}

test("the example's engine answers over a raw engine, one JSON line each way", async () => {
  const wrote = { in: '', out: '' }
  const specs: unknown[] = []
  const seen = recording()
  // The example's own engine, run as the app would run it, but for the app's Electron: this is Node already.
  seen.host.engine.start = (spec) => {
    specs.push(spec)
    const [file, ...args] = spec.command
    const child = spawn(file!, args, { env: { ...process.env, ...spec.env }, stdio: 'pipe' })
    const stdin = new PassThrough()
    stdin.on('data', (chunk: Buffer) => (wrote.in += chunk.toString()))
    stdin.pipe(child.stdin)
    child.stdout.on('data', (chunk: Buffer) => (wrote.out += chunk.toString()))
    const exited = new Promise<{ code: number | null; signal: string | null }>((done) => child.on('exit', (code, signal) => done({ code, signal })))
    return { stdin, stdout: child.stdout, stderrTail: () => '', exited, dispose: async () => (stdin.end(), void (await exited)) }
  }
  await activate(seen.host)
  expect(await seen.tool('engine_ping').run({}, call())).toEqual({ text: 'The engine answered: pong' })
  expect(wrote).toEqual({ in: '{"id":1,"op":"ping"}\n', out: '{"id":1,"word":"pong"}\n' })
  expect(Object.keys(specs[0] as object).sort()).toEqual(['command', 'env'])
  await deactivate()
})

test('the line reader matches each answer to its request by id, and refuses in the words of an error', async () => {
  const { engine, stdout } = pipedEngine()
  const lines = lineEngine(engine)
  const first = lines.request('a')
  const second = lines.request('b')
  stdout.write('not JSON\nnull\n{"id":9}\n{"id":2,"error":"it has no b"}\n{"id":1,"word":"one"}\n')
  await expect(second).rejects.toThrow('it has no b')
  expect(await first).toEqual({ id: 1, word: 'one' })
})

test('the line reader fails a request the engine does not answer in 30 s', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const { engine } = pipedEngine()
    const asked = expect(lineEngine(engine).request('ping')).rejects.toThrow('the engine did not answer ping in 30 s')
    await vi.advanceTimersByTimeAsync(30_000)
    await asked
  } finally {
    vi.useRealTimers()
  }
})

test('when the engine has gone, what waits and what is asked after fail with the last line of its stderr', async () => {
  const { engine, said, leave } = pipedEngine()
  const lines = lineEngine(engine)
  const waiting = expect(lines.request('ping')).rejects.toThrow('the engine stopped: no such module')
  said.stderr = 'starting\nno such module'
  leave({ code: 1, signal: null })
  await waiting
  await expect(lines.request('ping')).rejects.toThrow('the engine stopped: no such module')
})

/** A MainHost that only writes down what is asked of it. */
function recording() {
  const kinds: KindDef[] = []
  const captures: Array<{ kind: string; viewId: string; input: ZodRawShape }> = []
  const handlers = new Map<string, Parameters<MainHost['ui']['handle']>[1]>()
  const checks: Array<() => Promise<ReadinessCheck[]>> = []
  const tools: ToolDef[] = []
  const parts: SessionPart[] = []
  const started: Array<{ command: string[]; env?: Record<string, string> }> = []
  const engine = { asked: [] as string[], disposed: 0 }
  const provided: object[] = []
  const requirements: RequirementCheckDef[] = []
  const shelfKinds: ShelfKindDef[] = []
  const libraries: LibraryDef[] = []
  const recognizers: Array<Parameters<MainHost['folders']['recognize']>[0]> = []
  const pipes = pipedEngine()
  pipes.stdin.on('data', (chunk: Buffer) => {
    const { id, op } = JSON.parse(chunk.toString()) as { id: number; op: string }
    engine.asked.push(op)
    pipes.stdout.write(`${JSON.stringify({ id, word: 'pong' })}\n`)
  })
  const process_: Engine = { ...pipes.engine, dispose: async () => void (engine.disposed += 1) }
  const unused = (): never => {
    throw new Error('the example does not use this')
  }
  const exported: ExportDef<any>[] = []
  /** What the host answers of the project's items, and what `look` was asked, which answers a picture whose bytes are known. */
  const listed: ItemInfo[] = [{ id: 'todo', toolkit: 'example', kind: 'note', dir: '/projects/lamp/todo' }, { id: 'lamp', toolkit: 'other', kind: 'part', dir: '/projects/lamp/lamp' }]
  const looks: unknown[][] = []
  const picture: Picture = { data: new Uint8Array([137, 80, 78, 71, 1, 2, 3]), mimeType: 'image/png', width: 800, height: 500 }
  const host: MainHost = {
    toolkit: { id: 'example', dir: __dirname, version: manifest.version },
    exports: { register: (def) => void exported.push(def) },
    items: { registerKind: (kind) => void kinds.push(kind), get: unused, list: () => listed },
    scene: { changed: unused, look: async (...asked) => (looks.push(asked), picture) },
    ui: { handle: (op, fn) => void handlers.set(op, fn), send: unused },
    views: { captureOptions: (kind, viewId, input) => void captures.push({ kind, viewId, input }) },
    readiness: { register: (check) => void checks.push(check), onAction: unused },
    builds: { latest: unused, request: unused, state: unused, current: unused, out: unused, hold: unused },
    jobs: { run: unused, state: unused },
    provide: (api) => void provided.push(api),
    use: unused,
    tools: { register: (tool) => void tools.push(tool as unknown as ToolDef) },
    brief: { registerCheck: (def) => void requirements.push(def as unknown as RequirementCheckDef), list: unused, checkAgain: unused },
    session: { contribute: (part) => void parts.push(part) },
    shelf: { registerKind: (def) => void shelfKinds.push(def) },
    library: { register: (def) => void libraries.push(def) },
    folders: { recognize: (fn) => void recognizers.push(fn) },
    storage: { dir: unused },
    engine: {
      start: (spec) => (started.push(spec), process_),
      python: unused,
      environment: unused
    },
    log: () => {}
  }
  const tool = (name: string) => tools.find((t) => t.name === name)!
  return { host, looks, picture, kinds, captures, handlers, checks, tools, parts, started, engine, provided, requirements, exported, shelfKinds, libraries, recognizers, tool }
}

test('it exports a note\'s words as note.txt, and a file for each section it has', async () => {
  const seen = recording()
  activate(seen.host)
  expect(seen.exported.map((def) => [def.id, def.kind, def.name])).toEqual([['words', 'note', 'Words'], ['sections', 'note', 'Sections'], ['staged', 'note', 'Staged picture']])
  const [words, sections] = seen.exported
  const root = mkdtempSync(join(tmpdir(), 'molda-example-'))
  try {
    const out = join(root, 'build')
    const into = join(root, 'set')
    mkdirSync(out)
    mkdirSync(into)
    writeFileSync(join(out, 'note.md'), '# A note\n\nFirst words.\n\n## Wood\nOak.\n\n## Glue and screws\nFew.\n')
    const item: ItemInfo = { id: 'todo', toolkit: 'example', kind: 'note', dir: join(root, 'todo') }
    const ctx = { project, build: { number: 1, out }, signal: new AbortController().signal }
    const make = { ...ctx, out: into, say: () => {} }

    expect(await words!.advice!(item, ctx)).toEqual({ line: 'One text file of the whole note.', suggest: { options: { capitals: false }, pieces: 'all' } })
    expect(await words!.make(item, { capitals: true }, { ...make, pieces: [] })).toEqual({ verdict: 'Wrote the words.', files: ['note.txt'] })
    expect(readFileSync(join(into, 'note.txt'), 'utf8')).toContain('FIRST WORDS.')

    expect(await sections!.pieces!(item, ctx)).toEqual([{ id: 'wood', name: 'Wood' }, { id: 'glue-and-screws', name: 'Glue and screws' }])
    expect(await sections!.make(item, {}, { ...make, pieces: ['glue-and-screws'] })).toEqual({ verdict: 'Wrote 1 section.', files: ['glue-and-screws.txt'] })
    expect(readFileSync(join(into, 'glue-and-screws.txt'), 'utf8')).toBe('Glue and screws\nFew.\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("it exports a picture of the Assembly with the note lifted, which `look` takes staged, as staged.png", async () => {
  const seen = recording()
  activate(seen.host)
  const staged = seen.exported.find((def) => def.id === 'staged')!
  expect([staged.kind, staged.name, staged.line, Object.keys(staged.options), staged.advice, staged.pieces]).toEqual([
    'note',
    'Staged picture',
    'A picture of the Assembly with this note lifted',
    [],
    undefined,
    undefined
  ])
  const root = mkdtempSync(join(tmpdir(), 'molda-example-'))
  try {
    const item: ItemInfo = { id: 'todo', toolkit: 'example', kind: 'note', dir: join(root, 'todo') }
    const into = join(root, 'set')
    mkdirSync(into)
    const made = await staged.make(item, {}, { project, build: { number: 1, out: root }, out: into, signal: new AbortController().signal, say: () => {}, pieces: [] })
    expect(made).toEqual({ verdict: 'Took a staged picture.', files: ['staged.png'] })
    expect(seen.looks).toEqual([
      [
        project,
        {
          view: 'assembly',
          stage: { items: ['todo', 'lamp'], moves: { todo: [0, 0, 30] }, emphasis: ['todo'], hidden: ['todo/hole'], labels: [{ ref: 'todo', text: 'todo' }] },
          camera: { position: [180, -240, 180], target: [30, 0, 0] },
          size: { width: 800, height: 500 }
        }
      ]
    ])
    expect([...readFileSync(join(into, 'staged.png'))]).toEqual([...seen.picture.data])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

afterEach(async () => {
  await deactivate()
  vi.unstubAllEnvs()
})

/** `slow_count` run over a host whose `jobs.run` runs the work at once, as the app's does, and keeps what it is given. */
async function counting(to: number) {
  const seen = recording()
  const said: string[] = []
  const stop = new AbortController()
  const asked: unknown[] = []
  let job!: Promise<JobEnd>
  seen.host.jobs.run = async (open, spec, fn) => {
    asked.push([open, spec])
    return { done: (job = fn((line) => said.push(line), stop.signal)) }
  }
  await activate(seen.host)
  const reply = await seen.tool('slow_count').run({ item: 'todo', to, every_ms: 100 }, call())
  return { reply, said, asked, stop, job: () => job }
}

test('slow_count starts a job of the item and answers at once; the job says each number and ends with a verdict', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const { reply, said, asked, job } = await counting(3)
    expect(reply).toEqual({ text: 'Counting to 3 on todo. The next prompt says how it ended, and the jobs tool how it stands.' })
    expect(asked).toEqual([[project, { item: 'todo', label: 'Counting' }]])
    expect(said).toEqual([])
    await vi.advanceTimersByTimeAsync(300)
    expect(said).toEqual(['Counted 1 of 3.', 'Counted 2 of 3.', 'Counted 3 of 3.'])
    await expect(job()).resolves.toEqual({ verdict: 'Counted to 3.' })
  } finally {
    vi.useRealTimers()
  }
})

test('slow_count stops as soon as its signal aborts, and says how far it came', async () => {
  const { said, stop, job } = await counting(600)
  await vi.waitFor(() => expect(said.length).toBeGreaterThan(0))
  stop.abort()
  await expect(job()).resolves.toEqual({ verdict: `Cancelled at ${said.length} of 600.` })
})

test('slow_count is refused when the host will run no job, with its words', async () => {
  const seen = recording()
  seen.host.jobs.run = async () => {
    throw new Error('todo is already running Counting.')
  }
  await activate(seen.host)
  await expect(async () => seen.tool('slow_count').run({ item: 'todo', to: 3 }, call())).rejects.toThrow('todo is already running Counting.')
})

test('a clip is made from one text file that the host asks the person for in its New item form', async () => {
  const seen = recording()
  await activate(seen.host)
  const clip = seen.kinds.find((one) => one.kind === 'clip')!
  expect(clip.createPick).toEqual({ key: 'source', title: 'Choose a text file', extensions: ['txt', 'md'] })
  // The pick's field is the one required field of the shape.
  expect(Object.keys(clip.createInput!)).toEqual(['source'])
  const root = mkdtempSync(join(tmpdir(), 'molda-example-clip-'))
  try {
    const file = join(root, 'words.txt')
    writeFileSync(file, 'some words\n')
    const item: ItemInfo = { id: 'clip-1', toolkit: 'example', kind: 'clip', dir: join(root, 'clip-1') }
    expect(await clip.create!(item, { project, input: { source: file } })).toEqual({ 'clip.md': 'some words\n', 'picked.json': '{"picked":false}\n' })
    expect(await clip.create!(item, { project, input: { source: file }, picked: true })).toEqual({ 'clip.md': 'some words\n', 'picked.json': '{"picked":true}\n' })
    writeFileSync(file, 'x'.repeat(1024 * 1024 + 1))
    await expect(Promise.resolve(clip.create!(item, { project, input: { source: file } }))).rejects.toThrow('over 1 MB')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('the fixture kind starts as a reference and builds as a note does; the note does not start as one', async () => {
  const seen = recording()
  await activate(seen.host)
  const fixture = seen.kinds.find((one) => one.kind === 'fixture')!
  expect(fixture.startsAsReference).toBe(true)
  expect(seen.kinds.find((one) => one.kind === 'note')!.startsAsReference).toBeUndefined()
  expect(await fixture.create!({ id: 'bench', toolkit: 'example', kind: 'fixture', dir: '/p/bench' }, { project, input: {} })).toEqual({ 'note.md': '# bench\n' })
  expect(fixture.sources).toEqual(['note.md'])
  expect(fixture.build).toBeTypeOf('function')
})

test('activate registers two kinds, one check, three tools and one session part, and starts no engine', async () => {
  const seen = recording()
  await activate(seen.host)
  expect(seen.kinds.map(({ kind, name }) => ({ kind, name }))).toEqual(manifest.items)
  expect(seen.checks).toHaveLength(1)
  expect(seen.tools.map((t) => t.name)).toEqual(['echo', 'engine_ping', 'slow_count'])
  expect(seen.parts).toHaveLength(1)
  expect(await seen.parts[0].promptContext!(project, 'hi')).toBe('The example toolkit is loaded.')
  expect(seen.started).toEqual([])
})

test('the check finds Node, and with MOLDA_EXAMPLE_MISSING=1 a thing that is not there', async () => {
  const seen = recording()
  await activate(seen.host)
  const node = { id: 'node', label: 'Node is here', ok: true, found: process.version }
  vi.stubEnv('MOLDA_EXAMPLE_MISSING', '')
  expect(await seen.checks[0]()).toEqual([node])
  vi.stubEnv('MOLDA_EXAMPLE_MISSING', '1')
  expect(await seen.checks[0]()).toEqual([
    node,
    { id: 'thing', label: 'The thing was not found', ok: false, fix: 'Unset MOLDA_EXAMPLE_MISSING, then check again.' }
  ])
})

test("a new note's first file is note.md, with its id as its title", async () => {
  const seen = recording()
  await activate(seen.host)
  const item = { id: 'todo', toolkit: 'example', kind: 'note', dir: '/projects/lamp/todo' }
  expect(await seen.kinds[0].create!(item, { project, input: {} })).toEqual({ 'note.md': '# todo\n' })
})

test("the assets' drawing is two boxes, body and title, with a ref each", () => {
  const made = noteAssets()
  const { glb } = made
  expect(glb.toString('latin1', 0, 4)).toBe('glTF')
  expect(glb.readUInt32LE(8)).toBe(glb.length)
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  expect(json.nodes.map((node: { name: string }) => node.name)).toEqual(['body', 'title'])
  expect(JSON.parse(made.refs)).toEqual({
    format: 1,
    nodes: { body: 'body', title: 'title' },
    ranges: [{ node: 'body', from: 4, to: 6, ref: 'F2' }],
    aliases: { front: ['F2'] }
  })
})

/** A note `todo` of this text in a folder of its own, and `build`, which builds it into a new folder as the app does. */
async function aNote(text: string | null, run: (note: { item: ItemInfo; open: typeof project; dir: string; build(number: number, text?: string): Promise<{ out: string; answer: BuildAnswer }> }, seen: ReturnType<typeof recording>) => Promise<void>) {
  const seen = recording()
  await activate(seen.host)
  const dir = mkdtempSync(join(tmpdir(), 'molda-example-'))
  try {
    const open = { ...project, dir }
    const item = { id: 'todo', toolkit: 'example', kind: 'note', dir: join(dir, 'todo') }
    mkdirSync(item.dir)
    if (text !== null) writeFileSync(join(item.dir, 'note.md'), text)
    // The toolkit's folder with what a packed one has of the assets, written as `build.mjs` writes them: the tests need
    // no build.
    const assets = join(dir, 'toolkit', 'dist', 'assets')
    mkdirSync(assets, { recursive: true })
    writeFileSync(join(assets, 'note.glb'), noteAssets().glb)
    writeFileSync(join(assets, 'note.refs.json'), noteAssets().refs)
    writeFileSync(join(assets, 'note-apart.glb'), noteAssets().apart)
    seen.host.toolkit.dir = join(dir, 'toolkit')
    const build = async (number: number, now?: string, shared: Record<string, string> = {}) => {
      if (now !== undefined) writeFileSync(join(item.dir, 'note.md'), now)
      const out = join(dir, `out-${number}`)
      mkdirSync(out)
      const sources: Record<string, string> = existsSync(join(item.dir, 'note.md')) ? { 'note.md': 'a hash' } : {}
      const answer = await seen.kinds[0].build!(item, { project: open, number, out, sources, shared, skipped: [], signal: new AbortController().signal })
      return { out, answer }
    }
    await run({ item, open, dir, build }, seen)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('a note is built from its note.md, by copying: the text, the .glb and the ref map, with that scene', async () => {
  await aNote('# todo\nmilk\n', async ({ build }, seen) => {
    expect(seen.kinds[0].sources).toEqual(['note.md'])
    // A kind that builds draws what its last good build answered.
    expect(seen.kinds[0].scene).toBeUndefined()
    const { out, answer } = await build(1)
    expect(answer).toEqual({
      ok: true, verdict: 'Made the note.',
      scene: { glb: join(out, 'note.glb'), refs: join(out, 'note.refs.json'), version: expect.stringMatching(/^[0-9a-f]{16}$/) },
      alternates: [{ name: 'apart', label: 'Title apart', content: { glb: join(out, 'note-apart.glb'), version: expect.stringMatching(/^[0-9a-f]{16}$/) } }]
    })
    expect(readdirSync(out).sort()).toEqual(['note-apart.glb', 'note.glb', 'note.md', 'note.refs.json'])
    expect(readFileSync(join(out, 'note-apart.glb')).equals(noteAssets().apart)).toBe(true)
    expect(noteAssets().apart.equals(noteAssets().glb)).toBe(false)
    expect(readFileSync(join(out, 'note.md'), 'utf8')).toBe('# todo\nmilk\n')
    expect(readFileSync(join(out, 'note.glb')).equals(noteAssets().glb)).toBe(true)
    expect(readFileSync(join(out, 'note.refs.json'), 'utf8')).toBe(noteAssets().refs)
    // What is drawn is the same, so its version is.
    const again = await build(2, '# other\n')
    expect(again.answer.scene!.version).toBe(answer.scene!.version)
  })
})

test("a note shares the project's common/footer.md: its text ends the built note, and a change to it is the app's to see", async () => {
  await aNote('# todo\nmilk\n', async ({ build, dir }, seen) => {
    expect(seen.kinds[0].shared).toEqual(['common/*.md'])
    mkdirSync(join(dir, 'common'))
    writeFileSync(join(dir, 'common', 'footer.md'), 'Thanks.\n')
    const { out } = await build(1, undefined, { 'common/footer.md': 'a hash' })
    expect(readFileSync(join(out, 'note.md'), 'utf8')).toBe('# todo\nmilk\n\nThanks.\n')
    // Without it, the note is as it was.
    const alone = await build(2)
    expect(readFileSync(join(alone.out, 'note.md'), 'utf8')).toBe('# todo\nmilk\n')
  })
})

test('a note with no title answers no alternate: there is no title to lay apart', async () => {
  await aNote('milk\n', async ({ build }) => {
    const { out, answer } = await build(1)
    expect(answer).toMatchObject({ ok: true })
    expect(answer).not.toHaveProperty('alternates')
    expect(readdirSync(out).sort()).toEqual(['note.glb', 'note.md', 'note.refs.json'])
  })
})

test('a note with no note.md fails its build, in words', async () => {
  await aNote(null, async ({ build }) => {
    const { out, answer } = await build(1)
    expect(answer).toEqual({ ok: false, verdict: 'todo has no note.md.' })
    expect(readdirSync(out)).toEqual([])
  })
})

test('a numbered face does not last: after a build, face-1 is face-2, face-2 stays and any other has no like', async () => {
  const seen = recording()
  await activate(seen.host)
  const kind = seen.kinds[0]
  for (const rest of ['face-1', 'face-2', 'face-3']) expect(kind.lasting!(rest)).toBe(false)
  const item: ItemInfo = { id: 'todo', toolkit: 'example', kind: 'note', dir: '/projects/lamp/todo' }
  const ctx = { project, from: { number: 1, out: '/builds/1' }, to: { number: 2, out: '/builds/2' }, signal: new AbortController().signal }
  expect(await kind.carry!(['todo/face-1', 'todo/face-2', 'todo/face-3', 'todo/lid'], item, ctx)).toEqual({
    'todo/face-1': 'todo/face-2',
    'todo/face-2': 'todo/face-2',
    'todo/face-3': null,
    'todo/lid': null
  })
  const features = (ref: string) => kind.features!(ref, item, { project, build: ctx.to, signal: ctx.signal })
  expect(await features('todo/face-2')).toEqual(await features('todo/face'))
})

test("a note's refs last from one build to the next", async () => {
  const seen = recording()
  await activate(seen.host)
  for (const rest of ['title', 'body', 'face', 'hole']) expect(seen.kinds[0].lasting!(rest)).toBe(true)
  expect(seen.kinds[0].lasting!('lid')).toBe(false)
})

test('the features of a note: its box, the face on top and the hole through it; of any other ref, null', async () => {
  await aNote('# todo\n', async ({ item, open, build }, seen) => {
    const { out } = await build(1)
    const features = (ref: string) => seen.kinds[0].features!(ref, item, { project: open, build: { number: 1, out }, signal: new AbortController().signal })
    expect(await features('todo')).toEqual([{ type: 'box', min: [0, 0, 0], max: [40, 30, 2] }])
    expect(await features('todo/face')).toEqual([{ type: 'outline', points: [[0, 0, 2], [40, 0, 2], [40, 30, 2], [0, 30, 2]], normal: [0, 0, 1] }])
    expect(await features('todo/hole')).toEqual([{ type: 'axis', at: [20, 15, 0], direction: [0, 0, 1] }])
    for (const ref of ['todo/title', 'todo/body', 'todo/face/x', 'lid', 'lid/face']) expect(await features(ref)).toBeNull()
  })
})

test('the check says-words passes when the text the build holds has the words, and fails when it has not', async () => {
  await aNote('# todo\nbuy milk\n', async ({ item, open, build }, seen) => {
    expect(seen.requirements.map(({ id, kind, name }) => ({ id, kind, name }))).toEqual([
      { id: 'says-words', kind: 'note', name: 'Says words' },
      { id: 'depth', kind: 'note', name: 'Depth' }
    ])
    const [check] = seen.requirements
    const input = z.strictObject(check.input)
    expect(input.safeParse({ words: 'milk' }).success).toBe(true)
    for (const wrong of [{}, { words: '' }, { words: 3 }]) expect(input.safeParse(wrong).success).toBe(false)
    const { out } = await build(1)
    // What the build read is what is checked, not the note as it is now.
    writeFileSync(join(item.dir, 'note.md'), '# todo\nbuy eggs\n')
    const run = (words: string, from = out) => check.run(item, { words }, { project: open, build: { number: 1, out: from }, signal: new AbortController().signal })
    expect(await run('buy milk')).toEqual({ state: 'passing', words: 'Passing, the note says "buy milk"' })
    expect(await run('eggs')).toEqual({ state: 'failing', words: 'Failing, the note does not say "eggs"' })
    await expect(run('milk', join(open.dir, 'gone'))).rejects.toThrow('ENOENT')
  })
})

test("the surfaces of a note: its front face, by either name, and the face on top; of any other ref, null", async () => {
  const seen = recording()
  await activate(seen.host)
  const item = { id: 'todo', toolkit: 'example', kind: 'note', dir: '/projects/lamp/todo' }
  const surface = (ref: string) => seen.kinds[0].surface!(ref, item, { project, build: { number: 1, out: '/out' }, signal: new AbortController().signal })
  // In the item's frame, as the scene draws the sheet: the normal points out of it.
  const front = { type: 'plane', at: [0, -15, 1], normal: [0, -1, 0] }
  expect(await surface('todo/F2')).toEqual(front)
  expect(await surface('todo/front')).toEqual(front)
  expect(await surface('todo/face')).toEqual({ type: 'plane', at: [0, 0, 2], normal: [0, 0, 1] })
  for (const ref of ['todo', 'todo/body', 'todo/title', 'todo/hole', 'todo/F2/x', 'lid/F2']) expect(await surface(ref)).toBeNull()
})

test('the check depth holds a wall measured from the front face, and no other size', async () => {
  const seen = recording()
  await activate(seen.host)
  const check = seen.requirements.find((one) => one.id === 'depth')!
  const wall = { measure: 'wall' as const, a: { ref: 'todo/F2' }, at: [0, -15, 1] as [number, number, number], value: 30, exact: true }
  const kept = check.fromSize!(wall, { target: 30, tolerance: 0.5 })
  expect(kept).toEqual({ mm: 30, tolerance: 0.5 })
  expect(z.strictObject(check.input).safeParse(kept).success).toBe(true)
  // Asked with no tolerance before the person presses, and filled in.
  expect(check.fromSize!({ ...wall, a: { ref: 'todo/front' } }, { target: 30 })).toEqual({ mm: 30, tolerance: 0.1 })
  for (const size of [{ ...wall, a: { ref: 'todo/body' } }, { ...wall, measure: 'distance' as const, b: { ref: 'todo/face' } }]) {
    expect(check.fromSize!(size, { target: 30 })).toBeNull()
  }
})

test('the check depth passes where the note is as deep as was kept, within the tolerance', async () => {
  const seen = recording()
  await activate(seen.host)
  const check = seen.requirements.find((one) => one.id === 'depth')!
  const item = { id: 'todo', toolkit: 'example', kind: 'note', dir: '/projects/lamp/todo' }
  const run = (mm: number, tolerance: number) =>
    check.run(item, { mm, tolerance }, { project, build: { number: 1, out: '/out' }, signal: new AbortController().signal })
  expect(await run(30.4, 0.5)).toEqual({ state: 'passing', words: 'Passing, 30.00 mm from front to back', value: 30 })
  expect(await run(20, 0.5)).toEqual({ state: 'failing', words: 'Failing, 30.00 mm from front to back, not 20.00 mm', value: 30 })
})

test("a note's title is described as note.md has it, and a ref it does not know is not", async () => {
  const seen = recording()
  await activate(seen.host)
  const dir = mkdtempSync(join(tmpdir(), 'molda-example-'))
  try {
    const item = { id: 'todo', toolkit: 'example', kind: 'note', dir }
    const describe = async (ref: string) => seen.kinds[0].describe!(ref, item, { project })
    expect(await describe('todo/title')).toBeNull()
    writeFileSync(join(dir, 'note.md'), '# Things to do\n\nMore.\n')
    expect(await describe('todo/title')).toEqual({ label: 'Title of todo', line: 'The title: Things to do' })
    expect(await describe('todo')).toEqual({ label: 'Note todo', line: 'A note titled Things to do' })
    expect(await describe('todo/body')).toBeNull()
    writeFileSync(join(dir, 'note.md'), 'No heading.\n')
    expect(await describe('todo/title')).toBeNull()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("the UI's read answers the note of an item of the open project, and of nothing outside its folder", async () => {
  const seen = recording()
  await activate(seen.host)
  expect([...seen.handlers.keys()]).toEqual(['read', 'retitle', 'tally'])
  const dir = mkdtempSync(join(tmpdir(), 'molda-example-'))
  try {
    mkdirSync(join(dir, 'todo'))
    writeFileSync(join(dir, 'todo', 'note.md'), '# Things to do\n\nMore.\n')
    writeFileSync(join(dir, 'note.md'), 'not an item\n')
    const open = { project: { ...project, dir } }
    const read = async (body: unknown, ctx: { project: typeof project | null } = open) => seen.handlers.get('read')!(body, ctx)
    expect(await read({ item: 'todo' })).toEqual({ text: '# Things to do\n\nMore.\n' })
    for (const body of [{ item: '..' }, { item: '.' }, { item: 'todo/..' }, { item: '' }, { item: 7 }, {}, null]) {
      await expect(read(body)).rejects.toThrow('read takes the id of an item')
    }
    await expect(read({ item: 'lid' })).rejects.toThrow('lid has no note.md to read')
    await expect(read({ item: 'todo' }, { project: null })).rejects.toThrow('no project is open')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("the note's title, set in the panel for the person (SDK 1.3)", () => {
  const sha = (n: number) => String(n).repeat(64)
  /** A host that reads and writes sources as the app does, over one note held in memory. */
  function reading(note = { text: '# todo\nmilk\n', sha256: sha(1) }) {
    const seen = recording()
    const wrote: unknown[] = []
    seen.host.items.readSource = async (_project, item, path) => {
      if (item !== 'todo' || path !== 'note.md') throw new Error(`${item}/${path} is no source`)
      return note
    }
    seen.host.items.writeSource = async (_project, _item, edit) => (wrote.push(edit), { sha256: sha(2) })
    activate(seen.host)
    const open = { project }
    const call = (op: string, body: unknown, ctx: { project: typeof project | null } = open) => seen.handlers.get(op)!(body, ctx)
    return { seen, wrote, call }
  }

  test('read answers the hash of the note from an app that reads sources', async () => {
    const { seen, call } = reading()
    expect([...seen.handlers.keys()]).toEqual(['read', 'retitle', 'tally'])
    expect(await call('read', { item: 'todo' })).toEqual({ text: '# todo\nmilk\n', sha256: sha(1) })
    await expect(call('read', { item: 'lid' })).rejects.toThrow('lid has no note.md to read: lid/note.md is no source')
  })

  test('retitle writes the note with its title changed and nothing else, over the hash the panel read', async () => {
    const { wrote, call } = reading()
    expect(await call('retitle', { item: 'todo', title: '  Groceries ', was: sha(1) })).toEqual({ sha256: sha(2) })
    expect(wrote).toEqual([{ path: 'note.md', text: '# Groceries\nmilk\n', was: sha(1) }])
  })

  test('retitle refuses a note changed since the panel read it, a bad title or item, and no project, writing nothing', async () => {
    const { wrote, call } = reading()
    await expect(call('retitle', { item: 'todo', title: 'A', was: sha(9) })).rejects.toThrow("todo's note.md changed since the panel read it")
    for (const title of ['', '   ', 'two\nlines', 'x'.repeat(121), 7]) {
      await expect(call('retitle', { item: 'todo', title, was: sha(1) })).rejects.toThrow('A title is one line of 1 to 120 characters')
    }
    await expect(call('retitle', { item: '..', title: 'A', was: sha(1) })).rejects.toThrow('retitle takes the id of an item')
    await expect(call('retitle', { item: 'todo', title: 'A' })).rejects.toThrow('retitle takes the SHA-256 the panel read')
    await expect(call('retitle', { item: 'todo', title: 'A', was: sha(1) }, { project: null })).rejects.toThrow('no project is open')
    expect(wrote).toEqual([])
  })

  test('an app before 1.3 has neither: read answers no hash, and retitle says what it needs', async () => {
    const seen = recording()
    activate(seen.host)
    await expect(seen.handlers.get('retitle')!({ item: 'todo', title: 'A', was: sha(1) }, { project })).rejects.toThrow(
      'Setting a title here needs a MOLDA whose SDK is 1.3 or later'
    )
  })

  test.each([
    ['# todo\nmilk\n', '# Groceries\nmilk\n'],
    ['intro\n# todo\n## more\n# second\n', 'intro\n# Groceries\n## more\n# second\n'],
    ['no title\n', '# Groceries\nno title\n'],
    ['', '# Groceries\n']
  ])('withTitle sets the first title of %j', (text, titled) => {
    expect(withTitle(text, 'Groceries')).toBe(titled)
  })

  test('withTitle takes a title with $ as it is', () => {
    expect(withTitle('# a\n', 'Cost $& $1')).toBe('# Cost $& $1\n')
  })
})

test('it publishes, once and before activate returns, a count of the words of a text', async () => {
  const seen = recording()
  activate(seen.host)
  expect(seen.provided).toHaveLength(1)
  const { wordCount } = seen.provided[0] as { wordCount(text: string): number }
  expect(wordCount('# Things to do\n\n- buy  milk\n')).toBe(7)
  expect(wordCount('one')).toBe(1)
  expect(wordCount('')).toBe(0)
  expect(wordCount(' \n\t ')).toBe(0)
})

test('echo says the text back', async () => {
  const seen = recording()
  await activate(seen.host)
  expect(await seen.tool('echo').run({ text: 'hi' }, call())).toEqual({ text: 'You said: hi' })
})

test('the engine is started at the first ping, once, and deactivate disposes it', async () => {
  const seen = recording()
  await activate(seen.host)
  for (let i = 0; i < 2; i++) expect(await seen.tool('engine_ping').run({}, call())).toEqual({ text: 'The engine answered: pong' })
  expect(seen.started).toEqual([
    { command: [process.execPath, join(__dirname, 'engine', 'echo.mjs')], env: { ELECTRON_RUN_AS_NODE: '1' } }
  ])
  expect(seen.engine.asked).toEqual(['ping', 'ping'])
  await deactivate()
  expect(seen.engine.disposed).toBe(1)
})

/** A folder in the temporary folder with these files, by their paths in it; gone at the end of the test. */
function folderOf(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'molda-example-'))
  made.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}
const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const signal = new AbortController().signal

test('its shelf kind, a snippet, is a folder with a snippet.md, which goes into a note under shelf/', async () => {
  const seen = recording()
  await activate(seen.host)
  const [kind] = seen.shelfKinds
  expect(kind).toMatchObject({ kind: 'snippet', name: 'Snippet', into: ['note'] })
  expect(await kind!.read(folderOf({ 'snippet.md': '# A greeting\n\nSays hello.\n' }), { signal })).toEqual({ name: 'A greeting', line: 'Says hello.', problems: [] })
  // Every word under the title is its line, as written: paragraphs and `- ` lists, with no heading line.
  expect(await kind!.read(folderOf({ 'snippet.md': '# Many\n\nFirst words.\n\n## Aside\nMore words.\n\nIt sets:\n- one\n- two\n\n' }), { signal })).toEqual({
    name: 'Many',
    line: 'First words.\n\nMore words.\n\nIt sets:\n- one\n- two',
    problems: []
  })
  expect(await kind!.read(folderOf({ 'snippet.md': '# Bare\n' }), { signal })).toEqual({ name: 'Bare', line: 'Bare', problems: ['It says nothing under its title.'] })
  expect(await kind!.read(folderOf({ 'other.md': 'x' }), { signal })).toBeNull()
  expect(kind!.place({ id: 'hello', toolkit: 'example', kind: 'snippet', name: 'Hello', version: 1, dir: '/s' }, { id: 'todo', toolkit: 'example', kind: 'note', dir: '/p/todo' })).toBe('shelf/hello')
})

test("its snippet's preview is the snippet's own drawing, else the toolkit's glb, in the folder it was given", async () => {
  const seen = recording()
  const home = folderOf({ 'dist/assets/note.glb': 'glTF-and-more' })
  await activate({ ...seen.host, toolkit: { ...seen.host.toolkit, dir: home } })
  const preview = seen.shelfKinds[0]!.preview!
  const drawn = await preview(folderOf({ 'snippet.md': '# A\n\nx', 'snippet.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>' }), folderOf({}), signal)
  expect(drawn).toEqual({ image: expect.stringMatching(/preview\.svg$/) })
  expect(readFileSync((drawn as { image: string }).image, 'utf8')).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>')
  const out = folderOf({})
  const model = await preview(folderOf({ 'snippet.md': '# A\n\nx' }), out, signal)
  expect(model).toEqual({ glb: join(out, 'preview.glb') })
  expect(readFileSync(join(out, 'preview.glb'), 'utf8')).toBe('glTF-and-more')
})

test('it knows a folder with a notes.txt: each folder with a note.md is a note, and the others are said with why', async () => {
  const seen = recording()
  await activate(seen.host)
  const [recognize] = seen.recognizers
  const dir = folderOf({ 'notes.txt': '', 'lid/note.md': '# lid\n', 'box/note.md': '# box\n', 'My_Box/note.md': '# x\n', 'photos/a.txt': 'x', '.hidden/note.md': '# x\n' })
  expect(await recognize!(dir, { signal })).toMatchObject({
    says: 'A folder of 2 notes',
    items: [{ id: 'box', kind: 'note' }, { id: 'lid', kind: 'note' }],
    skipped: [{ folder: 'My_Box', why: "its name is no item's id" }, { folder: 'photos', why: 'it has no note.md' }]
  })
})

test('it knows no folder without a notes.txt, nor one with no note in it', async () => {
  const seen = recording()
  await activate(seen.host)
  const [recognize] = seen.recognizers
  expect(await recognize!(folderOf({ 'box/note.md': '# box\n' }), { signal })).toBeNull()
  expect(await recognize!(folderOf({ 'notes.txt': 'x' }), { signal })).toBeNull()
})

test('adopting brings over what notes.txt says of its notes, places them in a row, and keeps a copy in its storage', async () => {
  const seen = recording()
  const dir = folderOf({ 'notes.txt': 'box: It is blue\nbox pin: Move this\nlid says lid: It says lid\nnothing: x\n\n', 'box/note.md': '# box\n', 'lid/note.md': '# lid\n' })
  const kept = folderOf({})
  seen.host.storage.dir = async () => kept
  await activate(seen.host)
  const offer = (await seen.recognizers[0]!(dir, { signal }))!
  expect(await offer.adopt({ id: 'p1', dir, name: 'notes' }, { signal })).toEqual({
    entries: [
      { item: 'box', kind: 'decision', text: 'It is blue', by: 'person' },
      { item: 'lid', kind: 'requirement', text: 'It says lid', by: 'agent', check: { check: 'says-words', params: { words: 'lid' } } }
    ],
    marks: [{ item: 'box', note: 'Move this', anchor: { in: 'scene', ref: 'box', point: [20, 15, 2] }, by: 'person' }],
    frames: { box: { position: [0, 0, 0], rotation: [0, 0, 0] }, lid: { position: [60, 0, 0], rotation: [0, 0, 0] } },
    lines: ['Brought 2 notes in, with what notes.txt says of them.']
  })
  expect(readFileSync(join(kept, 'notes.txt'), 'utf8')).toContain('box: It is blue')
})

test("nothing of the toolkit imports a file of the app's", () => {
  const sources = readdirSync(__dirname, { recursive: true, encoding: 'utf8' }).filter(
    (path) => /\.(ts|mjs)$/.test(path) && !/(^|\/)(node_modules|dist)\//.test(path) && !path.endsWith('.test.ts')
  )
  expect(sources).toEqual(expect.arrayContaining(['main/index.ts', 'ui/index.ts', 'engine/echo.mjs', 'build.mjs', 'noteAssets.mjs']))
  const imported = sources.flatMap((path) =>
    [...readFileSync(join(__dirname, path), 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)].map(
      ([, what]) => (what.startsWith('.') ? resolve(__dirname, dirname(path), what) : what)
    )
  )
  expect(imported).toContain('@molda/sdk')
  expect(imported.filter((what) => /(^|\/)(host\/|molda-host)/.test(what))).toEqual([])
})

test("the text view's picture takes how many lines it shows, 1 to 40", async () => {
  const seen = recording()
  await activate(seen.host)
  expect(seen.captures.map(({ kind, viewId }) => ({ kind, viewId }))).toEqual([{ kind: 'note', viewId: 'text' }])
  const options = z.strictObject(seen.captures[0].input)
  for (const good of [{}, { lines: 1 }, { lines: 40 }]) expect(options.safeParse(good).success).toBe(true)
  for (const wrong of [{ lines: 0 }, { lines: 41 }, { lines: 1.5 }, { lines: '3' }]) expect(options.safeParse(wrong).success).toBe(false)
})

test('its library, the stock, lists one family entry, a sheet, and matches a search by its words', async () => {
  const seen = recording()
  await activate(seen.host)
  const [stock] = seen.libraries
  expect(stock).toMatchObject({ id: 'stock', name: 'Stock' })
  expect(stock!.needs).toBeUndefined()
  const sheet = { id: 'sheet', name: 'Sheet', line: expect.stringContaining('width and height'), group: 'Stock' }
  expect(await stock!.search('', { limit: 50, signal })).toEqual({ entries: [sheet], more: 0 })
  expect(await stock!.search('flat  RECTANGLE', { limit: 50, signal })).toEqual({ entries: [sheet], more: 0 })
  expect(await stock!.search('screw', { limit: 50, signal })).toEqual({ entries: [], more: 0 })
})

test("its library's family says its parameters in words, and what to ask the toolkit for; an entry it has not is refused", async () => {
  const seen = recording()
  await activate(seen.host)
  const [stock] = seen.libraries
  const { words, use } = await stock!.describe('sheet', signal)
  expect(words).toContain('width, in millimetres, 10 to 500')
  expect(words).toContain('height, in millimetres, 10 to 500')
  expect(use.length).toBeGreaterThan(0)
  expect(use.length).toBeLessThanOrEqual(2000)
  await expect(stock!.describe('nothing', signal)).rejects.toThrow('The stock has no entry "nothing".')
})

test("its library's entries can be made many, to show a long list: it honours the limit and counts the rest in `more`", async () => {
  vi.stubEnv('MOLDA_EXAMPLE_LIBRARY_ENTRIES', '60')
  try {
    const seen = recording()
    await activate(seen.host)
    const [stock] = seen.libraries
    const answer = await stock!.search('', { limit: 50, signal })
    expect(answer.entries).toHaveLength(50)
    expect(answer.more).toBe(11)
    expect(await stock!.search('strip 60', { limit: 50, signal })).toMatchObject({ entries: [{ id: 'strip-60' }], more: 0 })
  } finally {
    vi.unstubAllEnvs()
  }
})

test("its library's preview is a drawing in the folder it was given, and none for an entry it has not", async () => {
  const seen = recording()
  await activate(seen.host)
  const [stock] = seen.libraries
  const out = folderOf({})
  const drawn = await stock!.preview!('sheet', out, signal)
  expect(drawn).toEqual({ image: join(out, 'preview.svg') })
  expect(readFileSync(join(out, 'preview.svg'), 'utf8')).toMatch(/^<svg /)
  expect(await stock!.preview!('nothing', out, signal)).toBeNull()
})

describe('what an item needs (SDK 1.4)', () => {
  const noteItem = { id: 'todo', toolkit: 'example', kind: 'note', dir: '/projects/lamp/todo' }

  test("a note answers its needs from its note.md: each `need: <count> <name>` line, with the body as its ref", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'molda-example-'))
    try {
      writeFileSync(join(dir, 'note.md'), '# todo\nneed: 2 M3 bolt\nsome words\nneed: 1.5  Wood glue\n')
      const seen = recording()
      await activate(seen.host)
      const note = seen.kinds.find((one) => one.kind === 'note')!
      const lines = await note.needs!(noteItem, { project, build: { number: 3, out: dir }, signal: new AbortController().signal })
      expect(lines).toEqual([
        { key: 'm3-bolt', same: 'example:m3-bolt', group: 'buy', count: 2, name: 'M3 bolt', ref: 'todo/body' },
        { key: 'wood-glue', same: 'example:wood-glue', group: 'buy', count: 1.5, name: 'Wood glue', ref: 'todo/body' }
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a note with no note.md in its build needs nothing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'molda-example-'))
    try {
      const seen = recording()
      await activate(seen.host)
      const note = seen.kinds.find((one) => one.kind === 'note')!
      expect(await note.needs!(noteItem, { project, build: { number: 1, out: dir }, signal: new AbortController().signal })).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the tally, which draws nothing (SDK 1.4)', () => {
  const signal = new AbortController().signal

  /** Two items `a` and `b`, a tally `sum` of this file, and a way to build it, with `needs` as the test says. */
  async function aTally(
    file: string | null,
    needs: (id: string, build: number | undefined) => Promise<{ build: number; needs: object[] } | null>,
    run: (tally: {
      kind: KindDef
      item: ItemInfo
      dir: string
      host: MainHost
      build(number: number, reads?: Record<string, number>): Promise<{ out: string; answer: BuildAnswer }>
    }) => Promise<void>
  ) {
    const seen = recording()
    await activate(seen.host)
    const dir = mkdtempSync(join(tmpdir(), 'molda-example-'))
    try {
      const open = { ...project, dir }
      const item = { id: 'sum', toolkit: 'example', kind: 'tally', dir: join(dir, 'sum') }
      mkdirSync(item.dir)
      if (file !== null) writeFileSync(join(item.dir, 'tally.json'), file)
      ;(seen.host.items as { needs?: unknown }).needs = (_project: unknown, id: string, build?: number) => needs(id, build)
      const kind = seen.kinds.find((one) => one.kind === 'tally')!
      const build = async (number: number, reads: Record<string, number> = { a: 1, b: 4 }) => {
        const out = join(dir, `out-${number}`)
        mkdirSync(out)
        const answer = await kind.build!(item, {
          project: open,
          number,
          out,
          sources: { 'tally.json': 'a hash' },
          shared: {},
          skipped: [],
          reads: Object.fromEntries(Object.entries(reads).map(([id, at]) => [id, { number: at, out: join(dir, id) }])),
          signal,
          progress: () => {}
        })
        return { out, answer }
      }
      await run({ kind, item, dir, host: seen.host, build })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  const bolt = (count: number, id: string) => ({ build: 1, needs: [{ key: `${id}-bolt`, same: 'example:bolt', group: 'buy', count, name: 'Bolt' }] })

  test('it is a kind of the manifest that draws nothing, and starts with an empty tally.json', async () => {
    const seen = recording()
    await activate(seen.host)
    const kind = seen.kinds.find((one) => one.kind === 'tally')!
    expect(kind.drawsNothing).toBe(true)
    expect(kind.scene).toBeUndefined()
    expect(kind.sources).toEqual(['tally.json'])
    expect(manifest.views).toContainEqual({ id: 'sum', kind: 'tally', name: 'Sum' })
    const made = await kind.create!({ id: 'sum', toolkit: 'example', kind: 'tally', dir: '/p/sum' }, { project, input: {} })
    expect(JSON.parse((made as Record<string, string>)['tally.json']!)).toEqual({ reads: [] })
  })

  test('it reads the items its file names, and waits when they are built again', async () => {
    await aTally('{"reads": ["a", "b"]}', async () => null, async ({ kind, item }) => {
      expect(await kind.reads!(item, { project: { ...project, dir: join(item.dir, '..') }, signal })).toEqual({ items: ['a', 'b'], onChange: 'wait' })
    })
  })

  test.each([
    ['17 items', JSON.stringify({ reads: Array.from({ length: 17 }, (_, at) => `i${at}`) }), /at most 16/],
    ['a file that is no JSON', 'not json', /tally\.json/],
    ['a file that is not {reads: string[]}', '{"reads": [1]}', /tally\.json/],
    ['a file with no reads', '{}', /tally\.json/]
  ])('its tally.json of %s is refused in words', async (_what, file, words) => {
    await aTally(file, async () => null, async ({ kind, item }) => {
      await expect(kind.reads!(item, { project: { ...project, dir: join(item.dir, '..') }, signal })).rejects.toThrow(words)
    })
  })

  test('its build adds up what the items read need by the word they share, and answers a card of its own', async () => {
    const asked: Array<[string, number | undefined]> = []
    await aTally(
      '{"reads": ["a", "b"]}',
      async (id, build) => {
        asked.push([id, build])
        return bolt(id === 'a' ? 2 : 3, id)
      },
      async ({ build }) => {
        const { out, answer } = await build(7)
        expect(asked).toEqual([['a', 1], ['b', 4]])
        expect(answer).toEqual({ ok: true, verdict: '1 thing from 2 items', card: join(out, 'card.svg') })
        expect(JSON.parse(readFileSync(join(out, 'list.json'), 'utf8'))).toEqual({
          lines: [{ id: 'example:bolt', group: 'buy', count: 5, name: 'Bolt', for: ['a', 'b'] }]
        })
        const card = readFileSync(join(out, 'card.svg'), 'utf8')
        expect(card.startsWith('<svg')).toBe(true)
        expect(card).toContain('1 thing')
        // Self-contained: no address, no script, no other file.
        expect(card.replace('xmlns="http://www.w3.org/2000/svg"', '')).not.toMatch(/https?:|<script|href=|<image|url\(|<use|<style/)
        expect(answer.scene).toBeUndefined()
        expect(answer.alternates).toBeUndefined()
      }
    )
  })

  test('a line with no shared word is the item\'s own, kept apart from the others', async () => {
    await aTally(
      '{"reads": ["a", "b"]}',
      async (id) => ({ build: 1, needs: [{ key: 'screw', group: 'make', count: 1, unit: 'pcs', name: 'Screw' }, { key: `${id}-x`, same: 'example:x', group: 'order', count: 1, name: 'X' }] }),
      async ({ build }) => {
        const { out, answer } = await build(1)
        expect(answer.verdict).toBe('3 things from 2 items')
        const { lines } = JSON.parse(readFileSync(join(out, 'list.json'), 'utf8')) as { lines: unknown[] }
        expect(lines).toEqual([
          { id: 'a/screw', group: 'make', count: 1, unit: 'pcs', name: 'Screw', for: ['a'] },
          { id: 'example:x', group: 'order', count: 2, name: 'X', for: ['a', 'b'] },
          { id: 'b/screw', group: 'make', count: 1, unit: 'pcs', name: 'Screw', for: ['b'] }
        ])
      }
    )
  })

  test('an item whose needs are refused is a warning of the build, and the rest are still added', async () => {
    await aTally(
      '{"reads": ["a", "b"]}',
      async (id) => {
        if (id === 'b') throw new Error('b has no good build yet.')
        return bolt(2, id)
      },
      async ({ build }) => {
        const { out, answer } = await build(1)
        expect(answer).toEqual({
          ok: true,
          verdict: '1 thing from 2 items',
          card: join(out, 'card.svg'),
          problems: [{ severity: 'warning', code: 'needs', message: 'b has no good build yet.' }]
        })
        expect(JSON.parse(readFileSync(join(out, 'list.json'), 'utf8')).lines).toHaveLength(1)
      }
    )
  })

  test('an item of a kind with no needs adds nothing, and says nothing', async () => {
    await aTally('{"reads": ["a"]}', async () => null, async ({ build }) => {
      const { answer } = await build(1, { a: 1 })
      expect(answer.verdict).toBe('0 things from 1 item')
      expect(answer.problems).toBeUndefined()
    })
  })

  test('a tally in a MOLDA before 1.4 fails its build in words', async () => {
    await aTally('{"reads": ["a"]}', async () => null, async ({ build, host }) => {
      delete (host.items as { needs?: unknown }).needs
      const { answer } = await build(1, { a: 1 })
      expect(answer).toEqual({ ok: false, verdict: 'A tally needs a MOLDA whose SDK is 1.4 or later.' })
    })
  })

  test("its needs are the lines of the newest build's list.json, with their shared word", async () => {
    await aTally('{"reads": ["a", "b"]}', async (id) => bolt(2, id), async ({ build, kind, item }) => {
      const { out } = await build(1)
      const lines = await kind.needs!(item, { project, build: { number: 1, out }, signal })
      expect(lines).toEqual([{ key: 'example:bolt', same: 'example:bolt', group: 'buy', count: 4, name: 'Bolt' }])
    })
    await aTally(
      '{"reads": ["a"]}',
      async () => ({ build: 1, needs: [{ key: 'screw', group: 'make', count: 1, name: 'Screw' }] }),
      async ({ build, kind, item }) => {
        const { out } = await build(1, { a: 1 })
        const lines = await kind.needs!(item, { project, build: { number: 1, out }, signal })
        expect(lines).toEqual([{ key: 'a/screw', group: 'make', count: 1, name: 'Screw' }])
      }
    )
  })

  describe('its card line', () => {
    /** The host's builds of `sum`: a record for each number, the folders as the test made them. */
    function withBuilds(host: MainHost, records: Array<{ number: number; status: 'ok' | 'failed' }>, folders: Record<number, string>) {
      host.builds.latest = (_project, _id, most) => records.slice(0, most ?? 1) as never
      host.builds.out = (_project, _id, number) => folders[number] ?? null
    }

    test("is '1 thing' for one line and '<n> things' for more, from the newest good build", async () => {
      await aTally('{"reads": ["a"]}', async () => bolt(2, 'a'), async ({ build, kind, item, host }) => {
        const one = await build(1, { a: 1 })
        withBuilds(host, [{ number: 1, status: 'ok' }], { 1: one.out })
        expect(await kind.cardLine!(item, { project, signal })).toBe('1 thing')
        writeFileSync(join(one.out, 'list.json'), JSON.stringify({ lines: [{ id: 'x', group: 'buy', count: 1, name: 'X', for: ['a'] }, { id: 'y', group: 'buy', count: 1, name: 'Y', for: ['a'] }] }))
        expect(await kind.cardLine!(item, { project, signal })).toBe('2 things')
      })
    })

    test('skips a failed record for the newest good one', async () => {
      await aTally('{"reads": ["a"]}', async () => bolt(2, 'a'), async ({ build, kind, item, host }) => {
        const good = await build(1, { a: 1 })
        withBuilds(host, [{ number: 2, status: 'failed' }, { number: 1, status: 'ok' }], { 1: good.out })
        expect(await kind.cardLine!(item, { project, signal })).toBe('1 thing')
      })
    })

    test('is null with no good build, or when its folder is gone', async () => {
      await aTally('{"reads": ["a"]}', async () => null, async ({ kind, item, host }) => {
        withBuilds(host, [], {})
        expect(await kind.cardLine!(item, { project, signal })).toBeNull()
        withBuilds(host, [{ number: 1, status: 'ok' }], {})
        expect(await kind.cardLine!(item, { project, signal })).toBeNull()
        withBuilds(host, [{ number: 1, status: 'failed' }], {})
        expect(await kind.cardLine!(item, { project, signal })).toBeNull()
      })
    })
  })

  test('the UI asks its main side what the tally holds, and is answered from the newest good build', async () => {
    const seen = recording()
    await activate(seen.host)
    const dir = mkdtempSync(join(tmpdir(), 'molda-example-'))
    try {
      writeFileSync(join(dir, 'list.json'), JSON.stringify({ lines: [{ id: 'example:bolt', group: 'buy', count: 5, name: 'Bolt', for: ['a', 'b'] }] }))
      seen.host.builds.latest = () => [{ number: 3, status: 'ok' }] as never
      seen.host.builds.out = () => dir
      const answer = await seen.handlers.get('tally')!({ item: 'sum' }, { project })
      expect(answer).toEqual({ lines: [{ id: 'example:bolt', group: 'buy', count: 5, name: 'Bolt', for: ['a', 'b'] }] })
      seen.host.builds.latest = () => []
      expect(await seen.handlers.get('tally')!({ item: 'sum' }, { project })).toEqual({ lines: [] })
      await expect(seen.handlers.get('tally')!({ item: '../x' }, { project })).rejects.toThrow('tally takes the id of an item')
      await expect(seen.handlers.get('tally')!({ item: 'sum' }, { project: null })).rejects.toThrow('no project is open')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
