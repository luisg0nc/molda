// Types only: `tsc --noEmit` checks this file, and nothing runs it.

import { expectTypeOf, test } from 'vitest'
import type { ZodRawShape } from 'zod'
import type { Object3D } from 'three'
import type { BriefEntry, BuildProblem, BuildState, ItemInfo, Mark, MainHost, Picture as RootPicture, ProjectRef, Ref, SceneControls, Stage, StageCamera, Vec3 } from './index'
import { KIT_CLASSES, THEME_TOKENS, type KitClass, type Layer, type LayerContext, type LayerPointer, type LayerRay, type Picture, type SceneToolDef, type SceneToolOffer, type SceneToolState, type StagedView, type ThemeToken,type ToolkitUi, type UiHost, type ViewContext, type ViewDef } from './ui'

// Exported, so that the only error on the line is the one the cut makes.
// @ts-expect-error cut at 1.0
export type NoUiSdkVersion = UiHost['sdkVersion']

const view: ViewDef = {
  mount: (el, ctx) => {
    expectTypeOf(el).toEqualTypeOf<HTMLElement>()
    expectTypeOf(ctx).toEqualTypeOf<ViewContext>()
    const stop = ctx.tool.on((tool) => expectTypeOf(tool).toEqualTypeOf<'none' | 'pin'>())
    return () => stop()
  },
  capture: async (options, size) => {
    expectTypeOf(options).toEqualTypeOf<Record<string, unknown>>()
    return { data: new Uint8Array(), mimeType: 'image/png', ...size }
  }
}

test('a UI module that registers a view with mount and capture is a ToolkitUi', () => {
  const ui: ToolkitUi = { activate: (host) => host.views.register('note', 'text', view) }
  expectTypeOf(ui).toExtend<ToolkitUi>()
  expectTypeOf(view.capture).returns.toEqualTypeOf<Promise<Picture>>()
})

test('the tokens a toolkit may use are a list of their names, and a type of one of them', () => {
  expectTypeOf<ThemeToken>().toEqualTypeOf<(typeof THEME_TOKENS)[number]>()
  expectTypeOf<'--ink'>().toExtend<ThemeToken>()
  expectTypeOf<'--dot'>().not.toExtend<ThemeToken>()
  expectTypeOf<string>().not.toExtend<ThemeToken>()
})

test("a layer is handed the controls of its item in its own scene, whole, to read and to hear", () => {
  type Ctx = Parameters<Parameters<UiHost['scene']['layers']['register']>[1]['attach']>[1]
  expectTypeOf<Ctx>().toEqualTypeOf<LayerContext>()
  expectTypeOf<LayerContext['controls']['get']>().toEqualTypeOf<() => SceneControls>()
  expectTypeOf<LayerContext['controls']['on']>().toEqualTypeOf<(fn: (controls: SceneControls) => void) => () => void>()
})

test("a layer is told the build of its item as a view is", () => {
  expectTypeOf<LayerContext['build']>().toEqualTypeOf<ViewContext['build']>()
  expectTypeOf<LayerContext['onBuild']>().toEqualTypeOf<ViewContext['onBuild']>()
})

test('a layer registers targets, and is told of the pointer with the one hit and the ray', () => {
  expectTypeOf<Layer['targets']>().toEqualTypeOf<{ add(object: Object3D): void; remove(object: Object3D): void }>()
  expectTypeOf<LayerPointer['type']>().toEqualTypeOf<'down' | 'move' | 'up' | 'cancel'>()
  expectTypeOf<LayerPointer['target']>().toEqualTypeOf<Object3D | null>()
  expectTypeOf<LayerPointer['ray']>().toEqualTypeOf<LayerRay>()
  expectTypeOf<LayerRay>().toEqualTypeOf<{ origin: Vec3; direction: Vec3 }>()
})

test('a layer may capture the pointer at a press alone', () => {
  const hear = (e: LayerPointer) => {
    // @ts-expect-error only a 'down' has it
    e.capture()
    if (e.type === 'down') expectTypeOf(e.capture).toEqualTypeOf<() => void>()
  }
  expectTypeOf(hear).returns.toEqualTypeOf<void>()
})

test("a layer is made with the host's three.js", () => {
  expectTypeOf<UiHost['scene']['three']['Group']>().toBeConstructibleWith()
  expectTypeOf<UiHost['scene']['three']['Group']>().instance.toHaveProperty('add')
})

test('a call answers what its caller says it does, and a new mark is answered whole', () => {
  const ask = (host: UiHost) => host.call<{ text: string }>('read', { item: 'todo' })
  expectTypeOf(ask).returns.toEqualTypeOf<Promise<{ text: string }>>()
  expectTypeOf<UiHost['marks']['add']>().returns.toEqualTypeOf<Promise<Mark>>()
})

test('a view is named by its kind and its id, as the manifest has it', () => {
  expectTypeOf<UiHost['views']['register']>().parameters.toEqualTypeOf<[kind: string, viewId: string, view: ViewDef]>()
  expectTypeOf<MainHost['views']['captureOptions']>().parameters.toEqualTypeOf<[kind: string, viewId: string, input: ZodRawShape]>()
})

test('a view is told which build to draw, by its number alone, and when that changes', () => {
  expectTypeOf<ViewContext['build']>().toEqualTypeOf<{ number: number } | null>()
  expectTypeOf<ViewContext['onBuild']>().toEqualTypeOf<(fn: (b: { number: number } | null) => void) => () => void>()
})

test('a view is told of each place of its own that is shown, and may stop hearing', () => {
  expectTypeOf<ViewContext['onShow']>().toEqualTypeOf<(fn: (data: unknown) => void) => () => void>()
})

test('a view in Compare is told its side, the other build and what the kind said changed', () => {
  expectTypeOf<ViewContext['compare']>().toEqualTypeOf<{ side: 'from' | 'to'; other: number; data: unknown } | null>()
})

test("a panel mounts as a view does, and a build's files are reached by a URL", () => {
  expectTypeOf<UiHost['panels']['register']>().toEqualTypeOf<
    (kind: string, panelId: string, panel: { mount(el: HTMLElement, ctx: ViewContext): () => void }) => void
  >()
  expectTypeOf<UiHost['builds']['url']>().toEqualTypeOf<(project: ProjectRef, itemId: string, number: number, ...inside: string[]) => string>()
})

test('a UI shows a view, as the person, and reads the problems of a build', () => {
  expectTypeOf<UiHost['show']>().toEqualTypeOf<(where: { view: string; ref?: Ref; problem?: number; build?: number }) => Promise<void>>()
  expectTypeOf<UiHost['builds']['problems']>().toEqualTypeOf<(project: ProjectRef, itemId: string, number: number) => Promise<BuildProblem[]>>()
})

test('a UI hears how the builds of an item stand, as the main side is told it', () => {
  expectTypeOf<UiHost['builds']['on']>().toEqualTypeOf<(itemId: string, fn: (state: BuildState) => void) => () => void>()
  expectTypeOf<ReturnType<MainHost['builds']['state']>>().toEqualTypeOf<BuildState>()
})

test('the classes of the kit are a list of their names, and a type of one of them', () => {
  expectTypeOf<KitClass>().toEqualTypeOf<(typeof KIT_CLASSES)[number]>()
  expectTypeOf<'molda-button-ink'>().toExtend<KitClass>()
  expectTypeOf<'molda-tag-waiting'>().not.toExtend<KitClass>()
  expectTypeOf<'molda-pegboard'>().not.toExtend<KitClass>()
})

test('a UI reads the entries of the brief that apply to an item, and hears each change to them', () => {
  expectTypeOf<keyof UiHost['brief']>().toEqualTypeOf<'list' | 'on' | 'add'>()
  expectTypeOf<UiHost['brief']['list']>().toEqualTypeOf<(itemId: string) => BriefEntry[]>()
  expectTypeOf<UiHost['brief']['on']>().toEqualTypeOf<(itemId: string, fn: (entries: BriefEntry[]) => void) => () => void>()
})

test("a UI adds an entry of the person's, of three kinds, a requirement with a check of its toolkit's", () => {
  expectTypeOf<UiHost['brief']['add']>().parameters.toEqualTypeOf<
    [entry: { item: string; kind: 'words' | 'requirement' | 'decision'; text: string; check?: { check: string; params: Record<string, unknown> } }]
  >()
  expectTypeOf<UiHost['brief']['add']>().returns.toEqualTypeOf<Promise<BriefEntry>>()
  const asked = (host: UiHost) => {
    void host.brief.add({ item: 'todo', kind: 'requirement', text: 'Fits', check: { check: 'fits-within', params: { mm: 2 } } })
    // @ts-expect-error a question is not the UI's to ask
    void host.brief.add({ item: 'todo', kind: 'question', text: 'Which?' })
    // @ts-expect-error the check is one of the toolkit's own, never named as a link's or another's
    void host.brief.add({ item: 'todo', kind: 'requirement', text: 'Fits', check: { test: 'toolkit', toolkit: 'a', check: 'b', params: {} } })
  }
  expectTypeOf(asked).returns.toEqualTypeOf<void>()
})

test("a picture is one type for both sides, and a UI's import of it stands", () => {
  expectTypeOf<Picture>().toEqualTypeOf<RootPicture>()
})

test('a UI reads and sets what a scene does to an item, a part at a time', () => {
  expectTypeOf<UiHost['scene']['controls']['get']>().toEqualTypeOf<(itemId: string) => SceneControls>()
  expectTypeOf<UiHost['scene']['controls']['set']>().toEqualTypeOf<(itemId: string, change: Partial<SceneControls>) => void>()
  expectTypeOf<UiHost['scene']['controls']['on']>().toEqualTypeOf<(itemId: string, fn: (controls: SceneControls) => void) => () => void>()
  const cut = (host: UiHost) => host.scene.controls.set('box', { hidden: ['box/lid'] })
  expectTypeOf(cut).returns.toEqualTypeOf<void>()
})

test("a UI shows an alternate of an item's content in its own view, and reads and hears which is drawn", () => {
  expectTypeOf<UiHost['scene']['alternates']['show']>().toEqualTypeOf<(itemId: string, name: string | null) => void>()
  expectTypeOf<UiHost['scene']['alternates']['get']>().toEqualTypeOf<(itemId: string) => string | null>()
  expectTypeOf<UiHost['scene']['alternates']['on']>().toEqualTypeOf<(itemId: string, fn: (name: string | null) => void) => () => void>()
  // A layer is told what its own scene draws, once: it is attached again when that is another, so it listens to nothing.
  expectTypeOf<LayerContext['alternate']>().toEqualTypeOf<string | null>()
})

test("a scene tool is a hold, a switch or a choice, whose card mounts as a panel does", () => {
  expectTypeOf<SceneToolDef['type']>().toEqualTypeOf<'hold' | 'switch' | 'choice'>()
  expectTypeOf<NonNullable<SceneToolDef['card']>>().toEqualTypeOf<Parameters<UiHost['panels']['register']>[2]>()
  expectTypeOf<SceneToolState>().toEqualTypeOf<{ active: boolean; choice?: string }>()
  expectTypeOf<NonNullable<SceneToolDef['changed']>>().parameters.toEqualTypeOf<[state: SceneToolState, ctx: Pick<ViewContext, 'project' | 'item'>]>()
  const tool: SceneToolDef = { id: 'probe', name: 'Probe', icon: 'icons/probe.svg', type: 'choice', options: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }
  expectTypeOf(tool).toExtend<SceneToolDef>()
  // @ts-expect-error a tool has a type
  const untyped: SceneToolDef = { id: 'probe', name: 'Probe', icon: 'icons/probe.svg' }
  expectTypeOf(untyped).toExtend<SceneToolDef>()
})

test("a UI registers a scene tool for a kind, and reads, sets and hears its state for an item", () => {
  expectTypeOf<UiHost['scene']['tools']['register']>().toEqualTypeOf<(kind: string, tool: SceneToolDef) => void>()
  expectTypeOf<UiHost['scene']['tools']['state']>().parameters.toEqualTypeOf<[itemId: string, toolId: string]>()
  type State = ReturnType<UiHost['scene']['tools']['state']>
  expectTypeOf<keyof State>().toEqualTypeOf<'get' | 'set' | 'on' | 'offer'>()
  expectTypeOf<State['get']>().toEqualTypeOf<() => SceneToolState>()
  expectTypeOf<State['set']>().toEqualTypeOf<(change: Partial<SceneToolState>) => void>()
  expectTypeOf<State['on']>().toEqualTypeOf<(fn: (state: SceneToolState) => void) => () => void>()
  expectTypeOf<State['offer']>().toEqualTypeOf<(offer: SceneToolOffer | null) => void>()
})

test("a tool says for an item that it is not drawn, is drawn dimmed with words why, or has other options", () => {
  const hidden: SceneToolOffer = { shown: false }
  const dimmed: SceneToolOffer = { off: 'This part has one layout.' }
  const options: SceneToolOffer = { options: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }
  const none: SceneToolOffer = {}
  expectTypeOf([hidden, dimmed, options, none]).toExtend<SceneToolOffer[]>()
  // @ts-expect-error a tool is shown unless the offer says it is not: there is no shown: true
  const shown: SceneToolOffer = { shown: true }
  expectTypeOf(shown).toExtend<SceneToolOffer>()
  // @ts-expect-error the words are a string
  const words: SceneToolOffer = { off: 3 }
  expectTypeOf(words).toExtend<SceneToolOffer>()
  // @ts-expect-error an option has an id and a name
  const bare: SceneToolOffer = { options: [{ id: 'a' }] }
  expectTypeOf(bare).toExtend<SceneToolOffer>()
  const offered = (host: UiHost) => {
    host.scene.tools.state('box', 'layout').offer(dimmed)
    host.scene.tools.state('box', 'layout').offer(null)
    // @ts-expect-error undefined is no offer: null puts the definition back
    host.scene.tools.state('box', 'layout').offer(undefined)
  }
  expectTypeOf(offered).returns.toEqualTypeOf<void>()
})

test('a choice may be registered with no options, which an offer gives it for an item', () => {
  expectTypeOf<SceneToolDef['options']>().toEqualTypeOf<Array<{ id: string; name: string }> | undefined>()
  const choice: SceneToolDef = { id: 'layout', name: 'Layout', icon: 'icons/layout.svg', type: 'choice' }
  expectTypeOf(choice).toExtend<SceneToolDef>()
})

test("a UI puts text into the chat's box, and reads nothing of it", () => {
  expectTypeOf<keyof UiHost['chat']>().toEqualTypeOf<'insert'>()
  expectTypeOf<UiHost['chat']['insert']>().toEqualTypeOf<(text: string) => void>()
})

test("a UI may ask for a new item that is a reference, beside the kind and the id", () => {
  const asked = (host: UiHost) => {
    void host.items.create({ kind: 'room', reference: true })
    // @ts-expect-error reference is true or false
    void host.items.create({ kind: 'room', reference: 'yes' })
  }
  expectTypeOf(asked).returns.toEqualTypeOf<void>()
  expectTypeOf<ItemInfo['reference']>().toEqualTypeOf<true | undefined>()
})

test("a UI lists the project's items and asks for a new one, which may be refused with no id", () => {
  expectTypeOf<UiHost['items']['list']>().toEqualTypeOf<() => Array<Omit<ItemInfo, 'dir'>>>()
  expectTypeOf<UiHost['items']['create']>().toEqualTypeOf<
    (spec: { kind: string; id?: string; reference?: boolean; input?: Record<string, unknown>; pick?: { key: string; title: string; extensions: string[] } }) => Promise<{ id: string } | null>
  >()
})

test('a UI may draw the Assembly staged in an element of its own, where the host has it, and moves its camera', () => {
  expectTypeOf<UiHost['scene']['stage']>().toEqualTypeOf<((el: HTMLElement, stage: Stage, options?: { camera?: StageCamera }) => StagedView) | undefined>()
  expectTypeOf<StagedView['set']>().toEqualTypeOf<(stage: Stage) => void>()
  expectTypeOf<StagedView['camera']['get']>().toEqualTypeOf<() => StageCamera>()
  expectTypeOf<StagedView['camera']['set']>().toEqualTypeOf<(camera: StageCamera) => void>()
  expectTypeOf<StagedView['camera']['on']>().toEqualTypeOf<(fn: (camera: StageCamera) => void) => () => void>()
  expectTypeOf<StagedView['dispose']>().toEqualTypeOf<() => void>()
  const draw = (host: UiHost, el: HTMLElement) => host.scene.stage?.(el, { items: ['box'], moves: { box: [0, 0, 10] } }, { camera: { position: [0, -300, 100], target: [0, 0, 0] } })
  expectTypeOf(draw).returns.toEqualTypeOf<StagedView | undefined>()
})
