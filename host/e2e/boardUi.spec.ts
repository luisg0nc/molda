// pino's UI module in the real window (`pnpm build` first): loaded from its protocol under the page's policy, its views
// and panels on a board's page, and its own colours resolved from the tokens in both themes. The engine is pino's
// stand-in: no Python or KiCad runs, and never the real claude.
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { calls, needsToolkits } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('pino')

const STAND_INS = { MOLDA_PINO_KERNEL: resolve(__dirname, '../../toolkits/pino/test/fake-engine.mjs') }

test("pino's views and panels load on a board's page, and its colours follow the theme", async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pino'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, env: STAND_INS })
  // The driver otherwise holds the page's `prefers-color-scheme` at light.
  await page.emulateMedia({ colorScheme: null })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })).isError).toBeFalsy()
    const built = async (number: number): Promise<void> => {
      await expect.poll(async () => (await call('builds', { item: 'ctl' })).content[0]!.text, { timeout: 20_000 }).toContain(`ctl #${number} ok`)
    }
    // A new board is empty (build #1); the stand-in draws its reference board of any other board.py.
    await built(1)
    writeFileSync(join(dir, 'ctl', 'board.py'), '# the reference board\n')
    await built(2)
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'ctl', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item ctl' })
    // What the views draw is held by `pinoSchematic.spec.ts` and `boardView.spec.ts`.
    await item.getByRole('tab', { name: 'Schematic', exact: true }).click()
    await expect(item.getByRole('tabpanel').getByRole('group', { name: 'The schematic' })).toBeVisible()
    await item.getByRole('tab', { name: 'Board', exact: true }).click()
    await expect(item.getByRole('tabpanel').locator('.pino-board')).toBeVisible()
    const panel = (name: string) => item.getByRole('region', { name, exact: true })
    // The panels read the stand-in's build, and the Routing panel asks pino's main side.
    await expect(panel('Layers').getByRole('button', { name: 'Top copper', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await panel('Layers').getByRole('button', { name: 'Bottom copper', exact: true }).click()
    await expect(panel('Layers').getByRole('button', { name: 'Bottom copper', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(panel('Checks')).toContainText('Warnings: ')
    // A problem's words may take several lines: its button holds them all.
    const rows = panel('Checks').getByRole('button')
    expect(await rows.count()).toBeGreaterThan(0)
    expect(await rows.evaluateAll((all) => all.filter((one) => one.scrollHeight > one.clientHeight + 1 || one.scrollWidth > one.clientWidth + 1).length)).toBe(0)
    await expect(panel('Net')).toContainText('Select a net to see its parts and pins.')
    for (const words of ['Not routed.', 'Size', 'Layers2', 'Parts']) await expect(panel('Routing')).toContainText(words)

    /** A custom property of the root, and a token, each as a colour the browser writes. */
    const painted = (property: string): Promise<string> =>
      page.evaluate((property) => {
        const probe = document.body.appendChild(document.createElement('i'))
        probe.style.color = getComputedStyle(document.documentElement).getPropertyValue(property).trim()
        const colour = getComputedStyle(probe).color
        probe.remove()
        return colour
      }, property)
    const copper: string[] = []
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((theme) => window.molda.theme.set(theme), theme)
      await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark')
      // What a canvas reads is the token's own value, with no var() left in it.
      for (const [own, token] of [['--pino-paper', '--surface'], ['--pino-sch-ink', '--ink'], ['--pino-sch-pin', '--muted']] as const) {
        const raw = await page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), own)
        expect(raw).not.toContain('var(')
        expect([theme, own, await painted(own)]).toEqual([theme, own, await painted(token)])
      }
      copper.push(await painted('--pino-cu'))
    }
    expect(copper).toEqual(['rgb(42, 47, 55)', 'rgb(230, 227, 220)'])
  } finally {
    await app.close()
  }
})
