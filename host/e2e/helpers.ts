// What the specs do and ask of a run, in one place.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { request } from 'node:http'
import { resolve } from 'node:path'
import { standingAside, toolkitsMissing } from '../../scripts/lock-words.mjs'
import { workingFolder } from '../src/test/processes'
import { expect, type ElectronApplication, type Locator, type Page, test } from '@playwright/test'

/**
 * For a spec file that runs toolkits of toolkits.lock.json, named at its top (or a `describe` of one). Where one is not
 * in `toolkits/` and the lock is exactly empty, the tests are skipped with why, under CI too, and the run's reporter
 * counts them. Under any other lock each fails with why, before it waits for a toolkit that never comes. Nothing
 * outside a test of such a file may read from them, or no spec at all would load.
 */
export function needsToolkits(...ids: string[]): void {
  const root = resolve(__dirname, '../..')
  const aside = standingAside(root, ids)
  if (aside) {
    test.skip(true, aside.why)
    return
  }
  test.beforeAll(() => {
    const why = toolkitsMissing(root, ids)
    if (why) throw new Error(why)
  })
}

/**
 * For a spec that needs the window to draw in 3D, given why a scene says it cannot; null when it can. On a computer
 * with no WebGL the spec is skipped from here on. Under CI it fails: that is where the scene is proved.
 */
export function needsWebGL(problem: string | null): void {
  if (problem === null) return
  const why = `no WebGL in this run's window: ${problem}`
  if (process.env.CI) throw new Error(why)
  test.skip(true, why)
}

export const screen = (page: Page): Locator => page.locator('[data-region="session"]')
export const composer = (page: Page): Locator => page.locator('[data-chat-composer]')
/** How the status line says the session stands. */
export const status = (page: Page): Locator => page.locator('.status-session')
/** The name of the open project, in the window's bar: a press opens its panel. */
export const barName = (page: Page): Locator => page.locator('.title-project')
/** The panel of the open project, opened from its name where it is not. A press outside it puts it away. */
export async function projectPanel(page: Page): Promise<Locator> {
  const panel = page.getByRole('dialog', { name: /^Settings of / })
  if ((await barName(page).getAttribute('aria-expanded')) !== 'true') await barName(page).click()
  await expect(panel).toBeVisible()
  return panel
}
/** "Close project", as the person asks for it: in the project's panel. */
export async function closeProject(page: Page): Promise<void> {
  await (await projectPanel(page)).getByRole('button', { name: 'Close project', exact: true }).click()
}
/** The rooms' links in the bar, which are there while no project is open. */
export const rooms = (page: Page): Locator => page.getByRole('navigation', { name: 'Rooms' }).getByRole('link')
/** Goes to a room, by its link in the bar. */
export const goToRoom = (page: Page, name: string): Promise<void> => rooms(page).filter({ hasText: name }).click()

/** Opens a folder as the person would, with no dialog (the folder dialog is never shown under test). */
export async function openFolder(page: Page, dir: string) {
  await expect.poll(() => page.evaluate(() => window.__moldaTest !== undefined)).toBe(true)
  return page.evaluate((folder) => window.__moldaTest!.open(folder), dir)
}

/** The one button of the project's toolkits, at the head of the chat. */
export const toolkitsButton = (page: Page): Locator => screen(page).getByRole('button', { name: /^Toolkits: / })

/** The list of the open project's toolkits, opened by its button where it is not. A press outside it puts it away. */
export async function toolkitList(page: Page): Promise<Locator> {
  const list = page.getByRole('region', { name: 'Toolkits', exact: true })
  if ((await toolkitsButton(page).getAttribute('aria-expanded')) !== 'true') await toolkitsButton(page).click()
  await expect(list).toBeVisible()
  return list
}

/** Puts the list away, so that nothing under it is covered. */
export async function closeToolkitList(page: Page): Promise<void> {
  if ((await toolkitsButton(page).getAttribute('aria-expanded')) === 'true') await toolkitsButton(page).click()
  await expect(toolkitsButton(page)).toHaveAttribute('aria-expanded', 'false')
}

/** The Map's form of a new item, which stands from the board's ghost card; opened where it is not. */
export async function newItemForm(page: Page): Promise<Locator> {
  const form = page.getByRole('dialog', { name: 'New item' })
  if ((await form.count()) === 0) await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'New item', exact: true }).click()
  await expect(form).toBeVisible()
  return form
}

/** "New item", as the person asks for one: the ghost card, the id, "Make item". */
export async function newItem(page: Page, id: string): Promise<void> {
  const form = await newItemForm(page)
  await form.getByRole('textbox', { name: 'Id of the new item' }).fill(id)
  await form.getByRole('button', { name: 'Make item', exact: true }).click()
}

/** A new session of the open project, once it takes prompts. */
export async function newSession(page: Page): Promise<void> {
  await screen(page).getByRole('button', { name: 'New session', exact: true }).click()
  await expect(composer(page)).toBeVisible()
  await expect(status(page)).toHaveText('Idle')
}

/** A prompt, written and sent. The stand-in takes each of its lines as a command. */
export async function say(page: Page, text: string): Promise<void> {
  await composer(page).fill(text)
  await composer(page).press('Enter')
}

/** The turn of a prompt, once it is over. */
export async function turn(page: Page, prompt: string, timeout?: number): Promise<void> {
  const ends = screen(page).locator('.chat-turn')
  const before = await ends.count()
  await say(page, prompt)
  await expect(ends).toHaveCount(before + 1, { timeout })
  await expect(status(page)).toHaveText('Idle')
}

/** What MOLDA says of its sessions from now on, with `MOLDA_DEBUG=1`: the reason of each Stop it held back. */
export function holds(app: ElectronApplication): () => string[] {
  let said = ''
  app.process().stderr!.on('data', (chunk) => (said += String(chunk)))
  return () => [...said.matchAll(/hook Stop, held back: (.*)/g)].map((found) => found[1])
}

/** Every file and folder under a folder, by its path from it. */
export const tree = (dir: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()

/** The config file as a run left it; null when there is none. */
export function readConfig(path: string): { projects: Array<{ dir: string }>; last?: string } | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as { projects: Array<{ dir: string }>; last?: string }
  } catch {
    return null
  }
}

/**
 * The stand-in agents running in a folder (given by its real path, which is how a process sees its cwd), by pid.
 * It only looks.
 */
export function agentsIn(dir: string): number[] {
  let pids: number[]
  try {
    pids = execFileSync('pgrep', ['-f', 'fake-agent.mjs'], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number)
  } catch {
    return [] // pgrep exits 1 when nothing matches
  }
  return pids.filter((pid) => {
    try {
      return workingFolder(pid) === dir
    } catch {
      return false // gone, or not ours
    }
  })
}

/** The address of a project's MCP server, with a token that opens it: from main, which gives these only under test. */
export function mcpFor(app: ElectronApplication, projectId: string): Promise<{ url: string; token: string }> {
  return app.evaluate((_main, id) => (globalThis as unknown as { __moldaMain: { mcpFor(i: string): { url: string; token: string } } }).__moldaMain.mcpFor(id), projectId)
}

/** A JSON-RPC request to the MCP server, with these headers beside those of the protocol. */
export function post(url: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, (res) => {
      let text = ''
      res.on('data', (chunk) => (text += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }))
    })
    req.on('error', reject)
    req.end(JSON.stringify(body))
  })
}

export interface ToolResult {
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>
  isError?: boolean
}

/** A tool of MOLDA's, called on the open project's MCP server. */
export async function calls(app: ElectronApplication, page: Page) {
  await expect.poll(() => page.evaluate(() => window.__moldaTest?.state().project?.id ?? '')).not.toBe('')
  const { url, token } = await mcpFor(app, await page.evaluate(() => window.__moldaTest!.state().project!.id))
  return async (name: string, args: object): Promise<ToolResult> => {
    const { body } = await post(url, { 'X-Molda-Session': token }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
    // One message, as JSON or as the one event of a stream.
    const data = body.split('\n').find((line) => line.startsWith('data: '))
    return (JSON.parse(data ? data.slice(6) : body) as { result: ToolResult }).result
  }
}

/**
 * Where a drawing stands as it is fitted into a view of `w` by `h`: screen = scale * model + t, with 24 px left round
 * it. It is a copy of what a toolkit's own view of a flat drawing does, which no spec may import.
 */
export function fit(box: { x0: number; y0: number; x1: number; y1: number }, w: number, h: number): { scale: number; tx: number; ty: number } {
  const edge = 24
  const room = { w: w - 2 * edge, h: h - 2 * edge }
  const most = Math.min(room.w / Math.max(box.x1 - box.x0, 1e-6), room.h / Math.max(box.y1 - box.y0, 1e-6))
  const scale = Math.max(0.5, Math.min(400, most))
  return { scale, tx: edge + room.w / 2 - (scale * (box.x0 + box.x1)) / 2, ty: edge + room.h / 2 - (scale * (box.y0 + box.y1)) / 2 }
}

/** The size a PNG's header says. */
export function sizeOf(png: Buffer): { width: number; height: number } {
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR')
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}
