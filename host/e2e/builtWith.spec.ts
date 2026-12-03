// An item whose newest good build an older toolkit made, in the real window: its card on the Map and the head of its
// page say so, no build starts by itself, and Rebuild brings it up to date. With the fixture toolkit whose items build
// by copying a file (`pnpm build` first). The window is never shown, and no screenshot is taken.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/copy')

/** The lines of `box`'s builds on disk. */
function lines(dir: string): Array<{ number: number; version?: string }> {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'box.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { number: number; version?: string })
  } catch {
    return []
  }
}

const items = (page: Page) => page.getByRole('region', { name: 'Items' })
const itemPage = (page: Page) => page.getByRole('region', { name: 'Item box' })
const WORDS = 'Built with Copy 1.0.0: Rebuild to bring it up to date'

test('an item an older toolkit built says so on its card and its page, until Rebuild', async () => {
  const toolkits = tempFolder('toolkits')
  cpSync(FIXTURE, join(toolkits, 'copy'), { recursive: true })
  const manifest = join(toolkits, 'copy', 'toolkit.json')
  const dir = tempProject()
  mkdirSync(join(dir, 'box'))
  writeFileSync(join(dir, 'box', 'source.txt'), 'first')
  const item = { id: 'box', toolkit: 'copy', kind: 'copy', folder: 'box', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['copy'], items: [item], links: [] }))
  const env = { MOLDA_TOOLKITS: toolkits }

  const first = await launch({ project: dir, env })
  try {
    await expect.poll(() => lines(dir).map((line) => line.version)).toEqual(['1.0.0'])
    await expect(items(first.page)).toContainText('#1 ok')
    await expect(items(first.page)).not.toContainText('Built with')
  } finally {
    await first.app.close()
  }

  writeFileSync(manifest, JSON.stringify({ ...(JSON.parse(readFileSync(manifest, 'utf8')) as object), version: '1.1.0' }))
  const next = await launch({ project: dir, config: first.config, env })
  const { page } = next
  try {
    await expect(items(page)).toContainText(WORDS)
    await items(page).getByRole('button', { name: 'box', exact: true }).click()
    const head = itemPage(page).locator('.item-page-head')
    await expect(head).toContainText(WORDS)
    expect(lines(dir)).toHaveLength(1)

    await head.getByRole('button', { name: 'Rebuild box', exact: true }).click()
    await expect.poll(() => lines(dir).map((line) => line.version)).toEqual(['1.0.0', '1.1.0'])
    await expect(head).not.toContainText('Built with')
    await expect(head.getByRole('button', { name: 'Rebuild box' })).toHaveCount(0)

    // Each row of the history names the version that made it.
    await itemPage(page).getByRole('button', { name: 'Build history of box' }).click()
    // The table's newest row is first; its column of versions is headed by the toolkit's name.
    const table = itemPage(page).getByRole('table', { name: 'The history of box, newest first' })
    await expect(table.getByRole('columnheader', { name: 'Copy', exact: true })).toBeVisible()
    const versions = table.locator('tr.build-row td:nth-child(6)')
    await expect(versions.first()).toHaveText('1.1.0')
    await expect(versions.last()).toHaveText('1.0.0')
  } finally {
    await next.app.close()
  }
})
