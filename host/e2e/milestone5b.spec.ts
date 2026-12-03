// The stage 5b milestone: a board and a part in one project (`pnpm build` first). Both are built and drawn together in
// the Assembly, the board's problems reach the next prompt, the agent checks the board and follows a pin, a route is
// started and cancelled, and two builds of the board are compared. Both engines are the toolkits' stand-ins, which
// speak the real ones' lines and frames: no Python, KiCad or router runs, and never the real claude.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL, newSession, screen, turn } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno', 'pino')

const STAND_INS = {
  MOLDA_TORNO_KERNEL: resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs'),
  MOLDA_PINO_KERNEL: resolve(__dirname, '../../toolkits/pino/test/fake-engine.mjs'),
  // The stand-in's reference board has 13 nets to route: about 5 s.
  FAKE_PINO_ROUTE_MS: '400'
}

/** Each build of an item on disk, as `<number> <status>`. */
function stands(dir: string, item: string): string[] {
  try {
    const lines = readFileSync(join(dir, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n')
    return lines.map((line) => JSON.parse(line) as { number: number; status: string }).map(({ number, status }) => `${number} ${status}`)
  } catch {
    return []
  }
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const compared = (page: Page) => page.evaluate(() => window.__moldaTest!.compared())

/** What the host added to the last prompt, opened. */
async function added(page: Page) {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

/** One line of a `write` of the stand-in's: a `\n` in it is a new line of the file. */
const saved = (...lines: string[]): string => `write ctl/board.py ${lines.join('\\n')}`
const found = (finding: object): string => `# fake: finding ${JSON.stringify(finding)}`

test('stage 5b: a board and a part in one project, drawn together, checked, traced, routed and compared', async () => {
  test.slow()
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno', 'pino'], items: [], links: [] }))
  const { app, page } = await launch({ agent: true, project: dir, env: STAND_INS })
  try {
    const call = await calls(app, page)
    const said = async (name: string, args: object): Promise<string> => {
      const result = await call(name, args)
      expect(result.isError, result.content[0].text).toBeFalsy()
      return result.content[0].text!
    }

    await said('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })
    await said('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })
    await expect.poll(() => [stands(dir, 'ctl'), stands(dir, 'box')], { timeout: 15_000 }).toEqual([['1 ok'], ['1 ok']])
    // Both are new and empty: written, and placed so that the Assembly draws them.
    writeFileSync(join(dir, 'ctl', 'board.py'), '# the reference board\n')
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: fine\n')
    await expect.poll(() => [stands(dir, 'ctl'), stands(dir, 'box')], { timeout: 15_000 }).toEqual([['1 ok', '2 ok'], ['1 ok', '2 ok']])
    for (const item of ['ctl', 'box']) await said('item_place', { item, position: [0, 0, 0] })

    // Saved by the agent with a part moved and two findings: built, and the next prompt says what is wrong.
    await newSession(page)
    await turn(
      page,
      saved(
        '# fake: no-findings',
        '# fake: move D1 1 1',
        found({ source: 'drc', code: 'clearance', severity: 'error', message: 'two pads are too close', refs: ['U1'], at: { space: 'board', x: 2, y: -3, layer: 'F.Cu' } }),
        found({ source: 'expect', code: 'unmet', severity: 'warning', message: 'VBUS has no capacitor', nets: ['VBUS'] })
      )
    )
    await expect.poll(() => stands(dir, 'ctl')).toEqual(['1 ok', '2 ok', '3 ok'])
    await expect(page.locator('.status-build')).toHaveText('ctl #3 made, 1 error, 1 warning')
    await turn(page, 'say what is wrong')
    const told = await added(page)
    await expect(told).toContainText('Build ctl #3 made, 1 error, 1 warning: On #3: 1 errors, 1 warnings, 80 unrouted')
    await expect(told).toContainText('problem 1: two pads are too close (ctl/U1) (in ctl/board)')
    await expect(told).toContainText('problem 2: warning: VBUS has no capacitor (ctl/net:VBUS)')

    // The two toolkits' items in one scene, with no code written for the two to stand together.
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['ctl', 'box'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)

    const checked = await said('pino_check', { item: 'ctl' })
    expect(checked).toContain('ctl · On #3: 1 errors, 1 warnings, 80 unrouted')
    expect(checked).toContain('two pads are too close')
    expect(checked).toContain('VBUS has no capacitor')
    const traced = await said('pino_trace', { item: 'ctl', pin: 'J1.A4' })
    expect(traced).toContain('J1.A4 VBUS (ctl/J1.A4) is on net VBUS_IN (ctl/net:VBUS_IN) with 5 other pins: J1.A9 VBUS')
    expect(traced).toContain('4 groups: F1.1 not joined yet')

    // A route, in the status line with Cancel, which the next prompt tells of.
    await turn(page, 'tool mcp__molda__pino_route_start {"item":"ctl"}')
    const jobs = page.locator('[data-region="status"] .status-job')
    await expect(jobs).toContainText('Routing for ctl')
    await expect(jobs.locator('.status-job-line')).toHaveText(/^net \d+ of 13: \S+ \(signals\)$/)
    await page.getByRole('button', { name: 'Cancel Routing for ctl' }).click()
    await expect(jobs).toHaveCount(0)
    await turn(page, 'say what happened')
    await expect(await added(page)).toContainText(/Routing for ctl ended: Route r1: cancelled after [\d.]+ s/)
    expect(stands(dir, 'ctl')).toEqual(['1 ok', '2 ok', '3 ok'])

    // Two builds of the board compared: the engine's lines, to the agent and in the window beside the two boards.
    const lines = 'moves 1 part: D1'
    expect(await said('compare', { item: 'ctl', from: 2, to: 3 })).toBe(`ctl, from #2 to #3:\n${lines}`)
    await page.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await page.getByRole('button', { name: 'Builds of ctl' }).click()
    await page.getByRole('button', { name: 'Compare', exact: true }).click()
    const compare = page.getByRole('region', { name: 'Compare ctl' })
    await expect(compare.getByRole('list', { name: 'What changed' })).toHaveText(lines)
    await expect(compare.getByRole('region', { name: 'Build #2' })).toBeVisible()
    await expect(compare.getByRole('region', { name: 'Build #3' })).toBeVisible()
    await expect.poll(async () => (await compared(page)).map((one) => [one.side, one.drawn, one.loading]).sort()).toEqual([
      ['from', ['ctl'], false],
      ['to', ['ctl'], false]
    ])

    // What follows is drawn in 3D.
    needsWebGL((await compared(page))[0].problem)
    await expect.poll(async () => (await compared(page)).every((one) => one.painted > 500)).toBe(true)
    await page.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['ctl', 'box'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)
  } finally {
    await app.close()
  }
})
