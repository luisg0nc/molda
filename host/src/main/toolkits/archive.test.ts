import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { MAX_ARCHIVE_BYTES, MOST_ENTRIES, MAX_TOOLKIT_BYTES as MOST_UNPACKED, unpack } from './archive'
import { MAX_TOOLKIT_BYTES } from './install'

let root: string
/** The empty folder an archive is unpacked into. */
let into: string

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'molda-archive-')))
  into = join(root, 'into')
  await mkdir(into)
})
afterEach(() => rm(root, { recursive: true, force: true }))

interface Header {
  name: string | Buffer
  prefix?: string | Buffer
  type?: string
  size?: number
  /** The size field as written, for one that is not an octal number. */
  sizeField?: Buffer
  mode?: number
  link?: string
  magic?: string
}

/** One ustar header, made by hand so that a test can write any of its fields as it likes. */
function header({ name, prefix = '', type = '0', size = 0, sizeField, mode = 0o644, link = '', magic = 'ustar\x0000' }: Header): Buffer {
  const block = Buffer.alloc(512)
  const put = (value: string | Buffer, at: number, most: number): void => {
    const bytes = Buffer.from(value)
    if (bytes.length > most) throw new Error(`the test's field is too long: ${bytes.length} > ${most}`)
    bytes.copy(block, at)
  }
  const octal = (value: number, at: number, width: number): void => put(`${value.toString(8).padStart(width - 1, '0')}\0`, at, width)
  put(name, 0, 100)
  octal(mode, 100, 8)
  octal(0, 108, 8)
  octal(0, 116, 8)
  if (sizeField) put(sizeField, 124, 12)
  else octal(size, 124, 12)
  octal(315532800, 136, 12)
  block.fill(' ', 148, 156)
  put(type, 156, 1)
  put(link, 157, 100)
  put(magic, 257, 8)
  put(prefix, 345, 155)
  put(`${block.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148, 8)
  return block
}

/** A header with its data, padded to whole blocks. */
function entry(name: string | Buffer, data: string | Buffer = '', over: Partial<Header> = {}): Buffer {
  const bytes = Buffer.from(data)
  return Buffer.concat([header({ name, size: bytes.length, ...over }), bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)])
}
const dir = (name: string, over: Partial<Header> = {}): Buffer => entry(name, '', { type: '5', mode: 0o755, ...over })

const END = Buffer.alloc(1024)
const tar = (...entries: Buffer[]): Buffer => Buffer.concat([...entries, END])

async function archive(bytes: Buffer, name = 'kit-1.0.0.tgz'): Promise<string> {
  const file = join(root, name)
  await writeFile(file, bytes)
  return file
}
const tgz = (...entries: Buffer[]): Promise<string> => archive(gzipSync(tar(...entries)))

/** Every file and folder under a folder, by its path from it. */
const tree = async (folder: string): Promise<string[]> => (await readdir(folder, { recursive: true })).sort()
const sha256 = async (file: string): Promise<string> => createHash('sha256').update(await readFile(file)).digest('hex')

/** A file the archive may well hold, ahead of what is wrong with it: refusing the whole has to take it away again. */
const GOOD = entry('kit/toolkit.json', '{"id":"kit"}')

/** Refused with these words, which name no folder of this computer, and `into` is left empty. */
async function refused(file: string, words: RegExp): Promise<void> {
  const why = await unpack(file, into).then(
    () => 'it was unpacked',
    (e: Error) => e.message
  )
  expect(why).toMatch(words)
  expect(why).not.toContain(root)
  expect(await tree(into)).toEqual([])
  expect((await readdir(root)).filter((name) => name !== 'into' && !name.endsWith('.tgz'))).toEqual([])
}

test('the limits are those of adding a folder, and of the plan', () => {
  expect(MOST_UNPACKED).toBe(MAX_TOOLKIT_BYTES)
  expect(MAX_ARCHIVE_BYTES).toBe(200 * 1024 * 1024)
  expect(MOST_ENTRIES).toBe(5000)
})

describe('what is unpacked', () => {
  test("a plain archive's files and folders, and its top folder, size and hash", async () => {
    const big = Buffer.alloc(200_000, 'abcdefg')
    const file = await tgz(
      dir('kit/'),
      dir('kit/dist/'),
      entry('kit/dist/main.js', big),
      entry('kit/empty', ''),
      entry('kit/run.sh', '#!/bin/sh\n', { mode: 0o755 }),
      entry('kit/toolkit.json', '{}', { mode: 0o600 })
    )
    expect(await unpack(file, into)).toEqual({ top: 'kit', bytes: big.length + 10 + 2, sha256: await sha256(file) })
    expect(await tree(into)).toEqual(['kit', 'kit/dist', 'kit/dist/main.js', 'kit/empty', 'kit/run.sh', 'kit/toolkit.json'])
    expect(await readFile(join(into, 'kit/dist/main.js'))).toEqual(big)
  })

  test('an executable file is 0755 and any other 0644, whatever else the archive says', async () => {
    const before = process.umask(0o077)
    try {
      await unpack(await tgz(entry('kit/run', 'x', { mode: 0o4700 }), entry('kit/read', 'x', { mode: 0o666 }), dir('kit/sub', { mode: 0o000 })), into)
    } finally {
      process.umask(before)
    }
    const mode = async (path: string): Promise<number> => (await lstat(join(into, path))).mode & 0o7777
    expect(await mode('kit/run')).toBe(0o755)
    expect(await mode('kit/read')).toBe(0o644)
    expect(await mode('kit/sub')).toBe(0o755)
    expect(await mode('kit')).toBe(0o755)
  })

  test('folders no entry names are made, and a folder may be named after what is in it', async () => {
    await unpack(await tgz(entry('kit/a/b/c.txt', 'c'), dir('kit/a/')), into)
    expect(await tree(into)).toEqual(['kit', 'kit/a', 'kit/a/b', 'kit/a/b/c.txt'])
  })

  test("a path split into ustar's prefix and name", async () => {
    const prefix = `kit/${'p'.repeat(100)}`
    const name = 'n'.repeat(100)
    await unpack(await tgz(entry(name, 'x', { prefix })), into)
    expect(await readFile(join(into, prefix, name), 'utf8')).toBe('x')
  })

  test('a path of 240 bytes after the top folder, and one 32 folders deep', async () => {
    const prefix = `kit/${'p'.repeat(139)}`
    const deep = `kit/${'d/'.repeat(32)}f`
    await unpack(await tgz(entry('n'.repeat(100), 'x', { prefix }), entry(deep.slice(-59), 'y', { prefix: deep.slice(0, -60) })), into)
    expect(await readFile(join(into, deep), 'utf8')).toBe('y')
  })

  test(`${5000} entries`, async () => {
    const entries = Array.from({ length: MOST_ENTRIES }, (_, i) => entry(`kit/${i}`))
    await unpack(await tgz(...entries), into)
    expect(await readdir(join(into, 'kit'))).toHaveLength(MOST_ENTRIES)
  })

  test('a name with spaces and letters beyond ASCII', async () => {
    await unpack(await tgz(entry('kit/a peça.txt', 'x')), into)
    expect(await readdir(join(into, 'kit'))).toEqual(['a peça.txt'])
  })

  test('zeros after the end, as tar pads to its record', async () => {
    await unpack(await archive(gzipSync(Buffer.concat([tar(GOOD), Buffer.alloc(10_240)]))), into)
    expect(await tree(into)).toEqual(['kit', 'kit/toolkit.json'])
  })

  const hasTar = spawnSync('tar', ['--version']).stdout?.toString().includes('GNU tar') ?? false
  test.skipIf(!hasTar)('what GNU tar writes as plain ustar', async () => {
    await mkdir(join(root, 'source/kit/dist'), { recursive: true })
    await writeFile(join(root, 'source/kit/dist/main.js'), 'main')
    await writeFile(join(root, 'source/kit/run.sh'), 'run')
    await chmod(join(root, 'source/kit/run.sh'), 0o755)
    const file = join(root, 'made.tgz')
    execFileSync('tar', ['--format=ustar', '-czf', file, '-C', join(root, 'source'), 'kit'])
    expect(await unpack(file, into)).toEqual({ top: 'kit', bytes: 7, sha256: await sha256(file) })
    expect(await tree(into)).toEqual(['kit', 'kit/dist', 'kit/dist/main.js', 'kit/run.sh'])
  })

  // The packer is the SDK's, run as the program it is.
  const PACKER = resolve(__dirname, '../../../../sdk/bin/molda-pack.mjs')
  test.skipIf(!existsSync(PACKER))('what molda-pack writes, with the hash sha256sum gives', async () => {
    const kit = join(root, 'source')
    const manifest = { id: 'kit', name: 'Kit', version: '1.2.0', sdk: '^1.0.0', description: 'A fixture', main: 'dist/main.js', items: [], dependsOn: [] }
    for (const [path, text] of Object.entries({ 'toolkit.json': JSON.stringify(manifest), 'dist/main.js': 'export function activate() {}' })) {
      await mkdir(dirname(join(kit, path)), { recursive: true })
      await writeFile(join(kit, path), text)
    }
    const out = join(root, 'out')
    await mkdir(out)
    execFileSync(process.execPath, [PACKER, '--out', out], { cwd: kit })
    const file = join(out, 'kit-1.2.0.tgz')
    const said = execFileSync('sha256sum', [file]).toString().split(' ')[0]
    expect(await unpack(file, into)).toMatchObject({ top: 'kit', sha256: said })
    expect(await tree(into)).toEqual(['kit', 'kit/dist', 'kit/dist/main.js', 'kit/toolkit.json'])
    await rm(out, { recursive: true })
    await rm(kit, { recursive: true })
  })
})

describe('refused whole', () => {
  test.each<[string, Buffer, RegExp]>([
    ['a symlink', entry('kit/link', '', { type: '2', link: '/etc/passwd' }), /"kit\/link" is a symbolic link/],
    ['a hard link', entry('kit/link', '', { type: '1', link: 'kit/toolkit.json' }), /"kit\/link" is a hard link/],
    ['a device', entry('kit/dev', '', { type: '3' }), /neither a file nor a folder/],
    ['a pipe', entry('kit/pipe', '', { type: '6' }), /neither a file nor a folder/],
    ['a contiguous file', entry('kit/c', 'x', { type: '7' }), /neither a file nor a folder/],
    ['a pax header', entry('kit/PaxHeader', '15 path=kit/zz\n', { type: 'x' }), /pax header/],
    ['a global pax header', entry('pax_global_header', '15 comment=abc\n', { type: 'g' }), /pax header/],
    ['a GNU long name', entry('././@LongLink', 'kit/long\0', { type: 'L' }), /GNU header/],
    ['a GNU long link', entry('././@LongLink', 'kit/long\0', { type: 'K' }), /GNU header/],
    ['a GNU archive', entry('kit/x', 'x', { magic: 'ustar  \0' }), /not plain ustar/],
    ['an old tar with no magic', entry('kit/x', 'x', { magic: '' }), /not plain ustar/],
    ['../x', entry('../x', 'x'), /"\.\.\/x" is not a path inside/],
    ['.. further down', entry('kit/a/../../x', 'x'), /not a path inside/],
    ['.. in the prefix', entry('x', 'x', { prefix: 'kit/..' }), /not a path inside/],
    ['/etc/x', entry('/etc/x', 'x'), /"\/etc\/x" is not a path inside/],
    ['a . segment', entry('kit/./x', 'x'), /not a path inside/],
    ['an empty segment', entry('kit//x', 'x'), /not a path inside/],
    ['no name', entry('', 'x'), /not a path inside/],
    ['a file with a trailing slash', entry('kit/x/', 'x'), /not a path inside/],
    ['two top folders', entry('other/x', 'x'), /two top folders, "kit" and "other"/],
    ['a backslash in a name', entry('kit/a\\b', 'x'), /backslash/],
    ['a NUL in a name', entry(Buffer.from('kit/a\0b'), 'x'), /NUL/],
    ['a NUL in a prefix', entry('x', 'x', { prefix: Buffer.from('kit/a\0b') }), /NUL/],
    ['a name that is not UTF-8', entry(Buffer.from([0x6b, 0x69, 0x74, 0x2f, 0xff]), 'x'), /not UTF-8/],
    ['a path of 241 bytes', entry('n'.repeat(100), 'x', { prefix: `kit/${'p'.repeat(140)}` }), /longer than 240 bytes/],
    ['a path of fewer letters and more than 240 bytes', entry('é'.repeat(50), 'x', { prefix: `kit/${'é'.repeat(70)}` }), /longer than 240 bytes/],
    ['a file 33 folders deep', entry('f', 'x', { prefix: `kit/${'d/'.repeat(32)}d` }), /deeper than 32 folders/],
    ['a folder 33 folders deep', dir(`${'d/'.repeat(33)}`, { prefix: 'kit' }), /deeper than 32 folders/],
    ['the same file twice', entry('kit/toolkit.json', 'x'), /twice/],
    ['the same folder twice', Buffer.concat([dir('kit/a/'), dir('kit/a')]), /twice/],
    ['a file where a folder is', entry('kit/toolkit.json/x', 'x'), /both a file and a folder/],
    ['a folder where a file is', dir('kit/toolkit.json/'), /twice|both a file and a folder/],
    ['a file over a folder', Buffer.concat([dir('kit/a/'), entry('kit/a', 'x')]), /twice/],
    ['a file over a folder no entry named', Buffer.concat([entry('kit/a/x', 'x'), entry('kit/a', 'x')]), /both a file and a folder/],
    ['a folder with data', entry('kit/a/', 'x', { type: '5' }), /a folder with data/],
    ['a size in base 256', entry('kit/x', '', { sizeField: Buffer.from([0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]) }), /size/],
    ['a size that is no number', entry('kit/x', '', { sizeField: Buffer.from('12z') }), /size/]
  ])('%s', async (_, bad, words) => {
    await refused(await tgz(GOOD, bad), words)
  })

  test('a file with no top folder', async () => {
    await refused(await tgz(entry('toolkit.json', 'x')), /not inside one top folder/)
  })

  test('a bad header checksum', async () => {
    const bad = entry('kit/x', 'x')
    bad[0] = 'K'.charCodeAt(0)
    await refused(await tgz(GOOD, bad), /checksum/)
  })

  test('nothing in it', async () => {
    await refused(await tgz(), /nothing/)
  })

  test('gzip that ends early', async () => {
    const whole = gzipSync(tar(GOOD, entry('kit/x', Buffer.alloc(100_000, 'q'))))
    await refused(await archive(whole.subarray(0, whole.length - 20)), /ends early|not a whole gzip/)
  })

  test('gzip with its last bytes wrong', async () => {
    const whole = gzipSync(tar(GOOD))
    whole.writeUInt32LE(0, whole.length - 8)
    await refused(await archive(whole), /not a whole gzip/)
  })

  test("a tar that ends in the middle of a file's data", async () => {
    await refused(await archive(gzipSync(Buffer.concat([GOOD, header({ name: 'kit/x', size: 5000 }), Buffer.alloc(512)]))), /ends early/)
  })

  test('a tar that ends in the middle of a header', async () => {
    await refused(await archive(gzipSync(Buffer.concat([GOOD, Buffer.from('kit/x')]))), /ends early/)
  })

  test('a tar without its end', async () => {
    await refused(await archive(gzipSync(GOOD)), /ends early/)
    await refused(await archive(gzipSync(Buffer.concat([GOOD, Buffer.alloc(512)]))), /ends early/)
  })

  test('an entry after the end', async () => {
    await refused(await archive(gzipSync(Buffer.concat([tar(GOOD), entry('kit/x', 'x')]))), /after its end/)
    await refused(await archive(gzipSync(Buffer.concat([GOOD, Buffer.alloc(512), entry('kit/x', 'x'), END]))), /after its end/)
  })

  test('zeros without end after the end', async () => {
    await refused(await archive(gzipSync(Buffer.concat([tar(GOOD), Buffer.alloc(2 * 1024 * 1024)]))), /after its end/)
  })

  test('what is not gzip, such as a page saved as an archive', async () => {
    await refused(await archive(Buffer.from('<!doctype html><title>Not found</title>')), /not a gzip/)
    await refused(await archive(tar(GOOD)), /not a gzip/)
    await refused(await archive(Buffer.alloc(0)), /ends early|not a/)
  })

  test(`more than ${5000} entries`, async () => {
    const entries = Array.from({ length: MOST_ENTRIES + 1 }, (_, i) => entry(`kit/${i}`))
    await refused(await tgz(...entries), /more than 5000/)
  })

  // The sizes alone refuse these: no such bytes are in the archive, which ends where they would begin.
  test('more than 200 MB unpacked, by the sizes its headers give', async () => {
    await refused(await archive(gzipSync(header({ name: 'kit/big', size: MOST_UNPACKED + 1 }))), /more than 200 MB/)
    await refused(await archive(gzipSync(Buffer.concat([GOOD, header({ name: 'kit/big', size: MOST_UNPACKED })]))), /more than 200 MB/)
  })

  test('an archive over 200 MB as it is', async () => {
    const file = await archive(gzipSync(tar(GOOD)))
    await truncate(file, MAX_ARCHIVE_BYTES + 1)
    await refused(file, /more than 200 MB/)
  })

  test('what is no file', async () => {
    await mkdir(join(root, 'folder.tgz'))
    await refused(join(root, 'folder.tgz'), /not a file/)
    execFileSync('mkfifo', [join(root, 'pipe.tgz')])
    await refused(join(root, 'pipe.tgz'), /not a file/)
    await refused(join(root, 'missing.tgz'), /could not be read \(ENOENT\)/)
  })

  test('an abort before it starts, and one while it runs', async () => {
    const file = await tgz(GOOD, ...Array.from({ length: 2000 }, (_, i) => entry(`kit/${i}`, 'x')))
    await expect(unpack(file, into, AbortSignal.abort())).rejects.toThrow(/cancelled/)
    expect(await tree(into)).toEqual([])
    const stop = new AbortController()
    const done = unpack(file, into, stop.signal)
    const why = expect(done).rejects.toThrow(/cancelled/)
    while (!existsSync(join(into, 'kit'))) await new Promise((next) => setImmediate(next))
    stop.abort()
    await why
    expect(await tree(into)).toEqual([])
  })
})

describe('the folder it is unpacked into', () => {
  test('one with something in it is refused, and left as it is', async () => {
    await writeFile(join(into, 'mine'), 'kept')
    await expect(unpack(await tgz(GOOD), into)).rejects.toThrow(/empty folder/)
    expect(await tree(into)).toEqual(['mine'])
  })

  test('a link to a folder is refused, and nothing is written where it leads', async () => {
    const other = join(root, 'other')
    await mkdir(other)
    await rm(into, { recursive: true })
    await symlink(other, into)
    await expect(unpack(await tgz(GOOD), into)).rejects.toThrow(/empty folder/)
    expect(await tree(other)).toEqual([])
  })

  test('one that is not there is refused', async () => {
    await expect(unpack(await tgz(GOOD), join(root, 'gone'))).rejects.toThrow(/empty folder/)
    expect(existsSync(join(root, 'gone'))).toBe(false)
  })
})
