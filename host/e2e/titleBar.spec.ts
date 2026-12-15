// What opens in or from the window's bar can be used. The bar is the window's drag region, and a press on such a region
// goes to the window manager, never to the page. Playwright sends its presses and keys straight into the page, so
// typing here would work with a field that no person can press: what the page computes is asked too.
import { expect, test, type Locator } from '@playwright/test'
import { barName, toolkitList, closeProject, projectPanel, openFolder } from './helpers'
import { launch, tempProject } from './launch'

/** What of a card and all in it is not said to be out of the drag region, by tag and class. */
const notOutOfDrag = (card: Locator): Promise<string[]> =>
  card.evaluate((root) =>
    [root, ...root.querySelectorAll('*')]
      .filter((one) => one instanceof HTMLElement && getComputedStyle(one).getPropertyValue('-webkit-app-region') !== 'no-drag')
      .map((one) => `${one.tagName.toLowerCase()}.${one.getAttribute('class') ?? ''}`)
  )

test('the name to write has the keys as it opens, at the head and in the room: what is typed with no press goes in the field', async () => {
  const { app, page } = await launch({ project: tempProject('desk-lamp') })
  try {
    await expect(barName(page)).toHaveText('desk-lamp')
    const typedInto = async (called: string, typed: string, inRoom = false): Promise<void> => {
      // In the room, Rename is a choice of the card's menu; at the head, the name's panel has it.
      if (inRoom) {
        await page.getByRole('button', { name: `Menu of ${called}`, exact: true }).click()
        await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
      } else await barName(page).click()
      const field = page.getByRole('dialog', { name: inRoom ? `Rename ${called}` : `Settings of ${called}` }).getByRole('textbox', { name: 'Name of the project' })
      await expect(field).toBeFocused()
      await page.keyboard.press('End')
      await page.keyboard.type(typed)
      await expect(field).toHaveValue(`${called}${typed}`)
      await page.keyboard.press('Enter')
    }
    await typedInto('desk-lamp', ' two')
    await expect(barName(page)).toHaveText('desk-lamp two')
    await closeProject(page)
    await typedInto('desk-lamp two', ' of 3', true)
    await expect(page.locator('.project-row .project-name')).toHaveText('desk-lamp two of 3')
  } finally {
    await app.close()
  }
})

test('no card that opens in or from the bar is part of the window’s drag region, and the panel is typed in', async () => {
  const { app, page } = await launch({ project: tempProject('desk-lamp') })
  try {
    await expect(barName(page)).toHaveText('desk-lamp')
    // The bar itself is one, so the question below has an answer to find.
    expect(await page.getByRole('banner').evaluate((one) => getComputedStyle(one).getPropertyValue('-webkit-app-region'))).toBe('drag')
    // The name's tooltip is the folder, which shows only where the page hears the pointer.
    expect(await barName(page).evaluate((one) => getComputedStyle(one).getPropertyValue('-webkit-app-region'))).toBe('no-drag')

    const panel = await projectPanel(page)
    const field = panel.getByRole('textbox', { name: 'Name of the project' })
    await expect(field).toBeVisible()
    expect(await notOutOfDrag(panel)).toEqual([])
    await field.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('Lamp for the desk')
    await expect(field).toHaveValue('Lamp for the desk')
    await page.keyboard.press('Enter')
    await expect(barName(page)).toHaveText('Lamp for the desk')

    await page.getByRole('banner').getByRole('button', { name: 'Shelf', exact: true }).click()
    const shelf = page.getByRole('dialog', { name: 'Shelf', exact: true })
    await expect(shelf).toBeVisible()
    expect(await notOutOfDrag(shelf)).toEqual([])
    // It has the keys as it opens, in its filter, so that Escape puts it away.
    await expect(shelf.getByRole('searchbox', { name: 'Filter the shelf by words' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(shelf).toHaveCount(0)
    await page.getByRole('banner').getByRole('button', { name: 'Shelf', exact: true }).click()
    await shelf.getByRole('button', { name: 'Close', exact: true }).click()

    // One that is not drawn in the bar: it may lie over it all the same.
    await toolkitList(page)
    expect(await notOutOfDrag(page.getByRole('dialog', { name: 'Toolkits of this project' }))).toEqual([])
  } finally {
    await app.close()
  }
})

test('the mark is the way back to Projects, by a press or the keys, and takes no room of its own in the bar', async () => {
  const dir = tempProject('desk-lamp')
  const { app, page } = await launch({ project: dir })
  try {
    await expect(barName(page)).toHaveText('desk-lamp')
    const bar = page.getByRole('banner')
    const home = bar.getByRole('button', { name: 'Close desk-lamp, back to Projects', exact: true })
    const projects = page.getByRole('main', { name: 'Projects' })
    await expect(home).toHaveAttribute('title', 'Close desk-lamp, back to Projects')
    expect(await home.evaluate((one) => [getComputedStyle(one).getPropertyValue('-webkit-app-region'), getComputedStyle(one).borderTopStyle])).toEqual(['no-drag', 'solid'])

    // The name and what follows it stand where they would with no outline, in a bar of the same height.
    const boxes = async (): Promise<{ bar: number; button: number; mark: number; letters: number; after: number }> => {
      const [all, button, mark, letters, next] = await Promise.all([bar, home, bar.locator('.title-mark'), bar.locator('.title-name'), barName(page)].map(async (one) => (await one.boundingBox())!))
      return { bar: all!.height, button: button!.height, mark: mark!.x, letters: letters!.x + letters!.width, after: next!.x }
    }
    const inProject = await boxes()
    expect(inProject.bar).toBe(60)
    expect(inProject.button).toBeLessThan(inProject.bar)
    // On a Mac the outline keeps out of the lights' room, so the letters stand a little to the right there.
    if (process.platform !== 'darwin') expect(inProject.after - inProject.letters).toBe(24)

    // Twice at once is one close, and the Projects room stays.
    await home.dblclick()
    await expect(projects).toBeVisible()
    await expect(home).toHaveCount(0)
    await expect(bar.getByRole('button', { name: /back to Projects$/ })).toHaveCount(0)
    if (process.platform !== 'darwin') expect((await bar.locator('.title-mark').boundingBox())!.x).toBe(inProject.mark)

    await openFolder(page, dir)
    await expect(barName(page)).toHaveText('desk-lamp')
    await barName(page).focus()
    await page.keyboard.press('Shift+Tab')
    await expect(home).toBeFocused()
    expect(await home.evaluate((one) => [getComputedStyle(one).outlineStyle, getComputedStyle(one).outlineWidth])).toEqual(['solid', '2px'])
    await page.keyboard.press('Enter')
    await expect(projects).toBeVisible()
  } finally {
    await app.close()
  }
})
