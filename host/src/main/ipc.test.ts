import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import type { Config } from './known'
import { Notices } from './notices'
import { openedHolder } from './opened'
import type { ProjectBook } from './projectFile'
import { SelectionBook } from './selection'

const electron = vi.hoisted(() => ({ handled: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(), heard: new Map<string, (event: unknown, ...args: unknown[]) => unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => electron.handled.set(channel, listener),
    on: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => electron.heard.set(channel, listener)
  }
}))

import { registerIpc, type IpcDeps } from './ipc'

/** The IPC looks at no project's book. */
/** What a project's file waits for as it is read: a test that holds an opening in its turn sets it. */
let bookGate: Promise<void> = Promise.resolve()
const noBook = async (): Promise<ProjectBook> => {
  await bookGate
  return {} as ProjectBook
}
const frame = {}
const sent: Array<[string, unknown]> = []
const win = {
  isDestroyed: () => false,
  isMaximized: () => false,
  minimize: vi.fn(),
  maximize: vi.fn(),
  unmaximize: vi.fn(),
  close: vi.fn(),
  webContents: { mainFrame: frame, isDestroyed: () => false, send: (channel: string, message: unknown) => sent.push([channel, message]) }
}
const ours = { sender: win.webContents, senderFrame: frame }

let config: Config
let showTheme: Mock<IpcDeps['showTheme']>
let root: string
let deps: IpcDeps
let listeners: Map<string, (m: any) => void>
let sessions: Record<string, ReturnType<typeof vi.fn>>
let trust: { accept: Mock<(dir: string) => Promise<void>> }
let picked: string | null
let notices: Notices
/** What main does for the scene, and what it was given to tell the window by. */
let scene: { content: ReturnType<typeof vi.fn>; onChanged: ReturnType<typeof vi.fn>; changed?: (change: unknown) => void }
let selection: SelectionBook
let pinOnRef: ReturnType<typeof vi.fn>
let views: Record<string, ReturnType<typeof vi.fn>>
let marks: Record<'list' | 'add' | 'edit' | 'resolve' | 'onChange', ReturnType<typeof vi.fn>>
let marksChanged: (projectId: string, all: unknown[]) => void
/** What main does for the brief, and what it was given to tell the window by. */
let briefDeskFake: Record<string, ReturnType<typeof vi.fn>>
let briefChanged: (m: unknown) => void
let linksChanged: (m: unknown) => void
let toolkits: Record<string, ReturnType<typeof vi.fn>>
/** What main does between a toolkit's two sides, and what it was given to tell the window by. */
let uiCalls: { call: ReturnType<typeof vi.fn>; onSend: ReturnType<typeof vi.fn>; sent?: (message: unknown) => void }
let projectToolkits: Record<string, ReturnType<typeof vi.fn>>
let items: Record<string, ReturnType<typeof vi.fn>>
let itemsChanged: () => void
let itemsShown: () => void
/** What the desk was given to tell the window by. */
let desk: { change?: () => void; ask?: (question: unknown) => void; line?: (line: unknown) => void; download?: (now: unknown) => void }
let compare: ReturnType<typeof vi.fn>
let goBack: { plan: ReturnType<typeof vi.fn>; go: ReturnType<typeof vi.fn> }
let resolveShow: ReturnType<typeof vi.fn>
let placeBeside: Mock<IpcDeps['placeBeside']>
let itemRemoval: { removal: Mock<(project: unknown, id: string) => unknown>; remove: Mock<(project: unknown, id: string, who: unknown) => Promise<void>> }
let createForItem: Mock<IpcDeps['createFor']>
let newItem: Mock<IpcDeps['newItem']>
let builds: { latest: ReturnType<typeof vi.fn>; versionOf: ReturnType<typeof vi.fn>; whereOf: ReturnType<typeof vi.fn>; states: ReturnType<typeof vi.fn>; request: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn>; onChange: ReturnType<typeof vi.fn>; changed?: (state: unknown) => void; awayBuilds: ReturnType<typeof vi.fn>; onAway: ReturnType<typeof vi.fn>; awayChanged?: () => void }

let jobs: { running: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn>; onChange: ReturnType<typeof vi.fn> }
let jobsChanged: (projectId: string) => void
let startNew: Mock<IpcDeps['createWith']>
let revealed: Mock<IpcDeps['reveal']>
let trashed: Mock<IpcDeps['trash']>
let picturesChanged: (m: unknown) => void

const ask = async(channel: string, ...args: unknown[]): Promise<any> => electron.handled.get(channel)!(ours, ...args)
const tell = (channel: string, ...args: unknown[]): void => void electron.heard.get(channel)!(ours, ...args)

beforeEach(async () => {
  electron.handled.clear()
  electron.heard.clear()
  sent.length = 0
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-ipc-')))
  config = { projects: [], theme: 'system' }
  showTheme = vi.fn()
  picked = null
  listeners = new Map()
  sessions = {
    on: vi.fn((event: string, cb: (m: any) => void) => listeners.set(event, cb)),
    current: vi.fn(() => null),
    resumable: vi.fn(() => true),
    start: vi.fn(async () => ({ sessionId: 's1', status: 'starting' })),
    stop: vi.fn(async () => {}),
    history: vi.fn(() => undefined),
    send: vi.fn(async () => {}),
    answer: vi.fn(),
    interrupt: vi.fn(async () => {}),
    setModel: vi.fn(async () => {}),
    setMode: vi.fn(async () => {}),
    setEffort: vi.fn(async () => {}),
    usage: vi.fn(async () => ({ rows: [], median: 1 }))
  }
  desk = {}
  scene = {
    content: vi.fn(async () => ({ ok: false, problem: 'there is nothing to draw yet' })),
    onChanged: vi.fn((cb: (change: unknown) => void) => void (scene.changed = cb))
  }
  projectToolkits = { list: vi.fn(async () => [{ id: 'kit', on: true }]), set: vi.fn(async () => ({ restart: true })) }
  toolkits = {
    list: vi.fn(async () => [{ id: 'kit' }]),
    check: vi.fn(async () => {}),
    action: vi.fn(),
    cancelAction: vi.fn(),
    onActionLine: vi.fn((cb: (line: unknown) => void) => void (desk.line = cb)),
    add: vi.fn(async () => ({ ok: true, id: 'kit' })),
    addFrom: vi.fn(async () => ({ ok: true, id: 'kit' })),
    remove: vi.fn(async () => {}),
    removeOther: vi.fn(async () => {}),
    onChange: vi.fn((cb: () => void) => void (desk.change = cb)),
    onAsk: vi.fn((cb: (question: unknown) => void) => void (desk.ask = cb)),
    onDownload: vi.fn((cb: (now: unknown) => void) => void (desk.download = cb)),
    cancelDownload: vi.fn(),
    answer: vi.fn(),
    uiState: vi.fn()
  }
  uiCalls = {
    call: vi.fn(async () => ({ ok: true, value: 'read' })),
    onSend: vi.fn((cb: (m: unknown) => void) => void (uiCalls.sent = cb))
  }
  items = {
    list: vi.fn(async () => [{ id: 'todo' }]),
    makeable: vi.fn(() => [{ kind: 'note' }]),
    create: vi.fn(async () => ({ id: 'todo' })),
    onChange: vi.fn((cb: () => void) => ((itemsChanged = cb), () => {})),
    onShown: vi.fn((cb: () => void) => ((itemsShown = cb), () => {}))
  }
  marks = {
    list: vi.fn(() => [{ id: '1' }]),
    add: vi.fn(async () => ({ id: '2' })),
    edit: vi.fn(async () => ({ id: '2' })),
    resolve: vi.fn(async () => ({ id: '2' })),
    onChange: vi.fn((cb: (projectId: string, all: unknown[]) => void) => ((marksChanged = cb), () => {}))
  }
  trust = { accept: vi.fn<(dir: string) => Promise<void>>(async () => {}) }
  briefDeskFake = Object.fromEntries(
    ['list', 'state', 'add', 'edit', 'remove', 'adopt', 'move', 'answer', 'chosen', 'addReferences', 'checkAgain', 'links', 'addLink', 'editLink', 'removal', 'removeLink'].map((name) => [name, vi.fn(() => name)])
  )
  briefDeskFake.onChange = vi.fn((cb: (m: unknown) => void) => ((briefChanged = cb), () => {}))
  briefDeskFake.onLinks = vi.fn((cb: (m: unknown) => void) => ((linksChanged = cb), () => {}))
  builds = {
    states: vi.fn((id: string) => (id ? [{ item: 'box' }] : [])),
    latest: vi.fn(() => []),
    versionOf: vi.fn(),
    whereOf: vi.fn(),
    request: vi.fn(),
    cancel: vi.fn(),
    onChange: vi.fn((cb: (state: unknown) => void) => void (builds.changed = cb)),
    awayBuilds: vi.fn(() => []),
    onAway: vi.fn((cb: () => void) => void (builds.awayChanged = cb))
  }
  compare = vi.fn(async () => ({ ok: false, problem: 'none' }))
  jobs = {
    running: vi.fn((id: string) => (id ? [{ item: 'box' }] : [])),
    cancel: vi.fn(),
    onChange: vi.fn((cb: (projectId: string) => void) => ((jobsChanged = cb), () => {}))
  }
  resolveShow = vi.fn(async () => ({ request: { view: 'todo', ref: null, how: 'select' } }))
  deps = {
    resolveShow: resolveShow as unknown as IpcDeps['resolveShow'],
    builds: builds as unknown as IpcDeps['builds'],
    jobs: jobs as unknown as IpcDeps['jobs'],
    compare: compare as unknown as IpcDeps['compare'],
    goBack: (goBack = { plan: vi.fn(async () => ({})), go: vi.fn(async () => ({ ok: true })) }) as unknown as IpcDeps['goBack'],
    opened: openedHolder({ openBook: noBook, beforeClose: async () => {} }),
    config: { read: () => config, save: async (next) => void (config = next) },
    items: items as unknown as IpcDeps['items'],
    newItem: (newItem = vi.fn<IpcDeps['newItem']>(async (_project, { id }) => ({ id }))),
    placeBeside: (placeBeside = vi.fn<IpcDeps['placeBeside']>(async () => {})),
    itemRemoval: (itemRemoval = { removal: vi.fn(() => ({ links: 1, entries: 2, claudes: 0 })), remove: vi.fn(async () => {}) }) as unknown as IpcDeps['itemRemoval'],
    createFor: (createForItem = vi.fn<IpcDeps['createFor']>(async () => ({ id: 'note-1' }))),
    sessions: sessions as unknown as IpcDeps['sessions'],
    trust,
    models: { list: async () => [{ value: 'opus', displayName: 'Opus' }] },
    window: () => win as unknown as ReturnType<IpcDeps['window']>,
    pickFolder: async () => picked,
    showTheme,
    hostReady: async () => ({ claude: true, agentReplaced: false }),
    toolkits: toolkits as unknown as IpcDeps['toolkits'],
    projectToolkits: projectToolkits as unknown as IpcDeps['projectToolkits'],
    uiCalls: uiCalls as unknown as IpcDeps['uiCalls'],
    notices: (notices = new Notices(() => {})),
    scene: scene as unknown as IpcDeps['scene'],
    // The open project has one item, `box`.
    selection: (selection = new SelectionBook({ items: (id) => (deps.opened.project()?.id === id ? ['box'] : null) })),
    selectionSaid: async (id: string) => ({ entries: selection.get(id).refs.map((ref) => ({ ref })), more: 0 }),
    views: (views = { takeAnswer: vi.fn(), takeHeard: vi.fn(), tellLooking: vi.fn(), selectShown: vi.fn(() => ({ ok: true })) }) as unknown as IpcDeps['views'],
    marks: marks as unknown as IpcDeps['marks'],
    pinOnRef: (pinOnRef = vi.fn(async () => ({ id: '9' }))) as unknown as IpcDeps['pinOnRef'],
    brief: briefDeskFake as unknown as IpcDeps['brief'],
    createWith: (startNew = vi.fn<IpcDeps['createWith']>()),
    pictures: { list: async (id) => ({ [id]: 'v1' }), onChange: (cb) => ((picturesChanged = cb as (m: unknown) => void), () => {}) },
    // What its channels do is held by the tests of `exports/`.
    exports: { store: { onChange: () => () => {} }, saved: { onChange: () => () => {} }, exporter: { onChange: () => () => {} }, onBuild: () => {}, reveal: () => {} } as unknown as IpcDeps['exports'],
    // Their channels are in files of their own: here they only have to be there.
    shelf: { onChange: () => () => {}, onPreviewsAgain: () => () => {} } as unknown as IpcDeps['shelf'],
    library: { onChange: () => () => {} } as unknown as IpcDeps['library'],
    folders: { onChange: () => () => {} } as unknown as IpcDeps['folders'],
    sizes: {} as IpcDeps['sizes'],
    rename: async (_dir, name) => {
      if (name === '') throw new Error('Give the project a name.')
    },
    reveal: (revealed = vi.fn<IpcDeps['reveal']>()),
    trash: (trashed = vi.fn<IpcDeps['trash']>(async () => {})),
    underTest: false
  }
  registerIpc(deps)
})

afterEach(() => rm(root, { recursive: true, force: true }))

const folder = async (name: string): Promise<string> => {
  const dir = join(root, name)
  await mkdir(dir)
  return dir
}

describe('who is heard', () => {
  it("is the main frame of MOLDA's window and nothing else", async () => {
    const other = { sender: {}, senderFrame: frame }
    expect(() => electron.handled.get('projects:known')!(other)).toThrow('not heard')
    expect(() => electron.handled.get('projects:known')!({ sender: win.webContents, senderFrame: {} })).toThrow('not heard')
    electron.heard.get('window:close')!(other)
    expect(win.close).not.toHaveBeenCalled()
    tell('window:close')
    expect(win.close).toHaveBeenCalled()
  })
})

describe('the brief and the links', () => {
  it('are asked of their desk, with what the window named, and their changes are told', async () => {
    const calls: Array<[string, string, unknown[]]> = [
      ['brief:list', 'list', ['p']], ['brief:state', 'state', ['p']], ['brief:add', 'add', ['p', { text: 'x' }]],
      ['brief:edit', 'edit', ['p', 'E1', { text: 'y' }]], ['brief:remove', 'remove', ['p', 'E1']], ['brief:adopt', 'adopt', ['p', 'E1']],
      ['brief:move', 'move', ['p', 'E1', { on: 'project' }]], ['brief:answer', 'answer', ['/work/lamp', 'E1', 'One']],
      ['brief:chosen', 'chosen', ['s1', 'r1']], ['brief:addReferences', 'addReferences', ['p', { on: 'project' }, ['/work/a.png']]],
      ['brief:checkAgain', 'checkAgain', ['p']], ['links:list', 'links', ['p']], ['links:add', 'addLink', ['p', { a: 'a' }]],
      ['links:edit', 'editLink', ['p', 'a-b', 'holds']], ['links:removal', 'removal', ['p', 'a-b']], ['links:remove', 'removeLink', ['p', 'a-b']]
    ]
    for (const [channel, method, args] of calls) {
      expect(await ask(channel, ...args)).toBe(method)
      expect(briefDeskFake[method]).toHaveBeenCalledWith(...args)
    }
    sent.length = 0
    briefChanged({ projectId: 'p', entries: [] })
    linksChanged({ projectId: 'p', links: [] })
    expect(sent).toEqual([['brief:change', { projectId: 'p', entries: [] }], ['links:change', { projectId: 'p', links: [] }]])
  })
})

describe('the model and effort kept for new chats', () => {
  it('are none until one is chosen, and kept in the config when the chat or the start screen chooses', async () => {
    expect(await ask('chat:choice')).toEqual({})
    await ask('chat:setModel', 's1', 'opus')
    await ask('chat:setEffort', 's1', 'low')
    expect(config).toMatchObject({ agentModel: 'opus', agentEffort: 'low' })
    expect(await ask('chat:choice')).toEqual({ model: 'opus', effort: 'low' })
    await ask('chat:setChoice', { model: 'haiku' })
    expect(await ask('chat:choice')).toEqual({ model: 'haiku', effort: 'low' })
    await ask('chat:setChoice', { effort: null })
    expect(await ask('chat:choice')).toEqual({ model: 'haiku' })
    expect(config.theme).toBe('system')
  })

  it('are not kept when the CLI refuses the choice, or it is no model', async () => {
    sessions.setModel!.mockRejectedValueOnce(new Error('no'))
    await expect(ask('chat:setModel', 's1', 'opus')).rejects.toThrow('no')
    await expect(ask('chat:setChoice', { model: '--bare' })).rejects.toThrow()
    expect(config.agentModel).toBeUndefined()
  })
})

describe('the theme', () => {
  it('is the one in the config', async () => {
    expect(await ask('theme:get')).toBe('system')
    config = { ...config, theme: 'dark' }
    expect(await ask('theme:get')).toBe('dark')
  })

  it('is shown at once and saved', async () => {
    await ask('theme:set', 'light')
    expect(showTheme).toHaveBeenCalledWith('light')
    expect(config.theme).toBe('light')
  })

  it('is none of the three: refused, and nothing is shown or saved', async () => {
    await expect(ask('theme:set', 'sepia')).rejects.toThrow('That is not a theme')
    expect(showTheme).not.toHaveBeenCalled()
    expect(config.theme).toBe('system')
  })

  it('stays as it is when a project is opened, closed and forgotten', async () => {
    await ask('theme:set', 'dark')
    const dir = await folder('kept')
    await ask('projects:open', dir)
    expect(config.theme).toBe('dark')
    await ask('projects:close')
    expect(config.theme).toBe('dark')
    await ask('projects:forget', dir)
    expect(config).toEqual({ projects: [], theme: 'dark' })
  })
})

describe('renaming a project', () => {
  it('answers that it is done, or why not in its words', async () => {
    expect(await ask('projects:rename', '/w/lamp', 'Desk lamp')).toEqual({ ok: true })
    expect(await ask('projects:rename', '/w/lamp', '')).toEqual({ ok: false, problem: 'Give the project a name.' })
  })
})

describe("the chat's width", () => {
  it("is the one in the config, null while the person has chosen none", async () => {
    expect(await ask('layout:chatWidth')).toBeNull()
    config = { ...config, chatWidth: 460 }
    expect(await ask('layout:chatWidth')).toBe(460)
  })

  it('is saved, and null takes it out for the default', async () => {
    await ask('layout:setChatWidth', 460)
    expect(config).toEqual({ projects: [], theme: 'system', chatWidth: 460 })
    await ask('layout:setChatWidth', null)
    expect(config).toEqual({ projects: [], theme: 'system' })
    expect(config).not.toHaveProperty('chatWidth')
  })

  it.each([12, 100_000, 460.5, '460', undefined])('is not %j: refused, and nothing is saved', async (width) => {
    await expect(ask('layout:setChatWidth', width)).rejects.toThrow('That is not a width of the chat')
    expect(config).toEqual({ projects: [], theme: 'system' })
  })

  it('stays as it is when a project is opened, closed and forgotten, and when the theme is set', async () => {
    await ask('layout:setChatWidth', 460)
    const dir = await folder('wide')
    await ask('projects:open', dir)
    await ask('theme:set', 'dark')
    expect(config.chatWidth).toBe(460)
    await ask('projects:close')
    expect(config.chatWidth).toBe(460)
    await ask('projects:forget', dir)
    expect(config).toEqual({ projects: [], theme: 'dark', chatWidth: 460 })
  })
})

describe("a known project's card menu", () => {
  const OPENED = '2026-01-01T00:00:00.000Z'
  let lamp: { dir: string; openedAt: string }
  let box: { dir: string; openedAt: string }
  beforeEach(async () => {
    lamp = { dir: await folder('lamp'), openedAt: OPENED }
    box = { dir: await folder('box'), openedAt: OPENED }
    config = { ...config, projects: [lamp, box], last: lamp.dir }
  })

  it('archives a project and puts it back, of that one alone, and the file has no key for one that is back', async () => {
    await ask('projects:archive', lamp.dir, true)
    expect(config.projects).toEqual([{ ...lamp, archived: true }, box])
    expect((await ask('projects:known')).map((one: { archived: boolean }) => one.archived)).toEqual([true, false])
    await ask('projects:archive', lamp.dir, false)
    expect(config.projects).toEqual([lamp, box])
    expect(config.projects[0]).not.toHaveProperty('archived')
  })

  it('does not put a folder that is not known on the list by archiving it, and takes only a true or a false', async () => {
    await ask('projects:archive', join(root, 'gone'), true)
    expect(config.projects).toEqual([lamp, box])
    await expect(ask('projects:archive', lamp.dir, 'yes')).rejects.toThrow('Say whether to archive it or put it back.')
    expect(config.projects).toEqual([lamp, box])
  })

  it('keeps archived when other keys are saved, and opening the project puts it back on the wall', async () => {
    await ask('projects:archive', box.dir, true)
    await ask('theme:set', 'dark')
    await ask('layout:setChatWidth', 460)
    await ask('layout:setMapZoom', box.dir, 0.5)
    expect(config.projects.find((one) => one.dir === box.dir)).toEqual({ ...box, archived: true, zoom: 0.5 })
    await ask('projects:open', box.dir)
    const entry = config.projects.find((one) => one.dir === box.dir)
    expect(entry).toMatchObject({ zoom: 0.5 })
    expect(entry).not.toHaveProperty('archived')
  })

  it('shows a known folder in the file manager, and no other', async () => {
    await ask('projects:reveal', box.dir)
    expect(revealed).toHaveBeenCalledWith(box.dir)
    revealed.mockClear()
    await ask('projects:reveal', join(root, 'gone'))
    expect(revealed).not.toHaveBeenCalled()
  })

  it('moves a known folder to the Trash and takes it off the list, and out of last', async () => {
    expect(await ask('projects:trash', lamp.dir)).toEqual({ ok: true })
    expect(trashed).toHaveBeenCalledWith(lamp.dir)
    expect(config.projects).toEqual([box])
    expect(config).not.toHaveProperty('last')
  })

  it('refuses to move a project whose long build goes on to the Trash, naming the item', async () => {
    builds.awayBuilds.mockReturnValue([{ projectId: 'p', dir: lamp.dir, project: 'lamp', item: 'solve', number: 1, startedAt: '2026-12-14T10:00:00.000Z' }])
    expect(await ask('projects:trash', lamp.dir)).toEqual({ ok: false, problem: expect.stringMatching(/^solve is still building in lamp\./) })
    expect(trashed).not.toHaveBeenCalled()
    expect(config.projects).toContainEqual(lamp)
  })

  it('keeps last while the project it names is still listed', async () => {
    expect(await ask('projects:trash', box.dir)).toEqual({ ok: true })
    expect(config).toMatchObject({ projects: [lamp], last: lamp.dir })
  })

  it('refuses in words a folder that is not known, a link, and the open project, and takes nothing off the list', async () => {
    const stranger = await folder('stranger')
    expect(await ask('projects:trash', stranger)).toEqual({ ok: false, problem: `${stranger} is no project MOLDA knows.` })
    // Another name of a known folder is no project, even where it leads to one.
    const other = join(root, 'other-name')
    await symlink(lamp.dir, other)
    expect(await ask('projects:trash', other)).toEqual({ ok: false, problem: `${other} is no project MOLDA knows.` })
    await ask('projects:open', lamp.dir)
    expect(await ask('projects:trash', lamp.dir)).toEqual({ ok: false, problem: `Close lamp before moving ${lamp.dir} to the Trash.` })
    expect(trashed).not.toHaveBeenCalled()
    expect(config.projects.map((one) => one.dir).sort()).toEqual([box.dir, lamp.dir])
  })

  it('waits for a project that is being opened, and then refuses it as the open one', async () => {
    let finish!: () => void
    bookGate = new Promise<void>((resolve) => (finish = resolve))
    const opening = ask('projects:open', lamp.dir)
    const trashing = ask('projects:trash', lamp.dir)
    finish()
    await opening
    bookGate = Promise.resolve()
    expect(await trashing).toEqual({ ok: false, problem: `Close lamp before moving ${lamp.dir} to the Trash.` })
    expect(trashed).not.toHaveBeenCalled()
    expect(config.projects).toHaveLength(2)
  })

  it('answers the problem and changes nothing where the Trash cannot take the folder', async () => {
    trashed.mockRejectedValueOnce(new Error('no Trash here'))
    expect(await ask('projects:trash', box.dir)).toEqual({ ok: false, problem: `The Trash could not take ${box.dir}: no Trash here` })
    expect(config.projects).toEqual([lamp, box])
  })
})

describe("the Map's zoom", () => {
  const OPENED = '2026-01-01T00:00:00.000Z'
  const lamp = { dir: '/w/lamp', openedAt: OPENED }
  const box = { dir: '/w/box', openedAt: OPENED }
  beforeEach(() => {
    config = { ...config, projects: [lamp, box] }
  })

  it('is kept beside the known project, of that one alone, and 100 % leaves the config', async () => {
    expect(await ask('layout:mapZoom', '/w/lamp')).toBeNull()
    await ask('layout:setMapZoom', '/w/lamp', 0.56)
    expect(config.projects).toEqual([{ ...lamp, zoom: 0.56 }, box])
    expect(await ask('layout:mapZoom', '/w/lamp')).toBe(0.56)
    expect(await ask('layout:mapZoom', '/w/box')).toBeNull()
    await ask('layout:setMapZoom', '/w/lamp', 1)
    expect(config.projects).toEqual([lamp, box])
  })

  it('of a folder that is not known is neither kept nor makes it known', async () => {
    await ask('layout:setMapZoom', '/w/gone', 0.5)
    expect(config.projects).toEqual([lamp, box])
    expect(await ask('layout:mapZoom', '/w/gone')).toBeNull()
  })

  it.each([0.1, 1.6, NaN, '0.5', undefined, null])('is not %j: refused, and nothing is saved', async (zoom) => {
    await expect(ask('layout:setMapZoom', '/w/lamp', zoom)).rejects.toThrow('That is not a zoom of the Map')
    expect(config.projects).toEqual([lamp, box])
  })
})

describe("an item's columns", () => {
  it('are as the config has them, and as the app has them until the person chooses', async () => {
    expect(await ask('layout:columns')).toEqual({ panelsWidth: null, foldedPanels: [], applies: null, openStrips: [] })
    config = { ...config, panelsWidth: 300, foldedPanels: ['example/note/lines'], applies: 'open', openStrips: ['example/note'] }
    expect(await ask('layout:columns')).toEqual({ panelsWidth: 300, foldedPanels: ['example/note/lines'], applies: 'open', openStrips: ['example/note'] })
  })

  it('keep which kinds of item have their strip of builds open, and one folded again leaves the config', async () => {
    await ask('layout:setStripOpen', 'example/note', true)
    await ask('layout:setStripOpen', 'copy/copy', true)
    await ask('layout:setStripOpen', 'example/note', true)
    expect(config.openStrips).toEqual(['copy/copy', 'example/note'])
    await ask('layout:setStripOpen', 'copy/copy', false)
    await ask('layout:setStripOpen', 'example/note', false)
    expect(config).toEqual({ projects: [], theme: 'system' })
  })

  it('keep the newest 200 open strips', async () => {
    for (let n = 0; n < 201; n++) await ask('layout:setStripOpen', `a/k${n}`, true)
    expect(config.openStrips).toHaveLength(200)
    expect(config.openStrips![0]).toBe('a/k1')
  })

  it('are saved, each by itself, and what goes back to the default leaves the config', async () => {
    await ask('layout:setPanelsWidth', 300)
    await ask('layout:setPanelFolded', 'example/note/lines', true)
    await ask('layout:setPanelFolded', 'example/note/words', true)
    await ask('layout:setPanelFolded', 'example/note/lines', true)
    await ask('layout:setApplies', 'folded')
    expect(config).toEqual({ projects: [], theme: 'system', panelsWidth: 300, foldedPanels: ['example/note/words', 'example/note/lines'], applies: 'folded' })
    await ask('layout:setPanelsWidth', null)
    await ask('layout:setPanelFolded', 'example/note/words', false)
    await ask('layout:setPanelFolded', 'example/note/lines', false)
    await ask('layout:setApplies', null)
    expect(config).toEqual({ projects: [], theme: 'system' })
  })

  it('keep the newest 200 folded panels', async () => {
    for (let n = 0; n < 201; n++) await ask('layout:setPanelFolded', `a/b/c${n}`, true)
    expect(config.foldedPanels).toHaveLength(200)
    expect(config.foldedPanels![0]).toBe('a/b/c1')
  })

  it.each([
    ['layout:setPanelsWidth', [12], 'That is not a width of the panels'],
    ['layout:setPanelsWidth', [undefined], 'That is not a width of the panels'],
    ['layout:setPanelFolded', ['lines', true], 'That is not a panel'],
    ['layout:setPanelFolded', ['a/b/c', 'yes'], 'That is not a panel'],
    ['layout:setApplies', ['shut'], 'That is not a way to show what applies'],
    ['layout:setStripOpen', ['note', true], 'That is not a strip'],
    ['layout:setStripOpen', ['a/b', 'yes'], 'That is not a strip']
  ])('refuse %s of %j, and save nothing', async (channel, args, why) => {
    await expect(ask(channel, ...args)).rejects.toThrow(why)
    expect(config).toEqual({ projects: [], theme: 'system' })
  })
})

describe('how a 3D view draws', () => {
  it('is as the config has it, and as the app draws until the person chooses', async () => {
    expect(await ask('layout:display')).toEqual({ ground: 'floor', style: 'edges', others: 'ghosts' })
    config = { ...config, display: { style: 'shaded' } }
    expect(await ask('layout:display')).toEqual({ ground: 'floor', style: 'shaded', others: 'ghosts' })
  })

  it('keeps only what differs from the app\'s, and nothing once all is as the app draws', async () => {
    await ask('layout:setDisplay', { ground: 'plain', style: 'edges', others: 'ghosts' })
    expect(config).toEqual({ projects: [], theme: 'system', display: { ground: 'plain' } })
    await ask('layout:setDisplay', { ground: 'floor', style: 'edges', others: 'ghosts' })
    expect(config).toEqual({ projects: [], theme: 'system' })
  })

  it('stays when another choice of the window is kept', async () => {
    await ask('layout:setDisplay', { ground: 'pattern', style: 'wireframe', others: 'hidden' })
    await ask('layout:setPanelsWidth', 300)
    await ask('layout:setChatWidth', 460)
    await ask('layout:setApplies', 'folded')
    expect(config.display).toEqual({ ground: 'pattern', style: 'wireframe', others: 'hidden' })
  })

  it.each([undefined, null, 'plain', { ground: 'plain' }, { ground: 'x', style: 'edges', others: 'ghosts' }])('is not %j: refused, and nothing is saved', async (display) => {
    await expect(ask('layout:setDisplay', display)).rejects.toThrow('That is not a way to draw a view')
    expect(config).toEqual({ projects: [], theme: 'system' })
  })
})

describe('the window controls', () => {
  it('minimise, maximise and put back', () => {
    tell('window:minimize')
    expect(win.minimize).toHaveBeenCalled()
    tell('window:toggleMaximize')
    expect(win.maximize).toHaveBeenCalled()
    win.isMaximized = () => true
    tell('window:toggleMaximize')
    expect(win.unmaximize).toHaveBeenCalled()
    win.isMaximized = () => false
  })
})

describe('the projects', () => {
  it('opens a folder, remembers it as the last, and tells the window', async () => {
    const dir = await folder('lamp')
    const result = await ask('projects:open', dir)
    expect(result).toMatchObject({ ok: true, project: { dir, name: 'lamp' } })
    expect(config.last).toBe(dir)
    expect(config.projects.map((p) => p.dir)).toEqual([dir])
    expect(sent).toContainEqual(['projects:change', result.project])
    expect(await ask('projects:current')).toEqual(result.project)
    expect(await ask('projects:known')).toMatchObject([{ dir, name: 'lamp', missing: false }])
  })

  it("answers a folder that is refused with the refusal's words, and remembers nothing", async () => {
    const file = join(root, 'notes.txt')
    await writeFile(file, 'x')
    const result = await ask('projects:open', file)
    expect(result).toEqual({ ok: false, problem: `MOLDA cannot open ${file} as a project: it is a file, not a folder.` })
    expect(config.projects).toEqual([])
    expect(sent).toEqual([])
  })

  it('closes the project, and does not open it again at the next start', async () => {
    const dir = await folder('lamp')
    await ask('projects:open', dir)
    await ask('projects:close')
    expect(await ask('projects:current')).toBeNull()
    expect(config.last).toBeUndefined()
    expect(config.projects.map((p) => p.dir)).toEqual([dir])
    expect(sent.at(-1)).toEqual(['projects:change', null])
  })

  it('makes a new project with what the window gave, or says why it could not', async () => {
    const spec = { parent: root, name: 'lamp', words: 'A lamp', toolkits: [], files: [] }
    const project = { id: 'p1', dir: join(root, 'lamp'), name: 'lamp' }
    startNew.mockResolvedValueOnce(project)
    expect(await ask('projects:createWith', spec)).toEqual({ ok: true, project })
    expect(startNew).toHaveBeenCalledWith(spec)
    startNew.mockRejectedValueOnce(new Error('Say what you are making.'))
    expect(await ask('projects:createWith', spec)).toEqual({ ok: false, problem: 'Say what you are making.' })
  })

  it('answers a summary for each project it knows, in their order', async () => {
    const [lamp, kite] = [await folder('lamp'), await folder('kite')]
    await writeFile(join(kite, 'molda.json'), JSON.stringify({ format: 1, name: 'kite', toolkits: ['kit'], items: [] }))
    config = { projects: [lamp, kite].map((dir) => ({ dir, openedAt: '2026-01-01T00:00:00.000Z' })), theme: 'system' }
    expect(await ask('projects:summaries')).toEqual([
      { dir: lamp, toolkits: [], items: 0, waiting: [], lastBuild: null, picture: null },
      { dir: kite, toolkits: ['kit'], items: 0, waiting: [], lastBuild: null, picture: null }
    ])
  })

  it('tells the window of the pictures that are there, and of each one that is taken', async () => {
    expect(await ask('pictures:list', 'p')).toEqual({ p: 'v1' })
    sent.length = 0
    picturesChanged({ projectId: 'p', item: null, version: 'v' })
    expect(sent).toEqual([['pictures:change', { projectId: 'p', item: null, version: 'v' }]])
  })

  it('forgets a folder, as the last one too', async () => {
    const dir = await folder('lamp')
    await ask('projects:open', dir)
    await ask('projects:forget', dir)
    expect(config).toEqual({ projects: [], theme: 'system' })
  })

  it('keeps a project open when its config cannot be saved', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    deps.config.save = async () => {
      throw new Error('disk full')
    }
    expect(await ask('projects:open', await folder('lamp'))).toMatchObject({ ok: true })
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })

  it('answers the folder the person chose, or null', async () => {
    expect(await ask('projects:pickFolder')).toBeNull()
    picked = root
    expect(await ask('projects:pickFolder')).toBe(root)
    expect(await ask('projects:pickParent')).toBe(root)
  })
})

describe('the session', () => {
  it('is only of the project that is open', async () => {
    expect(await ask('session:current', 'p000')).toEqual({ running: null, resumable: false })
    await expect(ask('session:start', 'p000')).rejects.toThrow('That project is not open')
    await expect(ask('session:trust', 'p000')).rejects.toThrow('That project is not open')
    const { project } = await ask('projects:open', await folder('lamp'))
    expect(await ask('session:current', project.id)).toEqual({ running: null, resumable: true })
    await ask('session:start', project.id, { resume: true })
    expect(sessions.start).toHaveBeenCalledWith(project, { resume: true })
    await ask('session:trust', project.id)
    expect(trust.accept).toHaveBeenCalledWith(project.dir)
    await ask('session:stop', 's1')
    expect(sessions.stop).toHaveBeenCalledWith('s1')
  })

  it("passes a chat's calls on, and tells the window what the sessions say", async () => {
    await ask('chat:send', 's1', { text: 'hello', more: 1 })
    expect(sessions.send).toHaveBeenCalledWith('s1', { text: 'hello' })
    tell('chat:answer', 's1', 'r1', { allow: true })
    expect(sessions.answer).toHaveBeenCalledWith('s1', 'r1', { allow: true })
    await ask('chat:interrupt', 's1')
    await ask('chat:setModel', 's1', 'opus')
    await ask('chat:setMode', 's1', 'plan')
    await ask('chat:setEffort', 's1', 'low')
    expect([sessions.setModel!.mock.calls, sessions.setMode!.mock.calls, sessions.setEffort!.mock.calls]).toEqual([[['s1', 'opus']], [['s1', 'plan']], [['s1', 'low']]])
    expect(await ask('chat:models')).toEqual([{ value: 'opus', displayName: 'Opus' }])
    await expect(ask('chat:history', 's1')).rejects.toThrow('That conversation is no longer held')
    expect(await ask('chat:lastConversation', 'p000')).toBeNull()

    listeners.get('status')!({ sessionId: 's1', projectId: 'p', status: 'idle' })
    listeners.get('item')!({ sessionId: 's1', projectId: 'p', item: { kind: 'note' }, seq: 2 })
    listeners.get('meta')!({ sessionId: 's1', projectId: 'p', meta: { model: 'x' }, seq: 3 })
    listeners.get('capabilities')!({ sessionId: 's1', projectId: 'p', commands: [], models: [], seq: 4 })
    expect(sent).toEqual([
      ['session:status', { sessionId: 's1', status: 'idle' }],
      ['chat:item', { sessionId: 's1', item: { kind: 'note' }, seq: 2 }],
      ['chat:meta', { sessionId: 's1', meta: { model: 'x' }, seq: 3 }],
      ['chat:capabilities', { sessionId: 's1', commands: [], models: [], seq: 4 }]
    ])
  })

  it('says what the open project spent, and nothing of one that is not open', async () => {
    expect(await ask('usage:project', 'p000')).toEqual({ rows: [] })
    const { project } = await ask('projects:open', await folder('lamp'))
    expect(await ask('usage:project', project.id)).toEqual({ rows: [], median: 1 })
  })

  it('says whether this computer is ready', async () => {
    expect(await ask('ready:host')).toEqual({ claude: true, agentReplaced: false })
  })

  it("says the person's home, as it is named and as it really is", async () => {
    const homes = (await ask('ready:homes')) as string[]
    expect(homes).toContain(homedir())
    expect(homes).toContain(await realpath(homedir()))
    expect(new Set(homes).size).toBe(homes.length)
  })
})

describe("the open project's toolkits", () => {
  it('are listed and switched through their desk; only a true switches one on', async () => {
    expect(await ask('project:toolkits')).toEqual([{ id: 'kit', on: true }])
    expect(await ask('project:setToolkit', 'kit', true)).toEqual({ restart: true })
    await ask('project:setToolkit', 'kit', 'yes')
    expect(projectToolkits.set!.mock.calls).toEqual([['kit', true], ['kit', false]])
  })
})

describe('what the window shows', () => {
  it("hands main the window's answers, the view it shows, and what the person let be shown", async () => {
    await mkdir(join(root, 'lamp'))
    const project = await deps.opened.open(join(root, 'lamp'))
    tell('view:answer', 3, { outcome: 'shown' })
    expect(views.takeAnswer).toHaveBeenCalledWith(3, { outcome: 'shown' })
    tell('view:heard', 4)
    expect(views.takeHeard).toHaveBeenCalledWith(4)
    tell('view:looking', project.id, 'todo/text')
    expect(views.tellLooking).toHaveBeenCalledWith(project.id, 'todo/text')
    expect(await ask('view:selectShown', project.id, 'todo/title')).toEqual({ ok: true })
    expect(views.selectShown).toHaveBeenCalledWith(project.id, 'todo/title')
  })

  it("resolves a show of the person's, answered with where to go or with why not", async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    expect(await ask('view:resolveShow', project.id, { view: 'todo', problem: 2, job: true, more: 1 })).toEqual({
      ok: true,
      request: { projectId: project.id, view: 'todo', ref: null, how: 'select' }
    })
    // The window may not ask of a job's problems, nor add to what is asked.
    expect(resolveShow).toHaveBeenCalledWith(expect.objectContaining({ id: project.id }), { view: 'todo', problem: 2 })
    resolveShow.mockResolvedValueOnce({ refusal: 'There is no item "x".' })
    expect(await ask('view:resolveShow', project.id, { view: 'x' })).toEqual({ ok: false, problem: 'There is no item "x".' })
  })

  it('hands on the build a problem is asked of, and none where no problem is asked', async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    await ask('view:resolveShow', project.id, { view: 'todo', problem: 2, build: 7 })
    expect(resolveShow).toHaveBeenLastCalledWith(expect.anything(), { view: 'todo', problem: 2, build: 7 })
    for (const build of [7, 'seven', 0]) {
      expect(await ask('view:resolveShow', project.id, { view: 'todo', ref: 'todo/title', build })).toMatchObject({ ok: true })
      expect(resolveShow).toHaveBeenLastCalledWith(expect.anything(), { view: 'todo', ref: 'todo/title' })
    }
  })

  it.each([
    [undefined], [{}], [{ view: 3 }], [{ view: 'x'.repeat(201) }], [{ view: 'todo', ref: 4 }], [{ view: 'todo', problem: 0 }], [{ view: 'todo', problem: 1.5 }],
    [{ view: 'todo', problem: 1, build: 0 }], [{ view: 'todo', problem: 1, build: '3' }]
  ])('refuses a show asked for as %j', async (asked) => {
    const { project } = await ask('projects:open', await folder('lamp'))
    expect(await ask('view:resolveShow', project.id, asked)).toEqual({ ok: false, problem: expect.stringContaining('show takes') })
    expect(resolveShow).not.toHaveBeenCalled()
  })

  it("gives a build's problems, in their record's order", async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    builds.latest.mockReturnValue([{ number: 2, problems: [{ message: 'a' }, { message: 'b' }] }])
    expect(await ask('builds:problems', project.id, 'todo', 2)).toEqual([{ message: 'a' }, { message: 'b' }])
    await expect(ask('builds:problems', project.id, 'todo', 7)).rejects.toThrow('todo has no build #7.')
    await expect(ask('builds:problems', 'p000', 'todo', 2)).rejects.toThrow('That project is not open')
  })

  it("passes the person's Cancel of a build on, and its refusal back in words", async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    await ask('builds:cancel', project.id, 'todo')
    expect(builds.cancel).toHaveBeenCalledWith(project.id, 'todo')
    builds.cancel.mockImplementation(() => {
      throw new Error('Only a long build can be cancelled, and this build of todo is not one.')
    })
    await expect(ask('builds:cancel', project.id, 'todo')).rejects.toThrow('Only a long build can be cancelled')
    await expect(ask('builds:cancel', 'p000', 'todo')).rejects.toThrow('That project is not open')
    expect(builds.cancel).toHaveBeenCalledTimes(2)
  })

  it('lists the long builds that go on in projects that were closed, tells each change, and cancels only one of them', async () => {
    const away = [{ projectId: 'p000', dir: '/x', project: 'x', item: 'solve', number: 2, startedAt: 'then' }, { projectId: 'p000', dir: '/x', project: 'x', item: 'done', number: 1, startedAt: 'then', ended: { at: 'now', status: 'ok' } }]
    builds.awayBuilds.mockReturnValue(away)
    expect(await ask('builds:away')).toEqual(away)
    sent.length = 0
    builds.awayChanged!()
    expect(sent).toEqual([['builds:awayChange', away]])
    await ask('builds:cancelAway', 'p000', 'solve')
    expect(builds.cancel).toHaveBeenCalledWith('p000', 'solve')
    for (const [id, item] of [['p000', 'done'], ['p000', 'other'], ['p111', 'solve']]) {
      await expect(ask('builds:cancelAway', id, item)).rejects.toThrow(`No build of ${item} is running.`)
    }
    expect(builds.cancel).toHaveBeenCalledTimes(1)
  })

  it('hears nothing of a project that is not open', async () => {
    await expect(ask('view:resolveShow', 'p000', { view: 'map' })).rejects.toThrow('That project is not open')
    tell('view:looking', 'p000', 'map')
    expect(views.tellLooking).not.toHaveBeenCalled()
    await expect(ask('view:selectShown', 'p000', 'todo')).rejects.toThrow('That project is not open')
  })
})

describe('the selection', () => {
  it('is got and set for the project the window names, and each change is told to the window', async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    sent.length = 0
    expect(await ask('selection:get', project.id)).toEqual({ refs: [], from: 'person' })
    expect(await ask('selection:set', project.id, ['box/a'], 'scene')).toEqual({ ok: true })
    expect(await ask('selection:get', project.id)).toEqual({ refs: ['box/a'], from: 'scene' })
    expect(sent).toEqual([['selection:change', { projectId: project.id, selection: { refs: ['box/a'], from: 'scene' } }]])
    selection.set(project.id, [], 'agent')
    expect(sent.at(-1)).toEqual(['selection:change', { projectId: project.id, selection: { refs: [], from: 'agent' } }])
  })

  it('of a project that is not open is empty, and cannot be set', async () => {
    expect(await ask('selection:get', 'p000')).toEqual({ refs: [], from: 'person' })
    expect(await ask('selection:set', 'p000', [], 'scene')).toEqual({ ok: false, problem: 'That project is not open.' })
  })

  it('is told to the window as a prompt will say it, which main works out', async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    await ask('selection:set', project.id, ['box/a'], 'scene')
    expect(await ask('selection:said', project.id)).toEqual({ entries: [{ ref: 'box/a' }], more: 0 })
  })

  it("is never the agent's by the window's word", async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    expect(await ask('selection:set', project.id, ['box'], 'agent')).toEqual({ ok: false, problem: 'A selection comes from the scene, a view, the person or the agent.' })
    expect(await ask('selection:get', project.id)).toEqual({ refs: [], from: 'person' })
  })
})

describe('the marks', () => {
  it("are listed, added, edited and resolved for the open project, and what the window adds is the person's", async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    expect(await ask('marks:list', project.id)).toEqual([{ id: '1' }])
    const anchor = { in: 'scene', ref: null, point: [0, 0, 0] }
    expect(await ask('marks:add', project.id, { item: 'box', anchor, note: 'here', by: 'agent', status: 'sent' })).toEqual({ id: '2' })
    expect(marks.add).toHaveBeenCalledWith(project.id, { item: 'box', anchor, note: 'here', by: 'person' })
    await ask('marks:edit', project.id, '2', 'there')
    expect(marks.edit).toHaveBeenCalledWith(project.id, '2', 'there')
    await ask('marks:resolve', project.id, '2', 'a word the window may not say')
    expect(marks.resolve.mock.calls).toEqual([[project.id, '2']])
  })

  it('puts a note of the person on a ref, whose point main finds, in the open project alone', async () => {
    const { project } = await ask('projects:open', await folder('lamp'))
    expect(await ask('marks:addOnRef', project.id, 'box/lid')).toEqual({ id: '9' })
    expect(pinOnRef).toHaveBeenCalledWith(project, 'box/lid')
    await expect(async () => ask('marks:addOnRef', 'p000', 'box/lid')).rejects.toThrow('That project is not open')
    expect(pinOnRef).toHaveBeenCalledOnce()
  })

  it('of a project that is not open are none, and are not changed', async () => {
    await ask('marks:list', 'p000')
    expect(marks.list).toHaveBeenCalledWith('')
    for (const channel of ['marks:add', 'marks:edit', 'marks:resolve']) await expect(async () => ask(channel, 'p000', '1')).rejects.toThrow('That project is not open')
    expect([marks.add, marks.edit, marks.resolve].flatMap((fn) => fn!.mock.calls)).toEqual([])
  })

  it('tells the window of each change', () => {
    sent.length = 0
    marksChanged('p1', [{ id: '1' }])
    expect(sent).toEqual([['marks:change', { projectId: 'p1', marks: [{ id: '1' }] }]])
  })
})

describe("a toolkit's two sides", () => {
  it('carries what its UI asks to its main side, and the answer back', async () => {
    expect(await ask('toolkit:call', { id: 'kit', op: 'read', body: { n: 1 } })).toEqual({ ok: true, value: 'read' })
    expect(uiCalls.call).toHaveBeenCalledWith('kit', 'read', { n: 1 }, false)
    await ask('toolkit:call', undefined)
    expect(uiCalls.call).toHaveBeenLastCalledWith('undefined', undefined, undefined, false)
  })

  it("passes on that the window made a call in the person's press, and only a true", async () => {
    await ask('toolkit:call', { id: 'kit', op: 'apply', body: null, pressed: true })
    expect(uiCalls.call).toHaveBeenLastCalledWith('kit', 'apply', null, true)
    await ask('toolkit:call', { id: 'kit', op: 'apply', body: null, pressed: 'yes' })
    expect(uiCalls.call).toHaveBeenLastCalledWith('kit', 'apply', null, false)
  })

  it('tells the window what the main side sends', () => {
    uiCalls.sent!({ id: 'kit', event: 'built', body: 1 })
    expect(sent).toEqual([['toolkit:event', { id: 'kit', event: 'built', body: 1 }]])
  })

  it("hands the desk what the window says of a toolkit's UI, from the window alone", () => {
    const report = { id: 'kit', start: 1, ui: { state: 'loaded' } }
    electron.heard.get('toolkit:uiState')!({ sender: {}, senderFrame: frame }, report)
    expect(toolkits.uiState).not.toHaveBeenCalled()
    tell('toolkit:uiState', report)
    expect(toolkits.uiState).toHaveBeenCalledWith(report)
  })
})

describe('the toolkits', () => {
  it('lists, checks, adds and removes by what the window names', async () => {
    expect(await ask('toolkits:list')).toEqual([{ id: 'kit' }])
    await ask('toolkits:check', 'kit')
    expect(toolkits.check).toHaveBeenCalledWith('kit')
    // A folder or a file of an `add` is the dialog's to say, whatever the window sends: what it names is an address.
    expect(await ask('toolkits:add', '/tmp/named')).toEqual({ ok: true, id: 'kit' })
    await ask('toolkits:add', 'file')
    await ask('toolkits:add', { file: '/tmp/named' })
    await ask('toolkits:add', { url: 'https://example.test/kit.tgz', folder: '/tmp/named' })
    expect(toolkits.add!.mock.calls).toEqual([['folder'], ['file'], ['folder'], [{ url: 'https://example.test/kit.tgz' }]])
    await ask('toolkits:remove', 'kit')
    expect(toolkits.remove).toHaveBeenCalledWith('kit')
    await ask('toolkits:removeOther', 'kit', '/tmp/added/kit-old')
    expect(toolkits.removeOther).toHaveBeenCalledWith('kit', '/tmp/added/kit-old')
  })

  it('takes a source the window names only under test', async () => {
    await expect(ask('toolkits:addFrom', { folder: '/tmp/named' })).rejects.toThrow('not heard')
    expect(toolkits.addFrom).not.toHaveBeenCalled()
    electron.handled.clear()
    electron.heard.clear()
    registerIpc({ ...deps, underTest: true })
    for (const source of [{ folder: '/tmp/named' }, { file: '/tmp/named.tgz' }, { url: 'https://example.test/kit.tgz' }]) {
      await ask('toolkits:addFrom', source)
      expect(toolkits.addFrom).toHaveBeenLastCalledWith(source)
    }
    await expect(ask('toolkits:addFrom', '/tmp/named')).rejects.toThrow('no source')
  })

  it('tells the window how a download stands, and cancels the one it names', async () => {
    desk.download!({ download: 3, from: 'https://example.test/kit.tgz', bytes: 10 })
    expect(sent).toEqual([['toolkits:download', { download: 3, from: 'https://example.test/kit.tgz', bytes: 10 }]])
    await ask('toolkits:cancelDownload', 3)
    expect(toolkits.cancelDownload).toHaveBeenCalledExactlyOnceWith(3)
  })

  it('tells the window of a change and of a question, and hears the answer; only a true is a yes', () => {
    desk.change!()
    desk.ask!({ ask: 1, name: 'Kit', version: '1.0.0' })
    expect(sent).toEqual([['toolkits:change', null], ['toolkits:ask', { ask: 1, name: 'Kit', version: '1.0.0' }]])
    tell('toolkits:answer', 1, true)
    tell('toolkits:answer', 2, 'yes')
    expect(toolkits.answer!.mock.calls).toEqual([[1, true], [2, false]])
  })
})

describe('the scene', () => {
  it('asks the content of an item of the open project, and of no other', async () => {
    const opened = await ask('projects:open', await folder('lamp'))
    expect(await ask('scene:content', opened.project.id, 'todo')).toEqual({ ok: false, problem: 'there is nothing to draw yet' })
    expect(scene.content).toHaveBeenCalledWith(opened.project, 'todo', undefined)
    await expect(ask('scene:content', 'p111111111111', 'todo')).rejects.toThrow('That project is not open')
    expect(scene.content).toHaveBeenCalledTimes(1)
  })

  it('tells the window of an item whose content has changed', () => {
    sent.length = 0
    scene.changed!({ projectId: 'p000000000000', itemId: 'todo' })
    expect(sent).toEqual([['scene:changed', { projectId: 'p000000000000', itemId: 'todo' }]])
  })
})

describe('the notices', () => {
  it('gives the window those said before it listened, and each one after', () => {
    notices.notify('a', 'First')
    sent.length = 0
    tell('notices:listen')
    expect(sent).toEqual([['notices:notice', { id: 'a', text: 'First' }]])
    notices.notify('b', 'Second')
    expect(sent.at(-1)).toEqual(['notices:notice', { id: 'b', text: 'Second' }])
  })
})

describe('items', () => {
  const spec = { toolkit: 'example', kind: 'note', id: 'todo' }

  it('lists, makes and tells of the items of the open project alone', async () => {
    await mkdir(join(root, 'lamp'))
    const { project } = await ask('projects:open', join(root, 'lamp'))
    expect(await ask('items:list', project.id)).toEqual([{ id: 'todo' }])
    expect(await ask('items:kinds', project.id)).toEqual([{ kind: 'note' }])
    expect(await ask('items:create', project.id, { ...spec, extra: 1 })).toEqual({ id: 'todo' })
    expect(newItem).toHaveBeenCalledWith(project, spec)
    // What a toolkit's UI asks for goes to what asks the person, as it came.
    const asked = { kind: 'note', pick: { key: 'source', title: 'Choose', extensions: [] } }
    expect(await ask('items:createFor', project.id, 'example', asked)).toEqual({ id: 'note-1' })
    expect(createForItem).toHaveBeenCalledWith(project, 'example', asked)
    await expect(ask('items:createFor', 'p000000000000', 'example', asked)).rejects.toThrow('That project is not open')
    expect(createForItem).toHaveBeenCalledTimes(1)
    await ask('items:place', project.id, 'todo')
    expect(placeBeside).toHaveBeenCalledWith(project, 'todo')
    await expect(ask('items:place', 'p999999999999', 'todo')).rejects.toThrow()
    expect(placeBeside).toHaveBeenCalledTimes(1)
    // The person's click and yes: the window names the item and nothing about who asks.
    expect(await ask('items:removal', project.id, 'todo')).toEqual({ links: 1, entries: 2, claudes: 0 })
    expect(itemRemoval.removal).toHaveBeenCalledWith(project, 'todo')
    await ask('items:remove', project.id, 'todo')
    expect(itemRemoval.remove).toHaveBeenCalledWith(project, 'todo', { by: 'person' })
    await expect(ask('items:remove', 'p000000000000', 'todo')).rejects.toThrow('That project is not open')
    expect(itemRemoval.remove).toHaveBeenCalledTimes(1)
    for (const channel of ['items:list', 'items:kinds', 'items:create']) {
      await expect(ask(channel, 'p000000000000', spec)).rejects.toThrow('That project is not open')
    }
    expect(newItem).toHaveBeenCalledTimes(1)
    sent.length = 0
    itemsChanged()
    expect(sent).toEqual([['items:change', null]])
    // What a card shows is another: the window lists the items again.
    sent.length = 0
    itemsShown()
    expect(sent).toEqual([['items:change', null]])
  })
})

describe('builds and readiness actions', () => {
  it('the builds are those of the open project, asked for and told with its id', async () => {
    expect(await ask('builds:state', 'nobody')).toEqual([])
    builds.changed!({ item: 'box' })
    expect(sent.filter(([channel]) => channel === 'builds:change')).toEqual([])
    const project = await deps.opened.open(await folder('lamp'))
    expect(await ask('builds:state', project.id)).toEqual([{ item: 'box' }])
    builds.changed!({ item: 'box' })
    expect(sent).toContainEqual(['builds:change', { projectId: project.id, state: { item: 'box' } }])
  })

  it('"Rebuild" asks for a build of an item of the open project, and of no other', async () => {
    const project = await deps.opened.open(await folder('lamp'))
    await ask('builds:request', project.id, 'box')
    expect(builds.request).toHaveBeenCalledWith('box', 'request', { by: 'person' })
    await expect(async () => ask('builds:request', 'nobody', 'box')).rejects.toThrow('That project is not open')
    expect(builds.request).toHaveBeenCalledTimes(1)
  })

  it("the builds of an item are listed for the Map, newest first, with what its list shows and no more", async () => {
    await expect(async () => ask('builds:list', 'nobody', 'box')).rejects.toThrow('That project is not open')
    const project = await deps.opened.open(await folder('lamp'))
    const counts = { error: 1, warning: 0, info: 0 }
    builds.latest.mockReturnValue([{ item: 'box', number: 2, status: 'failed', verdict: 'No', kept: true, counts, sources: { a: 'b' }, data: 1 }])
    expect(await ask('builds:list', project.id, 'box')).toEqual([{ number: 2, status: 'failed', verdict: 'No', kept: true, counts }])
    expect(builds.latest).toHaveBeenCalledWith('box', 501)
  })

  it("a listed build says the version of the toolkit that made it", async () => {
    const project = await deps.opened.open(await folder('lamp'))
    builds.latest.mockReturnValue([{ item: 'box', number: 4, status: 'ok', verdict: 'made', kept: true }])
    builds.versionOf.mockImplementation((item: string, number: number) => (item === 'box' && number === 4 ? '1.2.0' : undefined))
    expect(await ask('builds:list', project.id, 'box')).toMatchObject([{ number: 4, toolkitVersion: '1.2.0' }])
  })

  it('a listed build says it ran in a container where the newest good one did not, by its line', async () => {
    const project = await deps.opened.open(await folder('lamp'))
    builds.latest.mockReturnValue([
      { item: 'box', number: 5, status: 'failed', verdict: 'no', kept: true },
      { item: 'box', number: 4, status: 'ok', verdict: 'made', kept: true }
    ])
    builds.whereOf.mockImplementation((item: string, number: number) => (item === 'box' && number === 5 ? 'container:0123456789ab' : 'native'))
    expect(await ask('builds:list', project.id, 'box')).toMatchObject([{ number: 5, container: '0123456789ab' }, { number: 4 }])
  })

  it('a listed build says where it went back to', async () => {
    const project = await deps.opened.open(await folder('lamp'))
    builds.latest.mockReturnValue([{ item: 'box', number: 4, status: 'ok', verdict: 'made', kept: true, backTo: 1 }])
    expect(await ask('builds:list', project.id, 'box')).toMatchObject([{ number: 4, backTo: 1 }])
  })

  it("a listed build says why it was made, with its prompt's number when the chat's log has it", async () => {
    const dir = await folder('lamp')
    const project = await deps.opened.open(dir)
    const said = (id: string, at: number) => JSON.stringify({ kind: 'user', id, text: 'words', images: [], state: 'sent', at })
    await mkdir(join(dir, '.molda', 'chat'), { recursive: true })
    await writeFile(join(dir, '.molda', 'chat', 'c1.jsonl'), `${said('s-u1', 1)}\n${said('s-u4', 2)}\n`)
    const listed = (number: number, cause: unknown) => ({ item: 'box', number, status: 'ok', verdict: 'made', kept: true, cause })
    builds.latest.mockReturnValue([listed(3, { by: 'agent', turn: { prompt: 's-u4' } }), listed(2, { by: 'outside', turn: { prompt: 'gone' } }), listed(1, { by: 'person' })])
    expect(await ask('builds:list', project.id, 'box')).toEqual([
      { number: 3, status: 'ok', verdict: 'made', kept: true, cause: { by: 'agent', turn: { prompt: 's-u4' } }, prompt: 2, promptSaid: 'words' },
      { number: 2, status: 'ok', verdict: 'made', kept: true, cause: { by: 'outside', turn: { prompt: 'gone' } } },
      { number: 1, status: 'ok', verdict: 'made', kept: true, cause: { by: 'person' } }
    ])
  })

  it("Go back is asked for an item of the open project, as the person's, with a whole number", async () => {
    await expect(async () => ask('goBack:plan', 'nobody', 'box', 1)).rejects.toThrow('That project is not open')
    await expect(async () => ask('goBack:go', 'nobody', 'box', 1)).rejects.toThrow('That project is not open')
    const project = await deps.opened.open(await folder('lamp'))
    await ask('goBack:plan', project.id, 'box', 1)
    await ask('goBack:go', project.id, 'box', 'x')
    expect(goBack.plan.mock.calls).toEqual([[project, 'box', 1]])
    expect(goBack.go.mock.calls).toEqual([[project, 'box', 0]])
  })

  it('Compare is asked for an item of the open project, with whole numbers or none', async () => {
    await expect(async () => ask('builds:compare', 'nobody', { item: 'box' })).rejects.toThrow('That project is not open')
    const project = await deps.opened.open(await folder('lamp'))
    expect(await ask('builds:compare', project.id, { item: 'box', from: 1, to: 2, more: 3 })).toEqual({ ok: false, problem: 'none' })
    await ask('builds:compare', project.id, { item: 'box', from: 'x', to: -1 })
    expect(compare.mock.calls).toEqual([[project, { item: 'box', from: 1, to: 2 }], [project, { item: 'box' }]])
  })

  it('the content of one build of an item may be asked for', async () => {
    const project = await deps.opened.open(await folder('lamp'))
    await ask('scene:content', project.id, 'box', 3)
    await ask('scene:content', project.id, 'box')
    await ask('scene:content', project.id, 'box', 'x')
    expect(scene.content.mock.calls.map((call) => call.slice(1))).toEqual([['box', 3], ['box', undefined], ['box', undefined]])
  })

  it('the jobs that run are those of the open project, asked for and told with its id', async () => {
    expect(await ask('jobs:list', 'nobody')).toEqual([])
    jobsChanged('nobody')
    const project = await deps.opened.open(await folder('lamp'))
    expect(sent.filter(([channel]) => channel === 'jobs:change')).toEqual([])
    expect(await ask('jobs:list', project.id)).toEqual([{ item: 'box' }])
    jobsChanged(project.id)
    // Of a project that was left, nothing is said.
    jobsChanged('p-left')
    expect(sent.filter(([channel]) => channel === 'jobs:change')).toEqual([['jobs:change', { projectId: project.id, jobs: [{ item: 'box' }] }]])
  })

  it('the Cancel of a job is heard for an item of the open project, and of no other', async () => {
    const project = await deps.opened.open(await folder('lamp'))
    await ask('jobs:cancel', project.id, 'box')
    expect(jobs.cancel).toHaveBeenCalledWith(project.id, 'box')
    await expect(async () => ask('jobs:cancel', 'nobody', 'box')).rejects.toThrow('That project is not open')
    expect(jobs.cancel).toHaveBeenCalledTimes(1)
  })

  it("a check's button and Cancel go to the toolkits' desk, and each line an action says to the window", async () => {
    await ask('toolkits:action', 'kit', 'make')
    await ask('toolkits:cancelAction', 'kit')
    expect(toolkits.action).toHaveBeenCalledWith('kit', 'make')
    expect(toolkits.cancelAction).toHaveBeenCalledWith('kit')
    desk.line!({ id: 'kit', actionId: 'make', line: 'one', n: 1 })
    expect(sent).toContainEqual(['toolkits:actionLine', { id: 'kit', actionId: 'make', line: 'one', n: 1 }])
  })
})
