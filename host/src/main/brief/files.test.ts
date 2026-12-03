import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { MAX_REFERENCE_BYTES } from '../../shared/brief'
import type { ProjectInfo } from '../../shared/project'
import { addReference } from './files'

let root: string
let project: ProjectInfo

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-refs-')))
  project = { id: 'p1', dir: join(root, 'lamp'), name: 'lamp' }
  await mkdir(project.dir)
})
afterEach(() => rm(root, { recursive: true, force: true }))

const files = (): string => join(project.dir, '.molda', 'brief', 'files')
const source = async (name: string, data = 'the bytes'): Promise<string> => {
  const path = join(root, name)
  await writeFile(path, data)
  return path
}

test('copies a picture into the project once, however often it is dropped', async () => {
  const photo = await source('photo.png')
  const first = await addReference(project, photo)
  expect(first).toEqual({ file: expect.stringMatching(/^brief\/files\/[0-9a-f]{16}-photo\.png$/), name: 'photo.png', type: 'image', bytes: 9 })
  const copy = join(project.dir, '.molda', first.file)
  expect(await readFile(copy, 'utf8')).toBe('the bytes')
  const before = await stat(copy)
  expect(await addReference(project, photo)).toEqual(first)
  expect((await stat(copy)).ino).toBe(before.ino)
  await expect(readdir(files())).resolves.toEqual([basename(first.file)])
})

test.each([
  ['a.PNG', 'image'],
  ['a.jpg', 'image'],
  ['a.jpeg', 'image'],
  ['a.webp', 'image'],
  ['a.gif', 'image'],
  ['a.pdf', 'pdf'],
  ['a.step', 'step'],
  ['a.STP', 'step']
])('takes %s as %s', async (name, type) => {
  expect((await addReference(project, await source(name))).type).toBe(type)
})

test.each(['notes.txt', 'png', '.png.txt', 'a.svg'])('refuses %s, which is none of those', async (name) => {
  await expect(addReference(project, await source(name))).rejects.toThrow(`Only photos, PDFs and STEP files are references: ${name} is none.`)
  await expect(readdir(project.dir)).resolves.toEqual([])
})

test('refuses a link, a folder and a file that is not there', async () => {
  const photo = await source('photo.png')
  const link = join(root, 'link.png')
  await symlink(photo, link)
  await expect(addReference(project, link)).rejects.toThrow('link.png is not a plain file: a link or a folder is not a reference.')
  await mkdir(join(root, 'folder.png'))
  await expect(addReference(project, join(root, 'folder.png'))).rejects.toThrow('folder.png is not a plain file')
  await expect(addReference(project, join(root, 'gone.png'))).rejects.toThrow('gone.png cannot be read')
  await expect(readdir(project.dir)).resolves.toEqual([])
})

test('refuses a file over 64 MB', async () => {
  const big = await source('big.step', '')
  await truncate(big, MAX_REFERENCE_BYTES + 1024 * 1024)
  await expect(addReference(project, big)).rejects.toThrow('big.step is over 64 MB, the most a reference may be.')
  await expect(readdir(project.dir)).resolves.toEqual([])
})

test('makes a safe name, of at most 80 characters, that keeps its ending', async () => {
  const odd = await addReference(project, await source('My photo (é) #1?.png'))
  expect(odd.name).toBe('My photo (é) #1?.png')
  expect(basename(odd.file).slice(17)).toBe('My-photo------1-.png')
  const long = await addReference(project, await source(`${'x'.repeat(200)}.pdf`))
  expect(basename(long.file).slice(17)).toBe(`${'x'.repeat(76)}.pdf`)
})

test('writes nothing through a link in place of its folder', async () => {
  const outside = join(root, 'outside')
  await mkdir(outside)
  await mkdir(join(project.dir, '.molda'))
  await symlink(outside, join(project.dir, '.molda', 'brief'))
  await expect(addReference(project, await source('photo.png'))).rejects.toThrow('is a link')
  await expect(readdir(outside)).resolves.toEqual([])
})

test('replaces what stands under its name and is not that file', async () => {
  const photo = await source('photo.png')
  const first = await addReference(project, photo)
  const copy = join(project.dir, '.molda', first.file)
  const outside = await source('theirs.png', 'theirs')
  await rm(copy)
  await symlink(outside, copy)
  await addReference(project, photo)
  expect(await readFile(copy, 'utf8')).toBe('the bytes')
  expect(await readFile(outside, 'utf8')).toBe('theirs')
})
