import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectPictures, picturesStore } from './pictures'

type Taken = { projectId: string; item: string | null; version: string }

let tell: (m: Taken) => void
let off: ReturnType<typeof vi.fn>
let answer: (versions: Record<string, string>) => void
let list: ReturnType<typeof vi.fn>

beforeEach(() => {
  picturesStore.setState({ versions: {} })
  off = vi.fn()
  list = vi.fn(() => new Promise<Record<string, string>>((resolve) => (answer = resolve)))
  vi.stubGlobal('window', { molda: { pictures: { list, onChange: (cb: typeof tell) => ((tell = cb), off) } } })
})
afterEach(() => vi.unstubAllGlobals())

const held = (): Record<string, string> => picturesStore.getState().versions

describe("the versions of the open project's pictures of items", () => {
  it('are those on disk when the project is shown, and each one told after', async () => {
    connectPictures('p1')
    expect(list).toHaveBeenCalledWith('p1')
    answer({ a: '1', b: '1' })
    await vi.waitFor(() => expect(held()).toEqual({ a: '1', b: '1' }))
    tell({ projectId: 'p1', item: 'b', version: '2' })
    tell({ projectId: 'p1', item: 'c', version: '1' })
    expect(held()).toEqual({ a: '1', b: '2', c: '1' })
  })

  it("keeps what was told while the answer was on its way, which is newer", async () => {
    connectPictures('p1')
    tell({ projectId: 'p1', item: 'a', version: '2' })
    answer({ a: '1', b: '1' })
    await vi.waitFor(() => expect(held()).toEqual({ a: '2', b: '1' }))
  })

  it("takes nothing of another project, nor the project's own picture", () => {
    connectPictures('p1')
    tell({ projectId: 'p2', item: 'a', version: '1' })
    tell({ projectId: 'p1', item: null, version: '1' })
    expect(held()).toEqual({})
  })

  it('are put away when the project is left, with whatever answers after', async () => {
    const leave = connectPictures('p1')
    tell({ projectId: 'p1', item: 'a', version: '1' })
    leave()
    expect(off).toHaveBeenCalled()
    answer({ b: '1' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(held()).toEqual({})
  })
})
