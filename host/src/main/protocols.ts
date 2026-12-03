// The two protocols of the app's own, through which the window reads files: `molda-toolkit://<toolkit id>/<path>` is a
// file of a loaded toolkit's folder, which its UI is loaded from (of a toolkit that is not loaded, only the icons its
// manifest names), and `molda-project://<project id>/<path>` a file under the open project's `.molda/`. Only GET, and only a regular file that is inside the root wherever its links lead.
// Whatever else is asked is 404, with no word of why: the window has no use for it, and what is outside the roots is
// not described.

import { constants } from 'node:fs'
import { type FileHandle, open, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import { APP } from '../shared/app'
import { MAX_ICON_BYTES, startsAsSvg } from '../shared/svg'
import { whyNotOwn } from './own'

export const TOOLKIT_SCHEME = `${APP.name}-toolkit`
export const PROJECT_SCHEME = `${APP.name}-project`
const SCHEMES = [TOOLKIT_SCHEME, PROJECT_SCHEME]

/** The largest file either protocol serves. */
export const MAX_SERVED_BYTES = 256 * 1024 * 1024

/** By extension, in any case. A module must have the type of a script, or the window will not load it. */
const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm'
}

/** The window's page is a file, so every answer is one to another origin. Only this app's own window can ask. */
const FOR_ANY_ORIGIN = { 'access-control-allow-origin': '*' }

/** What each id stands for now. */
export interface ProtocolRoots {
  /** The folder of the loaded toolkit of this id. */
  toolkit(id: string): string | undefined
  /**
   * For a toolkit that is there and not loaded (or one the person is asked about adding): its folder, and the files
   * that are its icon, by their paths inside it. Nothing else of it is served.
   */
  icons(id: string): { dir: string; files: string[] } | undefined
  /** The folder of the open project of this id, whose `.molda/` is served. */
  project(id: string): string | undefined
}

export type NoFile = 'missing' | 'outside' | 'not-a-file' | 'too-large' | 'unreadable'

/** One name of a path, which can only lead one step down. A `\` parts names on some systems. */
const isName = (name: string): boolean => name !== '' && name !== '.' && name !== '..' && !/[/\\\0]/.test(name)

const isInside = (root: string, path: string): boolean => {
  const way = relative(root, path)
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way)
}

const whyOf = (e: unknown): NoFile => (['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '') ? 'missing' : 'unreadable')

/**
 * Opens the file the names lead to from `root`, for reading: the one rule of what may be served. Each step is looked at
 * where its links lead, so a link on the way that leads out of the root is refused even when the path comes back in.
 * Whoever is given the handle closes it.
 */
export async function openInside(root: string, names: string[]): Promise<{ ok: true; handle: FileHandle; size: number } | { ok: false; why: NoFile }> {
  const no = (why: NoFile) => ({ ok: false as const, why })
  if (!names.every(isName)) return no('missing')
  let handle: FileHandle | undefined
  try {
    const real = await realpath(root)
    let path = real
    for (const name of names) {
      path = await realpath(join(path, name))
      if (!isInside(real, path)) return no('outside')
    }
    // Asked before it is opened: what is no regular file, such as a pipe or a device, is never opened.
    if (!(await stat(path)).isFile()) return no('not-a-file')
    // What was looked at may have been replaced since: no link is followed now, nothing is waited for, and the file
    // that was opened is asked again.
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    const opened = await handle.stat()
    const why = !opened.isFile() ? 'not-a-file' : opened.size > MAX_SERVED_BYTES ? 'too-large' : null
    if (why === null) return { ok: true, handle, size: opened.size }
    await handle.close()
    return no(why)
  } catch (e) {
    await handle?.close()
    return no(whyOf(e))
  }
}

/**
 * The id and the names of an address, read from its text: the URL parser would take `..` out before it could be
 * refused. Null for what is no address of the two schemes. A query and a fragment are no part of it.
 */
function addressOf(url: string): { scheme: string; id: string; names: string[] } | null {
  const [, scheme, id, path] = /^([a-z-]+):\/\/([a-z0-9-]+)\/([^?#]*)(?:[?#].*)?$/s.exec(url) ?? []
  if (!SCHEMES.includes(scheme)) return null
  try {
    // Each name is decoded by itself, so an escaped `/` stays in its name and is refused there.
    return { scheme, id, names: path.split('/').map(decodeURIComponent) }
  } catch {
    return null
  }
}

/** What an address may be read from. `only`: the files of the root that are served, which have to be icons still. */
interface Root {
  dir: string
  only?: string[]
}

/** Where an address is read from, or null: no such id, or a `.molda` that is not the app's own. */
async function rootOf(scheme: string, id: string, roots: ProtocolRoots): Promise<Root | null> {
  if (scheme === TOOLKIT_SCHEME) {
    const loaded = roots.toolkit(id)
    if (loaded !== undefined) return { dir: loaded }
    const icons = roots.icons(id)
    return icons ? { dir: icons.dir, only: icons.files } : null
  }
  const dir = roots.project(id)
  if (dir === undefined || (await whyNotOwn(dir)) !== null) return null
  return { dir: join(dir, APP.folder) }
}

const notFound = (): Response => new Response(null, { status: 404, headers: FOR_ANY_ORIGIN })

/** What a request of either protocol is answered. It does not reject. */
export async function serve(url: string, roots: ProtocolRoots, method = 'GET'): Promise<Response> {
  try {
    const address = method === 'GET' ? addressOf(url) : null
    const root = address ? await rootOf(address.scheme, address.id, roots) : null
    if (!address || root === null) return notFound()
    // Asked by its names, each of one step (`openInside` refuses any other), so they join to one path alone.
    if (root.only && !root.only.includes(address.names.join('/'))) return notFound()
    const file = await openInside(root.dir, address.names)
    if (!file.ok) return notFound()
    try {
      if (root.only && file.size >= MAX_ICON_BYTES) return notFound()
      const data = new Uint8Array(await file.handle.readFile())
      if (root.only && (data.byteLength >= MAX_ICON_BYTES || !startsAsSvg(Buffer.from(data).toString('utf8')))) return notFound()
      return new Response(data, {
        headers: {
          ...FOR_ANY_ORIGIN,
          'content-type': TYPES[extname(address.names.at(-1)!).toLowerCase()] ?? 'application/octet-stream',
          'content-length': String(data.byteLength),
          // A file of the same name changes when its item is built again, or its toolkit.
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff'
        }
      })
    } finally {
      await file.handle.close()
    }
  } catch (e) {
    console.error(e)
    return notFound()
  }
}

/**
 * Said once, before the app is ready. `standard` gives an address a host and paths under it, `secure` and
 * `supportFetchAPI` let the page load and fetch it, and `corsEnabled` lets the page, which is of another origin, do so.
 */
export function registerSchemes(protocol: Pick<Electron.Protocol, 'registerSchemesAsPrivileged'>): void {
  const privileges = { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  protocol.registerSchemesAsPrivileged(SCHEMES.map((scheme) => ({ scheme, privileges })))
}

/** Answers both protocols, once the app is ready. */
export function serveProtocols(protocol: Pick<Electron.Protocol, 'handle'>, roots: ProtocolRoots): void {
  for (const scheme of SCHEMES) protocol.handle(scheme, (request) => serve(request.url, roots, request.method))
}
