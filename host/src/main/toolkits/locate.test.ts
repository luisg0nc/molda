import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { chooseOne, locate } from './locate'

let root: string
let dirs: { builtIn: string; installed: string }

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-locate-')))
  dirs = { builtIn: join(root, 'built-in'), installed: join(root, 'installed') }
  await mkdir(dirs.builtIn)
  await mkdir(dirs.installed)
})
afterEach(() => rm(root, { recursive: true, force: true }))

const manifest = (id: string): Record<string, unknown> => ({
  id, name: id.toUpperCase(), version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', items: [], dependsOn: [], views: [], panels: []
})

/** A folder under `parent` with this text as its toolkit.json. */
async function folder(parent: string, name: string, text?: string): Promise<string> {
  const dir = join(parent, name)
  await mkdir(dir, { recursive: true })
  if (text !== undefined) await writeFile(join(dir, 'toolkit.json'), text)
  return dir
}
const toolkit = (parent: string, name: string, id = name): Promise<string> => folder(parent, name, JSON.stringify(manifest(id)))

test('finds the toolkits of both folders, each with its manifest', async () => {
  const one = await toolkit(dirs.builtIn, 'one')
  const two = await toolkit(dirs.installed, 'two')
  expect(await locate(dirs)).toEqual([
    { dir: one, builtIn: true, manifest: manifest('one') },
    { dir: two, builtIn: false, manifest: manifest('two') }
  ])
})

test('a toolkit.json with an unknown key loads, and its state carries the warning', async () => {
  const dir = await folder(dirs.installed, 'later', JSON.stringify({ ...manifest('later'), colour: 'red', icon: { light: 'a.svg', dark: 'b.svg' } }))
  expect(await locate(dirs)).toEqual([
    {
      dir,
      builtIn: false,
      manifest: { ...manifest('later'), icon: { light: 'a.svg' } },
      warnings: ['colour is not known to this MOLDA and is left out', 'icon.dark is not known to this MOLDA and is left out']
    }
  ])
})

test('skips a folder with no toolkit.json, and looks one level deep only', async () => {
  await folder(dirs.builtIn, 'empty')
  await toolkit(join(dirs.installed, 'nest'), 'deep')
  expect(await locate(dirs)).toEqual([])
})

test('skips a file where a folder is expected, among the toolkits or as the folder of them', async () => {
  await writeFile(join(dirs.builtIn, 'notes.txt'), 'no')
  await writeFile(join(dirs.builtIn, 'toolkit.json'), JSON.stringify(manifest('stray')))
  await rm(dirs.installed, { recursive: true })
  await writeFile(dirs.installed, 'a file')
  expect(await locate(dirs)).toEqual([])
})

test('a missing installed folder is no error', async () => {
  await toolkit(dirs.builtIn, 'one')
  await rm(dirs.installed, { recursive: true })
  expect(await locate(dirs)).toHaveLength(1)
})

test('skips a folder whose name starts with a dot', async () => {
  await toolkit(dirs.installed, '.half-installed', 'half')
  expect(await locate(dirs)).toEqual([])
})

test('takes a toolkit whose folder is a link, and skips a link to nothing', async () => {
  const elsewhere = await toolkit(join(root, 'elsewhere'), 'mine')
  await symlink(elsewhere, join(dirs.installed, 'mine'))
  await symlink(join(root, 'gone'), join(dirs.installed, 'gone'))
  expect(await locate(dirs)).toEqual([{ dir: join(dirs.installed, 'mine'), builtIn: false, manifest: manifest('mine') }])
})

test('two folders with one id are both found: which one runs is chosen apart', async () => {
  const own = await toolkit(dirs.builtIn, 'one')
  const other = await toolkit(dirs.installed, 'copy', 'one')
  expect(await locate(dirs)).toEqual([
    { dir: own, builtIn: true, manifest: manifest('one') },
    { dir: other, builtIn: false, manifest: manifest('one') }
  ])
})

/** A folder of the toolkit `kit`, of this version, for this range of the SDK. */
const kit = (parent: string, name: string, version: string, sdk = '^1.0.0'): Promise<string> =>
  folder(parent, name, JSON.stringify({ ...manifest('kit'), version, sdk }))

/** What `chooseOne` makes of all that was found: the folder it takes, and each other's folder with why. */
async function choice(): Promise<{ chosen: string; others: Array<[string, string]> }> {
  const { chosen, others } = chooseOne(await locate(dirs), '1.0.0')
  return { chosen: chosen.dir, others: others.map(({ found, why }) => [found.dir, why]) }
}

test('an added 1.1.0 wins over a built-in 1.0.0', async () => {
  const own = await kit(dirs.builtIn, 'kit', '1.0.0')
  const added = await kit(dirs.installed, 'kit', '1.1.0')
  expect(await choice()).toEqual({ chosen: added, others: [[own, '1.0.0 came with MOLDA; 1.1.0, added, is in use']] })
})

test('a built-in 1.2.0 wins over an added 1.1.0', async () => {
  const own = await kit(dirs.builtIn, 'kit', '1.2.0')
  const added = await kit(dirs.installed, 'kit', '1.1.0')
  expect(await choice()).toEqual({ chosen: own, others: [[added, '1.1.0 was added; 1.2.0, which came with MOLDA, is in use']] })
})

test('versions are compared as semver, not as text', async () => {
  await kit(dirs.builtIn, 'kit', '1.9.0')
  const added = await kit(dirs.installed, 'kit', '1.10.0')
  expect((await choice()).chosen).toBe(added)
})

test('an added one needing ^2.0.0 does not hide a built-in one', async () => {
  const own = await kit(dirs.builtIn, 'kit', '1.0.0')
  const added = await kit(dirs.installed, 'kit', '2.0.0', '^2.0.0')
  expect(await choice()).toEqual({
    chosen: own,
    others: [[added, '2.0.0 was added; it needs SDK ^2.0.0, and this MOLDA has 1.0.0; 1.0.0, which came with MOLDA, is in use']]
  })
})

test('a tie goes to the built-in one', async () => {
  const added = await kit(dirs.installed, 'a-first', '1.0.0')
  const own = await kit(dirs.builtIn, 'z-last', '1.0.0')
  expect(await choice()).toEqual({ chosen: own, others: [[added, '1.0.0 was added; 1.0.0, which came with MOLDA, is in use']] })
})

test('a tie of two added ones goes to the first by folder name, in whatever order they are given', async () => {
  const first = await kit(dirs.installed, 'a-copy', '1.0.0')
  await kit(dirs.installed, 'b-copy', '1.0.0')
  const found = await locate(dirs)
  expect(chooseOne(found, '1.0.0').chosen.dir).toBe(first)
  expect(chooseOne([...found].reverse(), '1.0.0').chosen.dir).toBe(first)
})

test('when none can be loaded, the built-in one is taken, whatever its version, else the first by folder name', async () => {
  const second = await kit(dirs.installed, 'b-copy', '3.0.0', '^3.0.0')
  const first = await kit(dirs.installed, 'a-copy', '2.0.0', '^2.0.0')
  expect(await choice()).toEqual({ chosen: first, others: [[second, '3.0.0 was added; it needs SDK ^3.0.0, and this MOLDA has 1.0.0']] })
  const own = await kit(dirs.builtIn, 'kit', '0.5.0', '^0.5.0')
  expect((await choice()).chosen).toBe(own)
})

test('a bad manifest never wins over a good one', async () => {
  const bad = await folder(dirs.builtIn, 'kit', JSON.stringify({ ...manifest('kit'), version: 'nine' }))
  const good = await kit(dirs.installed, 'kit', '0.1.0')
  const { chosen, others } = chooseOne(await locate(dirs), '1.0.0')
  expect(chosen.dir).toBe(good)
  expect(others.map(({ found }) => found.dir)).toEqual([bad])
})

test('a toolkit.json that is no JSON, no manifest or no file is listed with its problems', async () => {
  await folder(dirs.installed, 'broken', '{ nope')
  await folder(dirs.installed, 'partial', JSON.stringify({ ...manifest('partial'), version: 'x', name: '' }))
  await mkdir(join(dirs.installed, 'z-folder', 'toolkit.json'), { recursive: true })
  const found = await locate(dirs)
  expect(found.map((f) => ('problems' in f ? f.problems : f.manifest.id))).toEqual([
    [expect.stringMatching(/^toolkit\.json is not JSON: /)],
    [expect.stringMatching(/^name /), expect.stringMatching(/^version /)],
    ['toolkit.json could not be read (EISDIR)']
  ])
})
