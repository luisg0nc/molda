import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { barName, closeToolkitList, needsWebGL, newSession, openFolder, readConfig, rooms as roomLinks, screen, sizeOf, status, toolkitList, tree, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const rows = (page: Page) => page.locator('.project-row')
const closeProject = (page: Page) => page.getByRole('button', { name: 'Close project', exact: true }).click()

test('a folder is opened, closed and listed; once it is gone the list says so, until it is forgotten', async () => {
  const dir = tempProject('desk-lamp')
  const profile = tempFolder('profile')
  const first = await launch({ profile })
  try {
    await openFolder(first.page, dir)
    await expect(barName(first.page)).toHaveText('desk-lamp')
    await expect.poll(() => readConfig(first.config)?.last).toBe(dir)
    await closeProject(first.page)
    await expect(rows(first.page)).toHaveCount(1)
    await expect(rows(first.page).locator('.project-name')).toHaveText('desk-lamp')
    // The folder is said by the tag's title; on the tag itself only once it is gone.
    await expect(rows(first.page).locator('.project-open')).toHaveAttribute('title', dir)
    await expect(rows(first.page).locator('.project-said')).toHaveText('Ready')
    // A person's close: it is not opened again at the next start. The whole file is waited for: the one saved at the
    // open holds the same list, and the close's save, which drops `last`, may land after the room is drawn.
    await expect.poll(() => readConfig(first.config)).toEqual({ projects: [{ dir, openedAt: expect.any(String) }], theme: 'system' })
    // Opening wrote nothing in the folder.
    expect(tree(dir)).toEqual([])
  } finally {
    await first.app.close()
  }

  rmSync(dir, { recursive: true })
  const again = await launch({ profile, config: first.config })
  try {
    await expect(barName(again.page)).toHaveCount(0)
    await expect(rows(again.page).locator('.project-said')).toHaveText('folder not found')
    await expect(rows(again.page).locator('.project-open')).toBeDisabled()
    await expect(rows(again.page).locator('.project-folder')).toHaveText(dir)
    await again.page.getByRole('button', { name: 'Forget desk-lamp', exact: true }).click()
    await expect(rows(again.page)).toHaveCount(0)
    await expect(again.page.getByRole('heading', { name: 'What are you making?' })).toBeVisible()
    await expect.poll(() => readConfig(again.config)).toEqual({ projects: [], theme: 'system' })
  } finally {
    await again.app.close()
  }
})

test('a path that is a file is refused in words, and the room stays', async () => {
  const file = join(tempFolder('file'), 'notes.txt')
  writeFileSync(file, 'x')
  const { app, page, config } = await launch()
  try {
    const refusal = `MOLDA cannot open ${file} as a project: it is a file, not a folder.`
    expect(await openFolder(page, file)).toEqual({ ok: false, problem: refusal })
    await expect(page.getByRole('alert')).toHaveText(refusal)
    await expect(roomLinks(page)).toHaveCount(3)
    await expect(barName(page)).toHaveCount(0)
    await expect(rows(page)).toHaveCount(0)
    expect(readConfig(config)).toBeNull()
  } finally {
    await app.close()
  }
})

test('the project open at a quit is open at the next start; MOLDA_PROJECT is opened in its place', async () => {
  const lamp = tempProject('lamp')
  const shelf = tempProject('shelf-unit')
  const first = await launch({ project: lamp })
  try {
    await expect(barName(first.page)).toHaveText('lamp')
  } finally {
    await first.app.close()
  }
  expect(readConfig(first.config)?.last).toBe(lamp)

  const reopened = await launch({ config: first.config })
  try {
    await expect(barName(reopened.page)).toHaveText('lamp')
  } finally {
    await reopened.app.close()
  }

  const named = await launch({ config: first.config, project: shelf })
  try {
    await expect(barName(named.page)).toHaveText('shelf-unit')
    await expect.poll(() => readConfig(named.config)).toMatchObject({ projects: [{ dir: shelf }, { dir: lamp }], last: shelf })
    // A reload of the window finds the same project open.
    await named.page.reload()
    await expect(barName(named.page)).toHaveText('shelf-unit')
  } finally {
    await named.app.close()
  }
})

/** "What are you making?", as it is drawn: the same whichever way it is come to. */
async function startStep(page: Page): Promise<Record<string, unknown>> {
  await expect(page.getByRole('heading', { name: 'What are you making?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Open a folder', exact: true })).toBeVisible()
  await expect(page.locator('.start-checking')).toHaveCount(0)
  return {
    words: await page.getByRole('textbox', { name: 'What are you making?' }).inputValue(),
    toolkits: await page.locator('.start-kit').evaluateAll((all) => all.map((one) => `${one.getAttribute('data-toolkit')} ${one.getAttribute('aria-pressed')}`)),
    drop: await page.locator('.drop-words').innerText()
  }
}

test('New project from a room with projects reaches the same step as from an empty one, and Start makes a project of it', async () => {
  const parent = tempFolder('parent')
  const files = tempFolder('references')
  writeFileSync(join(files, 'photo.png'), 'a photo')
  writeFileSync(join(files, 'sheet.pdf'), 'a sheet')
  writeFileSync(join(files, 'notes.txt'), 'notes')
  const { app, page } = await launch({ agent: true, env: { MOLDA_TEST_PARENT: parent, MOLDA_TEST_SIZE: '1280x800' } })
  try {
    const empty = await startStep(page)
    // The one for development is off, whatever it is ready for.
    expect(empty.toolkits).toContain('example false')
    await expect(page.getByRole('button', { name: 'Back to your projects' })).toHaveCount(0)

    await openFolder(page, tempProject('desk-lamp'))
    await closeProject(page)
    await expect(rows(page)).toHaveCount(1)
    await page.getByRole('button', { name: 'New project', exact: true }).first().click()
    expect(await startStep(page)).toEqual(empty)
    await page.getByRole('button', { name: 'Back to your projects' }).click()
    await expect(rows(page)).toHaveCount(1)
    // The last place of the grid is the same way there.
    await page.locator('.project-new').click()
    expect(await startStep(page)).toEqual(empty)

    // The box is three lines to start and grows with its text. Shift+Enter is a new line in it, and starts nothing.
    const words = page.getByRole('textbox', { name: 'What are you making?' })
    const height = (): Promise<number> => words.evaluate((box) => box.getBoundingClientRect().height)
    const threeLines = await height()
    expect(threeLines).toBeGreaterThan(80)
    await words.fill('one\ntwo\nthree')
    expect(await height()).toBe(threeLines)
    await words.press('Shift+Enter')
    await words.pressSequentially('four')
    await words.press('Shift+Enter')
    await words.pressSequentially('five')
    await expect(words).toHaveValue('one\ntwo\nthree\nfour\nfive')
    expect(await height()).toBeGreaterThan(threeLines + 30)
    await expect(page.getByRole('textbox', { name: 'Name of the new project' })).toHaveCount(0)
    await words.fill('say a lamp it is')
    expect(await height()).toBe(threeLines)

    await page.locator('.start-kit[data-toolkit="example"]').click()
    await page.locator('.drop-zone input[type="file"]').setInputFiles(['photo.png', 'sheet.pdf', 'notes.txt'].map((name) => join(files, name)))
    await expect(page.locator('.drop-files li')).toHaveCount(3)
    // Enter in the box is Start.
    await words.press('Enter')
    await expect(page.getByRole('textbox', { name: 'Name of the new project' })).toHaveValue('say-a-lamp')
    await page.getByRole('button', { name: 'Create', exact: true }).click()

    await expect(barName(page)).toHaveText('say-a-lamp')
    // Its chat runs, and the words are its first prompt.
    await expect(screen(page).locator('.chat-turn')).toHaveCount(1)
    await expect(screen(page)).toContainText('say a lamp it is')
    await expect(status(page)).toHaveText('Idle')
    const dir = join(parent, 'say-a-lamp')
    expect(JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')).toolkits).toEqual(['example'])
    const entries = (): Array<{ kind: string; by: string; text: string; scope: { on: string } }> => JSON.parse(readFileSync(join(dir, '.molda', 'brief.json'), 'utf8')).entries
    expect(entries().map((one) => `${one.kind} ${one.by} ${one.scope.on} ${one.text}`)).toEqual([
      'words person project say a lamp it is',
      'reference person project photo.png',
      'reference person project sheet.pdf'
    ])
    await expect(page.getByText('Only photos, PDFs and STEP files are references: notes.txt is none.')).toBeVisible()
    await expect((await toolkitList(page)).locator('.project-toolkit[data-toolkit="example"] input')).toBeChecked()
    await closeToolkitList(page)

    // A question left in it waits in the room, and is answered there with the project closed.
    await turn(page, 'tool mcp__molda__entry_add {"kind":"question","scope":"project","text":"Which colour?","options":["Red","Blue"]}')
    await closeProject(page)
    const tag = rows(page).filter({ hasText: 'say-a-lamp' })
    await expect(tag.locator('.project-said')).toHaveText('1 waiting for you')
    const slips = page.getByRole('region', { name: 'Waiting for you' })
    await expect(slips).toContainText('say-a-lamp · the whole project')
    await expect(slips).toContainText('Which colour?')
    // Nothing of the room is wider than the window.
    expect(await page.locator('.room').evaluate((room) => room.scrollWidth - room.clientWidth)).toBe(0)
    await slips.getByRole('button', { name: 'Open', exact: true }).click()
    await expect(barName(page)).toHaveText('say-a-lamp')
    await expect(page.getByRole('region', { name: 'Items' })).toBeVisible()
    await closeProject(page)
    await slips.getByRole('button', { name: 'Blue', exact: true }).click()
    await expect(slips).toHaveCount(0)
    await expect(tag.locator('.project-said')).toHaveText('Ready')
    expect(entries().at(-1)).toMatchObject({ kind: 'question', question: { state: 'answered', answer: 'Blue', where: 'list' } })
    expect(JSON.parse(readFileSync(join(dir, '.molda', 'brief-state.json'), 'utf8')).untold).toHaveLength(1)
  } finally {
    await app.close()
  }
})

test("a good build leaves small pictures under .molda, and the room draws the project's", async () => {
  const dir = tempProject('lamp')
  mkdirSync(join(dir, 'todo'))
  writeFileSync(join(dir, 'todo', 'note.md'), '# todo\nmilk\n')
  const item = { id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items: [item] }))
  const { app, page } = await launch({ project: dir })
  try {
    await expect(barName(page)).toHaveText('lamp')
    needsWebGL(await page.evaluate(() => (document.createElement('canvas').getContext('webgl2') === null ? 'the page gets no webgl2 context' : null)))
    const picture = (name: string): string => join(dir, '.molda', 'pictures', name)
    await expect.poll(() => ['todo.png', 'project.png'].every((name) => existsSync(picture(name))), { timeout: 20_000 }).toBe(true)
    expect(sizeOf(readFileSync(picture('todo.png')))).toEqual({ width: 320, height: 200 })
    expect(sizeOf(readFileSync(picture('project.png')))).toEqual({ width: 480, height: 300 })
    expect(readFileSync(join(dir, '.molda', '.gitignore'), 'utf8')).toContain('pictures/')
    // The Map draws the item's, once it is told of it, and one that was there already when the window comes up anew.
    const ofItem = page.getByRole('region', { name: 'Items' }).locator('img[src*="/pictures/todo.png?v="]')
    const drawn = () => ofItem.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)
    await expect(ofItem).toHaveCount(1)
    await expect.poll(drawn).toBe(320)
    await page.reload()
    await expect(barName(page)).toHaveText('lamp')
    await expect(ofItem).toHaveCount(1)
    await expect.poll(drawn).toBe(320)
    // Taken again as the project is left.
    rmSync(picture('project.png'))
    await closeProject(page)
    await expect(rows(page).locator('img.project-picture')).toHaveAttribute('src', /^data:image\/png;base64,/)
    expect(sizeOf(readFileSync(picture('project.png')))).toEqual({ width: 480, height: 300 })
    await expect(rows(page).locator('.project-said')).toHaveText('Ready')
    await expect(rows(page).locator('.project-when')).toContainText('Built')
  } finally {
    await app.close()
  }
})

test('two items built within a minute both get their pictures: the one held back is taken as the project is left', async () => {
  const dir = tempProject('lamp')
  mkdirSync(join(dir, 'todo'))
  writeFileSync(join(dir, 'todo', 'note.md'), '# todo\nmilk\n')
  const item = { id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items: [item] }))
  const { app, page } = await launch({ project: dir })
  try {
    await expect(barName(page)).toHaveText('lamp')
    needsWebGL(await page.evaluate(() => (document.createElement('canvas').getContext('webgl2') === null ? 'the page gets no webgl2 context' : null)))
    const picture = (name: string): string => join(dir, '.molda', 'pictures', name)
    await expect.poll(() => ['todo.png', 'project.png'].every((name) => existsSync(picture(name))), { timeout: 20_000 }).toBe(true)

    // A second item, built at once: its minute is not over, so its picture waits.
    await page.evaluate(() => window.molda.items.create(window.__moldaTest!.state().project!.id, { toolkit: 'example', kind: 'note', id: 'ideas' }))
    writeFileSync(join(dir, 'ideas', 'note.md'), '# ideas\nlamp\n')
    await expect.poll(() => page.evaluate(async () => (await window.molda.builds.state(window.__moldaTest!.state().project!.id)).find((one) => one.item === 'ideas')?.good)).toBeGreaterThan(0)
    expect(existsSync(picture('ideas.png'))).toBe(false)

    await closeProject(page)
    await expect.poll(() => existsSync(picture('ideas.png'))).toBe(true)
    expect(sizeOf(readFileSync(picture('ideas.png')))).toEqual({ width: 320, height: 200 })
    expect(existsSync(picture('todo.png'))).toBe(true)
  } finally {
    await app.close()
  }
})

test("a project is renamed at its head and in the room: molda.json's name, which every place says, with the folder left as it is", async () => {
  const dir = tempProject('desk-lamp')
  const { app, page } = await launch({ project: dir, agent: true })
  try {
    const renameAs = async (from: string, to: string, inRoom = false): Promise<void> => {
      // In the room, Rename is a choice of the card's menu.
      if (inRoom) {
        await page.getByRole('button', { name: `Menu of ${from}`, exact: true }).click()
        await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
      } else await page.getByRole('button', { name: `Rename ${from}`, exact: true }).click()
      const card = page.getByRole('dialog', { name: `Rename ${from}` })
      await card.getByRole('textbox', { name: 'Name of the project' }).fill(to)
      await card.getByRole('textbox', { name: 'Name of the project' }).press('Enter')
      await expect(card).toHaveCount(0)
    }
    const written = (): unknown => (JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { name: unknown }).name
    await expect(barName(page)).toHaveText('desk-lamp')
    // A session that runs goes on, and is told the new name.
    await newSession(page)
    await renameAs('desk-lamp', 'Lamp for the desk')
    await expect(barName(page)).toHaveText('Lamp for the desk')
    expect(written()).toBe('Lamp for the desk')
    await turn(page, 'tool mcp__molda__project {}')
    const card = screen(page).locator('.chat-tool[data-own]').last()
    await card.locator('.chat-tool-line').click()
    await expect(card).toContainText(`Project Lamp for the desk in ${dir}.`)

    await closeProject(page)
    await expect(rows(page).locator('.project-name')).toHaveText('Lamp for the desk')
    await expect(rows(page).locator('.project-folder')).toHaveText(dir)
    await renameAs('Lamp for the desk', 'Shade v2.1', true)
    await expect(rows(page).locator('.project-name')).toHaveText('Shade v2.1')
    expect(written()).toBe('Shade v2.1')
    expect(existsSync(dir)).toBe(true)

    await rows(page).locator('.project-open').click()
    await expect(barName(page)).toHaveText('Shade v2.1')
  } finally {
    await app.close()
  }
})

test('under test the folder dialogs choose nothing, and are never shown', async () => {
  const { app, page } = await launch()
  try {
    // A dialog would hold the main process's answer until someone closed it: both answer at once.
    expect(await page.evaluate(() => Promise.all([window.molda.projects.pickFolder(), window.molda.projects.pickParent()]))).toEqual([null, null])
  } finally {
    await app.close()
  }
})

/** What the Projects room's cards asked of main under test: nothing is shown in a file manager or trashed. */
const hook = (app: ElectronApplication, name: 'revealed' | 'trashed'): Promise<string[]> =>
  app.evaluate((_electron, key) => (globalThis as unknown as { __moldaMain: Record<string, string[]> }).__moldaMain[key]!, name)

test("a project card's menu: it opens by its button and by Shift+F10, archives and puts back, shows the folder, asks before the Trash and takes a project off the list", async () => {
  const lamp = tempProject('lamp')
  const kite = tempProject('kite')
  const config = join(tempFolder('config'), 'config.json')
  const OPENED = '2026-03-01T10:00:00.000Z'
  writeFileSync(config, JSON.stringify({ projects: [{ dir: lamp, openedAt: OPENED }, { dir: kite, openedAt: OPENED }], theme: 'system' }))
  const { app, page } = await launch({ config })
  try {
    const card = (name: string) => rows(page).filter({ has: page.locator('.project-name', { hasText: name }) })
    const wall = page.locator('ul.project-list').first()
    const menuOf = (name: string) => page.getByRole('menu', { name: `Menu of ${name}` })
    const press = (name: string) => card(name).getByRole('button', { name: `Menu of ${name}` })
    const choose = async (name: string, item: string) => {
      await press(name).click()
      await menuOf(name).getByRole('menuitem', { name: item, exact: true }).click()
    }
    const archived = page.locator('.projects-archived')
    await expect(rows(page)).toHaveCount(2)
    await expect(page.getByText('2 on the wall.')).toBeVisible()
    // No Rename of its own on the card any more: it is in the menu.
    await expect(page.getByRole('button', { name: 'Rename lamp', exact: true })).toHaveCount(0)

    // By its button: the choices in order, and Escape puts it away and gives the focus back to the button.
    await press('lamp').click()
    await expect(menuOf('lamp')).toBeVisible()
    await expect(menuOf('lamp').getByRole('menuitem')).toHaveText(['Rename', 'Show in folder', 'Archive', 'Remove from list', 'Move to Trash…'])
    await page.keyboard.press('Escape')
    await expect(menuOf('lamp')).toHaveCount(0)
    await expect(press('lamp')).toBeFocused()

    // By its key, with the focus on the card.
    await card('kite').locator('.project-open').focus()
    await page.keyboard.press('Shift+F10')
    await expect(menuOf('kite')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menuOf('kite')).toHaveCount(0)

    // Rename, from the menu, in a card that stands from the button.
    await choose('lamp', 'Rename')
    const rename = page.getByRole('dialog', { name: 'Rename lamp' })
    await expect(rename).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(rename).toHaveCount(0)

    // Archive takes the card off the wall into the folded row, and Put back returns it.
    await choose('lamp', 'Archive')
    await expect(wall.locator('.project-row')).toHaveCount(1)
    await expect(page.getByText('1 on the wall.')).toBeVisible()
    await expect(archived.locator('summary')).toHaveText('Archived (1)')
    await expect(card('lamp')).toBeHidden()
    await expect.poll(() => readConfig(config)?.projects.find((one) => one.dir === lamp)).toMatchObject({ archived: true })
    await archived.locator('summary').click()
    await expect(card('lamp')).toBeVisible()
    await press('lamp').click()
    await expect(menuOf('lamp').getByRole('menuitem')).toHaveText(['Rename', 'Show in folder', 'Put back', 'Remove from list', 'Move to Trash…'])
    await menuOf('lamp').getByRole('menuitem', { name: 'Put back', exact: true }).click()
    await expect(archived).toHaveCount(0)
    await expect(wall.locator('.project-row')).toHaveCount(2)
    await expect.poll(() => readConfig(config)?.projects.find((one) => one.dir === lamp)).not.toHaveProperty('archived')

    // Show in folder: main is asked to show the project's folder.
    await choose('lamp', 'Show in folder')
    await expect.poll(() => hook(app, 'revealed')).toEqual([lamp])

    // Move to Trash asks first; "Keep it" changes nothing.
    await choose('lamp', 'Move to Trash…')
    const question = page.getByRole('alertdialog', { name: 'Move lamp to the Trash?' })
    await expect(question).toContainText('goes to the system Trash, where you can get it back. MOLDA takes it off the list.')
    await question.getByRole('button', { name: 'Keep it', exact: true }).click()
    await expect(question).toHaveCount(0)
    await expect(rows(page)).toHaveCount(2)
    expect(await hook(app, 'trashed')).toEqual([])

    // The yes hands the folder to the Trash and takes the card off the list; the folder is not touched under test.
    await choose('lamp', 'Move to Trash…')
    await question.getByRole('button', { name: 'Move to Trash', exact: true }).click()
    await expect(rows(page)).toHaveCount(1)
    await expect(card('kite')).toBeVisible()
    await expect.poll(() => hook(app, 'trashed')).toEqual([lamp])
    expect(existsSync(lamp)).toBe(true)
    await expect.poll(() => readConfig(config)?.projects.map((one) => one.dir)).toEqual([kite])

    // Remove from list: no question, the folder stays.
    await choose('kite', 'Remove from list')
    await expect(rows(page)).toHaveCount(0)
    expect(existsSync(kite)).toBe(true)
    await expect.poll(() => readConfig(config)?.projects).toEqual([])
    expect(await hook(app, 'trashed')).toEqual([lamp])
  } finally {
    await app.close()
  }
})
