import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KnownProject, ProjectInfo } from '../../shared/project'
import { chatActions, chatStore } from './chat'
import { connectProjects, projects } from './projects'
import { actions, store } from './store'

const lamp: ProjectInfo = { id: 'p1', dir: '/tmp/lamp', name: 'lamp' }
const row: KnownProject = { dir: lamp.dir, name: 'lamp', openedAt: '2026-01-01T00:00:00.000Z', missing: false, archived: false }

const summary = { dir: lamp.dir, toolkits: [], items: 0, waiting: [], lastBuild: null, picture: null }

let bridge: Record<string, ReturnType<typeof vi.fn>>
let session: ReturnType<typeof vi.fn>
let toolkits: ReturnType<typeof vi.fn>
let answer: ReturnType<typeof vi.fn>
let changed: (p: ProjectInfo | null) => void

beforeEach(() => {
  actions.reset()
  chatActions.dropAll()
  bridge = {
    known: vi.fn(async () => [row]),
    open: vi.fn(async () => ({ ok: true, project: lamp })),
    createWith: vi.fn(async () => ({ ok: true, project: lamp })),
    summaries: vi.fn(async () => [summary]),
    pickFolder: vi.fn(async () => lamp.dir),
    pickParent: vi.fn(async () => '/tmp'),
    forget: vi.fn(async () => {}),
    archive: vi.fn(async () => {}),
    reveal: vi.fn(async () => {}),
    trash: vi.fn(async () => ({ ok: true })),
    close: vi.fn(async () => true),
    current: vi.fn(async () => null),
    onChange: vi.fn((cb: typeof changed) => ((changed = cb), () => {}))
  }
  session = vi.fn(async () => ({ running: { sessionId: 's1', status: 'working' }, resumable: false }))
  toolkits = vi.fn(async () => [])
  answer = vi.fn()
  vi.stubGlobal('window', {
    molda: {
      projects: bridge,
      ready: { host: async () => ({ claude: false, agentReplaced: true }) },
      usage: { project: async () => ({ rows: [] }) },
      session: { current: session },
      project: { toolkits },
      brief: { answer },
      files: { pathOf: (f: File) => (f.name === 'nowhere.png' ? '' : `/tmp/chosen/${f.name}`) }
    }
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('opening a project', () => {
  it('puts it on show', async () => {
    expect(await projects.open(lamp.dir)).toEqual({ ok: true, project: lamp })
    expect(store.getState().project).toEqual(lamp)
  })

  it("stays in the room and says the refusal's words", async () => {
    bridge.open!.mockResolvedValue({ ok: false, problem: 'MOLDA cannot open it.' })
    await projects.open('/tmp/x')
    expect(store.getState()).toMatchObject({ project: null, problem: 'MOLDA cannot open it.' })
    // The list may have changed: the folder may be gone.
    expect(bridge.known).toHaveBeenCalled()
  })

  it('says why a call failed outright', async () => {
    bridge.open!.mockRejectedValue(new Error('not heard'))
    await projects.open('/tmp/x')
    expect(store.getState()).toMatchObject({ problem: 'not heard', busy: false })
  })

  it('does one thing at a time', async () => {
    const first = projects.open(lamp.dir)
    expect(store.getState().busy).toBe(true)
    await projects.open('/tmp/other')
    await first
    expect(bridge.open).toHaveBeenCalledTimes(1)
    expect(store.getState().busy).toBe(false)
  })

  it('opens the folder chosen in the dialog, and nothing when none is', async () => {
    bridge.pickFolder!.mockResolvedValueOnce(null)
    await projects.pickAndOpen()
    expect(bridge.open).not.toHaveBeenCalled()
    await projects.pickAndOpen()
    expect(bridge.open).toHaveBeenCalledWith(lamp.dir)
    expect(store.getState().project).toEqual(lamp)
  })
})

describe('a new project', () => {
  const file = { name: 'a.pdf' } as File
  const draft = { parent: '/tmp', name: 'lamp', words: 'A lamp', toolkits: ['kit'], files: [file] }

  it('is behind New project, and left by its way back', () => {
    projects.startNew()
    expect(store.getState().starting).toBe(true)
    projects.leaveNew()
    expect(store.getState()).toMatchObject({ starting: false, problem: null })
    projects.startNew()
    actions.showRoom('shelf')
    expect(store.getState().starting).toBe(false)
  })

  it('asks main where it goes', async () => {
    expect(await projects.pickParent()).toBe('/tmp')
    bridge.pickParent!.mockRejectedValueOnce(new Error('not heard'))
    expect(await projects.pickParent()).toBeNull()
    expect(store.getState().problem).toBe('not heard')
  })

  it('is made with the paths of its files, shown, and its running chat taken', async () => {
    projects.startNew()
    await projects.createWith(draft)
    expect(bridge.createWith).toHaveBeenCalledWith({ ...draft, files: ['/tmp/chosen/a.pdf'] })
    expect(session).toHaveBeenCalledWith('p1')
    expect(store.getState()).toMatchObject({ project: lamp, starting: false, session: { sessionId: 's1', status: 'working' } })
    // Its toolkits were switched after it was shown: they are read again.
    expect(toolkits).toHaveBeenCalled()
  })

  it('takes no chat where none runs', async () => {
    session.mockResolvedValueOnce({ running: null, resumable: false })
    await projects.createWith(draft)
    expect(store.getState()).toMatchObject({ project: lamp, session: null })
  })

  it('stays where it was, with the reason, when it cannot be made', async () => {
    bridge.createWith!.mockResolvedValue({ ok: false, problem: 'It is there already.' })
    projects.startNew()
    await projects.createWith(draft)
    expect(store.getState()).toMatchObject({ project: null, starting: true, problem: 'It is there already.' })
    expect(session).not.toHaveBeenCalled()
  })

  it('is not made with a file that is nowhere on this computer', async () => {
    projects.startNew()
    await projects.createWith({ ...draft, files: [file, { name: 'nowhere.png' } as File] })
    expect(bridge.createWith).not.toHaveBeenCalled()
    expect(store.getState().problem).toBe('nowhere.png is not a file on this computer. Take it out, then start.')
  })
})

describe('the list of projects', () => {
  it('is read from main with a summary of each, and read again after a folder is forgotten', async () => {
    await projects.refresh()
    expect(store.getState().known).toEqual([row])
    await vi.waitFor(() => expect(store.getState().summaries).toEqual([summary]))
    bridge.known!.mockResolvedValue([])
    await projects.forget(row.dir)
    expect(bridge.forget).toHaveBeenCalledWith(row.dir)
    expect(store.getState().known).toEqual([])
  })

  it('archives a project and puts it back, then reads the list again', async () => {
    bridge.known!.mockClear()
    await projects.archive(row.dir, true)
    expect(bridge.archive).toHaveBeenCalledWith(row.dir, true)
    bridge.known!.mockResolvedValue([{ ...row, archived: true }])
    await projects.archive(row.dir, false)
    expect(bridge.archive).toHaveBeenLastCalledWith(row.dir, false)
    expect(bridge.known).toHaveBeenCalledTimes(2)
    expect(store.getState().known).toEqual([{ ...row, archived: true }])
  })

  it('shows a folder in the file manager and says why where that fails', async () => {
    await projects.reveal(row.dir)
    expect(bridge.reveal).toHaveBeenCalledWith(row.dir)
    bridge.reveal!.mockRejectedValue(new Error('No file manager.'))
    await projects.reveal(row.dir)
    expect(store.getState().problem).toBe('No file manager.')
  })

  it('moves a folder to the Trash and reads the list again, with no problem said', async () => {
    actions.problem('Old words.')
    bridge.known!.mockResolvedValue([])
    await projects.trash(row.dir)
    expect(bridge.trash).toHaveBeenCalledWith(row.dir)
    expect(store.getState().known).toEqual([])
    expect(store.getState().problem).toBeNull()
  })

  it('says in the room the refusal of the Trash, in main\'s words, and keeps the list', async () => {
    bridge.trash!.mockResolvedValue({ ok: false, problem: 'Close lamp before moving it to the Trash.' })
    bridge.known!.mockClear()
    await projects.trash(row.dir)
    expect(store.getState().problem).toBe('Close lamp before moving it to the Trash.')
    expect(bridge.known).toHaveBeenCalled()
  })

  it('has its summaries read again once a question is answered from the room', async () => {
    const answered = { ok: true, entry: {} }
    answer.mockResolvedValueOnce(answered)
    expect(await projects.answer('/tmp/lamp', 'E1', 'Up')).toBe(answered)
    expect(answer).toHaveBeenCalledWith('/tmp/lamp', 'E1', 'Up')
    expect(bridge.summaries).toHaveBeenCalled()
    answer.mockResolvedValueOnce({ ok: false, refusal: 'Already answered.' })
    expect(await projects.answer('/tmp/lamp', 'E1', 'Up')).toEqual({ ok: false, refusal: 'Already answered.' })
  })
})

describe('what main says', () => {
  it('is drawn: the project open at start, each change after it, and whether Claude Code is here', async () => {
    bridge.current!.mockResolvedValue(lamp)
    connectProjects()
    await vi.waitFor(() => expect(store.getState()).toMatchObject({ project: lamp, claude: false, agentReplaced: true }))
    chatStore.setState({ sessions: { s: {} as never } })
    changed({ id: 'p2', dir: '/tmp/kite', name: 'kite' })
    expect(store.getState().project?.name).toBe('kite')
    // The chats drawn of the one before are let go.
    expect(chatStore.getState().sessions).toEqual({})
    changed(null)
    expect(store.getState().project).toBeNull()
    await vi.waitFor(() => expect(store.getState().known).toEqual([row]))
  })

  it('keeps the chats of the project that stays on show', () => {
    actions.openProject(lamp)
    connectProjects()
    chatStore.setState({ sessions: { s: {} as never } })
    changed(lamp)
    expect(Object.keys(chatStore.getState().sessions)).toEqual(['s'])
  })

  it('closes the project, or says why it stays', async () => {
    actions.openProject(lamp)
    bridge.close!.mockRejectedValueOnce(new Error('The session would not end.'))
    await projects.close()
    expect(store.getState()).toMatchObject({ project: lamp, notice: 'The session would not end.' })
    await projects.close()
    expect(store.getState().project).toBeNull()
  })

  it('stays on the project when the person kept it open for its long build, with nothing said', async () => {
    actions.openProject(lamp)
    bridge.close!.mockResolvedValueOnce(false)
    await projects.close()
    expect(store.getState()).toMatchObject({ project: lamp, notice: null })
  })
})
