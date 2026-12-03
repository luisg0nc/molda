#!/usr/bin/env node
// Writes a toolkit's archive, `<id>-<version>.tgz`, from the folder it is run in. docs/toolkits.md, "Packing a
// toolkit", says what the archive is and what a host refuses of one; nothing is written that a host would refuse for
// its shape. It builds nothing, and it reads of `toolkit.json` only what says which files to take: the whole check of
// a manifest is the host's, when the toolkit is added.

import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { ustar } from './tar.mjs'

const USAGE = 'molda-pack [--out <dir>] [--test]'

const MB = 1024 * 1024
/** The archive itself, and what its files hold. */
const MOST_BYTES = 200 * MB
const MOST_ENTRIES = 5000
/** Of a path after the top folder. */
const MOST_PATH_BYTES = 240
const MOST_FOLDERS_DEEP = 32

/** What is packed whole when it is there, beside what the manifest names. */
const FOLDERS = ['engine', 'manual']
const FILES = ['LICENSE', 'NOTICE', 'README.md']

/**
 * What of `engine/` stays behind, whatever it is, a link too: its tests, at its top only, and at any depth what a
 * computer makes of it.
 */
const MADE_HERE = new Set(['.venv', '__pycache__', '.pytest_cache', '.ruff_cache', '.mypy_cache'])
const leftOutOfEngine = (path) => path === 'engine/tests' || MADE_HERE.has(posix.basename(path)) || path.endsWith('.pyc')

/** What is at `path` of the toolkit, following no link on the way to it or at it, or null where there is nothing. */
function at(root, path) {
  const parts = path.split('/')
  let what = null
  for (let i = 1; i <= parts.length; i++) {
    const so = parts.slice(0, i).join('/')
    try {
      what = lstatSync(join(root, so))
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null
      throw e
    }
    if (what.isSymbolicLink()) throw new Error(`${so} is a link: an archive holds only plain files and folders.`)
  }
  return what
}

/**
 * The entries of one archive, gathered by their paths after the top folder, each with the folders that lead to it. A
 * file's bytes are read when the archive is written, after every limit has been held to its size.
 */
function gathering(root) {
  const found = new Map()
  let bytes = 0

  function add(path, what) {
    if (found.has(path)) return
    const folder = what.isDirectory()
    if (!folder && !what.isFile()) throw new Error(`${path} is neither a file nor a folder.`)
    const parent = posix.dirname(path)
    if (parent !== '.') add(parent, at(root, parent))
    if (path.includes('\\')) throw new Error(`${path} has a backslash in its name.`)
    if (Buffer.byteLength(path) > MOST_PATH_BYTES) throw new Error(`${path} is longer than ${MOST_PATH_BYTES} bytes.`)
    if (path.split('/').length - (folder ? 0 : 1) > MOST_FOLDERS_DEEP) throw new Error(`${path} is more than ${MOST_FOLDERS_DEEP} folders deep.`)
    if (!folder) bytes += what.size
    if (bytes > MOST_BYTES) throw new Error(`What would be packed holds more than ${MOST_BYTES / MB} MB.`)
    found.set(path, { folder, executable: !folder && (what.mode & 0o111) !== 0 })
    // The top folder is an entry too.
    if (found.size + 1 > MOST_ENTRIES) throw new Error(`There are more than ${MOST_ENTRIES} files and folders to pack.`)
  }

  /** `path`, which is `what`, and all that is in it but what `leftOut` names. */
  function walk(path, what, leftOut) {
    add(path, what)
    if (!what.isDirectory()) return
    for (const name of readdirSync(join(root, path))) {
      const inside = `${path}/${name}`
      if (!leftOut(inside)) walk(inside, at(root, inside), leftOut)
    }
  }

  /** The gzipped tar, under one top folder named `id`. */
  function archive(id) {
    const sorted = [...found].sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
    const tar = ustar([
      { path: id, mode: 0o755 },
      ...sorted.map(([path, { folder, executable }]) => ({
        path: `${id}/${path}`,
        mode: folder || executable ? 0o755 : 0o644,
        ...(folder ? {} : { data: readFileSync(join(root, path)) })
      }))
    ])
    // zlib writes 0 for the gzip header's time.
    const gzipped = gzipSync(tar)
    if (gzipped.length > MOST_BYTES) throw new Error(`The archive would be larger than ${MOST_BYTES / MB} MB.`)
    return gzipped
  }

  return { walk, archive }
}

/** A path the manifest names, without `./` and a closing `/`, which has to stay inside the toolkit's folder. */
function named(field, value) {
  const path = typeof value === 'string' ? posix.normalize(value).replace(/\/$/, '') : ''
  if (path === '' || path === '.' || path === '..' || path.startsWith('../') || path.startsWith('/')) {
    throw new Error(`toolkit.json: ${field} must be a relative path to something inside the toolkit.`)
  }
  return path
}

/** What of the manifest says which files to take. */
function readManifest(root) {
  if (!at(root, 'toolkit.json')?.isFile()) throw new Error('There is no toolkit.json in this folder.')
  let manifest
  try {
    manifest = JSON.parse(readFileSync(join(root, 'toolkit.json'), 'utf8'))
  } catch (e) {
    throw new Error(`toolkit.json is not JSON: ${e.message.replace(/\s+/g, ' ')}`)
  }
  // The two make the archive's name, and the id its top folder's.
  const { id, version } = manifest ?? {}
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{1,30}$/.test(id)) throw new Error('toolkit.json: id must be 2 to 31 small letters, digits or hyphens, a letter first.')
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error('toolkit.json: version must be a semver version, such as 1.0.0.')
  }
  return manifest
}

/** The archive of the toolkit at `root`. */
function toolkitArchive(root, manifest) {
  const { walk, archive } = gathering(root)
  const take = (path, leftOut = () => false) => walk(path, at(root, path), leftOut)

  /** Takes what the manifest names at `field`, which must be there and be `a`. */
  function asked(field, value, a) {
    const path = named(field, value)
    const what = at(root, path)
    if (!what || !(a === 'file' ? what.isFile() : what.isDirectory())) throw new Error(`toolkit.json: ${field} names ${path}, and there is no such ${a}.`)
    walk(path, what, () => false)
  }

  take('toolkit.json')
  // The two modules are what `dist/` is for: one that is elsewhere would be missing from the archive.
  for (const field of ['main', 'ui']) {
    if (manifest[field] === undefined) continue
    if (!named(field, manifest[field]).startsWith('dist/')) throw new Error(`toolkit.json: ${field} must be a file in dist/.`)
    asked(field, manifest[field], 'file')
  }
  if (at(root, 'dist')) take('dist')
  for (const folder of FOLDERS) if (at(root, folder)) take(folder, folder === 'engine' ? leftOutOfEngine : undefined)
  for (const file of FILES) if (at(root, file)) take(file)
  for (const field of ['skill', 'agents']) if (manifest[field] !== undefined) asked(field, manifest[field], 'folder')
  for (const [field, set] of [['icon', manifest.icon], ['icon.small', manifest.icon?.small]]) {
    if (set?.light !== undefined) asked(`${field}.light`, set.light, 'file')
  }
  return archive(manifest.id)
}

/** The archive of `test/` alone, which MOLDA's own checks run. */
function testArchive(root, manifest) {
  const { walk, archive } = gathering(root)
  const what = at(root, 'test')
  if (!what?.isDirectory()) throw new Error('--test packs test/, and there is no such folder.')
  walk('test', what, () => false)
  return archive(manifest.id)
}

/**
 * Packs the toolkit in `folder` into `out`, which is from `folder` when it is relative. Throws why in words, and then
 * nothing is written.
 */
export function pack(folder, { out = '.', test = false } = {}) {
  const root = resolve(folder)
  const manifest = readManifest(root)
  const stem = `${manifest.id}-${manifest.version}`
  // Both are made before either is written.
  const made = [{ name: `${stem}.tgz`, bytes: toolkitArchive(root, manifest) }]
  if (test) made.push({ name: `${stem}.test.tgz`, bytes: testArchive(root, manifest) })
  const into = resolve(root, out)
  mkdirSync(into, { recursive: true })
  return made.map(({ name, bytes }) => {
    const file = join(into, name)
    writeFileSync(file, bytes)
    return { name, file, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  })
}

function options(args) {
  const read = {}
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--test') read.test = true
    else if (args[i] === '--out' && args[i + 1] !== undefined) read.out = args[++i]
    else throw new Error(`How it is used: ${USAGE}`)
  }
  return read
}

// Run as a program, not imported. A package manager may start it through a link.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    for (const one of pack(process.cwd(), options(process.argv.slice(2)))) console.log(`${one.name}  ${one.bytes} bytes  sha256 ${one.sha256}`)
  } catch (e) {
    console.error(`molda-pack: ${e.message}`)
    process.exitCode = 1
  }
}
