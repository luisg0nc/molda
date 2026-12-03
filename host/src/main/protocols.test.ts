import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MAX_SERVED_BYTES, registerSchemes, type ProtocolRoots, serve, serveProtocols } from './protocols'

const PROJECT = 'p000000000000'
const SCHEMES = ['molda-toolkit', 'molda-project'] as const
type Scheme = (typeof SCHEMES)[number]

let temp: string
let toolkit: string
let project: string
let outside: string
let roots: ProtocolRoots

/** Where the files of each scheme are, and the address of one of them. */
const folderOf = (scheme: Scheme): string => (scheme === 'molda-toolkit' ? toolkit : join(project, '.molda'))
const hostOf = (scheme: Scheme): string => (scheme === 'molda-toolkit' ? 'example' : PROJECT)
const url = (scheme: Scheme, path: string): string => `${scheme}://${hostOf(scheme)}/${path}`

const put = async (file: string, text = 'x'): Promise<void> => {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, text)
}

beforeEach(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), 'molda-protocols-')))
  toolkit = join(temp, 'toolkit')
  project = join(temp, 'lamp')
  outside = join(temp, 'outside')
  await put(join(outside, 'secret.json'), '"secret"')
  await mkdir(toolkit)
  await mkdir(join(project, '.molda'), { recursive: true })
  // What is in the project and not under `.molda`.
  await put(join(project, 'molda.json'), '{}')
  roots = {
    toolkit: (id) => (id === 'example' ? toolkit : undefined),
    icons: () => undefined,
    project: (id) => (id === PROJECT ? project : undefined)
  }
})

afterEach(() => rm(temp, { recursive: true, force: true }))

const refused = async (address: string, method?: string): Promise<void> => {
  const answer = await serve(address, roots, method)
  expect([address, answer.status]).toEqual([address, 404])
  expect(await answer.text()).toBe('')
  // Without it the window cannot tell a refusal from a broken connection.
  expect(answer.headers.get('access-control-allow-origin')).toBe('*')
}

describe.each(SCHEMES)('%s', (scheme) => {
  const root = (): string => folderOf(scheme)

  test('a file is served whole, with its type, to a window of another origin, and never from a cache', async () => {
    await put(join(root(), 'dist', 'ui.js'), 'export const a = 1\n')
    const answer = await serve(url(scheme, 'dist/ui.js'), roots)
    expect(answer.status).toBe(200)
    expect(await answer.text()).toBe('export const a = 1\n')
    expect(Object.fromEntries(answer.headers)).toEqual({
      'content-type': 'text/javascript',
      'content-length': '19',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    })
  })

  test.each([
    ['a.js', 'text/javascript'], ['a.mjs', 'text/javascript'], ['a.css', 'text/css'], ['a.json', 'application/json'],
    ['a.glb', 'model/gltf-binary'], ['a.png', 'image/png'], ['a.svg', 'image/svg+xml'], ['a.wasm', 'application/wasm'],
    ['a.jpg', 'image/jpeg'], ['a.webp', 'image/webp'], ['A.PNG', 'image/png'], ['a.md', 'application/octet-stream'], ['a', 'application/octet-stream']
  ])('%s is %s', async (name, type) => {
    await put(join(root(), name))
    expect((await serve(url(scheme, name), roots)).headers.get('content-type')).toBe(type)
  })

  test('a query and a fragment are no part of the name, and an escape is read once', async () => {
    await put(join(root(), 'a b #1.json'), '1')
    await put(join(root(), '%41.json'), '2')
    expect(await (await serve(`${url(scheme, 'a%20b%20%231.json')}?load=3#x`, roots)).text()).toBe('1')
    expect(await (await serve(url(scheme, '%2541.json'), roots)).text()).toBe('2')
  })

  test('only GET is answered', async () => {
    await put(join(root(), 'a.js'))
    for (const method of ['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) await refused(url(scheme, 'a.js'), method)
  })

  test.each([
    '../outside/secret.json', 'dist/../a.js', 'dist/..', '%2e%2e/outside/secret.json', '%2E%2E/outside/secret.json',
    '.%2e/outside/secret.json', '..%2foutside%2fsecret.json', 'dist%2f..%2fa.js', '..%5coutside%5csecret.json', './a.js', 'dist//ui.js', 'a.js%00', '%'
  ])('the path %s is refused', async (path) => {
    await put(join(root(), 'a.js'))
    await put(join(root(), 'dist', 'ui.js'))
    await refused(url(scheme, path))
  })

  test('a file that is not there is refused', async () => {
    await refused(url(scheme, 'nothing.js'))
    await put(join(root(), 'a.js'))
    await refused(url(scheme, 'a.js/b.js'))
  })

  test('a link to a file outside is refused', async () => {
    await symlink(join(outside, 'secret.json'), join(root(), 'secret.json'))
    await refused(url(scheme, 'secret.json'))
  })

  test('a link on the way that leads out is refused, even one whose path comes back in', async () => {
    await symlink(outside, join(root(), 'out'))
    await refused(url(scheme, 'out/secret.json'))
    await put(join(root(), 'a.js'))
    await symlink(root(), join(outside, 'back'))
    await refused(url(scheme, 'out/back/a.js'))
  })

  test('a link that stays inside is followed', async () => {
    await put(join(root(), 'dist', 'ui.js'), 'in')
    await symlink('dist', join(root(), 'latest'))
    await symlink(join(root(), 'dist', 'ui.js'), join(root(), 'ui.js'))
    for (const path of ['latest/ui.js', 'ui.js']) expect(await (await serve(url(scheme, path), roots)).text()).toBe('in')
  })

  test('a folder is refused, and so are the root and what is no regular file', async () => {
    await put(join(root(), 'dist', 'ui.js'))
    for (const path of ['dist', 'dist/', '']) await refused(url(scheme, path))
    await refused(`${scheme}://${hostOf(scheme)}`)
    // Opening a pipe waits for a writer: it is never opened.
    execFileSync('mkfifo', [join(root(), 'pipe.json')])
    await refused(url(scheme, 'pipe.json'))
  })

  test('a file over 256 MB is refused', async () => {
    const big = join(root(), 'big.glb')
    await put(big, '')
    // Sparse: no 256 MB are written.
    await truncate(big, MAX_SERVED_BYTES + 1)
    expect(MAX_SERVED_BYTES).toBe(256 * 1024 * 1024)
    await refused(url(scheme, 'big.glb'))
  })

  test.each(['', 'nothing', 'example.', 'user@example', 'example:80'])('the host "%s" is no id there is', async (host) => {
    await put(join(root(), 'a.js'))
    await refused(`${scheme}://${host}/a.js`)
  })

  test('what is no address of the two schemes is refused', async () => {
    await put(join(root(), 'a.js'))
    for (const address of ['https://example/a.js', `file://${join(root(), 'a.js')}`, `${scheme}:${hostOf(scheme)}/a.js`, 'a.js', '']) await refused(address)
  })
})

describe('molda-toolkit', () => {
  test('an id is a toolkit’s and never a project’s', async () => {
    await put(join(project, '.molda', 'a.js'))
    await refused(`molda-toolkit://${PROJECT}/a.js`)
  })
})

describe('molda-toolkit, of a toolkit that is not loaded', () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>'
  const ask = (path: string): string => `molda-toolkit://resting/${path}`

  beforeEach(async () => {
    for (const path of ['icons/mark.svg', 'icons/other.svg']) await put(join(toolkit, path), SVG)
    await put(join(toolkit, 'toolkit.json'), '{}')
    await put(join(toolkit, 'dist', 'main.js'), 'export const a = 1')
    roots = { ...roots, icons: (id) => (id === 'resting' ? { dir: toolkit, files: ['icons/mark.svg'] } : undefined) }
  })

  test('the file its manifest names as an icon is served, as a picture of its type', async () => {
    const answer = await serve(`${ask('icons/mark.svg')}?v=3`, roots)
    expect(answer.status).toBe(200)
    expect(await answer.text()).toBe(SVG)
    expect(answer.headers.get('content-type')).toBe('image/svg+xml')
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
  })

  test.each(['toolkit.json', 'dist/main.js', 'icons/other.svg', 'icons', 'icons/', 'ICONS/MARK.SVG', 'icons%2fmark.svg', 'icons//mark.svg', './icons/mark.svg', ''])(
    'and nothing else: %s',
    async (path) => {
      await refused(ask(path))
    }
  )

  test('only by GET, and only under its own id', async () => {
    await refused(ask('icons/mark.svg'), 'POST')
    await refused('molda-toolkit://nothing/icons/mark.svg')
    await refused('molda-project://resting/icons/mark.svg')
  })

  test('a named file is looked at again as it is asked for: one that has stopped being an icon is refused', async () => {
    const file = join(toolkit, 'icons', 'mark.svg')
    await writeFile(file, 'export const a = 1')
    await refused(ask('icons/mark.svg'))
    await writeFile(file, SVG.padEnd(64 * 1024, ' '))
    await refused(ask('icons/mark.svg'))
    await rm(file)
    await symlink(join(toolkit, 'dist', 'main.js'), file)
    await refused(ask('icons/mark.svg'))
    await rm(file)
    await put(join(outside, 'mark.svg'), SVG)
    await symlink(join(outside, 'mark.svg'), file)
    await refused(ask('icons/mark.svg'))
  })

  test('a loaded toolkit’s folder is served whole, whatever is said of its icons', async () => {
    roots = { ...roots, icons: () => ({ dir: outside, files: [] }) }
    expect((await serve('molda-toolkit://example/dist/main.js', { ...roots, toolkit: () => toolkit })).status).toBe(200)
  })
})

describe('molda-project', () => {
  test('serves nothing of the project outside .molda', async () => {
    await refused(url('molda-project', 'molda.json'))
    await refused(url('molda-project', '%2e%2e/molda.json'))
    await symlink(join(project, 'molda.json'), join(project, '.molda', 'file.json'))
    await refused(url('molda-project', 'file.json'))
  })

  test('refuses a project that is not the open one', async () => {
    await put(join(project, '.molda', 'a.js'))
    await refused('molda-project://p111111111111/a.js')
    roots = { ...roots, project: () => undefined }
    await refused(url('molda-project', 'a.js'))
  })

  test('refuses a .molda that is a link, wherever it leads', async () => {
    await rm(join(project, '.molda'), { recursive: true })
    await symlink(outside, join(project, '.molda'))
    await refused(url('molda-project', 'secret.json'))
  })

  test('a project with no .molda has nothing to serve', async () => {
    await rm(join(project, '.molda'), { recursive: true })
    await refused(url('molda-project', 'a.js'))
  })
})

describe('with Electron', () => {
  test('both schemes are standard, secure and open to fetch from the window', () => {
    const register = vi.fn()
    registerSchemes({ registerSchemesAsPrivileged: register })
    const privileges = { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
    expect(register.mock.calls).toEqual([[SCHEMES.map((scheme) => ({ scheme, privileges }))]])
  })

  test('a handler for each answers a request as serve does', async () => {
    const handlers = new Map<string, (request: Request) => Promise<Response>>()
    serveProtocols({ handle: (scheme, handler) => void handlers.set(scheme, handler as (request: Request) => Promise<Response>) }, roots)
    expect([...handlers.keys()]).toEqual([...SCHEMES])
    await put(join(toolkit, 'a.js'), 'a')
    const ask = (method: string) => handlers.get('molda-toolkit')!({ url: 'molda-toolkit://example/a.js', method } as Request)
    expect(await (await ask('GET')).text()).toBe('a')
    expect((await ask('POST')).status).toBe(404)
  })
})
