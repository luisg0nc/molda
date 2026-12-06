// What opens in or from the window's bar can be used. The bar is the window's drag region, and a press on such a region
// goes to the window manager, never to the page. Playwright sends its presses and keys straight into the page, so
// typing here would work with a field that no person can press: what the page computes is asked too.
import { expect, test, type Locator } from '@playwright/test'
import { barName, toolkitList } from './helpers'
import { launch, tempProject } from './launch'

/** What of a card and all in it is not said to be out of the drag region, by tag and class. */
const notOutOfDrag = (card: Locator): Promise<string[]> =>
  card.evaluate((root) =>
    [root, ...root.querySelectorAll('*')]
      .filter((one) => one instanceof HTMLElement && getComputedStyle(one).getPropertyValue('-webkit-app-region') !== 'no-drag')
      .map((one) => `${one.tagName.toLowerCase()}.${one.getAttribute('class') ?? ''}`)
  )

test('"Rename" has the keys as it opens, at the head and in the room: what is typed with no press goes in the field', async () => {
  const { app, page } = await launch({ project: tempProject('desk-lamp') })
  try {
    await expect(barName(page)).toHaveText('desk-lamp')
    const typedInto = async (called: string, typed: string, inRoom = false): Promise<void> => {
      // In the room, Rename is a choice of the card's menu.
      if (inRoom) {
        await page.getByRole('button', { name: `Menu of ${called}`, exact: true }).click()
        await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
      } else await page.getByRole('button', { name: `Rename ${called}`, exact: true }).click()
      const field = page.getByRole('dialog', { name: `Rename ${called}` }).getByRole('textbox', { name: 'Name of the project' })
      await expect(field).toBeFocused()
      await page.keyboard.press('End')
      await page.keyboard.type(typed)
      await expect(field).toHaveValue(`${called}${typed}`)
      await page.keyboard.press('Enter')
    }
    await typedInto('desk-lamp', ' two')
    await expect(barName(page)).toHaveText('desk-lamp two')
    await page.getByRole('button', { name: 'Close project', exact: true }).click()
    await typedInto('desk-lamp two', ' of 3', true)
    await expect(page.locator('.project-row .project-name')).toHaveText('desk-lamp two of 3')
  } finally {
    await app.close()
  }
})

test('no card that opens in or from the bar is part of the window’s drag region, and "Rename" is typed in', async () => {
  const { app, page } = await launch({ project: tempProject('desk-lamp') })
  try {
    await expect(barName(page)).toHaveText('desk-lamp')
    // The bar itself is one, so the question below has an answer to find.
    expect(await page.getByRole('banner').evaluate((one) => getComputedStyle(one).getPropertyValue('-webkit-app-region'))).toBe('drag')
    // The name's tooltip is the folder, which shows only where the page hears the pointer.
    expect(await barName(page).evaluate((one) => getComputedStyle(one).getPropertyValue('-webkit-app-region'))).toBe('no-drag')

    await page.getByRole('button', { name: 'Rename desk-lamp', exact: true }).click()
    const rename = page.getByRole('dialog', { name: 'Rename desk-lamp' })
    const field = rename.getByRole('textbox', { name: 'Name of the project' })
    await expect(field).toBeVisible()
    expect(await notOutOfDrag(rename)).toEqual([])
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
