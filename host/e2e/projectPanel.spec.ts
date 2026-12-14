// The panel of the open project, under its name in the bar, in the real app with the example toolkit (`pnpm build`
// first): how it opens and goes, its key, and each thing set in it. The window is never shown, and no screenshot is
// taken.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { barName, composer, newSession, projectPanel, screen, toolkitList, toolkitsButton } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, type LaunchOptions } from './launch'

/** A project with the example switched on and two notes, under a home of its own. */
function project(name = 'lamp'): { home: string; dir: string; env: NonNullable<LaunchOptions['env']> } {
  const home = tempFolder('panel-home')
  const dir = join(home, 'work', 'lamp')
  mkdirSync(dir, { recursive: true })
  const items = ['todo', 'ideas'].map((id) => {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name, toolkits: ['example'], items }))
  return { home, dir, env: { HOME: home, MOLDA_TOOLKITS: exampleToolkitAlone() } }
}

const panelOf = (page: Page): Locator => page.getByRole('dialog', { name: /^Settings of / })
const nameField = (page: Page): Locator => panelOf(page).getByRole('textbox', { name: 'Name of the project' })
const status = (page: Page): Locator => page.locator('[data-region="status"]')
const written = (dir: string): { name?: string; toolkits?: string[] } => JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8'))
const revealed = (app: ElectronApplication): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __moldaMain: { revealed: string[] } }).__moldaMain.revealed)

test('the name opens the panel under it, with the focus in the name; Escape and a press outside put it away', async () => {
  const { dir, env } = project()
  const { app, page } = await launch({ project: dir, env })
  try {
    const name = barName(page)
    await expect(name).toHaveText('lamp')
    await expect(name).toHaveAttribute('aria-expanded', 'false')
    // Neither is in the bar any more.
    const bar = page.getByRole('banner')
    await expect(bar.getByRole('button', { name: /^Rename/ })).toHaveCount(0)
    await expect(bar.getByRole('button', { name: 'Close project' })).toHaveCount(0)

    await name.click()
    await expect(nameField(page)).toBeFocused()
    await expect(name).toHaveAttribute('aria-expanded', 'true')
    const [button, card] = [(await name.boundingBox())!, (await panelOf(page).boundingBox())!]
    expect(card.y).toBeGreaterThan(button.y + button.height)
    expect(Math.abs(card.x - button.x)).toBeLessThanOrEqual(1)
    // Its stem, between it and the name, is of the panel: a press there leaves it up.
    await panelOf(page).locator('.popover-stem').click()
    await expect(panelOf(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panelOf(page)).toHaveCount(0)
    await expect(name).toBeFocused()

    await name.click()
    await status(page).click()
    await expect(panelOf(page)).toHaveCount(0)
    await expect(name).toBeFocused()

    // The name again puts it away too.
    await name.click()
    await expect(panelOf(page)).toBeVisible()
    await name.click()
    await expect(panelOf(page)).toHaveCount(0)

    // It is the next stop after the name.
    await name.click()
    await expect(nameField(page)).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(name).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(nameField(page)).toBeFocused()
  } finally {
    await app.close()
  }
})

test('its key opens it and puts it away, but not while something is typed or over another dialog', async () => {
  const { dir, env } = project()
  const { app, page } = await launch({ project: dir, env, agent: true })
  try {
    await expect(barName(page)).toHaveText('lamp')
    const key = (): Promise<void> => page.keyboard.press('ControlOrMeta+Shift+P')
    await key()
    await expect(nameField(page)).toBeFocused()
    // From its own field too.
    await key()
    await expect(panelOf(page)).toHaveCount(0)

    await newSession(page)
    await composer(page).click()
    await key()
    await page.keyboard.type('a')
    await expect(composer(page)).toHaveValue('a')
    await expect(panelOf(page)).toHaveCount(0)

    await toolkitList(page)
    await key()
    await expect(page.getByRole('dialog', { name: 'Toolkits of this project' })).toBeVisible()
    await expect(panelOf(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(toolkitsButton(page)).toHaveAttribute('aria-expanded', 'false')

    await page.getByRole('banner').getByRole('button', { name: 'Shelf', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Shelf', exact: true })).toBeVisible()
    await key()
    await expect(panelOf(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Shelf', exact: true })).toHaveCount(0)

    // A native modal dialog, as a chat's picture shown large is: it says no role of its own.
    await page.evaluate(() => {
      const large = document.body.appendChild(document.createElement('dialog'))
      large.append(document.createElement('button'))
      large.showModal()
    })
    await key()
    await expect(barName(page)).toHaveAttribute('aria-expanded', 'false')
  } finally {
    await app.close()
  }
})

test('the name is written in it by the rules of Rename, and the folder is shown with ~ and in the file manager', async () => {
  const { dir, env } = project()
  const { app, page } = await launch({ project: dir, env })
  try {
    await expect(barName(page)).toHaveText('lamp')
    await projectPanel(page)
    await expect(panelOf(page)).toContainText('The folder keeps its name.')
    await nameField(page).fill('   ')
    await panelOf(page).getByRole('button', { name: 'Rename', exact: true }).click()
    await expect(panelOf(page).getByRole('alert')).toHaveText('Give the project a name.')
    expect(written(dir).name).toBe('lamp')

    await nameField(page).fill(' Desk lamp ')
    await nameField(page).press('Enter')
    await expect(panelOf(page)).toHaveCount(0)
    await expect(barName(page)).toHaveText('Desk lamp')
    await expect(barName(page)).toBeFocused()
    expect(written(dir).name).toBe('Desk lamp')
    expect(existsSync(dir)).toBe(true)

    await projectPanel(page)
    await expect(panelOf(page)).toContainText('~/work/lamp')
    await panelOf(page).getByRole('button', { name: 'Show in folder', exact: true }).click()
    await expect.poll(() => revealed(app)).toEqual([dir])
  } finally {
    await app.close()
  }
})

test('its toolkits are the list of the chat’s head, with each light’s words, and lead to the Toolkits room', async () => {
  const { dir, env } = project()
  const { app, page } = await launch({ project: dir, env })
  try {
    await expect(barName(page)).toHaveText('lamp')
    await projectPanel(page)
    const list = panelOf(page).getByRole('region', { name: 'Toolkits', exact: true })
    await expect(list.getByRole('heading')).toHaveText('Toolkits 1 switched on')
    await expect(list.getByRole('img', { name: 'Example, ready' })).toBeVisible()
    await expect(list.locator('.project-toolkit-said')).toHaveText('ready')

    const box = list.getByRole('checkbox', { name: 'Example' })
    await box.click()
    await expect(box).not.toBeChecked()
    await expect(list.getByRole('heading')).toHaveText('Toolkits none switched on')
    await expect(toolkitsButton(page)).toHaveAccessibleName('Toolkits: none switched on')
    expect(written(dir).toolkits).toEqual([])
    // The switch was greyed while it was set, which drops the focus: Escape is heard all the same.
    await expect(box).toBeEnabled()
    await page.keyboard.press('Escape')
    await expect(panelOf(page)).toHaveCount(0)

    await projectPanel(page)
    await panelOf(page).getByRole('link', { name: 'Toolkits room' }).click()
    await expect(panelOf(page)).toHaveCount(0)
    await expect(screen(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Back to the project' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('it says the zoom the Map opens at, and "Back to 100 %" puts the board and what is kept there', async () => {
  const { dir, env } = project()
  const { app, page, config } = await launch({ project: dir, env })
  try {
    const zoom = page.getByRole('region', { name: 'Items' }).getByRole('group', { name: 'Zoom' })
    const kept = (): number | undefined => (JSON.parse(readFileSync(config, 'utf8')) as { projects: Array<{ dir: string; zoom?: number }> }).projects.find((one) => one.dir === dir)?.zoom
    await expect(zoom.locator('output')).toHaveText('100 %')
    await projectPanel(page)
    const full = panelOf(page).getByRole('button', { name: 'Back to 100 %' })
    await expect(panelOf(page).locator('.project-panel-percent')).toHaveText('100 %')
    await expect(full).toBeDisabled()
    await page.keyboard.press('Escape')

    await zoom.getByRole('button', { name: 'Zoom out' }).click()
    await zoom.getByRole('button', { name: 'Zoom out' }).click()
    await expect(zoom.locator('output')).toHaveText('69 %')
    await expect.poll(kept).toBeLessThan(1)

    await projectPanel(page)
    await expect(panelOf(page).locator('.project-panel-percent')).toHaveText('69 %')
    await full.click()
    await expect(panelOf(page).locator('.project-panel-percent')).toHaveText('100 %')
    await expect(zoom.locator('output')).toHaveText('100 %')
    await expect.poll(kept).toBeUndefined()
  } finally {
    await app.close()
  }
})

test('"Close project" in it closes the project', async () => {
  const { dir, env } = project()
  const { app, page } = await launch({ project: dir, env })
  try {
    await expect(barName(page)).toHaveText('lamp')
    await (await projectPanel(page)).getByRole('button', { name: 'Close project', exact: true }).click()
    await expect(page.getByRole('main', { name: 'Projects' })).toBeVisible()
    await expect(panelOf(page)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('in the smallest window, with the longest name, nothing is wider than its place and all of the panel is reached', async () => {
  const long = 'W'.repeat(64)
  const { dir, env } = project(long)
  const { app, page } = await launch({ project: dir, env: { ...env, MOLDA_TEST_SIZE: '1120x700' } })
  try {
    await expect(barName(page)).toHaveText(long)
    expect((await barName(page).boundingBox())!.width).toBeLessThanOrEqual(240)
    await projectPanel(page)
    const card = (await panelOf(page).boundingBox())!
    const view = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight, scrolls: document.documentElement.scrollWidth > window.innerWidth }))
    expect(view.scrolls).toBe(false)
    expect([card.width, card.x >= 0, card.x + card.width <= view.w, card.y + card.height <= view.h]).toEqual([410, true, true, true])
    expect(await panelOf(page).locator('.project-panel-body').evaluate((one) => one.scrollWidth <= one.clientWidth)).toBe(true)
    const close = panelOf(page).getByRole('button', { name: 'Close project', exact: true })
    await close.scrollIntoViewIfNeeded()
    await expect(close).toBeInViewport({ ratio: 1 })
  } finally {
    await app.close()
  }
})
