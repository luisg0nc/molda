// Which toolkits there are: each folder, one level into the two folders of toolkits, that has a toolkit.json. Nothing
// of a toolkit's code is run here.

import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parseManifest, type ToolkitManifest } from '@molda/sdk'
import { compare, satisfies } from 'semver'
import { APP_TITLE } from '../../shared/app'

/** The file at the root of a toolkit's folder that says what it is. */
export const MANIFEST_FILE = 'toolkit.json'

/** A toolkit's folder, with its manifest or with why it cannot be taken. */
export type Found = { dir: string; builtIn: boolean } & ({ manifest: ToolkitManifest; warnings?: string[] } | { problems: string[] })

/** One whose manifest was read. */
export type Readable = Extract<Found, { manifest: ToolkitManifest }>

const codeOf = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? String(e)

/** The toolkit in `dir`, or null where there is no toolkit.json. */
export async function readToolkit(dir: string, builtIn: boolean): Promise<Found | null> {
  let text: string
  try {
    text = await readFile(join(dir, MANIFEST_FILE), 'utf8')
  } catch (e) {
    // ENOTDIR: `dir` is a file.
    if (codeOf(e) === 'ENOENT' || codeOf(e) === 'ENOTDIR') return null
    return { dir, builtIn, problems: [`${MANIFEST_FILE} could not be read (${codeOf(e)})`] }
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (e) {
    return { dir, builtIn, problems: [`${MANIFEST_FILE} is not JSON: ${(e as Error).message}`] }
  }
  const read = parseManifest(value)
  if (!read.ok) return { dir, builtIn, problems: read.problems }
  return { dir, builtIn, manifest: read.manifest, ...(read.warnings ? { warnings: read.warnings } : {}) }
}

/** The toolkits one folder holds, by their folders' names. A folder that is not there holds none. */
export async function inFolder(root: string, builtIn: boolean): Promise<Found[]> {
  let names: string[]
  try {
    names = await readdir(root)
  } catch (e) {
    if (codeOf(e) === 'ENOENT' || codeOf(e) === 'ENOTDIR') return []
    return [{ dir: root, builtIn, problems: [`The folder of toolkits could not be read (${codeOf(e)})`] }]
  }
  const found: Found[] = []
  // A folder whose name starts with a dot is nobody's toolkit.
  for (const name of names.filter((n) => !n.startsWith('.')).sort()) {
    const dir = join(root, name)
    // `stat` follows a link, so that an author may link the folder they work in.
    if (!(await stat(dir).then((s) => s.isDirectory(), () => false))) continue
    const toolkit = await readToolkit(dir, builtIn)
    if (toolkit) found.push(toolkit)
  }
  return found
}

/** The built-in toolkits' folders first, then the installed ones'. Two may have one id (`chooseOne`). It does not reject. */
export async function locate(dirs: { builtIn: string; installed: string }): Promise<Found[]> {
  return [...(await inFolder(dirs.builtIn, true)), ...(await inFolder(dirs.installed, false))]
}

/** The built-in one first, then by folder name: what decides where the versions do not. */
function byPlace(a: Found, b: Found): number {
  if (a.builtIn !== b.builtIn) return a.builtIn ? -1 : 1
  const [one, other] = [basename(a.dir), basename(b.dir)]
  return one < other ? -1 : one > other ? 1 : 0
}

const loadable = (found: Found, sdk: string): boolean => 'manifest' in found && satisfies(sdk, found.manifest.sdk)

/** Those a host of this SDK can load first, the higher version first; then the rest, by place alone. */
function preferred(sdk: string): (a: Found, b: Found) => number {
  return (a, b) => {
    const can = loadable(a, sdk)
    if (can !== loadable(b, sdk)) return can ? -1 : 1
    return (can ? compare((b as Readable).manifest.version, (a as Readable).manifest.version) : 0) || byPlace(a, b)
  }
}

/** How the words for one left out end, and how they end where the one taken has not started. */
export const IN_USE = 'is in use'
export const ONLY_CHOSEN = 'is the one chosen'

/** Why `other` is not the one taken, in words for the person. */
function leftOut(other: Found, chosen: Found, sdk: string): string {
  if (!('manifest' in other)) return other.problems.join('\n')
  const { version } = other.manifest
  const said = [other.builtIn ? `${version} came with ${APP_TITLE}` : `${version} was added`]
  if (!loadable(other, sdk)) said.push(`it needs SDK ${other.manifest.sdk}, and this ${APP_TITLE} has ${sdk}`)
  if (loadable(chosen, sdk)) {
    const how = chosen.builtIn ? `which came with ${APP_TITLE}` : 'added'
    said.push(`${(chosen as Readable).manifest.version}, ${how}, ${IN_USE}`)
  }
  return said.join('; ')
}

/**
 * Which one of an id's folders is taken, of one or more. `sdk` is the SDK this host has. Of those it can load, the
 * highest version; a tie goes to the built-in one, then the first by folder name. Where it can load none, the built-in
 * one, else the first by folder name, which is then listed with why it is not loaded. The others come best first.
 */
export function chooseOne(found: Found[], sdk: string): { chosen: Found; others: Array<{ found: Found; why: string }> } {
  const [chosen, ...rest] = [...found].sort(preferred(sdk))
  return { chosen: chosen!, others: rest.map((other) => ({ found: other, why: leftOut(other, chosen!, sdk) })) }
}
