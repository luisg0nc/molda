// "Applies here" in the real app, with the example toolkit (`pnpm build` first) and the stand-in agent: never the real
// claude. The rail and the column of an item's page, what the person does to an entry there, and the chat's ask card
// when one of its questions is answered from the column. The window is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { newSession, say, screen, turn } from './helpers'
import { launch, tempProject } from './launch'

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
const width = async (of: Locator): Promise<number> => Math.round((await of.boundingBox())!.width)
/** What of the item's page and "Applies here" has more across than it shows, and whether the page scrolls down. */
const spills = (item: Locator): Promise<string[]> =>
  item.evaluate((el) => {
    const body = el.querySelector('.item-page-body')!
    const applies = el.querySelector('.applies')!
    return [
      ...(body.scrollHeight > body.clientHeight || body.scrollWidth > body.clientWidth ? ['item body'] : []),
      ...(applies.scrollWidth > applies.clientWidth ? ['applies, across'] : [])
    ]
  })

const ASK = {
  questions: [
    { question: 'a: Which way up?', header: 'Up', options: [{ label: 'Up' }, { label: 'Down' }] },
    { question: 'a: Which colour?', header: 'Colour', options: [{ label: 'Red' }, { label: 'Blue' }] }
  ]
}

test('"Applies here" shows the entries of an item and its links, in the rail and the column, and takes what the person does', async () => {
  const dir = projectOfTwoNotes()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    await newSession(page)
    await turn(page, 'tool mcp__molda__link_add {"a":"a","b":"b","says":"sits in"}')
    await turn(page, 'tool mcp__molda__entry_add {"kind":"requirement","scope":"a-b","text":"The faces meet","check":{"test":"lines-up","a":"a/face","b":"b/face"}}')
    await turn(page, 'tool mcp__molda__entry_add {"kind":"decision","scope":"a","text":"A note with a very long single word: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}')
    for (let n = 0; n < 9; n++) {
      await page.evaluate(([id, text]) => window.molda.brief.add(id, { kind: 'words', scope: { on: 'item', item: 'a' }, text }), [await projectId(page), `words ${n}`] as const)
    }
    await expect.poll(async () => (await entries(page))[0]?.verdict?.state).toBe('passing')

    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'a', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item a' })
    const applies = item.getByRole('complementary', { name: /^Applies to / })
    expect(await width(applies)).toBe(56)
    await expect(applies.locator('.applies-icon')).toHaveCount(8)
    await expect(applies.locator('.applies-more')).toHaveText('+3')
    await expect(applies.locator('.applies-icon').first()).toHaveAttribute('title', 'Requirement, passing: The faces meet')
    expect(await spills(item)).toEqual([])

    await applies.locator('.applies-icon').first().click()
    await expect(applies.getByRole('heading', { name: /^Applies to \S+ 11 entries$/ })).toBeVisible()
    expect(await spills(item)).toEqual([])
    const requirement = applies.getByRole('article', { name: 'Requirement E1' })
    await expect(requirement).toContainText('a sits in b')
    await expect(requirement).toContainText('Passing, 0.00 mm')
    await expect(requirement).toContainText(/Claude, prompt \d+/)

    // Claude's becomes the person's, who may then edit it.
    await expect(requirement.getByRole('button', { name: 'Edit' })).toHaveCount(0)
    await requirement.getByRole('button', { name: 'Make it yours' }).click()
    await expect(requirement).toContainText('Yours, from Claude')
    await requirement.getByRole('button', { name: 'Edit' }).click()
    await requirement.getByRole('textbox', { name: 'New words of E1' }).fill('The two faces meet')
    await requirement.getByRole('button', { name: 'Save' }).click()
    await expect(requirement.locator('.entry-text')).toHaveText('The two faces meet')

    // Removing asks first.
    const decision = applies.getByRole('article', { name: 'Decision E2' })
    await decision.getByRole('button', { name: 'Remove' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep it' }).click()
    await expect(decision).toBeVisible()
    await decision.getByRole('button', { name: 'Remove' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
    await expect(decision).toHaveCount(0)

    // A new one of the person's.
    const add = applies.getByRole('button', { name: 'Add a requirement, your words or a reference' })
    await add.click()
    await applies.getByRole('radio', { name: 'Decision' }).check()
    await applies.getByRole('textbox', { name: 'The entry’s text' }).fill('Blue all over')
    expect(await spills(item)).toEqual([])
    await applies.getByRole('button', { name: 'Add decision' }).click()
    await expect(applies.getByRole('textbox', { name: 'The entry’s text' })).toHaveCount(0)
    await expect(add).toBeFocused()
    await expect.poll(async () => (await entries(page)).at(-1)).toMatchObject({ kind: 'decision', by: 'person', text: 'Blue all over', scope: { on: 'item', item: 'a' } })

    // Claude asks two things. One answered in the column: the chat's card shows it chosen, and it stays.
    await say(page, `ask AskUserQuestion ${JSON.stringify(ASK)}`)
    const up = applies.getByRole('article', { name: /^Question/ }).filter({ hasText: 'Which way up?' })
    await up.getByRole('button', { name: 'Down' }).click()
    await expect(up).toContainText('Answered in the list: Down')
    const card = screen(page).getByRole('region', { name: 'Request from Claude Code' })
    await expect(card.getByText('Answered in the list')).toBeVisible()
    await expect(card.getByRole('button', { name: /Down/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(card.getByRole('button', { name: /Down/ })).toBeDisabled()
    await expect(card.getByRole('button', { name: /Up/ })).toBeDisabled()
    // The other is answered on the card, and the agent gets both.
    await card.getByRole('button', { name: 'Next', exact: true }).click()
    await card.getByRole('button', { name: /Blue/ }).click()
    await card.getByRole('button', { name: 'Send answers' }).click()
    await expect.poll(async () => (await entries(page)).filter((one) => one.question).map((one) => `${one.question!.answer} ${one.question!.where}`)).toEqual(['Down list', 'Blue chat'])

    // A question of Claude's moves to the other item without becoming the person's, and leaves this page.
    await turn(page, 'tool mcp__molda__entry_add {"kind":"question","text":"a: Thicker?","options":["Yes","No"]}')
    const thicker = applies.getByRole('article', { name: /^Question/ }).filter({ hasText: 'Thicker?' })
    await thicker.getByRole('combobox', { name: /^Move E\d+ to$/ }).selectOption({ label: 'b' })
    await expect(thicker).toHaveCount(0)
    expect((await entries(page)).at(-1)).toMatchObject({ by: 'agent', scope: { on: 'item', item: 'b' } })
    expect(await spills(item)).toEqual([])
  } finally {
    await app.close()
  }
})
