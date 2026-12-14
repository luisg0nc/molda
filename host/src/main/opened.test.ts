import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import { KeptBuilding, openedHolder } from './opened'
import type { ProjectBook } from './projectFile'
import { ProjectRefused } from './project'

const made: string[] = []
/** A temp folder holding the folders `a` and `b`. */
const folders = (): { root: string; a: string; b: string } => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'molda-opened-')))
  made.push(root)
  const a = join(root, 'a')
  const b = join(root, 'b')
  mkdirSync(a)
  mkdirSync(b)
  return { root, a, b }
}
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A holder, and what it does in the order it does it. `closing` is what `beforeClose` waits on, if anything. */
const holder = () => {
  const seen: string[] = []
  const hooks: { closing?: (p: ProjectInfo) => Promise<void> } = {}
  const opened = openedHolder({
    async openBook(p) {
      // What `book` stands for here: which project it was opened for.
      return { of: p.name } as unknown as ProjectBook
    },
    async beforeClose(p) {
      seen.push(`closing ${p.name}`)
      await hooks.closing?.(p)
      seen.push(`closed ${p.name}`)
    }
  })
  opened.onChange((p) => seen.push(`now ${p?.name ?? 'none'}`))
  return { opened, seen, hooks }
}

/** A promise and what settles it. */
const gate = () => {
  let release = (): void => {}
  const wait = new Promise<void>((resolve) => (release = resolve))
  return { wait, release }
}

test('nothing is open at first, and closing nothing says nothing', async () => {
  const { opened, seen } = holder()
  expect(opened.project()).toBeNull()
  await opened.close()
  expect(seen).toEqual([])
})

test('open answers with the project, tells onChange and writes nothing in the folder', async () => {
  const { a } = folders()
  const { opened, seen } = holder()
  const project = await opened.open(a)
  expect(project).toMatchObject({ dir: a, name: 'a' })
  expect(opened.project()).toEqual(project)
  expect(seen).toEqual(['now a'])
  expect(readdirSync(a)).toEqual([])
})

test('open closes the project open before it, calling beforeClose once, then tells onChange', async () => {
  const { a, b } = folders()
  const { opened, seen } = holder()
  await opened.open(a)
  await opened.open(b)
  expect(seen).toEqual(['now a', 'closing a', 'closed a', 'now b'])
  expect(opened.project()?.name).toBe('b')
})

test('the project that is open, opened again by any of its paths, is not closed', async () => {
  const { root, a } = folders()
  symlinkSync(a, join(root, 'link'))
  const { opened, seen } = holder()
  const first = await opened.open(a)
  expect(await opened.open(join(root, 'link'))).toEqual(first)
  expect(seen).toEqual(['now a'])
})

test('a refused open leaves the open project as it was', async () => {
  const { root, a } = folders()
  const { opened, seen } = holder()
  const first = await opened.open(a)
  await expect(opened.open(join(root, 'gone'))).rejects.toThrow(ProjectRefused)
  expect(opened.project()).toEqual(first)
  expect(seen).toEqual(['now a'])
})

test('close calls beforeClose, then tells onChange of no project', async () => {
  const { a } = folders()
  const { opened, seen } = holder()
  await opened.open(a)
  await opened.close()
  expect(opened.project()).toBeNull()
  expect(seen).toEqual(['now a', 'closing a', 'closed a', 'now none'])
})

test('the project being closed is no longer the open one while it is closed', async () => {
  const { a, b } = folders()
  const { opened, hooks } = holder()
  await opened.open(a)
  let during: ProjectInfo | null | undefined
  hooks.closing = async () => void (during = opened.project())
  await opened.open(b)
  // So that nothing is started for it from here on.
  expect(during).toBeNull()
})

test('one opening or closing at a time, in the order they were asked for', async () => {
  const { a, b } = folders()
  const { opened, seen, hooks } = holder()
  await opened.open(a)
  const { wait, release } = gate()
  hooks.closing = (p) => (p.name === 'a' ? wait : Promise.resolve())
  const toB = opened.open(b)
  const shut = opened.close()
  await vi.waitFor(() => expect(seen).toContain('closing a'))
  expect(seen).toEqual(['now a', 'closing a'])
  release()
  await Promise.all([toB, shut])
  expect(seen).toEqual(['now a', 'closing a', 'closed a', 'now b', 'closing b', 'closed b', 'now none'])
  expect(opened.project()).toBeNull()
})

test('a beforeClose that fails leaves the project open, says why, and holds nothing up', async () => {
  const { a, b } = folders()
  const { opened, seen, hooks } = holder()
  const first = await opened.open(a)
  hooks.closing = () => Promise.reject(new Error('the session would not end'))
  await expect(opened.open(b)).rejects.toThrow('the session would not end')
  await expect(opened.close()).rejects.toThrow('the session would not end')
  expect(opened.project()).toEqual(first)
  expect(seen).toEqual(['now a', 'closing a', 'closing a'])
  hooks.closing = undefined
  await opened.open(b)
  expect(opened.project()?.name).toBe('b')
})

test('every listener is told, and one that throws stops neither the others nor the opening', async () => {
  const { a } = folders()
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { opened, seen } = holder()
  const also: Array<string | undefined> = []
  opened.onChange(() => {
    throw new Error('listener')
  })
  opened.onChange((p) => also.push(p?.name))
  expect((await opened.open(a)).name).toBe('a')
  expect(seen).toEqual(['now a'])
  expect(also).toEqual(['a'])
  expect(logged).toHaveBeenCalledTimes(1)
})

test('a folder that is opened is asked about once, after whoever listens is told; one the app has just made is not', async () => {
  const { a, b } = folders()
  const seen: string[] = []
  const opened = openedHolder({
    openBook: async () => ({}) as ProjectBook,
    ask: (p) => seen.push(`ask ${p.name}`),
    beforeClose: async () => {}
  })
  opened.onChange((p) => seen.push(`now ${p?.name ?? 'none'}`))
  await opened.open(a)
  // The one that is open is not opened again.
  await opened.open(a)
  await opened.open(b, { made: true })
  await opened.close()
  expect(seen).toEqual(['now a', 'ask a', 'now b', 'now none'])
})

test('the open project has its book: there when onChange is told, gone with the project', async () => {
  const { a, b } = folders()
  const { opened, hooks } = holder()
  const told: Array<unknown> = []
  opened.onChange(() => told.push(opened.book()))
  expect(opened.book()).toBeNull()
  await opened.open(a)
  let during: unknown = 'not asked'
  hooks.closing = async () => void (during = opened.book())
  await opened.open(b)
  expect(during).toBeNull()
  await opened.close()
  expect(told).toEqual([{ of: 'a' }, { of: 'b' }, null])
  expect(opened.book()).toBeNull()
})

test('a project that stays open, as its beforeClose failed, keeps the book it had', async () => {
  const { a, b } = folders()
  const { opened, hooks } = holder()
  await opened.open(a)
  const first = opened.book()
  hooks.closing = () => Promise.reject(new Error('no'))
  await expect(opened.open(b)).rejects.toThrow('no')
  expect(opened.book()).toBe(first)
})

test('a project about to be left is told while it is still the open one, and is left whatever becomes of that', async () => {
  const { a, b } = folders()
  const seen: string[] = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const opened = openedHolder({
    openBook: async () => ({}) as ProjectBook,
    beforeLeave: async (p) => {
      seen.push(`leaving ${p.name}, open ${opened.project()?.name}`)
      if (p.name === 'b') throw new Error('no picture')
    },
    beforeClose: async (p) => void seen.push(`closing ${p.name}, open ${opened.project()?.name ?? 'none'}`)
  })
  await opened.open(a)
  // The one that is open is not left.
  await opened.open(a)
  await opened.open(b)
  await opened.close()
  expect(opened.project()).toBeNull()
  expect(seen).toEqual(['leaving a, open a', 'closing a, open none', 'leaving b, open b', 'closing b, open none'])
})

describe('before another project opens while a long build would lose its engines', () => {
  /** A holder whose `mayOpen` says what it is asked and answers `answer.yes`. */
  const asking = () => {
    const seen: string[] = []
    const answer = { yes: false }
    const opened = openedHolder({
      openBook: async () => ({}) as ProjectBook,
      mayOpen: async (p) => {
        seen.push(`asked of ${p.name}, open ${opened.project()?.name ?? 'none'}`)
        return answer.yes
      },
      beforeLeave: async (p) => void seen.push(`leaving ${p.name}`),
      beforeClose: async (p) => void seen.push(`closing ${p.name}`)
    })
    return { opened, seen, answer }
  }

  test('a no refuses it in words, with the open project as it was and nothing of a leave done', async () => {
    const { a, b } = folders()
    const { opened, seen, answer } = asking()
    answer.yes = true
    const first = await opened.open(a)
    answer.yes = false
    seen.length = 0
    await expect(opened.open(b)).rejects.toThrow(KeptBuilding)
    await expect(opened.open(b)).rejects.toThrow('Nothing was opened, so that the long build goes on.')
    expect(opened.project()).toBe(first)
    expect(seen).toEqual(['asked of b, open a', 'asked of b, open a'])
  })

  test('a yes opens it as with no question; the one open is asked nothing; a close asks nothing', async () => {
    const { a, b } = folders()
    const { opened, seen, answer } = asking()
    answer.yes = true
    await opened.open(a)
    await opened.open(a)
    await opened.open(b)
    expect(opened.project()?.name).toBe('b')
    await opened.close()
    expect(seen).toEqual(['asked of a, open none', 'asked of b, open a', 'leaving a', 'closing a', 'leaving b', 'closing b'])
  })
})

describe('the project being left', () => {
  test('is said through the close, and not after it', async () => {
    const { a } = folders()
    const seen: Array<string | null> = []
    const opened = openedHolder({
      openBook: async () => ({}) as ProjectBook,
      beforeLeave: async () => void seen.push(opened.leaving()?.name ?? null),
      beforeClose: async () => void seen.push(opened.leaving()?.name ?? null)
    })
    expect(opened.leaving()).toBeNull()
    await opened.open(a)
    expect(opened.leaving()).toBeNull()
    await expect(opened.close()).resolves.toBe(true)
    expect(opened.leaving()).toBeNull()
    expect(seen).toEqual(['a', 'a'])
  })

  test('is not said once a close that failed has kept the project open', async () => {
    const { a } = folders()
    const opened = openedHolder({
      openBook: async () => ({}) as ProjectBook,
      beforeClose: async () => {
        throw new Error('a session would not leave')
      }
    })
    await opened.open(a)
    await expect(opened.close()).rejects.toThrow('a session would not leave')
    expect(opened.project()?.name).toBe('a')
    expect(opened.leaving()).toBeNull()
  })
})
