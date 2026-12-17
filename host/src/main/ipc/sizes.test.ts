import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../../shared/project'
import type { IpcSeam } from './seam'
import { MOST_REFS_CARRIED, registerSizesIpc, type SizesIpcDesk } from './sizes'

const project = { id: 'p', dir: '/p' } as unknown as ProjectInfo
const size = { measure: 'distance', a: { ref: 'a/face-1' }, b: { ref: 'a/face-2', axis: true }, value: 30, exact: false }

let desk: { [K in keyof SizesIpcDesk]: ReturnType<typeof vi.fn> }
let ask: (channel: string, ...args: unknown[]) => Promise<unknown>

beforeEach(() => {
  desk = {
    surface: vi.fn(async () => null),
    carry: vi.fn(async () => ({ build: 2, refs: {} })),
    checkedBy: vi.fn(async () => 'Gap'),
    keep: vi.fn(async () => ({ id: 'E1' }))
  }
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const seam: IpcSeam = {
    handle: (channel, listener) => void handlers.set(channel, listener),
    hear: () => {},
    broadcast: () => {},
    openProject: (id) => (id === 'p' ? project : undefined),
    mustBeOpen: (id) => {
      if (id !== 'p') throw new Error('That project is not open')
      return project
    }
  }
  registerSizesIpc(seam, desk as unknown as SizesIpcDesk)
  ask = async (channel, ...args) => handlers.get(channel)!(...args)
})

describe('the channels of the sizes', () => {
  test('each is asked of the open project with what the window gave', async () => {
    await ask('sizes:surface', 'p', 'a/face-1', 3)
    expect(desk.surface).toHaveBeenCalledWith(project, 'a/face-1', 3)
    expect(await ask('sizes:carry', 'p', 'a', 1, ['a/face-1'])).toEqual({ build: 2, refs: {} })
    expect(desk.carry).toHaveBeenCalledWith(project, 'a', 1, ['a/face-1'])
    expect(await ask('sizes:checkedBy', 'p', size)).toBe('Gap')
    expect(desk.checkedBy).toHaveBeenCalledWith(project, size)
    expect(await ask('sizes:keep', 'p', size, { 'a/face-1': 1 }, { target: 30, tolerance: 0.1 }, 'Thirty apart')).toEqual({ id: 'E1' })
    expect(desk.keep).toHaveBeenCalledWith(project, size, { 'a/face-1': 1 }, { target: 30, tolerance: 0.1 }, 'Thirty apart')
  })

  test.each(['sizes:surface', 'sizes:carry', 'sizes:checkedBy', 'sizes:keep'])('%s rejects for a project that is not open', async (channel) => {
    await expect(ask(channel, 'another', size, 1, [])).rejects.toThrow('That project is not open')
  })

  test('a pressed point stays, and what a size has not is left behind', async () => {
    const wall = { measure: 'wall', a: { ref: 'a/face-1' }, at: [1, 2, 3], value: 2, exact: true }
    await ask('sizes:checkedBy', 'p', { ...wall, more: 1 })
    expect(desk.checkedBy).toHaveBeenCalledWith(project, wall)
  })

  test.each([
    ['nothing', undefined],
    ['a measure that is none', { ...size, measure: 'area' }],
    ['no first end', { ...size, a: undefined }],
    ['an end with no ref', { ...size, b: {} }],
    ['a value that is no number', { ...size, value: '30' }],
    ['a point of two numbers', { ...size, at: [1, 2] }]
  ])('a size that is %s is held by nothing and is not kept', async (_name, wrong) => {
    expect(await ask('sizes:checkedBy', 'p', wrong)).toBeNull()
    expect(await ask('sizes:keep', 'p', wrong, {}, { target: 30 }, 'x')).toEqual({ problem: 'That is no size MOLDA can keep.' })
    expect(desk.checkedBy).not.toHaveBeenCalled()
    expect(desk.keep).not.toHaveBeenCalled()
  })

  test('a keep with no target or no words is refused', async () => {
    expect(await ask('sizes:keep', 'p', size, {}, {}, 'x')).toEqual({ problem: 'That is no size MOLDA can keep.' })
    expect(await ask('sizes:keep', 'p', size, {}, { target: 30 }, 4)).toEqual({ problem: 'That is no size MOLDA can keep.' })
    expect(desk.keep).not.toHaveBeenCalled()
  })

  test('a carry from no build, of no list, or of too many refs is refused', async () => {
    for (const args of [
      ['a', 0, ['a/face-1']],
      ['a', 1.5, ['a/face-1']],
      ['a', 1, 'a/face-1'],
      ['a', 1, [3]],
      ['a', 1, Array.from({ length: MOST_REFS_CARRIED + 1 }, (_, n) => `a/face-${n}`)]
    ]) {
      await expect(ask('sizes:carry', 'p', ...args)).rejects.toThrow('That is nothing to carry.')
    }
    expect(desk.carry).not.toHaveBeenCalled()
  })
})
