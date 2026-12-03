// A writer of plain POSIX ustar, whose bytes come from what it is given and from nothing else: no clock, no owner and
// no order of its own. It writes entries in the order given, with no pax and no GNU header, and holds a path to what
// ustar can carry and to no other rule.

const BLOCK = 512
const NAME_BYTES = 100
const PREFIX_BYTES = 155
/** 1980-01-01 UTC, every entry's. */
const MTIME = 315532800
const SLASH = 0x2f

/** `path` as a header's prefix and name, which a reader joins with a `/`, or null where ustar cannot hold it. */
function split(path) {
  if (path.length <= NAME_BYTES) return [Buffer.alloc(0), path]
  // The last `/` that leaves the longest prefix still within its field leaves the shortest name.
  for (let at = Math.min(PREFIX_BYTES, path.length - 2); at > 0; at--) {
    if (path[at] !== SLASH) continue
    const name = path.subarray(at + 1)
    return name.length <= NAME_BYTES ? [path.subarray(0, at), name] : null
  }
  return null
}

function header(path, mode, size, type) {
  const parts = split(Buffer.from(path))
  if (!parts) throw new Error(`${path} is a path plain ustar cannot hold`)
  const [prefix, name] = parts
  const block = Buffer.alloc(BLOCK)
  const octal = (value, at, length) => block.write(value.toString(8).padStart(length - 1, '0'), at, length - 1, 'ascii')
  name.copy(block, 0)
  octal(mode, 100, 8)
  octal(0, 108, 8) // uid
  octal(0, 116, 8) // gid
  octal(size, 124, 12)
  octal(MTIME, 136, 12)
  block.write(type, 156, 'ascii')
  block.write('ustar\x0000', 257, 'ascii')
  octal(0, 329, 8) // devmajor
  octal(0, 337, 8) // devminor
  prefix.copy(block, 345)
  // The sum of the header's bytes with the checksum's own eight read as spaces: six digits, a NUL and a space.
  block.fill(' ', 148, 156)
  const sum = block.reduce((total, byte) => total + byte, 0)
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
  return block
}

/**
 * The tar of `entries`. One with `data` is a regular file; one without is a folder, whose path gets its closing `/`.
 * @param {Array<{ path: string; mode: number; data?: Buffer }>} entries
 * @returns {Buffer}
 */
export function ustar(entries) {
  const blocks = []
  for (const { path, mode, data } of entries) {
    if (data === undefined) {
      blocks.push(header(path.endsWith('/') ? path : `${path}/`, mode, 0, '5'))
    } else {
      blocks.push(header(path, mode, data.length, '0'), data, Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK))
    }
  }
  // Two empty blocks end a tar.
  blocks.push(Buffer.alloc(BLOCK * 2))
  return Buffer.concat(blocks)
}
