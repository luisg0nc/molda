import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ProjectInfo } from '../shared/project'
import { projectOf } from './project'
import { trashProject, type TrashDeps } from './trash'

let root: string
let trashed: string[]
let deps: TrashDeps
let known: string[]
let open: ProjectInfo | null
let opening: boolean

const folder = (name: string): string => {
  const dir = join(root, name)
  mkdirSync(dir)
  known.push(dir)
  return dir
}

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-trash-'))
  trashed = []
  known = []
  open = null
  opening = false
  deps = {
    isKnown: (dir) => known.includes(dir),
    open: () => open,
    opening: () => opening,
    trash: async (path) => void trashed.push(path)
  }
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('moving a project to the Trash', () => {
  test('hands a known folder to the Trash and answers that it is done', async () => {
    const dir = folder('lamp')
    expect(await trashProject(dir, deps)).toEqual({ ok: true })
    expect(trashed).toEqual([dir])
  })

  test('refuses a folder that is not on the list, and touches nothing', async () => {
    const dir = join(root, 'other')
    mkdirSync(dir)
    expect(await trashProject(dir, deps)).toEqual({ ok: false, problem: `${dir} is no project MOLDA knows.` })
    expect(trashed).toEqual([])
  })

  test('refuses a link, even to a folder', async () => {
    const real = folder('real')
    const link = join(root, 'link')
    symlinkSync(real, link)
    known.push(link)
    expect(await trashProject(link, deps)).toEqual({ ok: false, problem: `${link} is a link, and only a folder itself goes to the Trash.` })
    expect(trashed).toEqual([])
  })

  test('refuses what is no folder, or is not there', async () => {
    const file = join(root, 'file')
    writeFileSync(file, '')
    known.push(file)
    const gone = join(root, 'gone')
    known.push(gone)
    expect(await trashProject(file, deps)).toEqual({ ok: false, problem: `${file} is not a folder.` })
    expect(await trashProject(gone, deps)).toEqual({ ok: false, problem: `${gone} is not a folder.` })
    expect(trashed).toEqual([])
  })

  test('refuses the open project', async () => {
    const dir = folder('lamp')
    open = await projectOf(dir)
    const problem = 'Close lamp before moving it to the Trash.'
    expect(await trashProject(dir, deps)).toEqual({ ok: false, problem })
    expect(trashed).toEqual([])
  })

  test('refuses while a project is being opened', async () => {
    const dir = folder('lamp')
    opening = true
    expect(await trashProject(dir, deps)).toEqual({ ok: false, problem: 'MOLDA is opening a project. Try again in a moment.' })
    expect(trashed).toEqual([])
  })

  test('answers with the problem, the folder said whole, where the Trash cannot take it', async () => {
    const dir = folder('lamp')
    deps.trash = vi.fn(async () => {
      throw new Error('no Trash here')
    })
    expect(await trashProject(dir, deps)).toEqual({ ok: false, problem: `The Trash could not take ${dir}: no Trash here` })
  })
})
