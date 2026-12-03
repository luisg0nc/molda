import type { SceneToolDef, SceneToolState } from '@molda/sdk/ui'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { markActions } from './marks'
import { navActions } from './nav'
import { selectionActions, selectionStore } from './selection'
import { connectSceneTools, iconOf, itemInHand, sceneTools, type ToolTarget } from './sceneTools'
import { actions } from './store'

const PROJECT = { id: 'p1', dir: '/projects/lamp', name: 'lamp' }
const todo: ToolTarget = { project: PROJECT, item: { id: 'todo', toolkit: 'kit', kind: 'note' } }
const ideas: ToolTarget = { project: PROJECT, item: { id: 'ideas', toolkit: 'kit', kind: 'note' } }

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>'
const files: Record<string, string> = { 'molda-toolkit://kit/icons/probe.svg': SVG }

/** What changed was called with, in order, as `<tool> <item> <state>`. */
let heard: string[]
const said = (id: string, item: string, state: SceneToolState): string => `${id} ${item} ${state.active ? 'on' : 'off'}${state.choice ? ` ${state.choice}` : ''}`
const tool = (id: string, type: SceneToolDef['type'], over: Partial<SceneToolDef> = {}): SceneToolDef => ({
  id,
  name: id,
  icon: 'icons/probe.svg',
  type,
  ...(type === 'choice' ? { options: [{ id: 'thin', name: 'Thin' }, { id: 'wide', name: 'Wide' }] } : {}),
  changed: (state, ctx) => void heard.push(said(id, ctx.item.id, state)),
  ...over
})

let warned: ReturnType<typeof vi.spyOn>
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  heard = []
  sceneTools.reset()
  sceneTools.read = async (url) => (Object.hasOwn(files, url) ? new Response(files[url]) : new Response(null, { status: 404 }))
  markActions.reset()
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  sceneTools.register('kit', 'note', tool('probe', 'hold', { key: 'k' }))
  sceneTools.register('kit', 'note', tool('frame', 'switch'))
  sceneTools.register('kit', 'note', tool('size', 'choice'))
  sceneTools.stand({ project: PROJECT.id, item: 'todo' })
})
afterEach(() => {
  warned.mockRestore()
  errors.mockRestore()
})

const ids = (): string[] => sceneTools.of('kit', 'note').map((one) => one.def.id)
const active = (target: ToolTarget, id: string): boolean => sceneTools.get(target, id).active

describe('the tools of a kind', () => {
  test('take a choice of 12 options, and a choice with none, which an offer gives options later', () => {
    sceneTools.register('kit', 'note', tool('twelve', 'choice', { options: Array.from({ length: 12 }, (_, i) => ({ id: `o${i}`, name: 'O' })) }))
    sceneTools.register('kit', 'note', tool('later', 'choice', { options: undefined }))
    expect(ids()).toEqual(['probe', 'frame', 'size', 'twelve', 'later'])
  })

  test('are those registered for it, in that order, and a refused one is not among them', () => {
    expect(ids()).toEqual(['probe', 'frame', 'size'])
    expect(() => sceneTools.register('kit', 'note', tool('probe', 'switch'))).toThrow(/once/)
    expect(() => sceneTools.register('kit', 'note', tool('other', 'choice', { options: [] }))).toThrow(/2 to 12/)
    expect(() => sceneTools.register('kit', 'note', tool('other', 'choice', { options: Array.from({ length: 13 }, (_, i) => ({ id: `o${i}`, name: 'O' })) }))).toThrow(/2 to 12/)
    expect(ids()).toEqual(['probe', 'frame', 'size'])
    expect(sceneTools.of('kit', 'board')).toEqual([])
    expect(sceneTools.of('else', 'note')).toEqual([])
  })

  test("the toolkit's later change of what it registered changes nothing", () => {
    const def = tool('late', 'choice')
    sceneTools.register('kit', 'note', def)
    def.name = 'x'.repeat(100)
    def.options!.length = 0
    const kept = sceneTools.of('kit', 'note').at(-1)!.def
    expect(kept.name).toBe('late')
    expect(kept.options).toHaveLength(2)
  })

  test('a key that is dropped is none for its tool, and is logged once', () => {
    sceneTools.register('kit', 'note', tool('again', 'switch', { key: 'K' }))
    const keys = () => sceneTools.of('kit', 'note').map((one) => one.key)
    expect(keys()).toEqual(['K', undefined, undefined, undefined])
    keys()
    expect(warned.mock.calls.filter((call: unknown[]) => String(call[0]).includes('again'))).toHaveLength(1)
  })

  test('go with their toolkit, which hears first that its held tool is let go', () => {
    sceneTools.set(todo, 'probe', { active: true })
    heard = []
    sceneTools.remove('kit')
    expect(heard).toEqual(['probe todo off'])
    expect(sceneTools.held()).toBeNull()
    expect(ids()).toEqual([])
    // Registered again, as after a reload, nothing is as it was.
    sceneTools.register('kit', 'note', tool('frame', 'switch'))
    expect(active(todo, 'frame')).toBe(false)
  })
})

describe('a toolkit that goes', () => {
  test('leaves nothing held, even one whose changed takes its tool up again as it is let go', () => {
    sceneTools.register(
      'kit',
      'note',
      tool('sticky', 'hold', {
        changed: (state) => {
          if (!state.active) sceneTools.set(todo, 'sticky', { active: true })
        }
      })
    )
    sceneTools.set(todo, 'sticky', { active: true })
    sceneTools.remove('kit')
    expect(sceneTools.held()).toBeNull()
  })
})

describe('the icon', () => {
  const read = (path: string) => iconOf('kit', path, sceneTools.read)

  test('a good one is the file itself, as an address the window draws as a mask', async () => {
    expect(await read('icons/probe.svg')).toEqual({ url: `data:image/svg+xml,${encodeURIComponent(SVG)}` })
    expect(await read('./icons//probe.svg')).toHaveProperty('url')
  })

  test.each([
    ['one that is not there, as one that is no regular file or leads out', 'icons/none.svg', /could not be read/],
    ['a path that leads up', '../probe.svg', /path/],
    ['a whole path', '/icons/probe.svg', /path/],
    ['one that does not end in .svg', 'icons/probe.png', /path/]
  ])('%s is none', async (_what, path, why) => {
    expect(await read(path)).toEqual({ why: expect.stringMatching(why) })
  })

  test('one of 16 KB or more, or that is no SVG, is none', async () => {
    const of = (text: string) => iconOf('kit', 'a.svg', async () => new Response(text))
    expect(await of(SVG.padEnd(16 * 1024 - 1, ' '))).toHaveProperty('url')
    expect(await of(SVG.padEnd(16 * 1024, ' '))).toEqual({ why: expect.stringMatching(/16 KB/) })
    expect(await of('<html></html>')).toEqual({ why: expect.stringMatching(/SVG/) })
    expect(await iconOf('kit', 'a.svg', async () => Promise.reject(new Error('gone')))).toHaveProperty('why')
  })

  test('a tool with a bad icon is registered, without one, and the console is warned', async () => {
    sceneTools.register('kit', 'note', tool('blind', 'switch', { icon: 'icons/none.svg' }))
    await vi.waitFor(() => expect(warned.mock.calls.some((call: unknown[]) => /"blind".*drawn with its name/.test(String(call[0])))).toBe(true))
    expect(sceneTools.of('kit', 'note').at(-1)!.icon).toBeNull()
    await vi.waitFor(() => expect(sceneTools.of('kit', 'note')[0]!.icon).toMatch(/^data:image\/svg\+xml,/))
  })
})

describe('state', () => {
  test('is per item, and changed and those who listen hear each change, whoever made it, and no other', () => {
    const listened: boolean[] = []
    const stop = sceneTools.on(todo, 'frame', (state) => listened.push(state.active))
    sceneTools.set(todo, 'frame', { active: true })
    sceneTools.set(todo, 'frame', { active: true })
    expect(active(ideas, 'frame')).toBe(false)
    sceneTools.set(ideas, 'frame', { active: true })
    sceneTools.press(todo, 'frame')
    expect(heard).toEqual(['frame todo on', 'frame ideas on', 'frame todo off'])
    expect(listened).toEqual([true, false])
    stop()
    sceneTools.press(todo, 'frame')
    expect(listened).toEqual([true, false])
  })

  test('what is answered is a copy', () => {
    sceneTools.get(todo, 'frame').active = true
    expect(active(todo, 'frame')).toBe(false)
  })

  test("until one is taken, a choice's choice is its first option, for every item, and it is never answered without one", () => {
    for (const target of [todo, ideas, { ...todo, project: { ...PROJECT, id: 'p2' } }]) {
      expect(sceneTools.get(target, 'size')).toEqual({ active: false, choice: 'thin' })
    }
    for (const change of [{}, { active: false }, { choice: undefined }]) {
      sceneTools.set(todo, 'size', change)
      expect(sceneTools.get(todo, 'size')).toEqual({ active: false, choice: 'thin' })
    }
    sceneTools.set(todo, 'size', { choice: 'wide' })
    sceneTools.set(todo, 'size', { choice: undefined })
    expect(sceneTools.get(todo, 'size')).toEqual({ active: false, choice: 'wide' })
    expect(sceneTools.get(ideas, 'size')).toEqual({ active: false, choice: 'thin' })
  })

  test("a press takes a choice's next option, round again", () => {
    sceneTools.press(todo, 'size')
    expect(sceneTools.get(todo, 'size')).toEqual({ active: false, choice: 'wide' })
    sceneTools.press(todo, 'size')
    expect(heard).toEqual(['size todo off wide', 'size todo off thin'])
  })

  test('it throws for a tool there is not, and changes nothing for a change that is refused', () => {
    expect(() => sceneTools.get(todo, 'none')).toThrow(/no tool "none"/)
    expect(() => sceneTools.set(todo, 'size', { choice: 'huge' })).toThrow()
    expect(heard).toEqual([])
  })

  test('a listener or a changed that throws costs only itself', () => {
    sceneTools.register(
      'kit',
      'note',
      tool('broken', 'switch', {
        changed: () => {
          throw new Error('no')
        }
      })
    )
    const listened: boolean[] = []
    sceneTools.on(todo, 'broken', () => {
      throw new Error('no')
    })
    sceneTools.on(todo, 'broken', (state) => listened.push(state.active))
    sceneTools.set(todo, 'broken', { active: true })
    expect(listened).toEqual([true])
    expect(errors).toHaveBeenCalledTimes(2)
  })

  test('is not kept for another toolkit, kind or project of the same ids', () => {
    sceneTools.set(todo, 'frame', { active: true })
    expect(active({ ...todo, project: { ...PROJECT, id: 'p2' } }, 'frame')).toBe(false)
    expect(active(todo, 'frame')).toBe(true)
  })
})

describe('the one held tool', () => {
  beforeEach(() => {
    sceneTools.register('kit', 'note', tool('grab', 'hold'))
  })

  test('is one in the whole window: taking one up lets go of the other, which hears it first', () => {
    sceneTools.set(todo, 'probe', { active: true })
    sceneTools.set(todo, 'grab', { active: true })
    expect(heard).toEqual(['probe todo on', 'probe todo off', 'grab todo on'])
    expect([active(todo, 'probe'), active(todo, 'grab')]).toEqual([false, true])
    expect(sceneTools.held()).toEqual({ project: 'p1', item: 'todo', tool: 'grab' })
  })

  test("the person's press takes it up and puts it down", () => {
    sceneTools.press(todo, 'probe')
    expect(sceneTools.held()?.tool).toBe('probe')
    sceneTools.press(todo, 'probe')
    expect(sceneTools.held()).toBeNull()
    expect(heard).toEqual(['probe todo on', 'probe todo off'])
  })

  test('letting go says whether there was one', () => {
    expect(sceneTools.letGo()).toBe(false)
    sceneTools.set(todo, 'probe', { active: true })
    expect(sceneTools.letGo()).toBe(true)
    expect(heard.at(-1)).toBe('probe todo off')
    expect(active(todo, 'probe')).toBe(false)
  })

  test('a switch and a choice are not held, and stay as another tool is taken up', () => {
    sceneTools.set(todo, 'frame', { active: true })
    expect(sceneTools.held()).toBeNull()
    sceneTools.set(todo, 'probe', { active: true })
    sceneTools.letGo()
    expect(active(todo, 'frame')).toBe(true)
  })

  test("the pin and a toolkit's tool are never both in hand", () => {
    markActions.setTool('pin')
    sceneTools.set(todo, 'probe', { active: true })
    expect(markActions.tool()).toBe('none')
    markActions.setTool('pin')
    expect(sceneTools.held()).toBeNull()
    expect(heard.at(-1)).toBe('probe todo off')
  })

  test('a change of the item the person is on lets go, and the same item again does not', () => {
    sceneTools.set(todo, 'probe', { active: true })
    sceneTools.stand({ project: 'p1', item: 'todo' })
    expect(sceneTools.held()).not.toBeNull()
    sceneTools.stand({ project: 'p1', item: 'ideas' })
    expect(sceneTools.held()).toBeNull()
    sceneTools.stand({ project: 'p1', item: 'todo' })
    sceneTools.set(todo, 'probe', { active: true })
    sceneTools.stand(null)
    expect(sceneTools.held()).toBeNull()
    expect(heard).toEqual(['probe todo on', 'probe todo off', 'probe todo on', 'probe todo off'])
  })

  test('none is taken up for an item the person is not on, where nothing would show it held', () => {
    expect(() => sceneTools.set(ideas, 'probe', { active: true })).toThrow(/not on/)
    expect(sceneTools.held()).toBeNull()
    // Letting go of what is not held is nothing, and no fault.
    sceneTools.set(ideas, 'probe', { active: false })
    expect(heard).toEqual([])
  })

  test("is let go when the item's content is drawn no more, but not while it is being read or its scene goes", () => {
    sceneTools.set(todo, 'probe', { active: true })
    sceneTools.drawn('todo', [], true)
    sceneTools.drawn('todo', ['todo'], false)
    sceneTools.drawn('todo', [], true)
    expect(sceneTools.held()).not.toBeNull()
    sceneTools.drawn('todo', null)
    expect(sceneTools.held()).not.toBeNull()
    sceneTools.drawn('todo', ['todo'], false)
    sceneTools.drawn('todo', [], false)
    expect(sceneTools.held()).toBeNull()
  })

  test('a changed that takes the tool up again ends with it held, and each change heard in order', () => {
    let once = true
    sceneTools.register(
      'kit',
      'note',
      tool('sticky', 'hold', {
        changed: (state) => {
          heard.push(said('sticky', 'todo', state))
          if (!state.active && once) {
            once = false
            sceneTools.set(todo, 'sticky', { active: true })
          }
        }
      })
    )
    const listened: boolean[] = []
    sceneTools.on(todo, 'sticky', (state) => listened.push(state.active))
    sceneTools.set(todo, 'sticky', { active: true })
    sceneTools.set(todo, 'probe', { active: true })
    expect(listened).toEqual([true, false, true])
    expect(sceneTools.held()?.tool).toBe('sticky')
    expect(active(todo, 'probe')).toBe(false)
    expect(heard).toEqual(['sticky todo on', 'sticky todo off', 'probe todo on', 'probe todo off', 'sticky todo on'])
  })
})

describe('the item the person is on', () => {
  const at = (view: string, selected: string[] = [], toolkitPage: string | null = null) => itemInHand(view, toolkitPage, selected)

  test("is an item's on its page, whichever view of it", () => {
    expect(at('todo')).toBe('todo')
    expect(at('todo/text', ['ideas'])).toBe('todo')
  })

  test('is in the Assembly the selected one, when exactly one item is selected', () => {
    expect(at('assembly')).toBeNull()
    expect(at('assembly', ['todo'])).toBe('todo')
    expect(at('assembly', ['todo/title', 'todo/body'])).toBe('todo')
    expect(at('assembly', ['todo', 'ideas'])).toBeNull()
  })

  test('is none on the Map, the Export page, in Compare, and with the Toolkits room over the page', () => {
    for (const view of ['map', 'export', 'todo@1..2']) expect(at(view, ['todo'])).toBeNull()
    expect(at('todo', [], 'kit')).toBeNull()
  })

  test('follows where the person is and what they select, once connected', () => {
    actions.reset()
    navActions.reset()
    selectionActions.reset()
    actions.openProject(PROJECT)
    const off = connectSceneTools(null)
    try {
      navActions.go('assembly')
      selectionStore.setState({ selection: { refs: ['todo'], from: 'scene' } })
      sceneTools.press(todo, 'probe')
      expect(sceneTools.held()).not.toBeNull()
      selectionStore.setState({ selection: { refs: ['todo/title'], from: 'scene' } })
      expect(sceneTools.held()).not.toBeNull()
      selectionStore.setState({ selection: { refs: ['ideas'], from: 'agent' } })
      expect(sceneTools.held()).toBeNull()
      navActions.go('todo')
      sceneTools.press(todo, 'probe')
      actions.closeProject()
      expect(sceneTools.held()).toBeNull()
    } finally {
      off()
      actions.reset()
      navActions.reset()
      selectionActions.reset()
    }
  })

  test('Escape is left to a dialog that has the whole window, and lets go of nothing', () => {
    const target = new EventTarget()
    const off = connectSceneTools(target)
    vi.stubGlobal('document', { querySelector: () => ({}) })
    try {
      sceneTools.stand({ project: 'p1', item: 'todo' })
      sceneTools.set(todo, 'probe', { active: true })
      const e = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' })
      target.dispatchEvent(e)
      expect(e.defaultPrevented).toBe(false)
      expect(sceneTools.held()).not.toBeNull()
    } finally {
      vi.unstubAllGlobals()
      off()
    }
  })

  test('Escape lets go before anything else hears it, and only while a tool is held', () => {
    const target = new EventTarget()
    const off = connectSceneTools(target)
    const after: string[] = []
    target.addEventListener('keydown', () => after.push('heard'), true)
    const escape = (): Event => {
      const e = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' })
      target.dispatchEvent(e)
      return e
    }
    try {
      sceneTools.stand({ project: 'p1', item: 'todo' })
      sceneTools.set(todo, 'probe', { active: true })
      expect(escape().defaultPrevented).toBe(true)
      expect(sceneTools.held()).toBeNull()
      expect(after).toEqual([])
      expect(escape().defaultPrevented).toBe(false)
      expect(after).toEqual(['heard'])
    } finally {
      off()
    }
  })
})

describe('offers', () => {
  const tellsOf = (id: string, offer: Parameters<typeof sceneTools.offer>[2]): void => sceneTools.offer(todo, id, offer)
  // `offerOf` answers for the open project.
  beforeEach(() => {
    actions.reset()
    actions.openProject(PROJECT)
  })

  test('say nothing for a tool until the toolkit does, and give a copy; {} and null put the definition back', () => {
    expect(sceneTools.offerOf('todo', 'frame')).toBeNull()
    expect(sceneTools.standing(todo, 'frame')).toEqual({ shown: true, off: null })
    tellsOf('frame', { off: 'One layout.' })
    const said = sceneTools.offerOf('todo', 'frame')!
    expect(said).toEqual({ off: 'One layout.' })
    said.off = 'changed'
    expect(sceneTools.offerOf('todo', 'frame')).toEqual({ off: 'One layout.' })
    expect(sceneTools.offerOf('ideas', 'frame')).toBeNull()
    tellsOf('frame', {})
    expect(sceneTools.offerOf('todo', 'frame')).toBeNull()
    tellsOf('frame', { shown: false })
    tellsOf('frame', null)
    expect(sceneTools.offerOf('todo', 'frame')).toBeNull()
    expect(sceneTools.standing(todo, 'frame').shown).toBe(true)
  })

  test('a new offer takes the place of the one before whole, and what the window holds stays', () => {
    sceneTools.set(todo, 'size', { choice: 'wide' })
    tellsOf('size', { options: [{ id: 'wide', name: 'W' }, { id: 'more', name: 'M' }] })
    tellsOf('size', { off: 'Not now.' })
    expect(sceneTools.offerOf('todo', 'size')).toEqual({ off: 'Not now.' })
    expect(sceneTools.get(todo, 'size').choice).toBe('wide')
  })

  test('shown: false is not drawn, and set throws for it, a press does nothing', () => {
    tellsOf('frame', { shown: false })
    expect(sceneTools.standing(todo, 'frame')).toEqual({ shown: false, off: null })
    expect(() => sceneTools.set(todo, 'frame', { active: true })).toThrow(/not shown/)
    sceneTools.press(todo, 'frame')
    expect(active(todo, 'frame')).toBe(false)
  })

  test('off with words: set throws, a press and a key do nothing, and the words are kept; shown: false hides them', () => {
    tellsOf('frame', { off: 'This part has one layout.' })
    expect(sceneTools.standing(todo, 'frame')).toEqual({ shown: true, off: 'This part has one layout.' })
    expect(() => sceneTools.set(todo, 'frame', { active: true })).toThrow(/This part has one layout/)
    sceneTools.press(todo, 'frame')
    expect(active(todo, 'frame')).toBe(false)
    expect(heard).toEqual([])
    tellsOf('frame', { shown: false, off: 'unseen' })
    expect(sceneTools.standing(todo, 'frame').off).toBeNull()
  })

  test('an offer is for one item: another item has the tool as the definition says', () => {
    tellsOf('frame', { shown: false })
    expect(sceneTools.standing(ideas, 'frame').shown).toBe(true)
    sceneTools.set(ideas, 'frame', { active: true })
    expect(active(ideas, 'frame')).toBe(true)
  })

  test('hiding or turning off a held tool lets go of it, and a switch that is on goes off, each heard once by changed and on', () => {
    const listened: string[] = []
    sceneTools.on(todo, 'probe', (state) => listened.push(`probe ${state.active}`))
    sceneTools.on(todo, 'frame', (state) => listened.push(`frame ${state.active}`))
    sceneTools.set(todo, 'probe', { active: true })
    sceneTools.set(todo, 'frame', { active: true })
    heard = []
    listened.length = 0
    tellsOf('probe', { shown: false })
    tellsOf('frame', { off: 'Not here.' })
    expect(sceneTools.held()).toBeNull()
    expect(active(todo, 'probe')).toBe(false)
    expect(active(todo, 'frame')).toBe(false)
    expect(heard).toEqual(['probe todo off', 'frame todo off'])
    expect(listened).toEqual(['probe false', 'frame false'])
    // Said again, nothing more is told.
    tellsOf('probe', { shown: false })
    expect(heard).toHaveLength(2)
  })

  test('an offer that leaves a held tool usable leaves it held', () => {
    sceneTools.set(todo, 'probe', { active: true })
    heard = []
    tellsOf('probe', {})
    tellsOf('probe', null)
    expect(sceneTools.held()).toEqual({ project: 'p1', item: 'todo', tool: 'probe' })
    expect(heard).toEqual([])
    // The hold of another item is not let go by an offer for this one.
    sceneTools.offer(ideas, 'probe', { shown: false })
    expect(sceneTools.held()).not.toBeNull()
  })

  test("a choice has the offer's options, the first of them if its option is no longer offered, heard by changed and on", () => {
    sceneTools.set(todo, 'size', { choice: 'wide' })
    heard = []
    const listened: Array<string | undefined> = []
    sceneTools.on(todo, 'size', (state) => listened.push(state.choice))
    tellsOf('size', { options: [{ id: 'a', name: 'A' }, { id: 'wide', name: 'Wide' }, { id: 'c', name: 'C' }] })
    expect(sceneTools.get(todo, 'size')).toEqual({ active: false, choice: 'wide' })
    expect(heard).toEqual([])
    expect(sceneTools.standing(todo, 'size').options!.map((one) => one.id)).toEqual(['a', 'wide', 'c'])
    sceneTools.press(todo, 'size')
    expect(sceneTools.get(todo, 'size').choice).toBe('c')
    tellsOf('size', { options: [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }] })
    expect(sceneTools.get(todo, 'size')).toEqual({ active: false, choice: 'x' })
    expect(heard).toEqual(['size todo off c', 'size todo off x'])
    expect(listened).toEqual(['c', 'x'])
    expect(() => sceneTools.set(todo, 'size', { choice: 'thin' })).toThrow(/no option/)
    sceneTools.set(todo, 'size', { choice: 'y' })
    // The definition back: the choice is the first of its options again if its option is not there.
    tellsOf('size', null)
    expect(sceneTools.get(todo, 'size')).toEqual({ active: false, choice: 'thin' })
  })

  test('a choice with no options is not drawn until an offer gives it some, and has no choice in the meantime', () => {
    sceneTools.register('kit', 'note', tool('later', 'choice', { options: undefined }))
    expect(sceneTools.standing(todo, 'later').shown).toBe(false)
    expect(sceneTools.get(todo, 'later')).toEqual({ active: false })
    expect(() => sceneTools.set(todo, 'later', { choice: 'a' })).toThrow()
    tellsOf('later', { options: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] })
    expect(sceneTools.standing(todo, 'later').shown).toBe(true)
    expect(sceneTools.get(todo, 'later')).toEqual({ active: false, choice: 'a' })
    expect(heard).toContain('later todo off a')
    tellsOf('later', null)
    expect(sceneTools.standing(todo, 'later').shown).toBe(false)
    expect(sceneTools.get(todo, 'later')).toEqual({ active: false })
  })

  test.each([
    ['one option', 'size', { options: [{ id: 'a', name: 'A' }] }, /2 to 12/],
    ['options on a switch', 'frame', { options: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }, /choice/],
    ['shown: true', 'frame', { shown: true }, /shown/],
    ['words of 121 characters', 'frame', { off: 'x'.repeat(121) }, /off/]
  ])('%s throws, and changes nothing', (_what, id, offer, why) => {
    sceneTools.set(todo, 'size', { choice: 'wide' })
    sceneTools.set(todo, 'frame', { active: true })
    heard = []
    expect(() => sceneTools.offer(todo, id, offer as never)).toThrow(why)
    expect(sceneTools.offerOf('todo', id)).toBeNull()
    expect(heard).toEqual([])
    expect(active(todo, 'frame')).toBe(true)
  })

  test('it throws for a tool there is not', () => {
    expect(() => sceneTools.offer(todo, 'none', { shown: false })).toThrow(/no tool "none"/)
  })

  test('go with their toolkit, and are forgotten at a reset', () => {
    tellsOf('frame', { shown: false })
    sceneTools.remove('kit')
    sceneTools.register('kit', 'note', tool('frame', 'switch'))
    expect(sceneTools.standing(todo, 'frame').shown).toBe(true)
    expect(sceneTools.offerOf('todo', 'frame')).toBeNull()
  })

  test("a changed that throws, or that takes its tool up again, costs only itself while an offer lets go", () => {
    sceneTools.register('kit', 'note', tool('loud', 'hold', { changed: () => { throw new Error('loud') } }))
    sceneTools.set(todo, 'loud', { active: true })
    expect(() => tellsOf('loud', { off: 'Not now.' })).not.toThrow()
    expect(sceneTools.held()).toBeNull()
    expect(errors).toHaveBeenCalled()
  })
})
