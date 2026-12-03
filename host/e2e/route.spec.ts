// A long job of the toolkit that comes with MOLDA: a route the stand-in agent starts, shown in the status line with
// Cancel and told to the next prompt, and one left to end, after which the board is built again (`pnpm build` first).
// The engine is the toolkit's stand-in, which speaks the real one's lines: no Python, KiCad or router runs, and never
// the real claude.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, newSession, screen, turn } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('pino')

const STAND_IN = resolve(__dirname, '../../toolkits/pino/test/fake-engine.mjs')
const ROUTE = 'tool mcp__molda__pino_route_start {"item":"ctl"}'

interface Recorded {
  number: number
  status: string
  data?: { routing?: { state: string } | null }
}

/** Each of `ctl`'s builds on disk, with where its record says the copper stood. */
function routed(dir: string): string[] {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'ctl.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Recorded)
      .map(({ number, status, data }) => `${number} ${status}, routing ${data?.routing?.state}`)
  } catch {
    return []
  }
}

const jobsIn = (page: Page) => page.locator('[data-region="status"] .status-job')

/** What the last card of a tool of MOLDA's holds, opened. */
async function lastCard(page: Page) {
  const card = screen(page).locator('.chat-tool[data-own]').last()
  await expect(card).toHaveAttribute('data-state', /^(done|error)$/)
  await card.locator('.chat-tool-line').click()
  return card
}

/** What the host added to the last prompt, opened. */
async function added(page: Page) {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

test('a route started by the agent is a job in the status line with Cancel, and the next prompt says how it ended', async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pino'], items: [], links: [] }))
  // The stand-in's reference board has 13 nets to route: about 5 s.
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_PINO_KERNEL: STAND_IN, FAKE_PINO_ROUTE_MS: '400' } })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })).isError).toBeFalsy()
    // A new board is empty, with nothing to route: #2 is of the stand-in's reference board.
    await expect.poll(() => routed(dir)).toEqual(['1 ok, routing undefined'])
    writeFileSync(join(dir, 'ctl', 'board.py'), '# the reference board\n')
    await expect.poll(() => routed(dir)).toEqual(['1 ok, routing undefined', '2 ok, routing none'])

    await newSession(page)
    // The tool answers at once: the turn ends while the route runs.
    await turn(page, ROUTE)
    await expect(await lastCard(page)).toContainText('Routing ctl #2 started.')
    await expect(jobsIn(page)).toContainText('Routing for ctl')
    await expect(jobsIn(page).locator('.status-job-line')).toHaveText(/^net \d+ of 13: \S+ \(signals\)$/)

    await page.getByRole('button', { name: 'Cancel Routing for ctl' }).click()
    await expect(jobsIn(page)).toHaveCount(0)
    await turn(page, 'say what happened')
    await expect(await added(page)).toContainText(/Routing for ctl ended: Route r1: cancelled after [\d.]+ s/)
    // A route that did not end well builds nothing.
    expect(routed(dir)).toHaveLength(2)

    await turn(page, ROUTE)
    await expect(jobsIn(page)).toContainText('Routing for ctl')
    await expect(jobsIn(page)).toHaveCount(0, { timeout: 30_000 })
    await expect.poll(() => routed(dir)).toEqual(['1 ok, routing undefined', '2 ok, routing none', '3 ok, routing current'])
    // The Assembly is given the routed board: the route's model, copied into the folder of the build that says so.
    const drawn = (n: number) => join('.molda', 'pino', 'builds', 'ctl', String(n))
    const scenes = readFileSync(join(dir, '.molda', 'builds', 'ctl.jsonl'), 'utf8').trim().split('\n').map((line) => (JSON.parse(line) as { scene?: { glb: string } }).scene?.glb)
    expect(scenes).toEqual([undefined, join(dir, drawn(2), 'board.glb'), join(dir, drawn(3), 'route.glb')])
    await turn(page, 'say what happened now')
    await expect(await added(page)).toContainText(/Routing for ctl ended: Route r1: router 13\/13 nets in [\d.]+ s, 0 left, DRC clean/)

    await turn(page, 'tool mcp__molda__pino_route {"item":"ctl","action":"status"}')
    await expect(await lastCard(page)).toContainText('ctl #3 is routed (route r1): every connection made')
    await turn(page, 'tool mcp__molda__pino_keep {"item":"ctl","net":"VBUS"}')
    await expect(await lastCard(page)).toContainText('Write this into ctl/board.py:')
  } finally {
    await app.close()
  }
})
