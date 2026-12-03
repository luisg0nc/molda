// The brief on the Map, in the real app, with the example toolkit (`pnpm build` first) and the stand-in agent: never
// the real claude. The line of the words, a link made in the window with its tag and cables, what waits for the person, an
// item's facts, and a link removed. The window is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { newSession, screen, say, turn } from './helpers'
import { launch, tempProject } from './launch'
import { dragLink, misplaced } from './mapHelpers'

function projectOfNotes(ids: string[]): string {
  const dir = tempProject()
  for (const id of ids) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ids.map((id, n) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [n * 100, 0, 0], rotation: [0, 0, 0] } }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const projectId = (page: Page): Promise<string> => page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')
const entries = async (page: Page) => page.evaluate((id) => window.molda.brief.list(id), await projectId(page))
const mapOf = (page: Page): Locator => page.getByRole('region', { name: 'Items' })

/** How much more the Map has than it shows, down and across. */
const overflow = (map: Locator): Promise<[number, number]> => map.evaluate((el) => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth])

test('two items and a link made in the window draw one tag and two cables, and the Map does not scroll', async () => {
  const { app, page } = await launch({ agent: true, project: projectOfNotes(['a', 'b']), env: { MOLDA_TEST_SIZE: '1280x800' } })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    const map = mapOf(page)
    const words = map.getByRole('article', { name: 'The project’s words' })
    await expect(words).toContainText('Say what you are making')
    expect(await overflow(map)).toEqual([0, 0])
    const bar = page.getByRole('navigation', { name: 'Project' })
    const brief = page.getByRole('region', { name: 'Brief', exact: true })
    // The words are added on the Brief page, which the line leads to.
    await words.getByRole('button', { name: 'Open the Brief' }).click()
    await brief.getByRole('button', { name: 'Add a requirement, your words or a reference' }).click()
    await brief.getByRole('radio', { name: 'Your words' }).check()
    await brief.getByRole('textbox', { name: 'The entry’s text' }).fill('Two notes that meet')
    await brief.getByRole('button', { name: 'Add your words' }).click()
    await expect(brief.getByRole('article')).toHaveCount(1)
    await bar.getByRole('link', { name: 'Map', exact: true }).click()
    await expect(words.locator('.map-words-text')).toHaveText('Two notes that meet')
    await expect(words.getByRole('link', { name: '1 entry' })).toBeVisible()
    // Each tag has its item's picture, or its toolkit's mark while there is none. Pictures are taken at most once a
    // minute for a project: one or both of the two are here, as their builds landed together or apart, and none where
    // the window gets no WebGL.
    const draws = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null)
    const pictures = (): Promise<number> => map.locator('.map-pic img[src*="/pictures/"]').count()
    if (draws) await expect.poll(pictures).toBeGreaterThan(0)
    else expect(await pictures()).toBe(0)
    await expect.poll(async () => (await pictures()) + (await map.locator('.map-pic .toolkit-logo').count())).toBe(2)
    const waiting = words.getByRole('button', { name: / waiting for you$/ })
    await expect(waiting).toHaveCount(0)

    // A link is dragged out of a card's handle onto another card, and its words are typed on its new tag.
    await dragLink(page, map, 'a', 'b')
    const field = map.getByRole('textbox', { name: 'What a does to b' })
    await expect(field).toBeFocused()
    await field.fill('sits in')
    await field.press('Enter')
    const tag = map.locator('.map-link')
    await expect(map.getByRole('button', { name: /^a sits in b/ })).toBeFocused()
    await expect(tag).toHaveCount(1)
    await expect(tag).toBeVisible()
    await expect(tag).toContainText('a sits in b')
    await expect(tag).toContainText('No checks on this link yet.')
    await expect(tag).toContainText('Not checked yet')
    await expect(map.locator('.molda-cable')).toHaveCount(2)
    await expect(map.locator('.molda-cable[data-state="unchecked"]')).toHaveCount(2)
    await expect.poll(() => misplaced(map)).toEqual([])
    expect(await overflow(map)).toEqual([0, 0])

    // A check on the link: the tag and both cables follow its verdict.
    await newSession(page)
    await turn(page, 'tool mcp__molda__entry_add {"kind":"requirement","scope":"a-b","text":"The faces meet","check":{"test":"lines-up","a":"a/face","b":"b/face","mm":200}}')
    await expect(tag).toContainText('The faces meet')
    await expect(tag).toContainText(/Passing, \d/)
    await expect(map.locator('.molda-cable[data-state="passing"]')).toHaveCount(2)
    const facts = (id: string): Locator => map.getByRole('button', { name: new RegExp(`appl(y|ies) to ${id}$`) })
    await expect(facts('a')).toHaveText('1')

    // Claude asks: the line, the item's state line and its dot in the bar say it waits.
    const ask = { questions: [{ question: 'a: Which way up?', header: 'Up', options: [{ label: 'Up' }, { label: 'Down' }] }] }
    await say(page, `ask AskUserQuestion ${JSON.stringify(ask)}`)
    await expect(waiting).toHaveText('1 waiting for you')
    const a = map.locator('li[data-item="a"]')
    await expect(a.locator('.map-state[data-tone="wait"]')).toHaveText('1 question')
    await expect(a).toContainText('Waiting for you')
    await expect(facts('a')).toHaveText('2')
    await expect(bar.getByRole('link', { name: /a$/ }).locator('.bar-dot')).toHaveAttribute('data-tone', 'waiting')
    await expect.poll(() => misplaced(map)).toEqual([])
    expect(await overflow(map)).toEqual([0, 0])
    await waiting.click()
    await brief.getByRole('article', { name: /^Question/ }).getByRole('button', { name: 'Down' }).click()
    await bar.getByRole('link', { name: 'Map', exact: true }).click()
    await expect(waiting).toHaveCount(0)
    await expect.poll(async () => (await entries(page)).find((one) => one.question)?.question).toMatchObject({ state: 'answered', answer: 'Down', where: 'list' })
    await expect(screen(page).locator('.chat-turn')).toHaveCount(2)
    await expect(a.locator('.map-state')).toHaveText('Ready')

    // The line leads to the Brief page, which has all of it.
    await words.getByRole('link', { name: '3 entries' }).click()
    await expect(brief).toContainText('Two notes that meet')
    await bar.getByRole('link', { name: 'Map', exact: true }).click()

    // The drawers: an item's from its facts, a link's from its tag.
    await facts('a').click()
    await expect(page.getByRole('dialog', { name: 'Entries: a' })).toContainText('Which way up?')
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await tag.click()
    const drawer = page.getByRole('dialog', { name: 'Entries: a sits in b' })
    await expect(drawer).toContainText('The faces meet')

    // Removing says what goes before the yes.
    await drawer.getByRole('button', { name: 'Remove link' }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText('Remove the link a sits in b?')
    await expect(confirm).toContainText("Its 1 entry goes with it, and it is Claude's.")
    await confirm.getByRole('button', { name: 'Keep it' }).click()
    await expect(tag).toHaveCount(1)
    await drawer.getByRole('button', { name: 'Remove link' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(tag).toHaveCount(0)
    await expect(map.locator('.molda-cable')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

test('three items and their links keep every tag clear and every cable on its ends, and a project with no items says what to do', async () => {
  const { app, page } = await launch({ project: projectOfNotes(['a', 'b', 'c']), env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    const map = mapOf(page)
    await expect(map.locator('li.map-item')).toHaveCount(3)
    const id = await projectId(page)
    for (const link of [{ a: 'a', b: 'b', says: 'sits in' }, { a: 'b', b: 'c', says: 'holds' }, { a: 'a', b: 'c', says: 'is held clear of' }]) {
      await page.evaluate(([project, one]) => window.molda.links.add(project, one), [id, link] as const)
    }
    await expect(map.locator('.map-link')).toHaveCount(3)
    await expect(map.locator('.molda-cable')).toHaveCount(6)
    await expect.poll(() => misplaced(map)).toEqual([])
    expect(await overflow(map)).toEqual([0, 0])
  } finally {
    await app.close()
  }

  const empty = await launch({ project: tempProject(), env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    const map = mapOf(empty.page)
    await expect(map).toContainText('No items yet. Ask Claude in the chat to make what you need')
    await expect(map.getByRole('article', { name: 'The project’s words' })).toBeVisible()
    expect(await overflow(map)).toEqual([0, 0])
  } finally {
    await empty.app.close()
  }
})
