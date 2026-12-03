import { describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import { CopyHasChanges } from '../shelf/store'
import { registerShelfIpc, type ShelfDesk } from './shelf'
import type { IpcSeam } from './seam'

const project = { id: 'p', dir: '/p' } as unknown as ProjectInfo

function wire(use: ShelfDesk['use']) {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const seam: IpcSeam = {
    handle: (channel, listener) => void handlers.set(channel, listener),
    hear: () => {},
    broadcast: () => {},
    openProject: () => project,
    mustBeOpen: () => project
  }
  registerShelfIpc(seam, { use, onChange: () => () => {}, onPreviewsAgain: () => () => {} } as unknown as ShelfDesk, async () => [])
  return (...args: unknown[]) => handlers.get('shelf:use')!(...args) as Promise<unknown>
}

test('the window is told which toolkit’s pictures are worth asking for again', () => {
  const told: unknown[] = []
  let again!: (toolkit: string) => void
  const seam: IpcSeam = { handle: () => {}, hear: () => {}, broadcast: (...args) => void told.push(args), openProject: () => project, mustBeOpen: () => project }
  registerShelfIpc(seam, { onChange: () => () => {}, onPreviewsAgain: (cb: (toolkit: string) => void) => ((again = cb), () => {}) } as unknown as ShelfDesk, async () => [])
  again('example')
  expect(told).toEqual([['shelf:previewsAgain', 'example']])
})

describe('shelf:use', () => {
  test('answers that the copy was made', async () => {
    const use = vi.fn().mockResolvedValue({})
    expect(await wire(use)('p', 'm3_insert', 'b')).toEqual({ used: true })
    expect(use).toHaveBeenCalledWith(project, { entry: 'm3_insert', item: 'b' })
  })

  test('answers, and writes nothing, for a copy with changes of its own', async () => {
    const use = vi.fn().mockRejectedValue(new CopyHasChanges('b/shelf/m3_insert has changes of its own', 'b/shelf/m3_insert', 3))
    expect(await wire(use)('p', 'm3_insert', 'b')).toEqual({ used: false, changes: { folder: 'b/shelf/m3_insert', version: 3 } })
  })

  test('replaces only when the window names the version it asked about', async () => {
    const use = vi.fn().mockResolvedValue({})
    const run = wire(use)
    await run('p', 'm3_insert', 'b', 3)
    for (const not of [true, 'yes', 0, 1.5]) await run('p', 'm3_insert', 'b', not)
    const plain = { entry: 'm3_insert', item: 'b' }
    expect(use.mock.calls.map((call) => call[1])).toEqual([{ ...plain, replace: true, version: 3 }, plain, plain, plain, plain])
  })

  test('throws every other refusal, as it was', async () => {
    const use = vi.fn().mockRejectedValue(new Error('b/shelf/m3_insert is there and is not a copy of m3_insert'))
    await expect(wire(use)('p', 'm3_insert', 'b')).rejects.toThrow('is not a copy')
  })
})
