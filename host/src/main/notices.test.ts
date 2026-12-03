import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Notices, secondLaunch, tellNotOwn } from './notices'
import { openedHolder } from './opened'
import { onNotOwn, ownFolder } from './own'
import type { ProjectBook } from './projectFile'

let root: string
let logged: string[]
let notices: Notices

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-notices-')))
  logged = []
  notices = new Notices((line) => logged.push(line))
})
afterEach(async () => {
  onNotOwn(null)
  await rm(root, { recursive: true, force: true })
})

const folder = async (name: string): Promise<string> => {
  const dir = join(root, name)
  await mkdir(dir)
  return dir
}

describe('a notice', () => {
  test('is written to the log, told to who listens, and held for who listens later', () => {
    const told: unknown[] = []
    notices.notify('a', 'First')
    const off = notices.onNotice((n) => told.push(n))
    notices.notify('b', 'Second')
    expect(logged).toEqual(['First', 'Second'])
    expect(told).toEqual([{ id: 'b', text: 'Second' }])
    expect(notices.held()).toEqual([{ id: 'a', text: 'First' }, { id: 'b', text: 'Second' }])
    off()
    notices.notify('c', 'Third')
    expect(told).toHaveLength(1)
  })

  test('with something to run, holds it too, and the log has every word and command of it', () => {
    const how = { label: 'How to do it', intro: 'Two ways.', steps: [{ words: 'The first.', commands: 'a\nb' }, { words: 'None here.', commands: '' }] }
    notices.notify('a', 'First', how)
    expect(notices.held()).toEqual([{ id: 'a', text: 'First', how }])
    expect(logged).toEqual(['First\nHow to do it\nTwo ways.\nThe first.\na\nb\nNone here.'])
  })

  test('with an id it has had is held once', () => {
    notices.notify('a', 'First')
    notices.notify('a', 'First')
    expect(notices.held()).toHaveLength(1)
    expect(logged).toHaveLength(2)
  })
})

test('a .molda that is a link is a notice, in the words of the refusal', async () => {
  tellNotOwn(notices)
  const dir = await folder('lamp')
  await symlink(await folder('elsewhere'), join(dir, '.molda'))
  const refusal = await ownFolder(dir).then(() => '', (e: Error) => e.message)
  expect(refusal).toContain('is a link')
  expect(notices.held()).toEqual([{ id: `not-own:${refusal}`, text: refusal }])
})

describe('MOLDA started again', () => {
  const window = () => ({ isDestroyed: () => false, isMinimized: vi.fn(() => true), restore: vi.fn(), show: vi.fn(), focus: vi.fn() })
  const holder = () => openedHolder({ openBook: async () => ({}) as ProjectBook, beforeClose: async () => {} })

  test('on another folder while a project is open: the window comes forward, and says why that one is not opened', async () => {
    const opened = holder()
    const lamp = await folder('lamp')
    const desk = await folder('desk')
    await opened.open(lamp)
    const win = window()
    await secondLaunch(desk, win, opened, notices)
    expect(win.restore).toHaveBeenCalled()
    expect(win.show).toHaveBeenCalled()
    expect(win.focus).toHaveBeenCalled()
    expect(opened.project()?.dir).toBe(lamp)
    expect(notices.held()).toEqual([{ id: `second-launch:${desk}`, text: `MOLDA has ${lamp} open: to work on ${desk}, close that project and open this one.` }])
    expect(logged).toEqual([notices.held()[0]!.text])
  })

  test('on the folder that is open, or on none: forward, and nothing to say', async () => {
    const opened = holder()
    const lamp = await folder('lamp')
    await opened.open(lamp)
    await symlink(lamp, join(root, 'other-name'))
    for (const handed of [lamp, join(root, 'other-name'), null, '', 7]) {
      const win = window()
      await secondLaunch(handed, win, opened, notices)
      expect(win.focus).toHaveBeenCalled()
    }
    expect(notices.held()).toEqual([])
  })

  test('with no project open, the folder is opened', async () => {
    const opened = holder()
    const desk = await folder('desk')
    await secondLaunch(desk, window(), opened, notices)
    expect(opened.project()?.dir).toBe(desk)
    expect(notices.held()).toEqual([])
  })

  test('before there is a window, nothing is done', async () => {
    const opened = holder()
    await secondLaunch(await folder('desk'), null, opened, notices)
    expect(opened.project()).toBeNull()
  })
})
