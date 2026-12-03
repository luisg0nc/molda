import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Notices } from './notices'
import { type Opened, openedHolder } from './opened'
import { ProjectBook } from './projectFile'
import { renameProject } from './rename'

let root: string
let opened: Opened
let offering: boolean
const notices = new Notices(() => {})
const renamed: string[] = []

const folder = (name: string, file?: Record<string, unknown> | string): string => {
  const dir = join(root, name)
  mkdirSync(dir)
  if (file !== undefined) writeFileSync(join(dir, 'molda.json'), typeof file === 'string' ? file : JSON.stringify({ format: 1, name, toolkits: [], items: [], ...file }))
  return dir
}
const nameOf = (dir: string): string => (JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { name: string }).name
const rename = (dir: string, name: unknown, known: string[] = [dir]) =>
  renameProject(dir, name, { opened, known: () => known, offering: () => offering })

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'molda-rename-'))
  offering = false
  renamed.length = 0
  opened = openedHolder({ openBook: (project) => ProjectBook.open(project, { notices, loadedToolkits: () => [] }), beforeClose: async () => {} })
  opened.onRename((project) => renamed.push(project.name))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('renaming a project', () => {
  test("that is open writes molda.json's name through its book, names the open project so and tells of it; the folder stays", async () => {
    const dir = folder('lamp', { extra: 1 })
    const project = await opened.open(dir)
    await rename(dir, '  Desk lamp  ')
    expect(nameOf(dir)).toBe('Desk lamp')
    expect(JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')).extra).toBe(1)
    expect([project.name, opened.project()!.name, opened.project()!.dir]).toEqual(['Desk lamp', 'Desk lamp', dir])
    expect(renamed).toEqual(['Desk lamp'])
    expect(readdirSync(root)).toEqual(['lamp'])
  })

  test('that is not open writes its file and opens nothing', async () => {
    const dir = folder('shade', {})
    await rename(dir, 'Lamp shade')
    expect(nameOf(dir)).toBe('Lamp shade')
    expect(opened.project()).toBeNull()
  })

  test('may take the name of another', async () => {
    const [a, b] = [folder('a', { name: 'Lamp' }), folder('b', {})]
    await rename(b, 'Lamp', [a, b])
    expect(nameOf(b)).toBe('Lamp')
  })

  test.each([
    ['', 'Give the project a name.'],
    ['x'.repeat(65), 'A name is at most 64 characters.'],
    ['two\nlines', 'A name is one line.'],
    [3, 'Give the project a name.']
  ])('refuses the name %j', async (name, why) => {
    const dir = folder('lamp', {})
    await expect(rename(dir, name)).rejects.toThrow(why)
    expect(nameOf(dir)).toBe('lamp')
  })

  test('refuses a folder that is no known project, one that is gone and a file that is not MOLDA\'s to write', async () => {
    const stranger = folder('stranger', {})
    await expect(rename(stranger, 'x', [])).rejects.toThrow('is no project MOLDA knows')
    await expect(rename(join(root, 'gone'), 'x')).rejects.toThrow('it is not there')
    const broken = folder('broken', 'not json')
    await expect(rename(broken, 'x')).rejects.toThrow('molda.json in broken cannot be read')
    expect(readFileSync(join(broken, 'molda.json'), 'utf8')).toBe('not json')
  })

  test('of a folder with no molda.json that is not open writes none: what its toolkits know of it is asked when it opens', async () => {
    const dir = folder('bare')
    await expect(rename(dir, 'x')).rejects.toThrow('bare has no molda.json yet. Open it, then rename it.')
    expect(readdirSync(dir)).toEqual([])
  })

  test('that is open waits for the answer to what its toolkits offer for the folder', async () => {
    const dir = folder('bare')
    await opened.open(dir)
    offering = true
    await expect(rename(dir, 'x')).rejects.toThrow('First answer what your toolkits offer to bring in from this folder.')
    expect(readdirSync(dir)).toEqual([])
    offering = false
    await rename(dir, 'Desk lamp')
    expect(nameOf(dir)).toBe('Desk lamp')
  })
})
