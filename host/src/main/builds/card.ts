// The picture a build answers for its item's card on the Map (`BuildAnswer.card`): a PNG or an SVG of at most 1 MiB, a
// plain file inside the build's folder, held to what its extension says. Looked at once the build has ended, by what is
// on the disk then, and kept in the record as a path inside the folder, with `/`.

import { realpath } from 'node:fs/promises'
import { dirname, extname, relative, sep } from 'node:path'
import { extensionOf, MAX_PREVIEW_IMAGE_BYTES, pictureType } from '../../shared/preview'
import { plainBytes } from '../previews/cache'
import { insideOut } from './outs'

/** Whether a path of a record's line is one a card picture can have: inside a folder, in segments, a `.png` or `.svg`. */
export const isCardPath = (path: unknown): path is string =>
  typeof path === 'string' &&
  path.length <= 1000 &&
  /\.(png|svg)$/.test(path) &&
  !path.includes('\0') &&
  !path.includes('\\') &&
  path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')

/** Whether `path`'s folder, by what is on the disk, is `out` or inside it. */
async function realInside(out: string, path: string): Promise<boolean> {
  try {
    const [root, folder] = await Promise.all([realpath(out), realpath(dirname(path))])
    const way = relative(root, folder)
    return way === '' || (way !== '..' && !way.startsWith(`..${sep}`))
  } catch {
    return false
  }
}

/** The path as it is kept, inside `out` and with `/`, or why the toolkit called `name` is refused. Never rejects. */
export async function cardProblem(out: string, path: string, name: string): Promise<{ card: string } | { problem: string }> {
  const refused = { problem: `${name} answered a card picture that is no PNG or SVG of 1 MiB or less.` }
  if (path === '') return refused
  if (!insideOut(out, path)) return { problem: `${name} named a card picture outside the build's folder.` }
  const extension = extname(path)
  if (extension !== '.png' && extension !== '.svg') return refused
  if (!(await realInside(out, path))) return { problem: `${name} named a card picture outside the build's folder.` }
  const bytes = await plainBytes(path, MAX_PREVIEW_IMAGE_BYTES)
  const type = bytes === null ? null : pictureType(bytes)
  if (type === null || `.${extensionOf(type)}` !== extension) return refused
  return { card: relative(out, path).split(sep).join('/') }
}
