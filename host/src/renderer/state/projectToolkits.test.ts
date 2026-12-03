import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { connectProjectToolkits, projectToolkitActions, projectToolkitsStore } from './projectToolkits'

let change: () => void
let offs: number
let toolkits: ReturnType<typeof vi.fn>
let setToolkit: ReturnType<typeof vi.fn>

beforeEach(() => {
  projectToolkitActions.reset()
  offs = 0
  toolkits = vi.fn(async () => [{ id: 'a', name: 'A', on: true, state: 'ready' }])
  setToolkit = vi.fn(async () => ({ restart: false }))
  vi.stubGlobal('window', {
    molda: { project: { toolkits, setToolkit }, toolkits: { onChange: (cb: () => void) => ((change = cb), () => offs++) } }
  })
})
afterEach(() => vi.unstubAllGlobals())

const state = () => projectToolkitsStore.getState()
const settled = () => new Promise((done) => setTimeout(done, 0))

test('the list is read at once and after each change of the toolkits, until it is let go', async () => {
  const off = connectProjectToolkits()
  await settled()
  expect(state().list).toHaveLength(1)
  toolkits.mockResolvedValueOnce([])
  change()
  await settled()
  expect(state().list).toEqual([])
  off()
  expect(offs).toBe(1)
  expect(state().list).toBeNull()
})

test('an answer that comes after the project is left is let go', async () => {
  let late!: (list: unknown) => void
  toolkits.mockImplementationOnce(() => new Promise((done) => (late = done)))
  const off = connectProjectToolkits()
  off()
  late([{ id: 'old' }])
  await settled()
  expect(state().list).toBeNull()
})

test('setting one reads the list again, and keeps the restart offer until a session has started', async () => {
  setToolkit.mockResolvedValueOnce({ restart: true })
  await projectToolkitActions.set('a', false)
  expect(setToolkit).toHaveBeenCalledWith('a', false)
  expect(toolkits).toHaveBeenCalledTimes(1)
  expect(state()).toMatchObject({ restart: true, busy: false, problem: null })
  await projectToolkitActions.set('a', true)
  expect(state().restart).toBe(true)
  projectToolkitActions.restarted()
  expect(state().restart).toBe(false)
})

test('what main refuses is said in its words, and the list is read again', async () => {
  setToolkit.mockRejectedValueOnce(new Error('molda.json was not written.'))
  await projectToolkitActions.set('a', false)
  expect(state()).toMatchObject({ problem: 'molda.json was not written.', busy: false, restart: false })
  expect(toolkits).toHaveBeenCalledTimes(1)
})
