// The Brief page in the real app, with the example toolkit (`pnpm build` first) and the stand-in agent: never the real
// claude. Its place in the bar, its cards under their headings, the filters, what the keys do to a card, and an entry
// and a reference added with the form. The window is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { newSession, say, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

function projectOfTwoNotes(): string {
  const dir = tempProject()
  for (const id of ['a', 'b']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ['a', 'b'].map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const projectId = (page: Page): Promise<string> => page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')
const entries = async (page: Page) => page.evaluate((id) => window.molda.brief.list(id), await projectId(page))
const bar = (page: Page): Locator => page.getByRole('navigation', { name: 'Project' })
/** What of the page is wider than its room, and the columns its first group of cards stands in. */
const laidOut = (brief: Locator): Promise<{ spills: boolean; columns: number }> =>
  brief.evaluate((el) => {
    const scroll = el.querySelector('.brief-scroll')!
    const cards = el.querySelector('.brief-cards')!
    return { spills: scroll.scrollWidth > scroll.clientWidth, columns: getComputedStyle(cards).gridTemplateColumns.split(' ').length }
  })

test('the Brief is left of the Map, lists the entries as cards, and takes what the person does with the keys', async () => {
  const { app, page } = await launch({ agent: true, project: projectOfTwoNotes(), env: { MOLDA_TEST_SIZE: '1440x800' } })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    // A project opens on the Map, with the Brief left of it.
    await expect(bar(page).getByRole('link', { name: 'Map', exact: true })).toHaveAttribute('aria-current', 'page')
    expect((await bar(page).getByRole('link').allTextContents()).slice(0, 4)).toEqual(['Brief', 'Map', 'Assembly', 'Export'])

    await newSession(page)
    await turn(page, 'tool mcp__molda__link_add {"a":"a","b":"b","says":"sits in"}')
    await turn(page, 'tool mcp__molda__entry_add {"kind":"requirement","scope":"a-b","text":"The faces meet","check":{"test":"lines-up","a":"a/face","b":"b/face"}}')
    await turn(page, 'tool mcp__molda__entry_add {"kind":"decision","scope":"a","text":"Ruled paper"}')
    await say(page, `ask AskUserQuestion ${JSON.stringify({ questions: [{ question: 'a: Which way up?', header: 'Up', options: [{ label: 'Up' }, { label: 'Down' }] }] })}`)

    await bar(page).getByRole('link', { name: 'Brief', exact: true }).click()
    const brief = page.getByRole('region', { name: 'Brief', exact: true })
    await expect(bar(page).getByRole('link', { name: 'Brief', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(brief.getByRole('heading', { name: 'Brief' })).toBeVisible()
    await expect(brief).toContainText('3 entries on the project, its 2 items and 1 link.')
    const cards = brief.getByRole('article')
    await expect(cards).toHaveCount(3)
    await expect(brief.getByRole('region', { name: 'a sits in b' }).getByRole('article')).toContainText('Passing, 0.00 mm')
    await expect(brief.locator('.entry[data-state="pass"]')).toHaveCount(1)

    // An answer on the card settles the question. It is Claude's and stays so: nothing makes it the person's.
    const asked = brief.getByRole('article', { name: /^Question/ })
    await expect(asked).toContainText('Waiting for you')
    await expect(asked.getByRole('button', { name: 'Make it yours' })).toHaveCount(0)
    await asked.focus()
    await page.keyboard.press('m')
    const refused = await page.evaluate(
      async (id) => {
        const question = (await window.molda.brief.list(id)).find((one) => one.question)!
        return window.molda.brief.adopt(id, question.id).then(() => '', (e: unknown) => String(e))
      },
      await projectId(page)
    )
    expect(refused).toContain('is a question')
    expect((await entries(page)).find((one) => one.question)).toMatchObject({ by: 'agent' })
    await asked.getByRole('button', { name: 'Down' }).click()
    await expect(asked).toContainText('Answered')

    // A new entry, by the keys alone: the kinds first, a requirement chosen, the arrows pick, Ctrl+Enter adds.
    const add = brief.getByRole('button', { name: 'Add a requirement, your words or a reference' })
    await add.focus()
    await page.keyboard.press('Enter')
    await expect(brief.getByRole('radio', { name: 'Requirement' })).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(brief.getByRole('radio', { name: 'Decision' })).toBeChecked()
    await brief.getByRole('textbox', { name: 'The entry’s text' }).fill('Blue all over')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(add).toBeFocused()
    await expect.poll(async () => (await entries(page)).at(-1)).toMatchObject({ kind: 'decision', by: 'person', text: 'Blue all over', scope: { on: 'project' } })
    await expect(cards).toHaveCount(4)
    // Esc leaves the form with nothing added.
    await page.keyboard.press('Enter')
    await expect(brief.getByRole('radio', { name: 'Requirement' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(brief.getByRole('radio')).toHaveCount(0)
    await expect(add).toBeFocused()

    // A reference is a file, a copy of which is kept.
    const photo = join(tempFolder('references'), 'side.png')
    writeFileSync(photo, 'a photo')
    await add.click()
    await brief.getByRole('radio', { name: 'Reference' }).check()
    await brief.locator('input[type="file"]').setInputFiles(photo)
    await brief.getByRole('button', { name: 'Add reference' }).click()
    await expect(brief.getByRole('article', { name: /^Reference/ })).toContainText('side.png')
    await expect(cards).toHaveCount(5)

    // The filters: one of each row at a time, and the pressed one pressed again lets go.
    const kinds = brief.getByRole('group', { name: 'Kind' })
    await kinds.getByRole('button', { name: /^Decision 2$/ }).click()
    await expect(cards).toHaveCount(2)
    const states = brief.getByRole('group', { name: 'State' })
    await states.getByRole('button', { name: /^Failing/ }).click()
    await expect(cards).toHaveCount(0)
    await brief.getByRole('button', { name: 'Show everything' }).click()
    await expect(cards).toHaveCount(5)
    await kinds.getByRole('button', { name: /^Decision/ }).click()
    await kinds.getByRole('button', { name: /^Decision/ }).click()
    await expect(cards).toHaveCount(5)

    // J and K step through the cards.
    await brief.getByRole('heading', { name: 'Brief' }).click()
    await page.keyboard.press('j')
    await expect(cards.nth(0)).toBeFocused()
    await page.keyboard.press('j')
    await expect(cards.nth(1)).toBeFocused()
    await page.keyboard.press('k')
    await expect(cards.nth(0)).toBeFocused()

    // M makes Claude's the person's, E edits it, and Delete removes it after a yes.
    const ruled = cards.filter({ hasText: 'Ruled paper' })
    await ruled.focus()
    await page.keyboard.press('m')
    await expect(ruled).toContainText('Yours, from Claude')
    await ruled.focus()
    await page.keyboard.press('e')
    const words = brief.getByRole('textbox', { name: /^New words of E\d+$/ })
    await expect(words).toBeFocused()
    await words.fill('Squared paper')
    await brief.getByRole('button', { name: 'Save' }).click()
    const squared = cards.filter({ hasText: 'Squared paper' })
    await expect(squared).toBeFocused()
    await page.keyboard.press('Delete')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(cards).toHaveCount(4)

    // The cards stand in a grid, and nothing is wider than the page.
    const wide = await laidOut(brief)
    expect(wide.spills).toBe(false)
    expect(wide.columns).toBeGreaterThan(1)
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

test('in a small window the Brief page is one column, with nothing wider than it', async () => {
  const dir = projectOfTwoNotes()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TEST_SIZE: '1120x700' } })
  try {
    await page.evaluate((id) => window.molda.brief.add(id, { kind: 'words', scope: { on: 'project' }, text: `a-long-word-${'a'.repeat(120)}` }), await projectId(page))
    await bar(page).getByRole('link', { name: 'Brief', exact: true }).click()
    const brief = page.getByRole('region', { name: 'Brief', exact: true })
    await expect(brief.getByRole('article')).toHaveCount(1)
    expect((await laidOut(brief)).spills).toBe(false)
    await brief.getByRole('button', { name: 'Add a requirement, your words or a reference' }).click()
    expect((await laidOut(brief)).spills).toBe(false)
  } finally {
    await app.close()
  }
})
