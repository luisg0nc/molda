// A toolkit's logo files: whether each one its manifest names can be drawn. A bad one is left out with a warning, and
// never stops the toolkit. Nothing here parses or inlines an SVG: the window draws one as a picture only.

import type { IconFiles, ToolkitIcon } from '@molda/sdk'
import { MAX_ICON_BYTES, startsAsSvg } from '../../shared/svg'
import { openInside } from '../protocols'

type Read = { ok: true; data: Buffer } | { ok: false; why: string }

const WHY = {
  missing: 'is not there',
  outside: "is a link that leads out of the toolkit's folder",
  'not-a-file': 'is not a regular file',
  'too-large': 'is 64 KB or more',
  unreadable: 'could not be read'
} as const

/** The path as the window asks for it: its steps down, with nothing that stays where it is. */
const plain = (path: string): string => path.split('/').filter((name) => name !== '' && name !== '.').join('/')

/**
 * The bytes of the icon at `path` of the toolkit in `dir`, or why it is none: it has to be a regular file inside the
 * folder wherever its links lead, under `MAX_ICON_BYTES`, and start as an SVG. Whoever draws or serves one asks here,
 * so what a file has become since it was checked is looked at again.
 */
export async function readIcon(dir: string, path: string): Promise<Read> {
  const no = (why: string): Read => ({ ok: false, why })
  const file = await openInside(dir, path.split('/'))
  if (!file.ok) return no(WHY[file.why])
  try {
    if (file.size >= MAX_ICON_BYTES) return no(WHY['too-large'])
    const data = await file.handle.readFile()
    if (data.byteLength >= MAX_ICON_BYTES) return no(WHY['too-large'])
    return startsAsSvg(data.toString('utf8')) ? { ok: true, data } : no('does not start as an SVG')
  } catch {
    return no(WHY.unreadable)
  } finally {
    await file.handle.close()
  }
}

/**
 * What of a manifest's icon can be drawn, by the rules of `parseManifest`: nothing of a set without a good `light`,
 * the large set's being the icon itself. Each path is made plain. It does not reject.
 */
export async function checkIcon(dir: string, named: ToolkitIcon | undefined): Promise<{ icon?: ToolkitIcon; warnings: string[] }> {
  const warnings: string[] = []
  const file = async (path: string, field: string): Promise<string | undefined> => {
    const asked = plain(path)
    const read = await readIcon(dir, asked)
    if (read.ok) return asked
    warnings.push(`${field}: ${path} ${read.why}`)
    return undefined
  }
  const set = async (files: IconFiles, field: string): Promise<IconFiles | undefined> => {
    const light = await file(files.light, `${field}.light`)
    return light === undefined ? undefined : { light }
  }
  const large = named && (await set(named, 'icon'))
  if (!large) return { warnings }
  const small = named.small && (await set(named.small, 'icon.small'))
  return { icon: small ? { ...large, small } : large, warnings }
}

/** The files an icon names. */
export function iconFiles(icon: ToolkitIcon | undefined): string[] {
  if (!icon) return []
  return [icon.light, icon.small?.light].filter((path) => path !== undefined)
}
