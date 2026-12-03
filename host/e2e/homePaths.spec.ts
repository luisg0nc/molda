// A path under the person's home is shown with `~` wherever the window shows one, tooltips too.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { goToRoom, openFolder } from './helpers'
import { exampleToolkitAlone, launch, tempFolder } from './launch'

/** The page's words and tooltips. */
const shown = (page: Page): Promise<string> =>
  page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('[title]')].map((one) => one.getAttribute('title'))].join('\n'))

test('the rooms and the bar show the home as ~', async () => {
  const home = tempFolder('home-shown')
  const dir = join(home, 'work', 'lamp')
  const shelf = join(home, 'kept')
  mkdirSync(dir, { recursive: true })
  mkdirSync(shelf)
  const { app, page } = await launch({ env: { HOME: home, MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_SHELF: shelf } })
  try {
    await openFolder(page, dir)
    const bar = page.getByRole('banner')
    await expect(bar.locator('.title-project')).toHaveAttribute('title', '~/work/lamp')
    expect(await shown(page)).not.toContain(home)

    await page.getByRole('button', { name: 'Close project', exact: true }).click()
    await expect(page.getByRole('main', { name: 'Projects' }).locator('.project-open')).toHaveAttribute('title', '~/work/lamp')
    expect(await shown(page)).not.toContain(home)

    await goToRoom(page, 'Shelf')
    const room = page.getByRole('main', { name: 'Shelf' })
    await room.getByRole('button', { name: 'Change folder', exact: true }).click()
    await expect(room.locator('.shelf-folder')).toHaveText('~/kept')
    expect(await shown(page)).not.toContain(home)

    await goToRoom(page, 'Toolkits')
    await expect(page.getByRole('main', { name: 'Toolkits' })).toContainText('Example')
    expect(await shown(page)).not.toContain(home)
  } finally {
    await app.close()
  }
})
