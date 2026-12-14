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
  deps = {
    known: () => known,
    open: () => open,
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

  test('refuses a project whose long build goes on after it was closed, naming the item, and one that holds it', async () => {
    const outer = folder('desk')
    const dir = join(outer, 'lamp')
    mkdirSync(dir)
    known.push(dir)
    deps.goingOn = () => [{ dir, project: 'lamp', item: 'solve' }]
    const problem = (asked: string) => `solve is still building in lamp. Cancel it in the Projects room, or wait for it to end, before moving ${asked} to the Trash.`
    expect(await trashProject(dir, deps)).toEqual({ ok: false, problem: problem(dir) })
    expect(await trashProject(outer, deps)).toEqual({ ok: false, problem: problem(outer) })
    expect(trashed).toEqual([])
    deps.goingOn = () => []
    expect(await trashProject(dir, deps)).toEqual({ ok: true })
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

  test('refuses the open project, a folder that holds it, and a folder within it', async () => {
    const work = folder('work')
    const dir = join(work, 'lamp')
    mkdirSync(dir)
    known.push(dir)
    open = await projectOf(dir)
    expect(await trashProject(dir, deps)).toEqual({ ok: false, problem: `Close lamp before moving ${dir} to the Trash.` })
    expect(await trashProject(work, deps)).toEqual({ ok: false, problem: `Close lamp before moving ${work} to the Trash.` })
    const inner = join(dir, 'inner')
    mkdirSync(inner)
    known.push(inner)
    expect(await trashProject(inner, deps)).toEqual({ ok: false, problem: `Close lamp before moving ${inner} to the Trash.` })
    expect(trashed).toEqual([])
  })

  test('refuses a folder that holds another known project, but not one whose name only begins the same', async () => {
    const work = folder('work')
    const lamp = join(work, 'lamp')
    mkdirSync(lamp)
    known.push(lamp)
    expect(await trashProject(work, deps)).toEqual({ ok: false, problem: `${work} holds another project on the list, ${lamp}. Move that one first.` })
    folder('work-two')
    expect(await trashProject(lamp, deps)).toEqual({ ok: true })
    expect(trashed).toEqual([lamp])
  })

  test('goes by the path the list holds: another name of a known folder is no project', async () => {
    const b = folder('b')
    const a = join(root, 'a')
    symlinkSync(b, a)
    expect(await trashProject(a, deps)).toEqual({ ok: false, problem: `${a} is no project MOLDA knows.` })
    known.push(a)
    expect(await trashProject(a, deps)).toEqual({ ok: false, problem: `${a} is a link, and only a folder itself goes to the Trash.` })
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
