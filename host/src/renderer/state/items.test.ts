import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { connectItems, itemActions, itemsStore } from './items'

let change: () => void
let offs: number
let items: Record<string, ReturnType<typeof vi.fn>>
const note = { toolkit: 'example', toolkitName: 'Example', kind: 'note', name: 'Note' }

beforeEach(() => {
  itemActions.reset()
  offs = 0
  items = {
    list: vi.fn(async () => [{ id: 'todo' }]),
    kinds: vi.fn(async () => [note]),
    create: vi.fn(async () => ({ id: 'ideas' })),
    onChange: vi.fn((cb: () => void) => ((change = cb), () => offs++))
  }
  vi.stubGlobal('window', { molda: { items } })
})
afterEach(() => vi.unstubAllGlobals())

const state = () => itemsStore.getState()
const settled = () => new Promise((done) => setTimeout(done, 0))
const spec = { toolkit: 'example', kind: 'note', id: 'ideas' }

test("a project's items and the kinds that can be made are read at once and after each change, until it is let go", async () => {
  const off = connectItems('p1')
  await settled()
  expect(items.list).toHaveBeenCalledWith('p1')
  expect(items.kinds).toHaveBeenCalledWith('p1')
  expect(state()).toMatchObject({ list: [{ id: 'todo' }], kinds: [note] })
  items.list!.mockResolvedValueOnce([])
  change()
  await settled()
  expect(state().list).toEqual([])
  off()
  expect(offs).toBe(1)
  // What was drawn of the project is put away with it.
  expect(state()).toMatchObject({ list: null, kinds: [] })
})

test('an answer that comes after a newer one, or after the project is let go, is dropped', async () => {
  let late!: (list: unknown) => void
  items.list!.mockImplementationOnce(() => new Promise((done) => (late = done)))
  const off = connectItems('p1')
  change()
  await settled()
  late([{ id: 'old' }])
  await settled()
  expect(state().list).toEqual([{ id: 'todo' }])
  items.list!.mockImplementationOnce(() => new Promise((done) => (late = done)))
  change()
  off()
  late([{ id: 'old' }])
  await settled()
  expect(state().list).toBeNull()
})

test('create asks main, says so while it works, and answers whether the item was made', async () => {
  let made!: (item: unknown) => void
  items.create!.mockImplementationOnce(() => new Promise((done) => (made = done)))
  const asked = itemActions.create('p1', spec)
  expect(state().making).toBe(true)
  expect(items.create).toHaveBeenCalledWith('p1', spec)
  made({ id: 'ideas' })
  expect(await asked).toBe(true)
  expect(state()).toMatchObject({ making: false, problem: null })
})

test('a refusal is kept in its words until the next ask', async () => {
  items.create!.mockRejectedValueOnce(new Error('The id "ideas" is taken.'))
  expect(await itemActions.create('p1', spec)).toBe(false)
  expect(state()).toMatchObject({ making: false, problem: 'The id "ideas" is taken.' })
  await itemActions.create('p1', spec)
  expect(state().problem).toBeNull()
})
