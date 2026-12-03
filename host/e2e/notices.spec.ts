import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { newSession, say, tree } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const banners = (page: Page) => page.locator('.notice')

test('a project whose .molda is a link: the window says so in a banner, which stays until it is dismissed', async () => {
  const dir = tempProject()
  const elsewhere = join(tempFolder('elsewhere'), 'kept')
  mkdirSync(elsewhere)
  symlinkSync(elsewhere, join(dir, '.molda'))
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    // Neither opening nor starting writes anything: a prompt is the first thing there is to keep there.
    await newSession(page)
    await say(page, 'say hello')
    await expect(banners(page)).toHaveCount(1)
    await expect(banners(page)).toContainText(`${join(dir, '.molda')} is a link, not a folder of MOLDA's own inside the project`)
    // What main said before this page listened is told to it too.
    await page.reload()
    await expect(banners(page)).toHaveCount(1)
    await banners(page).getByRole('button', { name: 'Dismiss', exact: true }).click()
    await expect(banners(page)).toHaveCount(0)
    expect(tree(elsewhere)).toEqual([])
  } finally {
    await app.close()
  }
})
