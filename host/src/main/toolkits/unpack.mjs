// Unpacking a toolkit's archive: gzip of a plain POSIX ustar with one top folder. Plain JavaScript, since the fetch
// script runs it under node as it is, and the app's bundle takes it in; so one list of refusals holds for both. It
// reads strictly: what is not a plain file or a plain folder under the one top folder refuses the whole archive, and
// so does anything the format leaves two ways to read. The list is part of what a toolkit's author is promised
// (docs/toolkits.md, "Packing a toolkit"): a change to it is a change there too.
//
// Nothing here follows a link. The archive can put none in the folder, since a link entry is refused; every folder on
// the way to a file is one this call made; and each file is opened `wx`, which writes through nothing already there.

import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'

/** The most an archive may be, as it is. */
export const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024
/** The most a toolkit may be: here, what an archive's files add up to. */
export const MAX_TOOLKIT_BYTES = 200 * 1024 * 1024
/** The most entries an archive may have. */
export const MOST_ENTRIES = 5000
/** The most a path may be after its top folder, in bytes, and the most folders deep. */
const MOST_PATH_BYTES = 240
const MOST_FOLDERS = 32

const BLOCK = 512
/** A tar ends with two blocks of zeros, and is often padded with more to the size of its record. This is room for any. */
const MOST_ZEROS_AFTER = 1024 * 1024
const MB = 1024 * 1024

/** Why an archive is not unpacked, in words for the person. None names a folder of this computer. */
class Refused extends Error {}

const cancelled = () => new Refused('Unpacking the archive was cancelled.')
const endsEarly = () => new Refused('The archive ends early: it is not whole.')

/** A name from an archive, as a refusal says it: quoted, so that nothing in it is read as words, and cut. */
const quoted = (name) => JSON.stringify(name.length > 120 ? `${name.slice(0, 120)}…` : name)

/** The text of a name's field, which ends at its first NUL or where the field does. Only zeros may follow that NUL. */
function field(header, at, length) {
  const bytes = header.subarray(at, at + length)
  const nul = bytes.indexOf(0)
  if (nul === -1) return bytes
  if (bytes.subarray(nul).some((byte) => byte !== 0)) throw new Refused('A name in the archive has a NUL inside it.')
  return bytes.subarray(0, nul)
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function text(bytes) {
  try {
    return utf8.decode(bytes)
  } catch {
    throw new Refused('A name in the archive is not UTF-8.')
  }
}

/** A number as ustar writes one: octal digits, ended by a space or a NUL. GNU's base 256 is not one. */
function octal(header, at, length) {
  const found = /^ *([0-7]+)[ \0]*$/.exec(header.toString('latin1', at, at + length))
  return found ? parseInt(found[1], 8) : null
}

const KINDS = {
  1: 'a hard link',
  2: 'a symbolic link',
  x: 'a pax header',
  g: 'a pax header',
  L: 'a GNU header',
  K: 'a GNU header'
}

/** What a header says of its entry, once all of it is allowed: `{ name, segments, folder, size, executable }`. */
function readHeader(header) {
  let sum = 0
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : header[i]
  if (octal(header, 148, 8) !== sum) throw new Refused("A header in the archive has a bad checksum: it is damaged, or it is not a tar.")
  if (header.toString('latin1', 257, 265) !== 'ustar\x0000') throw new Refused('The archive is not plain ustar, the one kind of tar a toolkit is packed in.')

  const before = text(field(header, 345, 155))
  const after = text(field(header, 0, 100))
  const name = before === '' ? after : `${before}/${after}`
  const type = String.fromCharCode(header[156])
  const folder = type === '5'
  if (!folder && type !== '0' && type !== '\0') {
    const what = Object.hasOwn(KINDS, type) ? KINDS[type] : 'neither a file nor a folder'
    throw new Refused(`${quoted(name)} is ${what}: an archive holds only plain files and folders.`)
  }
  if (name.includes('\\')) throw new Refused(`${quoted(name)} has a backslash in its name.`)

  // A folder's name may end in one slash. Every other part of a path is a name of its own: none empty, `.` or `..`,
  // so that no path starts at the root or leads out.
  const segments = (folder && name.endsWith('/') ? name.slice(0, -1) : name).split('/')
  if (segments.some((part) => part === '' || part === '.' || part === '..')) throw new Refused(`${quoted(name)} is not a path inside the archive's top folder.`)
  if (!folder && segments.length === 1) throw new Refused(`${quoted(name)} is a file that is not inside one top folder.`)
  if (Buffer.byteLength(segments.slice(1).join('/')) > MOST_PATH_BYTES) {
    throw new Refused(`${quoted(name)} is a path longer than ${MOST_PATH_BYTES} bytes after the top folder.`)
  }
  if (segments.length - (folder ? 1 : 2) > MOST_FOLDERS) throw new Refused(`${quoted(name)} is deeper than ${MOST_FOLDERS} folders under the top folder.`)

  const size = octal(header, 124, 12)
  if (size === null) throw new Refused(`${quoted(name)} has a size that is not an octal number.`)
  if (folder && size !== 0) throw new Refused(`${quoted(name)} is a folder with data.`)
  return { name, segments, folder, size, executable: ((octal(header, 100, 8) ?? 0) & 0o111) !== 0 }
}

/** Reads a tar as its bytes come, into `into`. `feed` takes each piece, `end` says no more come, `close` lets go. */
function reader(into, signal) {
  /** The bytes of a header not all come yet. */
  const header = Buffer.alloc(BLOCK)
  let held = 0
  /** The file being written: its handle, the bytes still to come, and then the padding to skip. */
  let writing = null
  let left = 0
  let padding = 0
  /** How many blocks of zeros ended the tar, and the bytes of zeros after the first. */
  let zeros = 0
  let after = 0

  let top = null
  let entries = 0
  let bytes = 0
  /** Every path there is by now, and whether it is a folder; and those an entry named itself. */
  const folders = new Map()
  const named = new Set()

  async function makeFolder(path) {
    await mkdir(join(into, path))
    // As said, whatever this process's umask takes away.
    const handle = await open(join(into, path), constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
    try {
      await handle.chmod(0o755)
    } finally {
      await handle.close()
    }
    folders.set(path, true)
  }

  const bothWays = (name) => new Refused(`${quoted(name)} makes one path both a file and a folder.`)

  async function begin() {
    if (signal?.aborted) throw cancelled()
    const entry = readHeader(header)
    if (++entries > MOST_ENTRIES) throw new Refused(`The archive has more than ${MOST_ENTRIES} entries.`)
    top ??= entry.segments[0]
    if (entry.segments[0] !== top) {
      throw new Refused(`The archive has two top folders, ${quoted(top)} and ${quoted(entry.segments[0])}: it may have one.`)
    }
    // Before a byte of it is read: the size a header says is the size that would be written.
    bytes += entry.size
    if (bytes > MAX_TOOLKIT_BYTES) throw new Refused(`The archive holds more than ${MAX_TOOLKIT_BYTES / MB} MB, the most a toolkit may be.`)

    const path = entry.segments.join('/')
    if (named.has(path)) throw new Refused(`${quoted(entry.name)} is in the archive twice.`)
    named.add(path)
    for (let depth = 1; depth < entry.segments.length; depth++) {
      const above = entry.segments.slice(0, depth).join('/')
      if (folders.get(above) === false) throw bothWays(entry.name)
      if (!folders.has(above)) await makeFolder(above)
    }
    if (entry.folder) {
      if (!folders.has(path)) await makeFolder(path)
      return
    }
    if (folders.has(path)) throw bothWays(entry.name)
    folders.set(path, false)
    const mode = entry.executable ? 0o755 : 0o644
    writing = await open(join(into, path), 'wx', mode)
    await writing.chmod(mode)
    left = entry.size
    padding = (BLOCK - (entry.size % BLOCK)) % BLOCK
  }

  async function finishFile() {
    const done = writing
    writing = null
    await done.close()
  }

  return {
    async feed(chunk) {
      if (signal?.aborted) throw cancelled()
      let at = 0
      while (at < chunk.length) {
        if (writing) {
          const take = Math.min(left, chunk.length - at)
          await writing.writeFile(chunk.subarray(at, at + take))
          at += take
          left -= take
          if (left === 0) await finishFile()
        } else if (padding > 0) {
          const take = Math.min(padding, chunk.length - at)
          at += take
          padding -= take
        } else {
          const take = Math.min(BLOCK - held, chunk.length - at)
          chunk.copy(header, held, at, at + take)
          held += take
          at += take
          if (held < BLOCK) continue
          held = 0
          const empty = header.every((byte) => byte === 0)
          if (zeros > 0 || empty) {
            if (!empty) throw new Refused('The archive has something after its end.')
            zeros++
            after += BLOCK
            if (after > MOST_ZEROS_AFTER) throw new Refused('The archive goes on and on after its end.')
          } else {
            await begin()
            if (writing && left === 0) await finishFile()
          }
        }
      }
    },
    end() {
      // Two blocks of zeros end a tar. Without them nothing says that all of it is here.
      if (writing || padding > 0 || zeros < 2) throw endsEarly()
      if (held > 0) throw new Refused('The archive has something after its end.')
      if (top === null) throw new Refused('The archive has nothing in it.')
      return { top, bytes }
    },
    async close() {
      if (writing) await finishFile().catch(() => {})
    }
  }
}

const GZIP_MAGIC = Buffer.from([0x1f, 0x8b])

/**
 * Why it failed, in words: a refusal as it is, and anything else in fixed words, with no error's message, which may
 * carry a path and differs between versions of Node and zlib. `magic` is the file's first two bytes, or what it had.
 */
function inWords(e, magic, signal) {
  if (e instanceof Refused) return e
  if (signal?.aborted) return cancelled()
  if (typeof e.code === 'string' && e.code.startsWith('Z_')) {
    if (magic.length === 2 && !magic.equals(GZIP_MAGIC)) return new Refused('This is not a gzip archive.')
    if (e.code === 'Z_BUF_ERROR') return endsEarly()
    return new Refused('The archive is not a whole gzip file.')
  }
  // A call to the system that failed, such as on a full disk: its code says which.
  return new Refused(e.syscall ? `The archive could not be unpacked (${e.code}).` : 'The archive could not be unpacked.')
}

async function emptyFolder(into) {
  try {
    return (await lstat(into)).isDirectory() && (await readdir(into)).length === 0
  } catch {
    return false
  }
}

/** The archive, open. Asked of what was opened, so it is what is read; `O_NONBLOCK` so that a pipe is not waited on. */
async function openArchive(file) {
  let handle
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK)
    const what = await handle.stat()
    if (!what.isFile()) throw new Refused('The archive is not a file.')
    if (what.size > MAX_ARCHIVE_BYTES) throw tooLarge()
    return handle
  } catch (e) {
    await handle?.close()
    throw e instanceof Refused ? e : new Refused(`The archive could not be read (${e.code ?? e.message}).`)
  }
}

const tooLarge = () => new Refused(`The archive is more than ${MAX_ARCHIVE_BYTES / MB} MB, the most an archive may be.`)

/**
 * Unpacks `file` into `into`, an empty folder, which then holds the archive's one top folder. Answers that folder's
 * name, the bytes of its files, and the SHA-256 of the archive: of the very bytes that were unpacked, as they were
 * read. Rejects with why, in words that name no folder of this computer, leaving `into` empty.
 */
export async function unpack(file, into, signal) {
  if (signal?.aborted) throw cancelled()
  // Checked first, since what a refusal takes out of `into` is all that is in it.
  if (!(await emptyFolder(into))) throw new Refused('An archive is unpacked only into an empty folder.')
  const handle = await openArchive(file)
  const hash = createHash('sha256')
  let read = 0
  /** The file's first two bytes, which say whether it is gzip. */
  let magic = Buffer.alloc(0)
  // What failed first, as its own part said it. `pipeline` may reject with something else: on some versions of Node,
  // a throw while the unzipped bytes are read comes back as the abort of the other streams.
  let failure
  const failed = (e) => (failure ??= e)
  const hashed = new Transform({
    transform(chunk, _, done) {
      if (magic.length < 2) magic = Buffer.concat([magic, chunk.subarray(0, 2 - magic.length)])
      // Counted again here: the file may have grown since it was looked at.
      read += chunk.length
      if (read > MAX_ARCHIVE_BYTES) return done(failed(tooLarge()))
      hash.update(chunk)
      done(null, chunk)
    }
  })
  const gunzip = createGunzip().once('error', failed)
  const tar = reader(into, signal)
  try {
    // The signal is asked between the pieces, not given to the pipeline: nothing is still being written when it ends.
    await pipeline(handle.createReadStream(), hashed, gunzip, async (unzipped) => {
      for await (const chunk of unzipped) {
        try {
          await tar.feed(chunk)
        } catch (e) {
          throw failed(e)
        }
      }
    })
    if (signal?.aborted) throw cancelled()
    return { ...tar.end(), sha256: hash.digest('hex') }
  } catch (e) {
    await tar.close()
    for (const name of await readdir(into)) await rm(join(into, name), { recursive: true, force: true })
    throw inWords(failure ?? e, magic, signal)
  } finally {
    await handle.close()
  }
}
