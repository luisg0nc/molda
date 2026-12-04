// Prints the whole path of one that need not be there, its links followed: what GNU's `realpath -m` says, for the two
// repository scripts where `realpath` has no `-m`, as on macOS.

import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

const given = process.argv[2]
let at = isAbsolute(given) ? '/' : process.cwd()
// A name at a time, so that a `..` after a link is the parent of what the link leads to.
for (const name of given.split('/')) {
  if (name === '' || name === '.') continue
  if (name === '..') {
    at = dirname(at)
    continue
  }
  at = join(at, name)
  try {
    at = realpathSync(at)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}
process.stdout.write(`${at}\n`)
