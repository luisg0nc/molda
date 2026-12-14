import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BuildState, Mark, SceneControls, Selection, Stage, StageCamera } from '@molda/sdk'
import { THEME_TOKENS, type Layer, type LayerContext, type LayerPointer, type SceneToolDef, type SceneToolOffer, type SceneToolState, type UiHost, type ViewContext, type ViewDef } from '@molda/sdk/ui'
import { describe, expect, test, vi } from 'vitest'
import manifest from '../toolkit.json'
import { activate } from './index'

/** The little of an element the view needs: the tests run with no DOM. */
class Element {
  children: Element[] = []
  /** Its own text, or that of its children, as a page's is. */
  private words = ''
  get textContent(): string {
    return this.children.length ? this.children.map((child) => child.textContent).join('') : this.words
  }
  set textContent(words: string) {
    this.children = []
    this.words = words
  }
  className = ''
  type = ''
  hidden = false
  value = ''
  maxLength = -1
  onclick: (() => void) | null = null
  onsubmit: ((e: { preventDefault(): void }) => void) | null = null
  append(...children: Element[]): void {
    this.children.push(...children)
  }
  /** It and every element under it. */
  all(): Element[] {
    return [this, ...this.children.flatMap((child) => child.all())]
  }
  readonly attributes: Record<string, string> = {}
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value
  }
  constructor(readonly tag: string) {}
  readonly ownerDocument = { createElement: (tag: string) => new Element(tag) }
  replaceChildren(...children: Element[]): void {
    this.children = children
  }
  find(tag: string): Element {
    return this.children.find((child) => child.tag === tag)!
  }
}

/** The little of three.js the layer uses, which says what was freed. */
const freed: string[] = []
const three = {
  DoubleSide: 2,
  RingGeometry: class {
    dispose = () => void freed.push('geometry')
  },
  MeshBasicMaterial: class {
    dispose = () => void freed.push('material')
  },
  PlaneGeometry: class {
    dispose = () => void freed.push('geometry')
  },
  Vector3: class {
    constructor(
      readonly x = 0,
      readonly y = 0,
      readonly z = 0
    ) {}
    normalize() {
      const length = Math.hypot(this.x, this.y, this.z)
      return new three.Vector3(this.x / length, this.y / length, this.z / length)
    }
  },
  Mesh: class {
    visible = true
    scale = {
      x: 1,
      set: (x: number) => void (this.scale.x = x)
    }
    position = {
      x: 0,
      y: 0,
      z: 0,
      set: (x: number, y: number, z: number) => void Object.assign(this.position, { x, y, z })
    }
    /** The way it was last turned to face. */
    facing: number[] = [0, 0, 1]
    quaternion = {
      setFromUnitVectors: (_from: unknown, to: { x: number; y: number; z: number }) => void (this.facing = [to.x, to.y, to.z])
    }
    constructor(
      readonly geometry: unknown,
      readonly material: unknown
    ) {}
  }
}

/** The controls a layer's context has, cut as given, and the way a scene would change them. */
function controlsOf(clip: SceneControls['clip'] = null) {
  let held: SceneControls = { clip, offsets: {}, hidden: [] }
  const listening = new Set<(controls: SceneControls) => void>()
  const handed: LayerContext['controls'] = { get: () => held, on: (fn) => (listening.add(fn), () => void listening.delete(fn)) }
  return {
    handed,
    change: (next: SceneControls['clip']) => {
      held = { ...held, clip: next }
      for (const fn of listening) fn(held)
    },
    listening: () => listening.size
  }
}

/** The marking tool the person holds. */
let tool: 'none' | 'pin' = 'none'
const ctx = {
  project: { id: 'p1', dir: '/projects/lamp', name: 'lamp' },
  item: { id: 'todo', toolkit: 'example', kind: 'note' },
  tool: { get: () => tool, on: () => () => {} },
  onShow: () => () => {},
  build: null,
  onBuild: () => () => {},
  compare: null
} as ViewContext

/** A staged view as the host hands one: what it was asked to draw, the camera it was set to, and whether it is gone. */
function fakeStage() {
  const drawn: Array<{ el: unknown; stage: Stage; options: unknown }> = []
  const set: StageCamera[] = []
  const hearing = new Set<(camera: StageCamera) => void>()
  const state = { disposed: 0 }
  const stage: NonNullable<UiHost['scene']['stage']> = (el, wanted, options) => {
    drawn.push({ el, stage: wanted, options })
    return {
      set: () => {},
      camera: {
        get: () => ({ position: [1, 2, 3], target: [0, 0, 0] }),
        set: (camera) => {
          set.push(camera)
          for (const fn of hearing) fn(camera)
        },
        on: (fn) => (hearing.add(fn), () => void hearing.delete(fn))
      },
      dispose: () => void (state.disposed += 1)
    }
  }
  /** The person turns the view: the host tells each listener. */
  const turn = (camera: StageCamera) => {
    for (const fn of hearing) fn(camera)
  }
  return { stage, drawn, set, state, turn, listening: () => hearing.size }
}

function activated(call: UiHost['call'], more: { stage?: ReturnType<typeof fakeStage>; items?: string[] } = {}) {
  const views: Array<{ kind: string; id: string; view: ViewDef }> = []
  const set = vi.fn()
  const insert = vi.fn()
  let selection: Selection = { refs: [], from: 'person' }
  const listening = new Set<(s: Selection) => void>()
  const select = (...refs: string[]) => {
    selection = { refs, from: 'scene' }
    for (const listener of listening) listener(selection)
  }
  let held: Mark[] = []
  const following = new Set<(all: Mark[]) => void>()
  /** The marks of the project from now on. */
  const mark = (...all: Mark[]) => {
    held = all
    for (const listener of following) listener(all)
  }
  const added = vi.fn(async () => ({}) as Mark)
  const marks: UiHost['marks'] = {
    list: (item) => held.filter((one) => one.item === item),
    on: (fn) => (following.add(fn), () => void following.delete(fn)),
    add: added
  }
  const layers: Array<{ kind: string; attach: Parameters<UiHost['scene']['layers']['register']>[1]['attach'] }> = []
  const panels: Array<{ kind: string; id: string; panel: Parameters<UiHost['panels']['register']>[2] }> = []
  const tools = fakeTools()
  const shown = fakeAlternates()
  const building = new Set<(state: BuildState) => void>()
  activate({
    builds: { on: (_item: string, fn: (state: BuildState) => void) => (building.add(fn), () => void building.delete(fn)) },
    panels: { register: (kind: string, id: string, panel: (typeof panels)[number]['panel']) => void panels.push({ kind, id, panel }) },
    marks,
    call,
    selection: { set, get: () => selection, on: (fn: (s: Selection) => void) => (listening.add(fn), () => void listening.delete(fn)) },
    chat: { insert },
    views: { register: (kind: string, id: string, view: ViewDef) => void views.push({ kind, id, view }) },
    items: { list: () => (more.items ?? ['todo', 'lamp']).map((id) => ({ id, toolkit: 'example', kind: 'note' })) },
    scene: {
      three,
      tools: tools.handed,
      alternates: shown.handed,
      ...(more.stage ? { stage: more.stage.stage } : {}),
      layers: { register: (kind: string, layer: { attach: (typeof layers)[number]['attach'] }) => void layers.push({ kind, attach: layer.attach }) }
    }
  } as unknown as UiHost)
  const el = new Element('div')
  const mount = () => views[0].view.mount(el as unknown as HTMLElement, ctx)
  return { views, panels, set, insert, el, mount, layers, select, listening, mark, added, following, tools, shown, building }
}

/** What the host does with the alternates: the choice for each item, and who hears it. It refuses what no build has. */
function fakeAlternates() {
  const chosen = new Map<string, string>()
  const hearing = new Set<(name: string | null) => void>()
  const has = { apart: true }
  const handed: UiHost['scene']['alternates'] = {
    get: (item) => chosen.get(item) ?? null,
    show: (item, name) => {
      if (name !== null && !has.apart) throw new Error(`scene.alternates.show: ${item} has no alternate "${name}" to draw`)
      if (name === null) chosen.delete(item)
      else chosen.set(item, name)
      for (const fn of hearing) fn(name)
    },
    on: (_item, fn) => (hearing.add(fn), () => void hearing.delete(fn))
  }
  return { handed, has, listening: () => hearing.size }
}

/** What the host does with the tools, as little of it as the toolkit sees: their states, and who hears them. */
function fakeTools() {
  const registered: Array<{ kind: string; tool: SceneToolDef }> = []
  const states = new Map<string, SceneToolState>()
  const hearing = new Map<string, Set<(state: SceneToolState) => void>>()
  /** What the toolkit offered, by `<item>/<tool>`. */
  const offered = new Map<string, SceneToolOffer>()
  const state: UiHost['scene']['tools']['state'] = (item, id) => {
    const key = `${item}/${id}`
    const { tool } = registered.find((one) => one.tool.id === id)!
    const get = (): SceneToolState => states.get(key) ?? (tool.options ? { active: false, choice: tool.options[0]!.id } : { active: false })
    if (!hearing.has(key)) hearing.set(key, new Set())
    return {
      get,
      set: (change) => {
        const next = { ...get(), ...change }
        states.set(key, next)
        tool.changed?.(next, { project: ctx.project, item: { ...ctx.item, id: item } })
        for (const fn of hearing.get(key)!) fn(next)
      },
      offer: (offer) => void (offer === null ? offered.delete(key) : offered.set(key, offer)),
      on: (fn) => (hearing.get(key)!.add(fn), () => void hearing.get(key)!.delete(fn))
    }
  }
  const handed: UiHost['scene']['tools'] = { register: (kind, tool) => void registered.push({ kind, tool }), state }
  return { handed, registered, state, offered, listening: () => [...hearing.values()].reduce((sum, set) => sum + set.size, 0) }
}

/** A layer as the host hands one, with what was added to it and a way to point at a ref. */
function fakeLayer() {
  const children: Array<InstanceType<typeof three.Mesh>> = []
  const pointer = new Set<(e: LayerPointer) => void>()
  let drawn = 0
  const layer = {
    group: { add: (child: (typeof children)[number]) => void children.push(child), remove: (child: (typeof children)[number]) => void children.splice(children.indexOf(child), 1) },
    onPointer: (fn: (e: LayerPointer) => void) => (pointer.add(fn), () => void pointer.delete(fn)),
    redraw: () => void drawn++
  } as unknown as Layer
  const point = (ref: string | null) => {
    for (const fn of pointer) fn({ type: 'move', ref } as LayerPointer)
  }
  return { layer, children, point, drawn: () => drawn, pointer }
}

const attached = (layers: ReturnType<typeof activated>['layers'], layer: Layer) =>
  layers[0].attach(layer, { project: ctx.project, item: ctx.item, controls: controlsOf().handed, alternate: null, build: null, onBuild: () => () => {} })

test('activate registers a tool of each type for a note, a card on the hold and on the switch, each icon a file of the build', () => {
  const { tools } = activated(vi.fn())
  expect(tools.registered.map(({ kind, tool }) => [kind, tool.id, tool.type, tool.card !== undefined])).toEqual([
    ['note', 'point', 'hold', true],
    ['note', 'frame', 'switch', true],
    ['note', 'size', 'choice', false]
  ])
  for (const { tool } of tools.registered) {
    expect(tool.icon).toMatch(/^dist\/icons\/[a-z]+\.svg$/)
    const svg = readFileSync(join(__dirname, '../icons', tool.icon.split('/').at(-1)!), 'utf8')
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 24 24"/)
  }
})

test("the Point card says what was pointed at while the tool is held, and forgets it when it is let go", () => {
  const made = activated(vi.fn())
  const { layer, point } = fakeLayer()
  const detach = attached(made.layers, layer)
  const [hold] = made.tools.registered
  const el = new Element('div')
  const unmount = hold!.tool.card!.mount(el as unknown as HTMLElement, ctx)
  const said = () => el.find('p').textContent
  expect(said()).toBe('Point at the note.')
  point('todo/title')
  expect(said()).toBe('Point at the note.')
  made.tools.state('todo', 'point').set({ active: true })
  point('todo/title')
  point(null)
  expect(said()).toBe('todo/title')
  made.tools.state('todo', 'point').set({ active: false })
  expect(said()).toBe('Point at the note.')
  unmount()
  expect(el.children).toEqual([])
  detach()
})

test('the layer draws a frame while the switch is on, as large as the choice says, and its card says which', () => {
  const made = activated(vi.fn())
  const { layer, children, drawn } = fakeLayer()
  const detach = attached(made.layers, layer)
  const frame = children.at(-1)!
  expect(frame.visible).toBe(false)
  const el = new Element('div')
  const unmount = made.tools.registered[1]!.tool.card!.mount(el as unknown as HTMLElement, ctx)
  expect(el.find('p').textContent).toBe('A small frame.')
  made.tools.state('todo', 'frame').set({ active: true })
  expect(frame.visible).toBe(true)
  const small = frame.scale.x
  made.tools.state('todo', 'size').set({ choice: 'large' })
  expect(frame.scale.x).toBeGreaterThan(small)
  expect(el.find('p').textContent).toBe('A large frame.')
  expect(drawn()).toBe(2)
  unmount()
  detach()
  expect(made.tools.listening()).toBe(0)
})

test("the panel's button turns the frame's switch, and is pressed while it is on, whoever turned it", async () => {
  const made = activated((async () => ({ text: '# todo\n' })) as UiHost['call'])
  const unmount = made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx)
  const button = made.el.find('button')
  expect([button.textContent, button.className, button.attributes['aria-pressed']]).toEqual(['Frame the note', 'molda-button', 'false'])
  button.onclick!()
  expect(made.tools.state('todo', 'frame').get().active).toBe(true)
  expect(button.attributes['aria-pressed']).toBe('true')
  made.tools.state('todo', 'frame').set({ active: false })
  expect(button.attributes['aria-pressed']).toBe('false')
  unmount()
  expect(made.tools.listening()).toBe(0)
})

const settled = () => new Promise((done) => setTimeout(done))

test.each([
  ['a note with nothing to say of itself', '# todo\n', undefined],
  ['a plain note, which has no frame size to choose', '# todo\n[plain]\n', { shown: false }],
  ['a locked note, whose frame size is dimmed with the reason', '# todo\n[locked]\n', { off: 'This note is locked.' }]
])("the panel offers how Frame size stands for %s", async (_what, text, offer) => {
  const made = activated((async () => ({ text })) as UiHost['call'])
  made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx)
  await settled()
  expect(made.tools.offered.get('todo/size')).toEqual(offer)
})

test('an offer that cannot be made is said in the console, and the panel carries on', async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const made = activated((async () => ({ text: '[plain]' })) as UiHost['call'])
  const state = made.tools.handed.state
  // The project closes after the panel is mounted, as it may while the note is read.
  made.tools.handed.state = (item, id) => {
    if (id === 'size') throw new Error('No project is open.')
    return state(item, id)
  }
  made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx)
  await settled()
  expect(warned).toHaveBeenCalledWith(expect.stringContaining('No project is open'))
  warned.mockRestore()
})

test("the panel's second button lays the title beside the note and puts it back, and is pressed while it is beside it", () => {
  const made = activated((() => new Promise(() => {})) as UiHost['call'])
  const unmount = made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx)
  const button = made.el.children.filter((child) => child.tag === 'button')[1]!
  expect([button.textContent, button.className, button.attributes['aria-pressed']]).toEqual(['Title apart', 'molda-button', 'false'])
  button.onclick!()
  expect(made.shown.handed.get('todo')).toBe('apart')
  expect(button.attributes['aria-pressed']).toBe('true')
  // Back on the main content by another's doing, as by the list of parts.
  made.shown.handed.show('todo', null)
  expect(button.attributes['aria-pressed']).toBe('false')
  button.onclick!()
  button.onclick!()
  expect(made.shown.handed.get('todo')).toBeNull()
  unmount()
  expect(made.shown.listening()).toBe(0)
})

test("the panel's third button puts a line about the note in the chat's box, from its own press, and says a refusal in the console", () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const made = activated((() => new Promise(() => {})) as UiHost['call'])
  made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx)
  const button = made.el.children.filter((child) => child.tag === 'button')[2]!
  expect([button.textContent, button.className]).toEqual(['Ask about the note', 'molda-button'])
  button.onclick!()
  expect(made.insert).toHaveBeenCalledExactlyOnceWith('What is in the note todo? ')
  made.insert.mockImplementation(() => {
    throw new Error('chat.insert needs a project to be open')
  })
  button.onclick!()
  expect(warned).toHaveBeenCalledWith('example: chat.insert needs a project to be open')
  warned.mockRestore()
})

test("a build with no title apart is said in the window's console, and the button stays as it was", () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const made = activated((() => new Promise(() => {})) as UiHost['call'])
  made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx)
  made.shown.has.apart = false
  const button = made.el.children.filter((child) => child.tag === 'button')[1]!
  button.onclick!()
  expect(warned).toHaveBeenCalled()
  expect(button.attributes['aria-pressed']).toBe('false')
  warned.mockRestore()
})

test('on the title laid apart the layer draws no ring, which would lie where the title is not', () => {
  const { layers, select } = activated(vi.fn())
  const { layer, children } = fakeLayer()
  select('todo/title')
  const detach = layers[0].attach(layer, { project: ctx.project, item: ctx.item, controls: controlsOf().handed, alternate: 'apart', build: null, onBuild: () => () => {} })
  expect(children[0]!.visible).toBe(false)
  select('todo/title')
  expect(children[0]!.visible).toBe(false)
  detach()
})

test('activate registers the views the manifest lists, and no other', () => {
  const { views } = activated(vi.fn())
  expect(views.map(({ kind, id }) => ({ kind, id }))).toEqual(manifest.views.map(({ kind, id }) => ({ kind, id })))
})

describe("the stage view, which draws the Assembly with this note lifted (SDK 1.4)", () => {
  const stageView = (made: ReturnType<typeof activated>) => made.views[1]!.view
  const mounted = (made: ReturnType<typeof activated>) => stageView(made).mount(made.el as unknown as HTMLElement, ctx)

  test('it is the note\'s second view, named in the manifest', () => {
    const made = activated(vi.fn())
    expect(made.views.map(({ kind, id }) => [kind, id])).toEqual([['note', 'text'], ['note', 'stage'], ['tally', 'sum']])
    expect(manifest.views[1]).toEqual({ id: 'stage', kind: 'note', name: 'Stage' })
  })

  test('it draws the Assembly staged: every item of the project, this note lifted, emphasised, a node hidden and labelled', () => {
    const fake = fakeStage()
    const made = activated(vi.fn(), { stage: fake, items: ['todo', 'lamp'] })
    mounted(made)
    expect(fake.drawn).toHaveLength(1)
    expect(fake.drawn[0]!.stage).toEqual({
      items: ['todo', 'lamp'],
      moves: { todo: [0, 0, 30] },
      emphasis: ['todo'],
      hidden: ['todo/hole'],
      labels: [{ ref: 'todo', text: 'todo' }]
    })
    // It fills an element of its own inside the view's.
    expect(made.el.all()).toContain(fake.drawn[0]!.el)
  })

  test('"From above" sets the camera above the note, and the output says where the camera is on each change', () => {
    const fake = fakeStage()
    const made = activated(vi.fn(), { stage: fake })
    mounted(made)
    const button = made.el.all().find((one) => one.tag === 'button')!
    expect([button.textContent, button.className]).toEqual(['From above', 'molda-button example-from-above'])
    const output = made.el.all().find((one) => one.tag === 'output')!
    expect(output.className).toBe('example-camera')
    button.onclick!()
    expect(fake.set).toEqual([{ position: [30, 0, 400], target: [30, 0, 0] }])
    expect(output.textContent).toBe('30, 0, 400')
    fake.turn({ position: [10.4, -20.6, 99.5], target: [0, 0, 0] })
    expect(output.textContent).toBe('10, -21, 100')
  })

  test('at its unmount it stops listening and disposes the staged view', () => {
    const fake = fakeStage()
    const made = activated(vi.fn(), { stage: fake })
    const unmount = mounted(made)
    expect(fake.listening()).toBe(1)
    expect(fake.state.disposed).toBe(0)
    unmount()
    expect(fake.state.disposed).toBe(1)
    expect(fake.listening()).toBe(0)
    expect(made.el.children).toEqual([])
  })

  test('a host that cannot stage gets the words and nothing more', () => {
    const made = activated(vi.fn())
    const unmount = mounted(made)
    expect(made.el.children.map((child) => [child.tag, child.textContent])).toEqual([['p', 'This MOLDA cannot stage the Assembly.']])
    unmount()
    expect(made.el.children).toEqual([])
  })
})

test('activate registers the panels the manifest lists, and no other', () => {
  const { panels } = activated(vi.fn())
  expect(panels.map(({ kind, id }) => ({ kind, id }))).toEqual(manifest.panels.map(({ kind, id }) => ({ kind, id })))
})

test.each([
  ['# todo\n', '1 line'],
  ['# todo\nmilk\neggs\n', '3 lines'],
  ['# todo\n\nmilk', '3 lines'],
  ['', '0 lines']
])('the panel says how many lines the note %j has', async (text, words) => {
  const call = vi.fn(async () => ({ text }))
  const { panels, el } = activated(call as unknown as UiHost['call'])
  panels[0].panel.mount(el as unknown as HTMLElement, ctx)
  await settled()
  expect(call).toHaveBeenCalledWith('read', { item: 'todo' })
  expect(el.find('p').textContent).toBe(words)
})

test('the panel says why the note cannot be read, and writes nothing once unmounted', async () => {
  const refused = activated((async () => {
    throw new Error('todo has no note.md to read')
  }) as UiHost['call'])
  refused.panels[0].panel.mount(refused.el as unknown as HTMLElement, ctx)
  await settled()
  expect(refused.el.find('p').textContent).toBe('todo has no note.md to read')

  let answer!: (value: unknown) => void
  const late = activated((() => new Promise<unknown>((done) => (answer = done))) as UiHost['call'])
  const unmount = late.panels[0].panel.mount(late.el as unknown as HTMLElement, ctx)
  const said = late.el.find('p')
  unmount()
  expect(late.el.children).toEqual([])
  answer({ text: 'late\n' })
  await settled()
  expect(said.textContent).toBe('')
})

test("the text view shows the item's note, as its main side reads it", async () => {
  const call = vi.fn(async () => ({ text: '# todo\n' }))
  const { el, mount } = activated(call as unknown as UiHost['call'])
  mount()
  await settled()
  expect(call).toHaveBeenCalledWith('read', { item: 'todo' })
  expect(el.find('pre').textContent).toBe('# todo\n')
})

test('it says why the note cannot be read', async () => {
  const { el, mount } = activated((async () => {
    throw new Error('todo has no note.md to read')
  }) as UiHost['call'])
  mount()
  await settled()
  expect(el.find('pre').textContent).toBe('todo has no note.md to read')
})

test('"Select the title" selects the title of the item', () => {
  const { el, mount, set } = activated((() => new Promise(() => {})) as UiHost['call'])
  mount()
  const button = el.find('button')
  expect(button.textContent).toBe('Select the title')
  button.onclick!()
  expect(set).toHaveBeenCalledWith(['todo/title'])
})

test('unmounted, it leaves nothing, and writes nothing of an answer that comes after', async () => {
  let answer!: (value: unknown) => void
  const { el, mount } = activated((() => new Promise<unknown>((done) => (answer = done))) as UiHost['call'])
  const unmount = mount()
  const text = el.find('pre')
  const before = text.textContent
  unmount()
  expect(el.children).toEqual([])
  answer({ text: 'late' })
  await settled()
  expect(text.textContent).toBe(before)
})

test('a layer of the notes draws a ring over one while its title is selected', () => {
  const { layers, select, listening } = activated(vi.fn())
  expect(layers.map((layer) => layer.kind)).toEqual(['note'])
  const children: Array<InstanceType<typeof three.Mesh>> = []
  let drawn = 0
  const layer = {
    group: { add: (child: (typeof children)[number]) => void children.push(child), remove: (child: (typeof children)[number]) => void children.splice(children.indexOf(child), 1) },
    onPointer: () => () => {},
    redraw: () => void drawn++
  } as unknown as Layer
  select('todo/title')
  const detach = layers[0].attach(layer, { project: ctx.project, item: ctx.item, controls: controlsOf().handed, alternate: null, build: null, onBuild: () => () => {} })
  const [ring] = children
  // Attached while the title is selected already, and above the note.
  expect(ring.visible).toBe(true)
  expect(ring.position.z).toBeGreaterThan(4)
  select('todo/body', 'ideas/title')
  expect(ring.visible).toBe(false)
  select('ideas/title', 'todo/title')
  expect(ring.visible).toBe(true)
  expect(drawn).toBe(2)
  freed.length = 0
  detach()
  expect(children).toEqual([])
  expect(freed.sort()).toEqual(['geometry', 'geometry', 'geometry', 'material', 'material', 'material'])
  expect(listening.size).toBe(0)
})

test("the layer draws a square where its context's controls cut the note, and none while it is not cut", () => {
  const { layers } = activated(vi.fn())
  const children: Array<InstanceType<typeof three.Mesh>> = []
  let drawn = 0
  const layer = {
    group: { add: (child: (typeof children)[number]) => void children.push(child), remove: (child: (typeof children)[number]) => void children.splice(children.indexOf(child), 1) },
    onPointer: () => () => {},
    redraw: () => void drawn++
  } as unknown as Layer
  const controls = controlsOf({ at: [1, 2, 1], normal: [0, 0, 5] })
  // The host handed to `activate` has no `scene.controls`: the layer may read its context's alone.
  const detach = layers[0].attach(layer, { project: ctx.project, item: ctx.item, controls: controls.handed, alternate: null, build: null, onBuild: () => () => {} })
  const square = children[1]!
  expect(square.visible).toBe(true)
  expect(square.position).toMatchObject({ x: 1, y: 2, z: 1 })
  expect(square.facing).toEqual([0, 0, 1])
  controls.change(null)
  expect(square.visible).toBe(false)
  controls.change({ at: [0, 0, 3], normal: [2, 0, 0] })
  expect(square.visible).toBe(true)
  expect(square.facing).toEqual([1, 0, 0])
  expect(drawn).toBe(2)
  detach()
  expect(controls.listening()).toBe(0)
  expect(children).toEqual([])
})

const pinned = (id: string, data: unknown, over: Partial<Mark> = {}): Mark => ({
  id, item: 'todo', kind: 'pin', note: '', status: 'draft', by: 'person', madeAt: '', anchor: { in: 'view', view: 'todo/text', data }, ...over
})

/** The text view of a note of three lines, once read: its lines. */
async function threeLines() {
  const made = activated((async () => ({ text: '# todo\nmilk\neggs\n' })) as UiHost['call'])
  const unmount = made.mount()
  await settled()
  const lines = () => made.el.find('pre').children
  return { ...made, unmount, lines }
}

test('with the pin tool, a click on a line puts a pin there; without it, none', async () => {
  const { lines, added } = await threeLines()
  tool = 'none'
  lines()[1].onclick!()
  expect(added).not.toHaveBeenCalled()
  tool = 'pin'
  lines()[1].onclick!()
  expect(added).toHaveBeenCalledWith({ item: 'todo', anchor: { in: 'view', view: 'todo/text', data: { line: 2 } }, note: '' })
  tool = 'none'
})

test("a pin that is refused is said in the window's console", async () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { lines, added } = await threeLines()
  added.mockRejectedValueOnce(new Error('A project holds at most 500 marks, and this one has them all.'))
  tool = 'pin'
  lines()[0].onclick!()
  await settled()
  expect(warned).toHaveBeenCalled()
  tool = 'none'
  warned.mockRestore()
})

test("it draws the pins of its own view's open marks on their lines, as they change", async () => {
  const { lines, mark, el } = await threeLines()
  const text = () => lines().map((line) => line.textContent)
  expect(text()).toEqual(['# todo\n', 'milk\n', 'eggs\n'])
  mark(pinned('1', { line: 2 }), pinned('2', { line: 2 }, { status: 'sent' }), pinned('3', { line: 3 }))
  expect(text()).toEqual(['# todo\n', 'milk  ● #1  ● #2\n', 'eggs  ● #3\n'])
  mark(pinned('3', { line: 3 }, { status: 'resolved' }))
  expect(el.find('pre').textContent).toBe('# todo\nmilk\neggs\n')
})

test('it takes nothing else for a pin of a line of its view', async () => {
  const { lines, mark } = await threeLines()
  mark(
    pinned('1', { line: 0 }),
    pinned('2', { line: 9 }),
    pinned('3', { line: '2' }),
    pinned('4', null),
    pinned('5', { line: 1.5 }),
    pinned('6', { line: 1 }, { anchor: { in: 'view', view: 'todo/other', data: { line: 1 } } }),
    pinned('7', {}, { anchor: { in: 'scene', ref: null, point: [0, 0, 0] } }),
    pinned('8', { line: 1 }, { item: 'ideas', anchor: { in: 'view', view: 'ideas/text', data: { line: 1 } } })
  )
  expect(lines().map((line) => line.textContent).join('')).toBe('# todo\nmilk\neggs\n')
})

test('unmounted, it follows the marks no more', async () => {
  const { unmount, following } = await threeLines()
  expect(following.size).toBe(1)
  unmount()
  expect(following.size).toBe(0)
})

/** What the window's root has of the tokens a canvas reads, as `getComputedStyle` gives them: with the space CSS keeps. */
const THEME: Record<string, string> = { '--raised': ' #101010', '--ink': ' #fafafa', '--font-mono': " 'Face', monospace" }

/** A canvas that writes down what is drawn on it, in a page that has the tokens and whose faces come when `faces` says. */
function canvases(faces: Promise<unknown> = Promise.resolve()) {
  const made: Array<{ width: number; height: number; words: string[]; filled: number[][]; inks: string[]; fonts: string[] }> = []
  const root = {}
  const asked: string[] = []
  vi.stubGlobal('document', {
    documentElement: root,
    fonts: { load: async (font: string) => (asked.push(font), []), ready: faces }
  })
  vi.stubGlobal('getComputedStyle', (el: unknown) => ({ getPropertyValue: (name: string) => (el === root ? (THEME[name] ?? '') : '') }))
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      private readonly drawn
      constructor(width: number, height: number) {
        this.drawn = { width, height, words: [] as string[], filled: [] as number[][], inks: [] as string[], fonts: [] as string[] }
        made.push(this.drawn)
      }
      getContext = () => {
        const { drawn } = this
        const on = {
          fillStyle: '',
          font: '',
          fillRect: (...box: number[]) => void (drawn.filled.push(box), drawn.inks.push(on.fillStyle)),
          fillText: (words: string) => void (drawn.words.push(words), drawn.inks.push(on.fillStyle), drawn.fonts.push(on.font))
        }
        return on
      }
      convertToBlob = async ({ type }: { type: string }) => new Blob([Uint8Array.from([1, 2, 3])], { type })
    }
  )
  return Object.assign(made, { asked })
}

test.each<[Record<string, unknown>, string[]]>([
  [{}, ['# todo', '', 'one', 'two']],
  [{ lines: 3 }, ['# todo', '', 'one']]
])('a picture of the text view, mounted or not, is the note drawn at the size asked: %o', async (options, words) => {
  const made = canvases()
  try {
    const call = vi.fn(async () => ({ text: '# todo\n\none\ntwo\n' }))
    const { views } = activated(call as unknown as UiHost['call'])
    const picture = await views[0].view.capture!(options, { width: 1000, height: 625 }, ctx)
    expect(call).toHaveBeenCalledWith('read', { item: 'todo' })
    expect(picture).toEqual({ data: Uint8Array.from([1, 2, 3]), mimeType: 'image/png', width: 1000, height: 625 })
    expect([...made]).toMatchObject([{ width: 1000, height: 625, words, filled: [[0, 0, 1000, 625]] }])
  } finally {
    vi.unstubAllGlobals()
  }
})

test("its picture has the pins of its own view's open marks on their lines, as the view does", async () => {
  const made = canvases()
  try {
    const { views, mark } = activated((async () => ({ text: '# todo\nmilk\neggs\n' })) as UiHost['call'])
    mark(pinned('1', { line: 2 }), pinned('2', { line: 2 }), pinned('3', { line: 3 }, { status: 'resolved' }))
    await views[0].view.capture!({}, { width: 1000, height: 625 }, ctx)
    expect(made[0].words).toEqual(['# todo', 'milk  ● #1  ● #2', 'eggs'])
  } finally {
    vi.unstubAllGlobals()
  }
})

test("its picture is drawn in the theme's colours and face, read from the root", async () => {
  const made = canvases()
  try {
    const { views } = activated((async () => ({ text: '# todo\nmilk\n' })) as UiHost['call'])
    await views[0].view.capture!({}, { width: 1000, height: 625 }, ctx)
    // The ground of the picture, then each line of words on it.
    expect(made[0].inks).toEqual(['#101010', '#fafafa', '#fafafa'])
    expect(made[0].fonts).toEqual(["20px 'Face', monospace", "20px 'Face', monospace"])
  } finally {
    vi.unstubAllGlobals()
  }
})

test('its picture draws nothing before the faces are there', async () => {
  let come!: () => void
  const made = canvases(new Promise<void>((done) => (come = done)))
  try {
    const { views } = activated((async () => ({ text: '# todo\n' })) as UiHost['call'])
    const picture = views[0].view.capture!({}, { width: 1000, height: 625 }, ctx)
    await settled()
    expect(made.flatMap((one) => [...one.filled, ...one.words])).toEqual([])
    // A face that nothing on the page has used is not on its way until it is asked for.
    expect(made.asked).toEqual(["20px 'Face', monospace"])
    come()
    await picture
    expect(made[0].words).toEqual(['# todo'])
  } finally {
    vi.unstubAllGlobals()
  }
})

// What the SDK says of a toolkit's styles (`docs/toolkits.md`, "The look").
const sources = readdirSync(__dirname)
  .filter((name) => /\.(ts|css)$/.test(name) && !name.endsWith('.test.ts'))
  .map((name) => readFileSync(join(__dirname, name), 'utf8'))
  .join('\n')
const listed: readonly string[] = THEME_TOKENS
/** Every custom property the toolkit's CSS, or its code, names. */
const named = [...sources.matchAll(/(?<![\w-])--[a-z][a-z0-9-]*/g)].map(([name]) => name)

test("the toolkit's CSS names no variable but the tokens the SDK lists and its own", () => {
  expect(named).toContain('--ink')
  expect(named.filter((name) => !listed.includes(name) && !name.startsWith('--example-'))).toEqual([])
})

test('it sets no listed token, by a rule or by code', () => {
  const set = [...sources.matchAll(/(?<![\w-])(--[a-z0-9-]+)\s*:|setProperty\(\s*['"](--[a-z0-9-]+)/g)].map((m) => m[1] ?? m[2]!)
  expect(set.filter((name) => !name.startsWith('--example-'))).toEqual([])
})

test('it has no colour of its own in its CSS or its canvas', () => {
  expect(sources.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g)).toBeNull()
})

// The kit's classes are the app's (`KIT_CLASSES`): a toolkit may put them on its elements, and defines none.
test("no rule of its own is for a class that starts with molda-: its classes start with the toolkit's id", () => {
  const made = activated((() => new Promise(() => {})) as UiHost['call'])
  const drawn = [() => made.mount(), () => made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx)].map((mount) => {
    mount()
    return made.el.find('style').textContent
  })
  const defined = [...drawn.join('\n').matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]!)
  expect(defined.length).toBeGreaterThan(0)
  expect(defined.filter((name) => !name.startsWith('example-'))).toEqual([])
})

test.each([
  ['view', (made: ReturnType<typeof activated>) => made.mount(), ['.example-select', '.example-note']],
  ['panel', (made: ReturnType<typeof activated>) => made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx), ['.example-lines', '.example-title', '.example-title-label']]
])('the %s brings its own rules, each for a class of its own', (_what, mount, classes) => {
  const made = activated((() => new Promise(() => {})) as UiHost['call'])
  mount(made)
  const rules = made.el.find('style').textContent
  expect([...rules.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim())).toEqual(classes)
  // Every class it names is on what it drew.
  expect(made.el.all().map((child) => `.${child.className}`)).toEqual(expect.arrayContaining(classes))
})

describe("the panel's title, which the person sets without asking Claude", () => {
  const sha = (n: number) => String(n).repeat(64)
  /** A panel mounted over a host whose `read` and `retitle` answer as the test says. */
  function titled(answers: { read: Array<() => Promise<unknown>>; retitle?: () => Promise<unknown> }) {
    const asked: Array<[string, unknown]> = []
    const call = ((op: string, body: unknown) => {
      asked.push([op, body])
      if (op === 'read') return answers.read.shift()!()
      return answers.retitle!()
    }) as UiHost['call']
    const made = activated(call)
    made.panels[0].panel.mount(made.el as unknown as HTMLElement, ctx)
    const form = made.el.find('form')
    const field = form.all().find((one) => one.tag === 'input')!
    const status = form.all().find((one) => one.attributes.role === 'status')!
    const submit = () => {
      const prevented = vi.fn()
      form.onsubmit!({ preventDefault: prevented })
      return prevented
    }
    return { asked, form, field, status, submit }
  }

  test('is shown with the title as it stands, from an app that reads sources; an older one answers no hash, and it is not', async () => {
    const shown = titled({ read: [async () => ({ text: 'intro\n# Things to do\n', sha256: sha(1) })] })
    expect(shown.form.hidden).toBe(true)
    await settled()
    expect([shown.form.hidden, shown.field.value, shown.field.maxLength]).toEqual([false, 'Things to do', 120])
    expect(shown.form.all().find((one) => one.tag === 'button')).toMatchObject({ type: 'submit', textContent: 'Set title', className: 'molda-button' })

    const old = titled({ read: [async () => ({ text: '# Things to do\n' })] })
    await settled()
    expect(old.form.hidden).toBe(true)
    old.submit()
    expect(old.asked.map(([op]) => op)).toEqual(['read'])
  })

  test("asks in the press itself, before any await, over the hash it read, and then over the one the write answered", async () => {
    const made = titled({ read: [async () => ({ text: '# todo\n', sha256: sha(1) })], retitle: async () => ({ sha256: sha(2) }) })
    await settled()
    made.field.value = 'Groceries'
    const prevented = made.submit()
    expect(prevented).toHaveBeenCalledOnce()
    // Asked before the handler returned.
    expect(made.asked.at(-1)).toEqual(['retitle', { item: 'todo', title: 'Groceries', was: sha(1) }])
    await settled()
    expect(made.status.textContent).toBe('Set. The note builds again.')
    made.submit()
    expect(made.asked.at(-1)).toEqual(['retitle', { item: 'todo', title: 'Groceries', was: sha(2) }])
  })

  test("says a refusal in the app's words, and reads the note again", async () => {
    const made = titled({
      read: [async () => ({ text: '# todo\n', sha256: sha(1) }), async () => ({ text: '# changed\n', sha256: sha(3) })],
      retitle: async () => {
        throw new Error('note.md changed since it was read: nothing is written')
      }
    })
    await settled()
    made.submit()
    await settled()
    expect(made.status.textContent).toBe('note.md changed since it was read: nothing is written')
    expect([made.field.value, made.asked.filter(([op]) => op === 'read')]).toEqual(['changed', [['read', { item: 'todo' }], ['read', { item: 'todo' }]]])
  })
})

describe('the tally\'s view, the sum of what the items it reads need (SDK 1.4)', () => {
  const line = (count: number, name: string, items: string[]) => ({ id: name, group: 'buy', count, name, for: items })
  /** The tally's view, mounted over a host whose `tally` answers as the test says. */
  function summed(answer: () => Promise<unknown>) {
    const asked: Array<[string, unknown]> = []
    const made = activated(((op: string, body: unknown) => (asked.push([op, body]), answer())) as UiHost['call'])
    const view = made.views.find((one) => one.kind === 'tally' && one.id === 'sum')!
    const unmount = view.view.mount(made.el as unknown as HTMLElement, { ...ctx, item: { id: 'sum', toolkit: 'example', kind: 'tally' } })
    return { ...made, asked, unmount }
  }

  test('draws each line as its count, its name and the items it is for, in a list of its own', async () => {
    const shown = summed(async () => ({ lines: [line(5, 'Bolt', ['a', 'b']), line(1, 'Glue', ['a'])] }))
    await settled()
    expect(shown.asked).toEqual([['tally', { item: 'sum' }]])
    const list = shown.el.find('ul')
    expect(list.className).toBe('example-tally')
    expect(list.children.map((item) => item.textContent)).toEqual(['5 Bolt (for a, b)', '1 Glue (for a)'])
  })

  test('says so when there is nothing to add up, and why when it cannot be read', async () => {
    const empty = summed(async () => ({ lines: [] }))
    await settled()
    expect(empty.el.find('p').textContent).toBe('Nothing is needed yet.')
    const refused = summed(async () => {
      throw new Error('no project is open')
    })
    await settled()
    expect(refused.el.find('p').textContent).toBe('no project is open')
  })

  test('asks again when a new good build lands, and not for the same one or a build on its way', async () => {
    const shown = summed(async () => ({ lines: [] }))
    await settled()
    const tell = (status: BuildState['status'], number: number | null) => {
      for (const fn of shown.building) fn({ item: 'sum', status, number, stale: false })
    }
    tell('ok', 1)
    tell('building', 2)
    tell('ok', 1)
    await settled()
    expect(shown.asked).toHaveLength(1)
    tell('ok', 2)
    await settled()
    expect(shown.asked).toHaveLength(2)
    tell('ok', 2)
    expect(shown.asked).toHaveLength(2)
  })

  test('says in a line that the newest build failed, for as long as it is the newest (SDK 1.4)', async () => {
    const shown = summed(async () => ({ lines: [] }))
    await settled()
    const line = shown.el.all().find((child) => child.className === 'example-tally-failed')!
    expect(line.hidden).toBe(true)
    const tell = (state: Partial<BuildState>) => {
      for (const fn of shown.building) fn({ item: 'sum', status: 'ok', number: 1, stale: false, ...state })
    }
    tell({ status: 'building', number: 3, failed: { number: 2, verdict: 'b has no good build' } })
    expect(line.hidden).toBe(false)
    expect(line.textContent).toBe('Build 2 failed: b has no good build')
    tell({ status: 'ok', number: 3 })
    expect(line.hidden).toBe(true)
  })

  test('unmounted, it leaves nothing, hears the builds no more and writes nothing of a late answer', async () => {
    let answer!: (value: unknown) => void
    const shown = summed(() => new Promise<unknown>((done) => (answer = done)))
    expect(shown.building.size).toBe(1)
    const list = shown.el.find('ul')
    shown.unmount()
    expect(shown.el.children).toEqual([])
    expect(shown.building.size).toBe(0)
    answer({ lines: [line(1, 'Bolt', ['a'])] })
    await settled()
    expect(list.children).toEqual([])
  })

  test('brings its own rules, for a class of its own, with the tokens alone', () => {
    const shown = summed(() => new Promise(() => {}))
    const rules = shown.el.find('style').textContent
    expect([...rules.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim())).toEqual(['.example-tally', '.example-tally-empty', '.example-tally-failed'])
    expect(shown.el.all().map((child) => child.className)).toEqual(expect.arrayContaining(['example-tally']))
  })
})
