import { beforeEach, describe, expect, test, vi } from 'vitest'
import { columnActions, columnsStore, connectColumns } from './columns'

const layout = {
  columns: vi.fn(),
  setPanelsWidth: vi.fn(async () => {}),
  setPanelFolded: vi.fn(async () => {}),
  setApplies: vi.fn(async () => {}),
  setStripOpen: vi.fn(async () => {}),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('window', { molda: { layout } })
  columnActions.reset()
})

describe("how the window holds an item's columns", () => {
  test('reads what main keeps', async () => {
    layout.columns.mockResolvedValue({ panelsWidth: 300, foldedPanels: ['a/b/c'], applies: 'folded', openStrips: ['a/b'] })
    connectColumns()
    await vi.waitFor(() => expect(columnsStore.getState()).toEqual({ panelsWidth: 300, foldedPanels: ['a/b/c'], applies: 'folded', openStrips: ['a/b'] }))
  })

  test('a drag draws the width and keeps nothing, and the width chosen is kept', () => {
    columnActions.showPanelsWidth(310)
    expect(columnsStore.getState().panelsWidth).toBe(310)
    expect(layout.setPanelsWidth).not.toHaveBeenCalled()
    columnActions.keepPanelsWidth(null)
    expect(columnsStore.getState().panelsWidth).toBeNull()
    expect(layout.setPanelsWidth).toHaveBeenCalledWith(null)
  })

  test('folds a panel and opens it again, and keeps both', () => {
    columnActions.fold('a/b/c', true)
    expect(columnsStore.getState().foldedPanels).toEqual(['a/b/c'])
    columnActions.fold('a/b/c', false)
    expect(columnsStore.getState().foldedPanels).toEqual([])
    expect(layout.setPanelFolded.mock.calls).toEqual([['a/b/c', true], ['a/b/c', false]])
  })

  test("a kind's strip of builds is folded until it is opened, and both are kept", () => {
    expect(columnsStore.getState().openStrips).toEqual([])
    columnActions.openStrip('a/b', true)
    expect(columnsStore.getState().openStrips).toEqual(['a/b'])
    columnActions.openStrip('a/b', false)
    expect(columnsStore.getState().openStrips).toEqual([])
    expect(layout.setStripOpen.mock.calls).toEqual([['a/b', true], ['a/b', false]])
  })

  test('keeps what the person chose of what applies', () => {
    columnActions.setApplies('open')
    expect(columnsStore.getState().applies).toBe('open')
    expect(layout.setApplies).toHaveBeenCalledWith('open')
  })

  test('an answer to a question asked before the person chose is old', async () => {
    let answer!: (columns: unknown) => void
    layout.columns.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    connectColumns()
    columnActions.fold('a/b/c', true)
    answer({ panelsWidth: 300, foldedPanels: [], applies: null, openStrips: [] })
    await Promise.resolve()
    expect(columnsStore.getState()).toEqual({ panelsWidth: null, foldedPanels: ['a/b/c'], applies: null, openStrips: [] })
  })
})
