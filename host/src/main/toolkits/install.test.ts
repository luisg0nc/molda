import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { addFrom, type AddDeps, type Asked, inspect, MAX_TOOLKIT_BYTES, sweep, uninstall } from './install'

const PACK = resolve(__dirname, '../../../../sdk/bin/molda-pack.mjs')

let root: string
/** The folder of the added toolkits. Not there until something is added. */
let into: string
/** Where a download is saved while it is added. */
let downloads: string
let asked: Asked[]
/** What a sweep told the person. */
let notices: Array<[string, string]>
const told = (id: string, text: string): void => void notices.push([id, text])

beforeEach(async () => {
  notices = []
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda install-')))
  into = join(root, 'data', 'toolkits')
  downloads = join(root, 'cache', 'downloads')
  asked = []
})

const deps = (over: Partial<AddDeps> = {}): AddDeps => ({ into, downloads, ask: async (one) => (asked.push(one), true), ...over })

/** Adds a folder with a yes, and answers where it went. */
const install = async (from: string, where: string = into): Promise<string> => (await addFrom({ folder: from }, deps({ into: where })))!.dir
afterEach(() => rm(root, { recursive: true, force: true }))

const MANIFEST = { id: 'kit', name: 'Kit', version: '1.2.0', sdk: '^1.0.0', description: 'A fixture', items: [], dependsOn: [] }

async function put(dir: string, files: Record<string, string>): Promise<string> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true })
    await writeFile(join(dir, path), text)
  }
  return dir
}

const folder = (manifest: Record<string, unknown> = {}, files: Record<string, string> = {}, name = 'source'): Promise<string> =>
  put(join(root, name), { 'toolkit.json': JSON.stringify({ ...MANIFEST, ...manifest }), ...files })

/** Every file and folder under a folder, by its path from it. */
const tree = async (dir: string): Promise<string[]> => (await readdir(dir, { recursive: true })).sort()
const added = (): Promise<string[]> => readdir(into).catch(() => [])

test('inspect answers the manifest of a good folder, and why for any other', async () => {
  expect(await inspect(await folder())).toMatchObject({ ok: true, manifest: { id: 'kit', name: 'Kit', version: '1.2.0' } })
  const empty = join(root, 'empty')
  await mkdir(empty)
  expect(await inspect(empty)).toEqual({ ok: false, problem: 'There is no toolkit.json in this folder.' })
  const broken = await put(join(root, 'broken'), { 'toolkit.json': '{' })
  expect(await inspect(broken)).toMatchObject({ ok: false, problem: expect.stringContaining('toolkit.json is not JSON') })
})

test('a good folder is copied whole without .git and node_modules', async () => {
  const from = await folder(
    {},
    {
      'dist/main.js': 'export function activate() {}',
      'skill/notes/SKILL.md': 'notes',
      '.hidden': 'kept',
      '.git/config': 'x',
      'node_modules/a/index.js': 'x',
      'sub/node_modules/b/index.js': 'x',
      'sub/.git': 'gitdir: elsewhere',
      'sub/kept.txt': 'kept'
    }
  )
  await chmod(join(from, 'sub', 'kept.txt'), 0o755)
  await mkdir(join(from, 'empty'))
  expect(await install(from, into)).toBe(join(into, 'kit'))
  expect(await tree(join(into, 'kit'))).toEqual(['.hidden', 'dist', 'dist/main.js', 'empty', 'skill', 'skill/notes', 'skill/notes/SKILL.md', 'sub', 'sub/kept.txt', 'toolkit.json'])
  expect(await readFile(join(into, 'kit', 'dist', 'main.js'), 'utf8')).toBe('export function activate() {}')
  expect((await stat(join(into, 'kit', 'sub', 'kept.txt'))).mode & 0o111).not.toBe(0)
  expect(await added()).toEqual(['kit'])
  // The folder it came from is as it was.
  expect(await tree(from)).toContain('node_modules/a/index.js')
})

test("Finder's own files in a folder are not added", async () => {
  const from = await folder({}, { '.DS_Store': 'Finder', '._toolkit.json': 'Finder', 'sub/.DS_Store': 'Finder', 'sub/._kept.txt': 'Finder', 'sub/kept.txt': 'kept' })
  await install(from, into)
  expect(await tree(join(into, 'kit'))).toEqual(['sub', 'sub/kept.txt', 'toolkit.json'])
})

test('a folder named by a link is copied from where the link leads', async () => {
  const from = await folder()
  await symlink(from, join(root, 'linked'))
  await install(join(root, 'linked'), into)
  expect(await tree(join(into, 'kit'))).toEqual(['toolkit.json'])
})

test('a link that stays inside the folder is not copied, and one under node_modules is not looked at', async () => {
  const from = await folder({}, { 'a/file.txt': 'x' })
  await symlink('a/file.txt', join(from, 'inside'))
  await mkdir(join(from, 'node_modules'))
  await symlink(root, join(from, 'node_modules', 'away'))
  await install(from, into)
  expect(await tree(join(into, 'kit'))).toEqual(['a', 'a/file.txt', 'toolkit.json'])
})

test('refused: no toolkit.json', async () => {
  const from = join(root, 'empty')
  await mkdir(from)
  await expect(install(from, into)).rejects.toThrow('There is no toolkit.json in this folder.')
  expect(await added()).toEqual([])
})

test('refused: a manifest with two problems (both said)', async () => {
  const from = await folder({ version: 'one', description: '' })
  const refusal = await install(from, into).then(() => '', (e: Error) => e.message)
  expect(refusal).toContain('version must be a semver version')
  expect(refusal).toContain('description must be 1 to 140 characters')
  const looked = await inspect(from)
  expect(looked).toEqual({ ok: false, problem: refusal })
  expect(await added()).toEqual([])
})

test('refuses the same version, with no question', async () => {
  await install(await folder(), into)
  asked.length = 0
  const again = await folder({}, { 'new.txt': 'x' }, 'again')
  await expect(install(again, into)).rejects.toThrow(/^kit 1\.2\.0 is already added\.$/)
  expect(asked).toEqual([])
  expect(await tree(join(into, 'kit'))).toEqual(['toolkit.json'])
  expect(await added()).toEqual(['kit'])
})

test('refuses an older one', async () => {
  await install(await folder(), into)
  asked.length = 0
  await expect(install(await folder({ version: '1.1.9' }, {}, 'older'), into)).rejects.toThrow(/^kit 1\.2\.0 is added, which is newer: remove it first\.$/)
  expect(asked).toEqual([])
  expect(await added()).toEqual(['kit'])
  expect(await readFile(join(into, 'kit', 'toolkit.json'), 'utf8')).toContain('1.2.0')
})

test('a newer added copy in another folder refuses too, though one at the id is older', async () => {
  await install(await folder(), into)
  await put(join(into, 'kit-dev'), { 'toolkit.json': JSON.stringify({ ...MANIFEST, version: '3.0.0' }) })
  await expect(install(await folder({ version: '2.0.0' }, {}, 'between'), into)).rejects.toThrow('kit 3.0.0 is added, which is newer')
  expect(await added()).toEqual(['kit', 'kit-dev'])
})

test('a folder of that name that is no copy of it is not written over', async () => {
  await put(join(into, 'kit'), { 'toolkit.json': '{', 'mine.txt': 'x' })
  await expect(install(await folder(), into)).rejects.toThrow('A folder named kit is among the added toolkits already')
  expect(await tree(join(into, 'kit'))).toEqual(['mine.txt', 'toolkit.json'])
  expect(await added()).toEqual(['kit'])
})

test('replaces an older one whole', async () => {
  await install(await folder({ version: '1.0.0' }, { 'old.txt': 'old' }), into)
  await put(join(root, 'data'), { 'envs/kit/marker': 'x' })
  await put(join(root, 'cache'), { 'toolkits/kit/marker': 'x' })
  asked.length = 0
  const seen: Array<[string, string | undefined]> = []
  const newer = await folder({ version: '1.1.0' }, { 'new.txt': 'new' }, 'newer')
  const done = await addFrom(
    { folder: newer },
    deps({
      load: async (target, old, move) => {
        // Before the folders change, the old one is whole where it was.
        expect(await tree(old!)).toEqual(['old.txt', 'toolkit.json'])
        await move()
        seen.push([target, old])
      }
    })
  )
  expect(done).toEqual({ id: 'kit', dir: join(into, 'kit') })
  expect(asked).toMatchObject([{ replaces: '1.0.0', manifest: { version: '1.1.0' } }])
  expect(seen).toEqual([[join(into, 'kit'), join(into, 'kit')]])
  expect(await tree(join(into, 'kit'))).toEqual(['new.txt', 'toolkit.json'])
  expect(await added()).toEqual(['kit'])
  expect(await tree(join(root, 'data', 'envs'))).toEqual(['kit', 'kit/marker'])
  expect(await tree(join(root, 'cache', 'toolkits'))).toEqual(['kit', 'kit/marker'])
})

test('an older copy in a folder of another name is replaced, and the new one goes to the id', async () => {
  const old = await put(join(into, 'kit-dev'), { 'toolkit.json': JSON.stringify({ ...MANIFEST, version: '1.0.0' }) })
  const done = await addFrom({ folder: await folder() }, deps())
  expect(done!.dir).toBe(join(into, 'kit'))
  expect(asked[0]!.replaces).toBe('1.0.0')
  expect(await added()).toEqual(['kit'])
  expect(old).toBe(join(into, 'kit-dev'))
})

test('a linked older copy is replaced, and what it led to is left alone', async () => {
  const work = await folder({ version: '1.0.0' }, { 'mine.txt': 'x' }, 'work')
  await mkdir(into, { recursive: true })
  await symlink(work, join(into, 'kit'))
  await install(await folder(), into)
  expect((await lstat(join(into, 'kit'))).isDirectory()).toBe(true)
  expect(await added()).toEqual(['kit'])
  expect(await tree(work)).toEqual(['mine.txt', 'toolkit.json'])
})

test('a failed swap leaves the old one', async () => {
  await install(await folder({ version: '1.0.0' }, { 'old.txt': 'old' }), into)
  let renames = 0
  const failsTheSecond: AddDeps['rename'] = (from, to) => {
    if (++renames === 2) return Promise.reject(Object.assign(new Error(`ENOSPC: no space, rename '${String(from)}'`), { code: 'ENOSPC' }))
    return rename(from, to)
  }
  const newer = await folder({ version: '2.0.0' }, {}, 'newer')
  const refusal = await addFrom({ folder: newer }, deps({ rename: failsTheSecond })).then(() => '', (e: Error) => e.message)
  expect(refusal).toContain('ENOSPC')
  expect(refusal).not.toContain(root)
  expect(renames).toBe(3)
  expect(await added()).toEqual(['kit'])
  expect(await tree(join(into, 'kit'))).toEqual(['old.txt', 'toolkit.json'])
})

test('a swap that cannot be undone fails with the first failure, which carries the second, and the next start puts the old one back', async () => {
  await install(await folder({ version: '1.0.0' }, { 'old.txt': 'old' }), into)
  let renames = 0
  const failsAfterTheFirst: AddDeps['rename'] = (from, to) => {
    if (++renames === 1) return rename(from, to)
    const code = renames === 2 ? 'ENOSPC' : 'EIO'
    return Promise.reject(Object.assign(new Error(`${code}: rename '${String(from)}'`), { code }))
  }
  const newer = await folder({ version: '2.0.0' }, {}, 'newer')
  const refusal = await addFrom({ folder: newer }, deps({ rename: failsAfterTheFirst })).then(
    () => null,
    (e: Error) => e
  )
  expect(refusal!.message).toContain('ENOSPC')
  expect(refusal!.message).not.toContain(root)
  expect(refusal!.cause).toMatchObject({ code: 'ENOSPC', cause: { code: 'EIO' } })
  expect(await added()).toEqual([expect.stringMatching(/^\.gone-/)])

  await sweep(into, downloads, told)
  expect(await added()).toEqual(['kit'])
  expect(await tree(join(into, 'kit'))).toEqual(['old.txt', 'toolkit.json'])
  expect(notices).toEqual([])
})

test('what changed while the person was asked is not replaced', async () => {
  await install(await folder({ version: '1.0.0' }), into)
  const newer = await folder({ version: '2.0.0' }, {}, 'newer')
  const meanwhile: AddDeps['ask'] = async () => {
    await writeFile(join(into, 'kit', 'toolkit.json'), JSON.stringify({ ...MANIFEST, version: '1.5.0' }))
    return true
  }
  await expect(addFrom({ folder: newer }, deps({ ask: meanwhile }))).rejects.toThrow('changed while you were asked')
  expect(await added()).toEqual(['kit'])
  expect(await readFile(join(into, 'kit', 'toolkit.json'), 'utf8')).toContain('1.5.0')
})

test('a no adds nothing, and what was staged is gone', async () => {
  expect(await addFrom({ folder: await folder() }, deps({ ask: async () => false }))).toBeNull()
  expect(await added()).toEqual([])
})

test('what is asked about is staged, whole, in a folder no toolkit is looked for in', async () => {
  const from = await folder({}, { 'a.txt': 'abc' })
  await addFrom(
    { folder: from },
    deps({
      ask: async (one) => {
        expect(one.from).toBe(from)
        expect(one).not.toHaveProperty('sha256')
        expect(one.bytes).toBe(3 + (await stat(join(from, 'toolkit.json'))).size)
        expect(one.staged.startsWith(join(into, '.adding-'))).toBe(true)
        expect(await tree(one.staged)).toEqual(['a.txt', 'toolkit.json'])
        return false
      }
    })
  )
})

/** An archive of a toolkit of the manifest given, as `molda-pack` writes it. */
async function packed(manifest: Record<string, unknown> = {}, files: Record<string, string> = {}, name = 'packing'): Promise<string> {
  const from = await folder(manifest, files, name)
  const out = join(root, `${name}-out`)
  execFileSync(process.execPath, [PACK, '--out', out], { cwd: from })
  return join(out, (await readdir(out))[0]!)
}
const sha256 = async (file: string): Promise<string> => createHash('sha256').update(await readFile(file)).digest('hex')

/** A fetcher that answers every address with this file. */
const serving =
  (file: string): typeof fetch =>
  async () =>
    new Response(await readFile(file))

test('adds from an archive', async () => {
  const file = await packed({}, { 'README.md': 'read' })
  expect(await addFrom({ file }, deps())).toEqual({ id: 'kit', dir: join(into, 'kit') })
  expect(asked).toMatchObject([{ from: file, manifest: { id: 'kit', version: '1.2.0' } }])
  expect(await tree(join(into, 'kit'))).toEqual(['README.md', 'toolkit.json'])
  expect(await added()).toEqual(['kit'])
})

test('adds from an address: saved in the cache and deleted after, said without its query or its name and password', async () => {
  const file = await packed()
  let saved: string[] = []
  const done = await addFrom(
    { url: 'https://me:secret@localhost/kit-1.2.0.tgz?token=secret#part' },
    deps({ fetcher: serving(file), ask: async (one) => ((saved = await readdir(downloads)), asked.push(one), true) })
  )
  expect(done!.id).toBe('kit')
  expect(asked[0]).toMatchObject({ from: 'https://localhost/kit-1.2.0.tgz', sha256: await sha256(file) })
  // Gone by the time of the question: what is asked about is what was unpacked.
  expect(saved).toEqual([])
  expect(await readdir(downloads)).toEqual([])
})

test('the sha256 asked about is the one added', async () => {
  const file = await packed({}, { 'README.md': 'first' })
  const first = await sha256(file)
  const other = await packed({}, { 'README.md': 'second' }, 'second')
  await addFrom(
    { file },
    deps({
      ask: async (one) => {
        expect(one.sha256).toBe(first)
        // The file the person picked changes under the question: what was read is what is added.
        await writeFile(file, await readFile(other))
        return true
      }
    })
  )
  expect(await readFile(join(into, 'kit', 'README.md'), 'utf8')).toBe('first')
})

test.each([
  ['not gzip', async () => gzipless('<html>Not found</html>'), 'This is not a gzip archive.'],
  ['no tar', async () => gzipless(gzipSync('x'.repeat(2048))), 'bad checksum']
])('a refused archive leaves nothing in installed or the cache: %s', async (_what, make, words) => {
  const file = await make()
  for (const source of [{ file }, { url: 'https://example.test/kit.tgz?key=secret' }]) {
    const refusal = await addFrom(source, deps({ fetcher: serving(file) })).then(() => '', (e: Error) => e.message)
    expect(refusal).toContain(words)
    expect(refusal).not.toContain(root)
    expect(refusal).not.toContain('secret')
    expect(await added()).toEqual([])
    expect(await readdir(downloads).catch(() => [])).toEqual([])
  }
  expect(asked).toEqual([])
})

async function gzipless(bytes: string | Buffer): Promise<string> {
  const file = join(root, 'picked-by-the-person.tgz')
  await writeFile(file, bytes)
  return file
}

/** An archive of these files under the top folder `top`, by the SDK's own tar writer. */
async function tarred(top: string, files: Record<string, string>): Promise<string> {
  const { ustar } = (await import(resolve(__dirname, '../../../../sdk/bin/tar.mjs'))) as { ustar(entries: Array<{ path: string; mode: number; data?: Buffer }>): Buffer }
  return gzipless(gzipSync(ustar([{ path: top, mode: 0o755 }, ...Object.entries(files).map(([path, text]) => ({ path: `${top}/${path}`, mode: 0o644, data: Buffer.from(text) }))])))
}

test.each([
  ['has no toolkit.json', () => tarred('kit', { 'a.txt': 'x' }), 'There is no toolkit.json in the archive'],
  ["has a top folder that is not the manifest's id", () => tarred('other', { 'toolkit.json': JSON.stringify(MANIFEST) }), 'the archive\'s top folder is "other", and its toolkit.json says the id is kit'],
  ['has a bad manifest', () => tarred('kit', { 'toolkit.json': JSON.stringify({ ...MANIFEST, version: 'one' }) }), 'version must be a semver version']
])('an archive that %s is refused with nothing left', async (_what, make, words) => {
  await expect(addFrom({ file: await make() }, deps())).rejects.toThrow(new RegExp(words.replace(/[.]/g, '\\.'), 'i'))
  expect(await added()).toEqual([])
  expect(asked).toEqual([])
})

test('neither a file that is not there nor an address that is not https is said back', async () => {
  const file = join(root, 'somewhere-private', 'kit.tgz')
  const missing = await addFrom({ file }, deps()).then(() => '', (e: Error) => e.message)
  expect(missing).toContain('could not be read (ENOENT)')
  expect(missing).not.toContain('somewhere-private')
  const http = await addFrom({ url: 'http://example.test/kit.tgz?key=secret' }, deps()).then(() => '', (e: Error) => e.message)
  expect(http).toBe('Only an https address can be downloaded.')
  expect(await added()).toEqual([])
  expect(await readdir(downloads).catch(() => [])).toEqual([])
})

test("a failure of a folder's copy names what is inside it, never where it is", async () => {
  const from = await folder({}, { 'z.txt': 'x' })
  await chmod(join(from, 'z.txt'), 0o000)
  const refusal = await install(from).then(() => '', (e: Error) => e.message)
  expect(refusal).toContain('z.txt')
  expect(refusal).not.toContain(root)
})

test('a download cancelled as its bytes come answers null, says it is over, and leaves nothing', async () => {
  const stop = new AbortController()
  const told: unknown[] = []
  const endless: typeof fetch = async () => new Response(new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array(10)) }))
  const done = addFrom(
    { url: 'https://example.test/kit.tgz' },
    deps({
      fetcher: endless,
      signal: stop.signal,
      downloading: (now) => {
        told.push(now)
        if (now && now.bytes > 0) stop.abort()
      }
    })
  )
  expect(await done).toBeNull()
  expect(told).toEqual([{ from: 'https://example.test/kit.tgz', bytes: 0 }, { from: 'https://example.test/kit.tgz', bytes: 10 }, null])
  expect(asked).toEqual([])
  expect(await added()).toEqual([])
  expect(await readdir(downloads)).toEqual([])
})

test('a cancel that comes with the last byte still stops it before the question', async () => {
  const file = await packed()
  const stop = new AbortController()
  const whole = (await stat(file)).size
  const done = addFrom({ url: 'https://example.test/kit.tgz' }, deps({ fetcher: serving(file), signal: stop.signal, downloading: (now) => void (now?.bytes === whole && stop.abort()) }))
  expect(await done).toBeNull()
  expect(asked).toEqual([])
  expect(await added()).toEqual([])
  expect(await readdir(downloads)).toEqual([])
})

test('sweep takes away what an earlier run left half added, and nothing else', async () => {
  await put(join(into, '.adding-abc'), { 'a.txt': 'x' })
  await put(join(into, '.gone-abc'), { 'a.txt': 'x' })
  await put(join(into, 'kit'), { 'toolkit.json': '{}' })
  await put(downloads, { 'left.tgz': 'x' })
  await sweep(into, downloads, told)
  expect((await added()).sort()).toEqual(['.gone-abc', 'kit'])
  expect(await readdir(downloads).catch(() => [])).toEqual([])
  await sweep(join(root, 'not-there'), join(root, 'nor-this'), told)
})

const old = (version: string): Record<string, string> => ({ 'toolkit.json': JSON.stringify({ ...MANIFEST, version }) })

test('an old copy that a cut short swap left, with nothing in its id’s place, is put back', async () => {
  await put(join(into, '.gone-abc'), old('1.0.0'))
  await sweep(into, downloads, told)
  expect(await added()).toEqual(['kit'])
  expect(await readFile(join(into, 'kit', 'toolkit.json'), 'utf8')).toContain('1.0.0')
  expect(notices).toEqual([])
})

test('an old copy whose id’s place is taken is left where it is, and the person is told', async () => {
  await put(join(into, '.gone-abc'), old('1.0.0'))
  await put(join(into, 'kit'), old('2.0.0'))
  await sweep(into, downloads, told)
  expect((await added()).sort()).toEqual(['.gone-abc', 'kit'])
  expect(await readFile(join(into, 'kit', 'toolkit.json'), 'utf8')).toContain('2.0.0')
  expect(notices).toEqual([[`gone:${join(into, '.gone-abc')}`, expect.stringContaining(join(into, '.gone-abc'))]])
  expect(notices[0]![1]).toContain('kit 1.0.0')
})

test('of two old copies of one id, one is put back and the person is told of the other', async () => {
  await put(join(into, '.gone-abc'), old('1.0.0'))
  await put(join(into, '.gone-def'), old('1.1.0'))
  await sweep(into, downloads, told)
  expect((await added()).sort()).toEqual(['.gone-def', 'kit'])
  expect(notices).toHaveLength(1)
})

test('what is left of an old copy and cannot be read as a toolkit is left, and the person is told', async () => {
  await put(join(into, '.gone-abc'), { 'a.txt': 'x' })
  await sweep(into, downloads, told)
  expect(await added()).toEqual(['.gone-abc'])
  expect(notices).toEqual([[`gone:${join(into, '.gone-abc')}`, expect.stringContaining(join(into, '.gone-abc'))]])
})

test('refused: over MAX_TOOLKIT_BYTES in total; what is skipped does not count', async () => {
  expect(MAX_TOOLKIT_BYTES).toBe(200 * 1024 * 1024)
  const from = await folder({}, { 'one.bin': '', 'two.bin': '', 'node_modules/big.bin': '' })
  // Sparse: no such amount is written to the disk.
  await truncate(join(from, 'one.bin'), MAX_TOOLKIT_BYTES / 2)
  await truncate(join(from, 'two.bin'), MAX_TOOLKIT_BYTES / 2)
  await expect(install(from, into)).rejects.toThrow('This folder holds more than 200 MB')
  expect(await added()).toEqual([])
  await truncate(join(from, 'one.bin'), 10)
  await truncate(join(from, 'two.bin'), 10)
  await truncate(join(from, 'node_modules', 'big.bin'), MAX_TOOLKIT_BYTES + 1)
  await install(from, into)
  expect(await added()).toEqual(['kit'])
})

test.each([
  ['a folder', async (from: string) => symlink(root, join(from, 'away'))],
  ['a file', async (from: string) => symlink('../outside.txt', join(from, 'away'))],
  ['nothing that is there', async (from: string) => symlink('/nowhere/at/all', join(from, 'away'))],
  ['out by way of nothing', async (from: string) => symlink('../gone', join(from, 'away'))]
])('refused: a link out of the folder, to %s', async (_what, link) => {
  await writeFile(join(root, 'outside.txt'), 'x')
  const from = await folder({}, { 'a/b.txt': 'x' })
  await link(from)
  await expect(install(from, into)).rejects.toThrow('away is a link that leads out of the folder')
  expect(await added()).toEqual([])
})

test('a copy that fails half way leaves no folder of that id', async () => {
  const from = await folder({}, { 'a.txt': 'x', 'z.txt': 'x' })
  // It can be seen and measured, and not read: the copy fails once it has begun.
  await chmod(join(from, 'z.txt'), 0o000)
  await expect(install(from, into)).rejects.toThrow(/z\.txt/)
  expect(await added()).toEqual([])
})

test('uninstall removes <into>/<id> and nothing else', async () => {
  await install(await folder(), into)
  await install(await folder({ id: 'other' }, {}, 'second'), into)
  await put(join(root, 'data'), { 'envs/kit/marker': 'x' })
  await uninstall('kit', into)
  expect(await added()).toEqual(['other'])
  expect(await tree(join(root, 'data'))).toEqual(['envs', 'envs/kit', 'envs/kit/marker', 'toolkits', 'toolkits/other', 'toolkits/other/toolkit.json'])
})

test('uninstall of a linked folder takes the link away and leaves what it led to', async () => {
  const from = await folder()
  await mkdir(into, { recursive: true })
  await symlink(from, join(into, 'kit'))
  await uninstall('kit', into)
  expect(await added()).toEqual([])
  expect(await tree(from)).toEqual(['toolkit.json'])
})

test.each(['', '.', '..', 'a/b', '../data'])('uninstall refuses %j, which is no one folder', async (name) => {
  await install(await folder(), into)
  await expect(uninstall(name, into)).rejects.toThrow('is not the name of a folder')
  expect(await added()).toEqual(['kit'])
})
