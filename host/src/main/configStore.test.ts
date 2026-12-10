import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openConfig } from './configStore'

let folder: string
let file: string
beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'molda config-')))
  file = join(folder, 'config', 'config.json')
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(folder, { recursive: true, force: true })
})

const entry = (name: string) => ({ dir: join('/work', name), openedAt: '2026-01-01T00:00:00.000Z' })
const written = () => JSON.parse(readFileSync(file, 'utf8')) as unknown

test('with no file it is empty, and reading makes none', async () => {
  const config = await openConfig(file)
  expect(config.read()).toEqual({ projects: [], theme: 'system' })
  expect(readdirSync(folder)).toEqual([])
})

test('what the file holds is read; one that is not JSON is empty', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mkdirSync(join(folder, 'config'))
  writeFileSync(file, JSON.stringify({ projects: [entry('a')], last: '/work/a', other: 1 }))
  expect((await openConfig(file)).read()).toEqual({ projects: [entry('a')], last: '/work/a', theme: 'system' })
  writeFileSync(file, 'not json')
  expect((await openConfig(file)).read()).toEqual({ projects: [], theme: 'system' })
})

test('a file that is not JSON is moved aside and said so in one line: the next save is not over it', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  mkdirSync(join(folder, 'config'))
  // A list of projects cut short.
  writeFileSync(file, '{"projects": [{"dir": "/work/a"')
  const config = await openConfig(file)
  expect(config.read()).toEqual({ projects: [], theme: 'system' })
  const [aside, ...others] = readdirSync(join(folder, 'config'))
  expect(others).toEqual([])
  expect(aside).toMatch(/^config\.json\.bad-[0-9TZ-]+$/)
  expect(said.mock.calls).toEqual([[expect.stringContaining(join(folder, 'config', aside))]])
  expect(String(said.mock.calls[0][0])).not.toContain('\n')
  await config.save({ projects: [entry('b')], theme: 'system' })
  expect(readFileSync(join(folder, 'config', aside), 'utf8')).toBe('{"projects": [{"dir": "/work/a"')
  expect(written()).toEqual({ projects: [entry('b')], theme: 'system' })
})

test('a file that cannot be read is moved aside too', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  // A folder in the file's place: reading it fails, and not because nothing is there.
  mkdirSync(file, { recursive: true })
  expect((await openConfig(file)).read()).toEqual({ projects: [], theme: 'system' })
  expect(readdirSync(join(folder, 'config'))).toEqual([expect.stringMatching(/^config\.json\.bad-/)])
  expect(said).toHaveBeenCalledOnce()
})

test('with no file there is nothing to move, and nothing is said', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  mkdirSync(join(folder, 'config'))
  await openConfig(file)
  expect(readdirSync(join(folder, 'config'))).toEqual([])
  expect(said).not.toHaveBeenCalled()
})

test('what was just saved is read at once, before the file has it', async () => {
  const config = await openConfig(file)
  const first = config.save({ projects: [entry('a')], theme: 'system' })
  expect(config.read()).toEqual({ projects: [entry('a')], theme: 'system' })
  expect(existsSync(file)).toBe(false)
  // A second change made on what was just read loses nothing.
  const second = config.save({ projects: [entry('b'), ...config.read().projects], last: '/work/b', theme: 'system' })
  await Promise.all([first, second])
  expect(written()).toEqual({ projects: [entry('b'), entry('a')], last: '/work/b', theme: 'system' })
})

test('says what is still being written, for a quit to wait for, and null at rest', async () => {
  const config = await openConfig(file)
  expect(config.writing()).toBeNull()
  void config.save({ projects: [entry('a')], theme: 'system' })
  void config.save({ projects: [entry('b')], theme: 'system' })
  const writing = config.writing()
  expect(writing).not.toBeNull()
  await writing
  expect(written()).toEqual({ projects: [entry('b')], theme: 'system' })
  expect(config.writing()).toBeNull()
})

test('a write that fails is told to who saved; the value is held and the next save is tried', async () => {
  // A file where the config's folder would be: nothing can be written under it.
  writeFileSync(join(folder, 'config'), '')
  // Reading under it fails too, and there is nothing to move: said, and no more.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const config = await openConfig(file)
  await expect(config.save({ projects: [entry('a')], theme: 'system' })).rejects.toThrow()
  expect(config.read()).toEqual({ projects: [entry('a')], theme: 'system' })
  expect(config.writing()).toBeNull()
  rmSync(join(folder, 'config'))
  await config.save({ projects: [entry('b')], theme: 'system' })
  expect(written()).toEqual({ projects: [entry('b')], theme: 'system' })
})

test('with no file named it is held for this run alone', async () => {
  const config = await openConfig(null)
  await config.save({ projects: [entry('a')], theme: 'system' })
  expect(config.read()).toEqual({ projects: [entry('a')], theme: 'system' })
  expect(config.writing()).toBeNull()
})

test('the theme is written and read back; one MOLDA does not know reads as system', async () => {
  const config = await openConfig(file)
  expect(config.read().theme).toBe('system')
  await config.save({ ...config.read(), theme: 'dark' })
  expect(written()).toEqual({ projects: [], theme: 'dark' })
  expect((await openConfig(file)).read().theme).toBe('dark')
  writeFileSync(file, JSON.stringify({ projects: [], theme: 'sepia' }))
  expect((await openConfig(file)).read().theme).toBe('system')
})

test('engineIn is kept by a save that sets another key', async () => {
  mkdirSync(join(folder, 'config'))
  writeFileSync(file, JSON.stringify({ projects: [], engineIn: { kit: 'container' } }))
  const config = await openConfig(file)
  await config.save({ ...config.read(), chatWidth: 400 })
  expect(written()).toEqual({ projects: [], theme: 'system', chatWidth: 400, engineIn: { kit: 'container' } })
  expect((await openConfig(file)).read().engineIn).toEqual({ kit: 'container' })
})
