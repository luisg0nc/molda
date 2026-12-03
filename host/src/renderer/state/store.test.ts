import { beforeEach, describe, expect, it } from 'vitest'
import { actions, store } from './store'

const lamp = { id: 'p1', dir: '/tmp/lamp', name: 'lamp' }
const kite = { id: 'p2', dir: '/tmp/kite', name: 'kite' }

beforeEach(() => actions.reset())

describe('what the window shows', () => {
  it('begins in the Projects room with no project', () => {
    expect(store.getState()).toMatchObject({ room: 'projects', project: null, session: null, notice: null, problem: null, known: null, claude: null })
  })

  it('goes from room to room', () => {
    actions.showRoom('shelf')
    expect(store.getState().room).toBe('shelf')
    actions.showRoom('toolkits')
    expect(store.getState().room).toBe('toolkits')
  })

  it("keeps a project's session while it stays on show, and drops it for another", () => {
    actions.openProject(lamp)
    actions.setSession({ sessionId: 's', status: 'idle' })
    actions.notice('said once')
    actions.openProject({ ...lamp })
    expect(store.getState()).toMatchObject({ session: { sessionId: 's' }, notice: 'said once' })
    actions.openProject(kite)
    expect(store.getState()).toMatchObject({ project: kite, session: null, notice: null })
  })

  it('comes back to the Projects room when a project is closed', () => {
    actions.showRoom('shelf')
    actions.openProject(lamp)
    actions.setSession({ sessionId: 's', status: 'idle' })
    actions.closeProject()
    expect(store.getState()).toMatchObject({ room: 'projects', project: null, session: null })
  })

  it('forgets why a folder did not open once one does', () => {
    actions.problem('no')
    actions.openProject(lamp)
    expect(store.getState().problem).toBeNull()
  })
})
