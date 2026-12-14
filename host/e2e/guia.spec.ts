// guia as fetched, over the small project its test archive brings for this: two notes of the example toolkit that need
// bolts and a motor, and a booklet that reads both. What guia does with a list is tested in its own repository; here
// the host, the example and guia have to meet: the needs, the page, a tick and the export's two files.
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { needsToolkits } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

needsToolkits('guia')

const GUIA = resolve(__dirname, '../../toolkits/guia')

test('a booklet merges what two items need, keeps a tick and is exported', async () => {
  const kits = exampleToolkitAlone()
  cpSync(GUIA, join(kits, 'guia'), { recursive: true })
  const project = tempProject('rc')
  cpSync(join(GUIA, 'test', 'fixtures', 'rc'), project, { recursive: true })

  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: kits } })
  try {
    const card = page.getByRole('region', { name: 'Items' }).locator('li[data-item="booklet"]')
    await expect(card.locator('.map-card-line')).toHaveText('0 of 2 in hand', { timeout: 30_000 })
    await card.getByRole('button', { name: 'booklet', exact: true }).click()

    // The chassis needs four bolts and the mount two: one line of six.
    const booklet = page.getByRole('region', { name: 'Item booklet' })
    const row = (name: string) => booklet.locator('.guia-row').filter({ has: page.getByRole('checkbox', { name, exact: true }) })
    await expect(row('bolt').locator('.guia-qty')).toContainText('6')
    await expect(row('motor').locator('.guia-qty')).toContainText('1')

    await booklet.getByRole('checkbox', { name: 'motor', exact: true }).click()
    await expect(booklet.getByRole('checkbox', { name: 'motor', exact: true })).toHaveAttribute('aria-checked', 'true')
    await expect(booklet).toContainText('1 of 2 in hand')
    const ticks = JSON.parse(readFileSync(join(project, '.molda', 'guia', 'booklet', 'ticks.json'), 'utf8')) as Record<string, unknown>
    expect(Object.keys(ticks)).toEqual(['example:motor'])

    const nav = page.getByRole('navigation', { name: 'Project' })
    await nav.getByRole('link', { name: 'Export', exact: true }).click()
    await page.locator('.export-table tr[data-item="booklet"]').getByRole('cell').first().click()
    await page.getByRole('region', { name: 'Exports of booklet' }).getByRole('button', { name: 'Make Booklet from booklet' }).click()

    const sets = join(project, '.molda', 'guia', 'exports', 'booklet')
    const made = (name: string): string | undefined =>
      existsSync(sets) ? readdirSync(sets, { recursive: true, encoding: 'utf8' }).find((path) => path.endsWith(name)) : undefined
    await expect.poll(() => [made('booklet.html'), made('list.csv')].every((path) => path !== undefined), { timeout: 30_000 }).toBe(true)
    expect(readFileSync(join(sets, made('booklet.html')!), 'utf8')).toContain('Fit the motor mount')
    const csv = readFileSync(join(sets, made('list.csv')!), 'utf8')
    expect(csv).toContain('bolt')
    expect(csv).toContain('motor')
  } finally {
    await app.close()
  }
})
