// Types only: `tsc --noEmit` checks this file, and nothing runs it.

import { expectTypeOf, test } from 'vitest'
import { z, type ZodRawShape } from 'zod'
import type {
  Adopted, Alternate, BriefEntry,BuildAnswer, BuildContext, BuildProblem, BuildRecord, BuildState, CheckBuild, CheckResult, Engine,
  EntryCheck, EntryKind, EntryScope, ExportDef, Feature, FolderOffer, Frame, ItemInfo, JobEnd, KindDef, Legend,
  ItemNeeds, LibraryDef, LibraryEntry, MainHost, Mark, MarkAnchor, MeasuredSize, Need, Picture, Plane, Preview, ProjectRef, ReadinessCheck, Reads, Ref, RequirementCheckDef, SceneContent,
  SceneControls, SessionPart, ShelfEntry, ShelfKindDef, SizeEnd, SizeMeasure, Stage, StageCamera, Surface, ToolDef, Vec3, Verdict
} from './index'
import type { containerChecks } from './index'

// What 1.0 cut. Each alias is exported: an unused one is an error of its own on its line, which would meet the
// `@ts-expect-error` whether or not the thing is gone.

// @ts-expect-error cut at 1.0
export type NoStopHold = SessionPart['stopHold']
// @ts-expect-error cut at 1.0
export type NoSdkVersion = MainHost['sdkVersion']
// @ts-expect-error cut at 1.0
export type NoExportsList = MainHost['exports']['list']
// @ts-expect-error cut at 1.0
export type NoExportSet = import('./index').ExportSet
// @ts-expect-error cut at 1.0
export type NoEngineProcess = import('./index').EngineProcess
// @ts-expect-error renamed to Engine at 1.0
export type NoRawEngine = import('./index').RawEngine
// @ts-expect-error cut at 1.0
export type NoFraming = Parameters<MainHost['engine']['start']>[0]['framing']
// @ts-expect-error cut at 1.0
export type NoDarkIcon = import('./index').ToolkitIcon['dark']
// @ts-expect-error cut at 1.0
export type NoSmallDarkIcon = NonNullable<import('./index').ToolkitIcon['small']>['dark']
// @ts-expect-error cut at 1.0
export type NoManifestFile = typeof import('./index').MANIFEST_FILE
// @ts-expect-error renamed to madeAt at 1.0
export type NoEntryAt = BriefEntry['at']
// @ts-expect-error renamed to madeAt at 1.0
export type NoMarkAt = Mark['at']

test('an entry of the brief and a mark say when they were made', () => {
  expectTypeOf<BriefEntry['madeAt']>().toEqualTypeOf<string>()
  expectTypeOf<Mark['madeAt']>().toEqualTypeOf<string>()
})

test("a build's record, and the problems in it", () => {
  expectTypeOf<BuildProblem>().toEqualTypeOf<{
    message: string
    severity?: 'error' | 'warning' | 'info'
    code?: string
    ref?: Ref
    at?: { view: string; data: unknown }
  }>()
  expectTypeOf<BuildRecord>().toEqualTypeOf<{
    item: string
    number: number
    status: 'ok' | 'failed'
    startedAt: string
    endedAt: string
    verdict: string
    problems: BuildProblem[]
    sources: Record<string, string>
    shared?: Record<string, string>
    skipped?: Array<{ path: string; why: string; shared?: true }>
    scene?: SceneContent | null
    alternates?: Alternate[]
    card?: string
    data?: unknown
    kept: boolean
    counts: { error: number; warning: number; info: number }
    backTo?: number
    reads?: Record<string, number>
    cause?: { by: 'agent' | 'person' | 'toolkit' | 'outside' | 'reads' | 'open'; turn?: { prompt: string }; note?: string }
    changed?: string[]
    changedShared?: string[]
    changedMore?: number
  }>()
  // The host's: no answer of a toolkit's carries them.
  expectTypeOf<BuildAnswer>().not.toHaveProperty('backTo')
  expectTypeOf<BuildAnswer>().not.toHaveProperty('reads')
  expectTypeOf<BuildAnswer>().not.toHaveProperty('cause')
  expectTypeOf<BuildAnswer>().not.toHaveProperty('changed')
})

test("a scene's content may say the space its .glb is in, what its colours mean and what it covers", () => {
  expectTypeOf<SceneContent>().toEqualTypeOf<{
    glb: string
    refs: string
    version: string
    space?: 'mm-z-up' | 'gltf'
    legend?: Legend
    covers?: true
  }>()
  expectTypeOf<Legend>().toEqualTypeOf<{
    label: string
    unit: string
    min: number
    max: number
    ramp: Array<{ at: number; colour: string }>
    marks?: Array<{ value: number; label: string }>
    note?: string
  }>()
})

test('a kind may say what other items its builds read, and which of them it stands with', () => {
  expectTypeOf<Reads>().toEqualTypeOf<{ items: string[]; placedWith?: string; onChange?: 'build' | 'wait' }>()
  expectTypeOf<undefined>().toExtend<KindDef['reads']>()
  expectTypeOf<NonNullable<KindDef['reads']>>().parameters.toEqualTypeOf<[item: ItemInfo, ctx: { project: ProjectRef; signal: AbortSignal }]>()
  expectTypeOf<NonNullable<KindDef['reads']>>().returns.toEqualTypeOf<Promise<Reads>>()
})

test('a kind may say its builds run long, and only that', () => {
  expectTypeOf<KindDef['long']>().toEqualTypeOf<true | undefined>()
})

test('a long kind may say how many minutes its builds have', () => {
  expectTypeOf<KindDef['limitMinutes']>().toEqualTypeOf<number | undefined>()
})

test('a toolkit has a folder in the cache of this computer', () => {
  expectTypeOf<MainHost['cache']>().toEqualTypeOf<{ dir(...inside: string[]): Promise<string> }>()
})

test('what a build answers', () => {
  expectTypeOf<BuildAnswer>().toEqualTypeOf<{
    ok: boolean
    verdict: string
    problems?: BuildProblem[]
    scene?: SceneContent | null
    alternates?: Alternate[]
    card?: string | null
    output?: string
    data?: unknown
  }>()
})

test('an alternate is a name, a label and a content', () => {
  expectTypeOf<Alternate>().toEqualTypeOf<{ name: string; label: string; content: Omit<SceneContent, 'refs' | 'covers'> }>()
  // For looking only: it has no refs to name, and covers nothing.
  expectTypeOf<keyof Alternate['content']>().toEqualTypeOf<'glb' | 'version' | 'space' | 'legend'>()
  // A picture is of the main content from a toolkit's own call: only the agent's tool names an alternate.
  expectTypeOf<Parameters<MainHost['scene']['look']>[1]>().not.toHaveProperty('alternate')
})

test('a kind that builds names its sources and is handed the item and what the build is given', () => {
  expectTypeOf<KindDef['sources']>().toEqualTypeOf<string[] | undefined>()
  expectTypeOf<KindDef['shared']>().toEqualTypeOf<string[] | undefined>()
  expectTypeOf<BuildContext>().toEqualTypeOf<{
    project: ProjectRef
    number: number
    signal: AbortSignal
    out: string
    sources: Readonly<Record<string, string>>
    skipped: ReadonlyArray<{ path: string; why: string; shared?: true }>
    shared: Readonly<Record<string, string>>
    reads: Readonly<Record<string, CheckBuild>>
    progress(line: string, fraction?: number): void
  }>()
  // Read only: a build changes nothing of what it was handed.
  const writes = (ctx: BuildContext) => {
    // @ts-expect-error the map is read-only
    ctx.reads.other = { number: 1, out: 'x' }
    ctx.progress('working')
    ctx.progress('working', 0.5)
    // @ts-expect-error a line is required
    ctx.progress()
  }
  expectTypeOf(writes).returns.toEqualTypeOf<void>()
  expectTypeOf<NonNullable<KindDef['build']>>().parameters.toEqualTypeOf<[item: ItemInfo, ctx: BuildContext]>()
  expectTypeOf<NonNullable<KindDef['build']>>().returns.toEqualTypeOf<Promise<BuildAnswer>>()
})

test('a readiness check may carry an action, which the toolkit runs', () => {
  expectTypeOf<ReadinessCheck['action']>().toEqualTypeOf<{ id: string; label: string } | undefined>()
  expectTypeOf<MainHost['readiness']['onAction']>().toEqualTypeOf<(id: string, run: (say: (line: string) => void, signal: AbortSignal) => Promise<void>) => void>()
})

test('a readiness check may wait for another of the answer, or say that a first-run step is what it lacks', () => {
  expectTypeOf<ReadinessCheck['waitsFor']>().toEqualTypeOf<string | undefined>()
  expectTypeOf<ReadinessCheck['setup']>().toEqualTypeOf<true | undefined>()
})

test("1.2: a readiness check may say how the person fixes it, and the SDK's containerChecks answers checks", () => {
  expectTypeOf<ReadinessCheck['how']>().toEqualTypeOf<{ label: string; intro: string; steps: Array<{ words: string; commands: string }> } | undefined>()
  expectTypeOf<typeof containerChecks>().toEqualTypeOf<(host: Pick<MainHost, 'engine'>, opts?: { imageAction?: string }) => Promise<ReadinessCheck[]>>()
})

test('a readiness check may be named optional, and a tool names the checks it needs', () => {
  expectTypeOf<MainHost['readiness']['register']>().toEqualTypeOf<(check: () => Promise<ReadinessCheck[]>, opts?: { optional?: string[] }) => void>()
  expectTypeOf<ToolDef['needs']>().toEqualTypeOf<string[] | undefined>()
})

test('a tool is run with its project and a signal', () => {
  expectTypeOf<Parameters<ToolDef['run']>[1]>().toEqualTypeOf<{ project: ProjectRef; signal: AbortSignal }>()
})

test("a toolkit reads an item's builds and asks for one", () => {
  expectTypeOf<MainHost['builds']['latest']>().toEqualTypeOf<(project: ProjectRef, itemId: string, most?: number) => BuildRecord[]>()
  expectTypeOf<MainHost['builds']['request']>().toEqualTypeOf<(project: ProjectRef, itemId: string, opts?: { note?: string }) => void>()
})

test('a kind may cap its builds, hear that an item goes, say which refs last and what changed', () => {
  expectTypeOf<KindDef['atOnce']>().toEqualTypeOf<number | undefined>()
  expectTypeOf<NonNullable<KindDef['forget']>>().parameters.toEqualTypeOf<[item: ItemInfo, why: 'removed' | 'off' | 'closed']>()
  expectTypeOf<NonNullable<KindDef['forget']>>().returns.toEqualTypeOf<void | Promise<void>>()
  expectTypeOf<NonNullable<KindDef['lasting']>>().toEqualTypeOf<(rest: string) => boolean>()
  expectTypeOf<NonNullable<KindDef['diff']>>().parameters.toEqualTypeOf<[
    item: ItemInfo,
    from: { record: BuildRecord; out: string },
    to: { record: BuildRecord; out: string },
    ctx: { project: ProjectRef; signal: AbortSignal }
  ]>()
  expectTypeOf<NonNullable<KindDef['diff']>>().returns.toEqualTypeOf<Promise<{ lines: string[]; data?: unknown }>>()
})

test("how an item's builds stand, and how a job ends", () => {
  expectTypeOf<BuildState>().toEqualTypeOf<{
    item: string
    status: 'idle' | 'pending' | 'building' | 'ok' | 'failed'
    number: number | null
    stale: boolean
    counts?: { error: number; warning: number; info: number }
    progress?: { line: string; fraction?: number; since: string }
    waitsFor?: string[]
    blocked?: string
    behind?: string[]
    failed?: { number: number; verdict: string }
  }>()
  expectTypeOf<JobEnd>().toEqualTypeOf<{ verdict: string; problems?: BuildProblem[] }>()
})

test("an engine is a process whose pipes are the toolkit's", () => {
  expectTypeOf<Parameters<MainHost['engine']['start']>>().toEqualTypeOf<[spec: { command: string[]; cwd?: string; env?: Record<string, string>; reads?: string[]; writes?: string[] }]>()
  expectTypeOf<ReturnType<MainHost['engine']['start']>>().toEqualTypeOf<Engine>()
  expectTypeOf<Engine>().toEqualTypeOf<{
    readonly stdin: NodeJS.WritableStream
    readonly stdout: NodeJS.ReadableStream
    stderrTail(): string
    readonly exited: Promise<{ code: number | null; signal: string | null }>
    dispose(): Promise<void>
  }>()
})

test("a Python module may be asked for with no sync, and the toolkit's environment asked about", () => {
  expectTypeOf<MainHost['engine']['python']>().parameters.toEqualTypeOf<[spec: { project: string; module: string; args?: string[]; sync?: boolean; reads?: string[]; writes?: string[] }]>()
  expectTypeOf<MainHost['engine']['python']>().returns.toEqualTypeOf<{ command: string[]; env: Record<string, string>; reads?: string[]; writes?: string[] }>()
  expectTypeOf<MainHost['engine']['environment']>().toEqualTypeOf<
    () => Promise<{ made: boolean; current: boolean; dir: string; asked?: false; problem?: string; image?: { ref: string; megabytes?: number; bytes?: number } }>
  >()
})

test('1.2: a toolkit asks where its engines run, and of the container runtime', () => {
  expectTypeOf<MainHost['engine']['where']>().toEqualTypeOf<(() => 'native' | 'container') | undefined>()
  expectTypeOf<MainHost['engine']['runtime']>().toEqualTypeOf<
    (() => Promise<{ found: false } | { found: true; kind: 'docker' | 'podman'; version?: string; usable: boolean; problem?: string }>) | undefined
  >()
})

test("1.3: a toolkit reads a source of its own item, and changes it for the person", () => {
  expectTypeOf<MainHost['items']['readSource']>().toEqualTypeOf<((project: ProjectRef, itemId: string, path: string) => Promise<{ text: string; sha256: string }>) | undefined>()
  expectTypeOf<MainHost['items']['writeSource']>().toEqualTypeOf<
    ((project: ProjectRef, itemId: string, edit: { path: string; text: string; was: string }) => Promise<{ sha256: string }>) | undefined
  >()
})

test("a toolkit has the host make its Python environment, and asks whether uv is there", () => {
  expectTypeOf<MainHost['engine']['sync']>().toEqualTypeOf<(spec: { project: string }, say: (line: string) => void, signal: AbortSignal) => Promise<void>>()
  expectTypeOf<MainHost['engine']['uv']>().toEqualTypeOf<() => Promise<{ found: boolean; version?: string; bundled?: true }>>()
})

test('a toolkit reads the items of a project', () => {
  expectTypeOf<MainHost['items']['get']>().toEqualTypeOf<(project: ProjectRef, id: string) => ItemInfo | null>()
  expectTypeOf<MainHost['items']['list']>().toEqualTypeOf<(project: ProjectRef) => ItemInfo[]>()
})

test("a toolkit asks how an item's builds stand, finds a build's folder and takes the item's turn", () => {
  expectTypeOf<MainHost['builds']['state']>().toEqualTypeOf<(project: ProjectRef, itemId: string) => BuildState>()
  expectTypeOf<MainHost['builds']['current']>().toEqualTypeOf<(project: ProjectRef, itemId: string, record: BuildRecord) => Promise<boolean>>()
  expectTypeOf<MainHost['builds']['out']>().toEqualTypeOf<(project: ProjectRef, itemId: string, number: number) => string | null>()
  const held = (host: MainHost, project: ProjectRef) => host.builds.hold(project, 'todo', async (signal: AbortSignal) => signal.aborted)
  expectTypeOf(held).returns.toEqualTypeOf<Promise<boolean>>()
})

test('a toolkit runs a long job of an item', () => {
  expectTypeOf<MainHost['jobs']['run']>().toEqualTypeOf<(
    project: ProjectRef,
    spec: { item: string; label: string },
    fn: (say: (line: string) => void, signal: AbortSignal) => Promise<JobEnd>
  ) => Promise<{ done: Promise<JobEnd> }>>()
  expectTypeOf<MainHost['jobs']['state']>().toEqualTypeOf<(project: ProjectRef, itemId: string) => { label: string; startedAt: string; lines: string[] } | null>()
})

test('a toolkit publishes an api, and reads one as the type it says', () => {
  expectTypeOf<MainHost['provide']>().toEqualTypeOf<(api: object) => void>()
  const words = (host: MainHost) => host.use<{ wordCount(text: string): number }>('example')
  expectTypeOf(words).returns.toEqualTypeOf<{ wordCount(text: string): number } | null>()
})

test('a feature is told apart by its type', () => {
  expectTypeOf<Extract<Feature, { type: 'point' }>>().toEqualTypeOf<{ type: 'point'; at: Vec3 }>()
  expectTypeOf<Extract<Feature, { type: 'axis' }>>().toEqualTypeOf<{ type: 'axis'; at: Vec3; direction: Vec3 }>()
  expectTypeOf<Extract<Feature, { type: 'outline' }>>().toEqualTypeOf<{ type: 'outline'; points: Vec3[]; normal: Vec3 }>()
  expectTypeOf<Extract<Feature, { type: 'box' }>>().toEqualTypeOf<{ type: 'box'; min: Vec3; max: Vec3 }>()
  expectTypeOf<Feature['type']>().toEqualTypeOf<'point' | 'axis' | 'outline' | 'box'>()
})

test('a kind may say what a ref has, from the build it is handed', () => {
  // Optional: a kind with no features is a whole kind still.
  expectTypeOf<undefined>().toExtend<KindDef['features']>()
  expectTypeOf<NonNullable<KindDef['features']>>().parameters.toEqualTypeOf<[
    ref: Ref,
    item: ItemInfo,
    ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }
  ]>()
  expectTypeOf<NonNullable<KindDef['features']>>().returns.toEqualTypeOf<Promise<Feature[] | null>>()
  expectTypeOf<CheckBuild>().toEqualTypeOf<{ number: number; out: string }>()
})

test('a requirement check is run with params that fit its input, and the build it reads', () => {
  const register = (host: MainHost) =>
    host.brief.registerCheck({
      id: 'fits-within',
      kind: 'note',
      name: 'Fits within',
      description: 'A fixture',
      input: { mm: z.number(), words: z.string().optional() },
      run: async (item, params, ctx) => {
        expectTypeOf(item).toEqualTypeOf<ItemInfo>()
        expectTypeOf(params).toEqualTypeOf<{ mm: number; words?: string | undefined }>()
        expectTypeOf(ctx).toEqualTypeOf<{ project: ProjectRef; build: CheckBuild; signal: AbortSignal }>()
        return { state: 'passing', words: 'Passing', value: params.mm }
      }
    })
  expectTypeOf(register).returns.toEqualTypeOf<void>()
  expectTypeOf<keyof RequirementCheckDef>().toEqualTypeOf<'id' | 'kind' | 'name' | 'description' | 'input' | 'run' | 'refs' | 'fromSize'>()
  expectTypeOf<RequirementCheckDef['refs']>().toEqualTypeOf<string[] | undefined>()
  expectTypeOf<CheckResult>().toEqualTypeOf<{ state: 'passing' | 'failing' | 'unchecked'; words: string; value?: number }>()
})

test('1.5: a kind may say what face a ref is, from the build it is handed', () => {
  expectTypeOf<Surface>().toEqualTypeOf<
    { type: 'plane'; at: Vec3; normal: Vec3 } | { type: 'cylinder'; at: Vec3; direction: Vec3; radius: number }
  >()
  // Optional: a kind with no surfaces is a whole kind still.
  expectTypeOf<undefined>().toExtend<KindDef['surface']>()
  expectTypeOf<NonNullable<KindDef['surface']>>().parameters.toEqualTypeOf<[
    ref: Ref,
    item: ItemInfo,
    ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }
  ]>()
  expectTypeOf<NonNullable<KindDef['surface']>>().returns.toEqualTypeOf<Promise<Surface | null>>()
})

test('1.5: a measured size is its measure, its ends and a value, and says whether it is exact', () => {
  expectTypeOf<SizeMeasure>().toEqualTypeOf<'distance' | 'angle' | 'diameter' | 'radius' | 'wall'>()
  expectTypeOf<SizeEnd>().toEqualTypeOf<{ ref: Ref; axis?: true }>()
  expectTypeOf<MeasuredSize>().toEqualTypeOf<{ measure: SizeMeasure; a: SizeEnd; b?: SizeEnd; at?: Vec3; value: number; exact: boolean }>()
})

test('1.5: a requirement check may say what its params are for a measured size, and they must fit its input', () => {
  const register = (host: MainHost) => {
    const rest = { kind: 'note', name: 'Deep', description: 'A fixture', run: async () => ({ state: 'passing' as const, words: 'Passing' }) }
    host.brief.registerCheck({
      ...rest,
      id: 'deep',
      input: { mm: z.number(), face: z.string().optional() },
      fromSize: (size, held) => {
        expectTypeOf(size).toEqualTypeOf<MeasuredSize>()
        expectTypeOf(held).toEqualTypeOf<{ target: number; tolerance?: number }>()
        return size.measure === 'wall' ? { mm: held.target } : null
      }
    })
    host.brief.registerCheck({
      ...rest,
      id: 'words',
      input: { mm: z.number() },
      // @ts-expect-error the answer is params that fit `input`
      fromSize: () => ({ mm: 'thick' })
    })
    host.brief.registerCheck({
      ...rest,
      id: 'short',
      input: { mm: z.number() },
      // @ts-expect-error and has every one of them
      fromSize: () => ({})
    })
  }
  expectTypeOf(register).returns.toEqualTypeOf<void>()
})

test("a toolkit reads the brief's entries of an item, asks for its checks again, and does no more", () => {
  expectTypeOf<keyof MainHost['brief']>().toEqualTypeOf<'registerCheck' | 'list' | 'checkAgain'>()
  expectTypeOf<MainHost['brief']['list']>().toEqualTypeOf<(project: ProjectRef, itemId: string) => BriefEntry[]>()
  expectTypeOf<MainHost['brief']['checkAgain']>().toEqualTypeOf<(project: ProjectRef, itemId: string) => void>()
})

test("an entry of the brief, as a toolkit is handed it, has nothing of the host's record", () => {
  expectTypeOf<keyof BriefEntry>().toEqualTypeOf<
    'id' | 'kind' | 'scope' | 'text' | 'by' | 'madeAt' |'changedAt' | 'check' | 'verdict' | 'question' | 'reference'
  >()
  expectTypeOf<BriefEntry>().not.toHaveProperty('turn')
  expectTypeOf<BriefEntry>().not.toHaveProperty('from')
  expectTypeOf<BriefEntry>().not.toHaveProperty('was')
  expectTypeOf<EntryKind>().toEqualTypeOf<'words' | 'requirement' | 'decision' | 'question' | 'reference'>()
  expectTypeOf<EntryScope>().toEqualTypeOf<{ on: 'project' } | { on: 'item'; item: string } | { on: 'link'; link: string }>()
  expectTypeOf<NonNullable<BriefEntry['question']>>().toEqualTypeOf<{
    options: string[]
    multi: boolean
    state: 'open' | 'answered' | 'dropped'
    answer?: string
  }>()
  expectTypeOf<NonNullable<BriefEntry['reference']>>().toEqualTypeOf<{ file: string; name: string; type: 'image' | 'pdf' | 'step'; bytes: number }>()
})

test("a check is a link's, of two refs and a length, or one a toolkit registered", () => {
  expectTypeOf<Extract<EntryCheck, { test: 'toolkit' }>>().toEqualTypeOf<{ test: 'toolkit'; toolkit: string; check: string; params: Record<string, unknown> }>()
  expectTypeOf<Exclude<EntryCheck, { test: 'toolkit' }>>().toEqualTypeOf<{ test: 'lines-up' | 'fits-inside' | 'clearance'; a: Ref; b: Ref; mm: number }>()
})

test('a verdict says when it was checked, and keeps the last real one beside an unchecked one', () => {
  expectTypeOf<Verdict>().toHaveProperty('checkedAt').toEqualTypeOf<string>()
  expectTypeOf<Verdict>().not.toHaveProperty('at')
  expectTypeOf<Verdict['builds']>().toEqualTypeOf<Record<string, number> | undefined>()
  expectTypeOf<Verdict['last']>().toEqualTypeOf<Omit<Verdict, 'last'> | undefined>()
})

test('a new item may take input, and a kind with `create` is handed it', () => {
  expectTypeOf<KindDef['createInput']>().toEqualTypeOf<ZodRawShape | undefined>()
  expectTypeOf<Parameters<NonNullable<KindDef['create']>>[1]>().toEqualTypeOf<{ project: ProjectRef; input: Record<string, unknown>; picked?: true }>()
})

test('`create` is told when the person chose the file of the pick', () => {
  expectTypeOf<Parameters<NonNullable<KindDef['create']>>[1]['picked']>().toEqualTypeOf<true | undefined>()
})

test('a kind may name one file the host asks for in its own New item form', () => {
  expectTypeOf<KindDef['createPick']>().toEqualTypeOf<{ key: string; title: string; extensions: string[] } | undefined>()
  expectTypeOf<{ key: 'source'; title: 'A file'; extensions: ['txt'] }>().toExtend<NonNullable<KindDef['createPick']>>()
  // The shape stays plain: nothing is tagged inside it.
  expectTypeOf<KindDef['createInput']>().toEqualTypeOf<ZodRawShape | undefined>()
})

test('a kind may carry its refs to their like in a new build, and hears that the person went back', () => {
  expectTypeOf<undefined>().toExtend<KindDef['carry']>()
  expectTypeOf<NonNullable<KindDef['carry']>>().parameters.toEqualTypeOf<[
    refs: Ref[],
    item: ItemInfo,
    ctx: { project: ProjectRef; from: CheckBuild; to: CheckBuild; signal: AbortSignal }
  ]>()
  expectTypeOf<NonNullable<KindDef['carry']>>().returns.toEqualTypeOf<Promise<Record<Ref, Ref | null>>>()
  expectTypeOf<undefined>().toExtend<KindDef['wentBack']>()
  expectTypeOf<NonNullable<KindDef['wentBack']>>().parameters.toEqualTypeOf<[
    item: ItemInfo,
    ctx: { project: ProjectRef; to: BuildRecord; signal: AbortSignal }
  ]>()
  expectTypeOf<NonNullable<KindDef['wentBack']>>().returns.toEqualTypeOf<Promise<void>>()
})

test("an export's make is handed options inferred from their shape", () => {
  const register = (host: MainHost) =>
    host.exports.register({
      id: 'words',
      kind: 'note',
      name: 'Its words',
      line: 'One text file',
      options: {
        upper: z.boolean().default(false).describe('In capitals'),
        times: z.number().default(1).describe('Times'),
        style: z.enum(['plain', 'list']).default('plain').describe('Style')
      },
      make: async (item, options, ctx) => {
        expectTypeOf(item).toEqualTypeOf<ItemInfo>()
        expectTypeOf(options).toEqualTypeOf<{ upper: boolean; times: number; style: 'plain' | 'list' }>()
        expectTypeOf(ctx).toEqualTypeOf<{ project: ProjectRef; build: CheckBuild; out: string; signal: AbortSignal; say(line: string): void; pieces: string[] }>()
        return { verdict: 'Made', files: ['words.txt'] }
      }
    })
  expectTypeOf(register).returns.toEqualTypeOf<void>()
  expectTypeOf<keyof ExportDef>().toEqualTypeOf<'id' | 'kind' | 'name' | 'line' | 'options' | 'advice' | 'pieces' | 'make'>()
  // Optional: an export with no `pieces` has none to choose.
  expectTypeOf<undefined>().toExtend<ExportDef['pieces']>()
  expectTypeOf<NonNullable<ExportDef['pieces']>>().parameters.toEqualTypeOf<[
    item: ItemInfo,
    ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }
  ]>()
  expectTypeOf<NonNullable<ExportDef['pieces']>>().returns.toEqualTypeOf<Promise<Array<{ id: string; name: string }>>>()
  expectTypeOf<NonNullable<ExportDef['advice']>>().parameters.toEqualTypeOf<[
    item: ItemInfo,
    ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }
  ]>()
  expectTypeOf<NonNullable<ExportDef['advice']>>().returns.toEqualTypeOf<
    Promise<{ line: string; suggest?: { options: Record<string, unknown>; pieces: 'all' } } | null>
  >()
  expectTypeOf<ExportDef['make']>().returns.toEqualTypeOf<Promise<{ verdict: string; files: string[]; problems?: BuildProblem[] }>>()
  expectTypeOf<keyof MainHost['exports']>().toEqualTypeOf<'register'>()
})

test('a kind of shelf entry says what a folder is, and where a copy of one goes', () => {
  expectTypeOf<MainHost['shelf']['registerKind']>().toEqualTypeOf<(def: ShelfKindDef) => void>()
  expectTypeOf<ShelfEntry>().toEqualTypeOf<{ id: string; toolkit: string; kind: string; name: string; version: number; dir: string }>()
  expectTypeOf<ShelfKindDef['into']>().toEqualTypeOf<string[]>()
  expectTypeOf<ShelfKindDef['read']>().parameters.toEqualTypeOf<[dir: string, ctx: { signal: AbortSignal }]>()
  expectTypeOf<ShelfKindDef['read']>().returns.toEqualTypeOf<Promise<{ name: string; line: string; problems: string[] } | null>>()
  expectTypeOf<ShelfKindDef['place']>().toEqualTypeOf<(entry: ShelfEntry, item: ItemInfo) => string>()
})

test('a toolkit may recognize a folder, and its offer is adopted after a yes', () => {
  expectTypeOf<MainHost['folders']['recognize']>().toEqualTypeOf<
    (fn: (dir: string, ctx: { signal: AbortSignal }) => Promise<FolderOffer | null>) => void
  >()
  expectTypeOf<FolderOffer['adopt']>().parameters.toEqualTypeOf<[project: ProjectRef, ctx: { signal: AbortSignal }]>()
  expectTypeOf<FolderOffer['adopt']>().returns.toEqualTypeOf<Promise<Adopted>>()
  expectTypeOf<FolderOffer['items']>().toEqualTypeOf<Array<{ id: string; kind: string }>>()
  expectTypeOf<FolderOffer['skipped']>().toEqualTypeOf<Array<{ folder: string; why: string }>>()
  expectTypeOf<Adopted>().toEqualTypeOf<{
    entries: Array<{ item: string; kind: 'words' | 'requirement' | 'decision'; text: string; by: 'person' | 'agent'; check?: { check: string; params: Record<string, unknown> } }>
    marks: Array<{ item: string; note: string; anchor: MarkAnchor; by: 'person' | 'agent' }>
    frames: Record<string, Frame>
    lines: string[]
  }>()
})

test('a toolkit places its own items, asks where one stands, pictures a view and takes the person to one', () => {
  expectTypeOf<MainHost['items']['place']>().toEqualTypeOf<(project: ProjectRef, itemId: string, frame: Frame) => Promise<void>>()
  expectTypeOf<MainHost['items']['frame']>().toEqualTypeOf<(project: ProjectRef, itemId: string) => Frame | null>()
  type Spec = { view: string; ref?: Ref; controls?: Record<string, Partial<SceneControls>> }
  type LookSpec = {
    view: string
    ref?: Ref
    controls?: Record<string, Partial<SceneControls>>
    stage?: Stage
    camera?: StageCamera
    size?: { width: number; height: number }
  }
  expectTypeOf<MainHost['scene']['look']>().toEqualTypeOf<(project: ProjectRef, spec: LookSpec) => Promise<Picture>>()
  expectTypeOf<MainHost['scene']['show']>().toEqualTypeOf<(project: ProjectRef, spec: Spec) => Promise<void>>()
  expectTypeOf<Plane>().toEqualTypeOf<{ at: Vec3; normal: Vec3 }>()
  expectTypeOf<SceneControls>().toEqualTypeOf<{ clip: Plane | null; offsets: Record<Ref, Vec3>; hidden: Ref[] }>()
  expectTypeOf<Picture>().toEqualTypeOf<{ data: Uint8Array; mimeType: 'image/png'; width: number; height: number }>()
})

test('an item may be a reference, and a kind says where a new item of it starts', () => {
  expectTypeOf<ItemInfo['reference']>().toEqualTypeOf<true | undefined>()
  expectTypeOf<KindDef['startsAsReference']>().toEqualTypeOf<boolean | undefined>()
  // @ts-expect-error startsAsReference is true or false
  const kind: KindDef = { kind: 'room', name: 'Room', startsAsReference: 'yes' }
  expectTypeOf(kind).toExtend<KindDef>()
})

test('a preview is a glb or an image, never both', () => {
  expectTypeOf<Preview>().toExtend<{ glb: string } | { image: string }>()
  const glb: Preview = { glb: '/out/a.glb' }
  const gltf: Preview = { glb: '/out/a.glb', space: 'gltf' }
  const image: Preview = { image: '/out/a.svg' }
  expectTypeOf([glb, gltf, image]).toExtend<Preview[]>()
  // @ts-expect-error a preview has a glb or an image, not both
  const both: Preview = { glb: '/out/a.glb', image: '/out/a.svg' }
  expectTypeOf(both).toExtend<Preview>()
  // @ts-expect-error a space is the glb's
  const spaced: Preview = { image: '/out/a.svg', space: 'gltf' }
  expectTypeOf(spaced).toExtend<Preview>()
  // @ts-expect-error a preview is one or the other
  const neither: Preview = {}
  expectTypeOf(neither).toExtend<Preview>()
})

test('a shelf kind may make a preview of an entry, inside the folder it is handed', () => {
  expectTypeOf<NonNullable<ShelfKindDef['preview']>>().toEqualTypeOf<(dir: string, out: string, signal: AbortSignal) => Promise<Preview | null>>()
})

test("a toolkit's library is searched for entries and describes one; it may make previews and say what it needs", () => {
  expectTypeOf<MainHost['library']['register']>().toEqualTypeOf<(def: LibraryDef) => void>()
  expectTypeOf<keyof MainHost['library']>().toEqualTypeOf<'register'>()
  expectTypeOf<LibraryDef['id']>().toEqualTypeOf<string>()
  expectTypeOf<LibraryDef['name']>().toEqualTypeOf<string>()
  expectTypeOf<LibraryDef['needs']>().toEqualTypeOf<string[] | undefined>()
  expectTypeOf<LibraryDef['search']>().toEqualTypeOf<
    (query: string, ctx: { limit: number; signal: AbortSignal }) => Promise<{ entries: LibraryEntry[]; more?: number }>
  >()
  expectTypeOf<LibraryDef['describe']>().toEqualTypeOf<(entryId: string, signal: AbortSignal) => Promise<{ words: string; use: string }>>()
  expectTypeOf<NonNullable<LibraryDef['preview']>>().toEqualTypeOf<(entryId: string, out: string, signal: AbortSignal) => Promise<Preview | null>>()
  expectTypeOf<LibraryEntry>().toEqualTypeOf<{ id: string; name: string; line: string; group?: string }>()
  const library: LibraryDef = {
    id: 'screws',
    name: 'Screws',
    needs: ['catalogue'],
    search: async () => ({ entries: [{ id: 'm5', name: 'M5', line: 'Socket head', group: 'ISO' }], more: 3 }),
    describe: async () => ({ words: 'A screw at the length asked.', use: 'Make an M5 screw.' })
  }
  expectTypeOf(library).toExtend<LibraryDef>()
  // @ts-expect-error a search answers its entries
  const noEntries: LibraryDef = { id: 'a', name: 'A', search: async () => ({ more: 1 }), describe: async () => ({ words: '', use: '' }) }
  expectTypeOf(noEntries).toExtend<LibraryDef>()
  // @ts-expect-error a library has a search and a describe
  const noDescribe: LibraryDef = { id: 'a', name: 'A', search: async () => ({ entries: [] }) }
  expectTypeOf(noDescribe).toExtend<LibraryDef>()
})

test('a kind may say what an item needs, and the host answers it by item', () => {
  expectTypeOf<Need['group']>().toEqualTypeOf<'buy' | 'order' | 'make'>()
  expectTypeOf<Need['count']>().toEqualTypeOf<number>()
  expectTypeOf<Need['supplier']>().toEqualTypeOf<{ name: string; id?: string; url?: string } | undefined>()
  expectTypeOf<ItemNeeds>().toEqualTypeOf<{ build: number; needs: Need[]; leftOut?: number }>()
  expectTypeOf<NonNullable<KindDef['needs']>>().parameters.toEqualTypeOf<[item: ItemInfo, ctx: { project: ProjectRef; build: CheckBuild; signal: AbortSignal }]>()
  expectTypeOf<NonNullable<KindDef['needs']>>().returns.toEqualTypeOf<Promise<Need[]>>()
  expectTypeOf<MainHost['items']['needs']>().toEqualTypeOf<((project: ProjectRef, itemId: string, build?: number) => Promise<ItemNeeds | null>) | undefined>()
  const line: Need = { key: 'a', same: 'b', ref: 'r', group: 'buy', count: 2, unit: 'pcs', name: 'A', words: 'w', supplier: { name: 'S', url: 'https://example.com' } }
  expectTypeOf(line).toExtend<Need>()
  // @ts-expect-error the groups are buy, order and make
  const rent: Need = { key: 'a', group: 'rent', count: 1, name: 'A' }
  expectTypeOf(rent).toExtend<Need>()
})

test('a kind may draw nothing, and say so only as true', () => {
  expectTypeOf<KindDef['drawsNothing']>().toEqualTypeOf<true | undefined>()
  const quiet: KindDef = { kind: 'list', name: 'List', drawsNothing: true }
  expectTypeOf(quiet).toExtend<KindDef>()
  // @ts-expect-error only true says it, as `long` does
  const no: KindDef = { kind: 'list', name: 'List', drawsNothing: false }
  expectTypeOf(no).toExtend<KindDef>()
})

test('the Map card has a line the host asks of a kind and a picture a build answers', () => {
  expectTypeOf<NonNullable<KindDef['cardLine']>>().parameters.toEqualTypeOf<[item: ItemInfo, ctx: { project: ProjectRef; signal: AbortSignal }]>()
  expectTypeOf<NonNullable<KindDef['cardLine']>>().returns.toEqualTypeOf<string | null | Promise<string | null>>()
  const none: KindDef = { kind: 'a', name: 'A', cardLine: () => null }
  const later: KindDef = { kind: 'a', name: 'A', cardLine: async () => 'three parts' }
  expectTypeOf(none).toExtend<KindDef>()
  expectTypeOf(later).toExtend<KindDef>()
  // @ts-expect-error a line is a string or null
  const number: KindDef = { kind: 'a', name: 'A', cardLine: async () => 3 }
  expectTypeOf(number).toExtend<KindDef>()
  expectTypeOf<MainHost['items']['cardChanged']>().toEqualTypeOf<((project: ProjectRef, itemId: string) => void) | undefined>()
  expectTypeOf<BuildAnswer['card']>().toEqualTypeOf<string | null | undefined>()
  expectTypeOf<BuildRecord['card']>().toEqualTypeOf<string | undefined>()
  const answer: BuildAnswer = { ok: true, verdict: 'made', card: '/x/card.svg' }
  expectTypeOf(answer).toExtend<BuildAnswer>()
})

test('a look may be staged, with a camera and a size, and a show may not', () => {
  type Look = Parameters<MainHost['scene']['look']>[1]
  expectTypeOf<{ view: 'assembly'; stage: { items: string[]; moves: Record<string, Vec3> }; camera: StageCamera; size: { width: number; height: number } }>().toExtend<Look>()
  expectTypeOf<{ view: 'assembly'; stage: { items: number } }>().not.toExtend<Look>()
  expectTypeOf<{ view: 'assembly'; size: { width: number } }>().not.toExtend<Look>()
  expectTypeOf<Look['stage']>().toEqualTypeOf<Stage | undefined>()
  expectTypeOf<Look['camera']>().toEqualTypeOf<StageCamera | undefined>()
  expectTypeOf<Parameters<MainHost['scene']['show']>[1]>().not.toHaveProperty('stage')
})
