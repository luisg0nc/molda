// Stage 6's milestone, in the real app, with the example toolkit (`pnpm build` first) and the stand-in agent: never the
// real claude. A project started from the empty room with words and a photo; a link between two notes whose check
// follows where they stand; Claude's questions, answered wherever they are shown; and who may change what. The window
// is never shown, and no screenshot is taken.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { barName, holds, newSession, openFolder, say, screen, status, toolkitList, turn } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, tempProject } from './launch'

const ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0] }

/** A project with two notes, `a` and `b`, placed at the origin. */
function projectOfTwoNotes(): string {
  const dir = tempProject()
  for (const id of ['a', 'b']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ['a', 'b'].map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: ORIGIN }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const projectId = (page: Page): Promise<string> => page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')
const entries = async (page: Page) => page.evaluate((id) => window.molda.brief.list(id), await projectId(page))
const mapOf = (page: Page): Locator => page.getByRole('region', { name: 'Items' })
/** The Projects room's column of what waits. */
const slipsOf = (page: Page): Locator => page.getByRole('region', { name: 'Waiting for you' })
/** The chat's card of what Claude asks. */
const askCard = (page: Page): Locator => screen(page).getByRole('region', { name: 'Request from Claude Code' })
const closeProject = (page: Page): Promise<void> => page.getByRole('button', { name: 'Close project', exact: true }).click()

/** The lines the last prompt was told. */
async function told(page: Page): Promise<string> {
  const added = screen(page).locator('.chat-added').last()
  await added.getByRole('button', { name: 'Show text' }).click()
  return added.locator('.chat-added-text').innerText()
}

/** The card of the last tool of MOLDA's that was refused, opened. */
async function refusedCard(page: Page): Promise<Locator> {
  const card = screen(page).locator('.chat-tool[data-own]').last()
  await expect(card).toHaveAttribute('data-state', 'error')
  await card.locator('.chat-tool-line').click()
  return card
}

/** Records, from now on, each thing a link's tag says of its state, in the order it says them. */
async function followTag(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = []
    ;(window as unknown as { __tagSaid: string[] }).__tagSaid = seen
    const look = (): void => {
      const now = document.querySelector('.map-link-state')?.textContent
      if (now && seen.at(-1) !== now) seen.push(now)
    }
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true })
  })
  return () => page.evaluate(() => (window as unknown as { __tagSaid: string[] }).__tagSaid)
}

/** Drops real files of the disk on an element: a file input gives the page `File`s that have their paths. */
async function drop(page: Page, on: string, paths: string[]): Promise<void> {
  await page.evaluate(() => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, id: 'spec-files' })
    document.body.append(input)
  })
  await page.locator('#spec-files').setInputFiles(paths)
  await page.evaluate((selector) => {
    const input = document.querySelector<HTMLInputElement>('#spec-files')!
    const dataTransfer = new DataTransfer()
    for (const file of input.files!) dataTransfer.items.add(file)
    const target = document.querySelector(selector)!
    for (const type of ['dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }))
    input.remove()
  }, on)
}

test('a project is started with words and a photo, and the check of a link between two notes follows where they stand', async () => {
  const parent = tempFolder('parent')
  const photo = join(tempFolder('references'), 'photo.png')
  writeFileSync(photo, 'a photo')
  const { app, page } = await launch({ agent: true, env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_PARENT: parent, MOLDA_TEST_SIZE: '1280x800', MOLDA_DEBUG: '1' } })
  const held = holds(app)
  try {
    // The empty room asks, and Start makes a project of the words, the toolkit switched on and the photo dropped.
    await expect(page.getByRole('heading', { name: 'What are you making?' })).toBeVisible()
    await expect(page.locator('.start-checking')).toHaveCount(0)
    await page.getByRole('textbox', { name: 'What are you making?' }).fill('say A lamp in two halves')
    await page.locator('.start-kit[data-toolkit="example"]').click()
    await drop(page, '.drop-zone', [photo])
    await expect(page.locator('.drop-files li')).toHaveText([/photo\.png/])
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await page.getByRole('textbox', { name: 'Name of the new project' }).fill('lamp')
    await page.getByRole('button', { name: 'Create', exact: true }).click()

    await expect(barName(page)).toHaveText('lamp')
    const dir = join(parent, 'lamp')
    // The words are the first prompt, and the agent heard them: the stand-in says what it was told to say.
    await expect(screen(page).locator('.chat-turn')).toHaveCount(1)
    await expect(screen(page).locator('.chat-text')).toHaveText(['A lamp in two halves'])
    await expect(status(page)).toHaveText('Idle')
    const map = mapOf(page)
    const words = map.getByRole('article', { name: 'The project’s words' })
    await expect(words.locator('.map-words-text')).toHaveText('say A lamp in two halves')
    await words.getByRole('link', { name: '2 entries' }).click()
    await expect(page.getByRole('region', { name: 'Brief', exact: true }).getByRole('article', { name: /^Reference/ })).toContainText('photo.png')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Map', exact: true }).click()

    // The agent makes two notes, each asked of the person, and places them at one spot.
    for (const id of ['a', 'b']) {
      await say(page, `tool mcp__molda__item_new {"toolkit":"example","kind":"note","id":"${id}"}`)
      await askCard(page).getByRole('button', { name: 'Allow', exact: true }).click()
      await expect(map.locator(`li[data-item="${id}"]`)).toHaveAttribute('data-state', 'ready')
      await expect(status(page)).toHaveText('Idle')
      await turn(page, `tool mcp__molda__item_place {"item":"${id}","position":[0,0,0]}`)
    }
    await turn(page, 'tool mcp__molda__link_add {"a":"a","b":"b","says":"sits on"}')
    const tag = map.locator('.map-link')
    await expect(tag.locator('.map-link-state')).toHaveText('Not checked yet')
    await turn(page, 'tool mcp__molda__entry_add {"kind":"requirement","scope":"a-b","text":"The faces meet","check":{"test":"lines-up","a":"a/face","b":"b/face"}}')
    await expect(tag.locator('.map-link-state')).toHaveText('Passing, 0.00 mm')
    await expect(map.locator('.molda-cable[data-state="passing"]')).toHaveCount(2)

    // One moved 2 mm aside: the check runs again by itself, and the tag and both cables say it fails.
    await turn(page, 'tool mcp__molda__item_place {"item":"b","position":[2,0,0]}')
    await expect(tag.locator('.map-link-state')).toHaveText('Failing, 2.00 mm off (0.30 allowed)')
    await expect(map.locator('.molda-cable[data-state="failing"]')).toHaveCount(2)

    // A failing check holds no turn: the one it failed in ended, so does the next, whose prompt is told of it, and no
    // Stop of the session has been held back.
    await turn(page, 'say again')
    expect(await told(page)).toContain('Failing: E3 on a-b (2.00 mm off (0.30 allowed))')
    expect(held()).toEqual([])

    // What is derived is deleted: the project opened again says so, checks again, and writes nothing into the brief.
    await closeProject(page)
    await expect(barName(page)).toHaveCount(0)
    const brief = readFileSync(join(dir, '.molda', 'brief.json'))
    const state = join(dir, '.molda', 'brief-state.json')
    expect(existsSync(state)).toBe(true)
    expect(readFileSync(join(dir, '.molda', '.gitignore'), 'utf8')).toContain('brief-state.json')
    rmSync(state)
    const saidByTag = await followTag(page)
    await openFolder(page, dir)
    await expect(tag.locator('.map-link-state')).toHaveText('Failing, 2.00 mm off (0.30 allowed)')
    expect(await saidByTag()).toEqual(['Not checked yet', 'Failing, 2.00 mm off (0.30 allowed)'])
    await expect.poll(() => existsSync(state)).toBe(true)
    expect(readFileSync(join(dir, '.molda', 'brief.json')).equals(brief)).toBe(true)

    // With its toolkit switched off in the project the check says why it has no answer, and the cables are dashed.
    const dashes = () => map.locator('.molda-cable-jacket').evaluateAll((all) => all.map((one) => getComputedStyle(one).strokeDasharray))
    expect(await dashes()).toEqual(['none', 'none'])
    await (await toolkitList(page)).getByRole('checkbox', { name: 'Example' }).click()
    await expect(tag.locator('.map-link-state')).toHaveText('Not checked: Example is switched off in this project')
    await expect(map.locator('.molda-cable[data-state="unchecked"]')).toHaveCount(2)
    for (const dash of await dashes()) expect(dash).not.toBe('none')
  } finally {
    await app.close()
  }
})

test("a question of Claude's waits wherever it applies, is answered there, and moves without becoming the person's", async () => {
  const dir = projectOfTwoNotes()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    await newSession(page)
    const map = mapOf(page)
    const openItem = async (id: string): Promise<Locator> => {
      await map.getByRole('button', { name: id, exact: true }).click()
      const applies = page.getByRole('region', { name: `Item ${id}` }).getByRole('complementary', { name: /^Applies to / })
      await expect(applies).toBeVisible()
      // At this width it is folded to its rail, which opens it; opened once, it stays open from item to item.
      if ((await applies.getAttribute('data-folded')) !== null) await applies.locator('.applies-icon').first().click()
      return applies
    }
    const toMap = (): Promise<void> => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Map' }).click()

    const ask = { questions: [{ question: 'a: Which way up?', header: 'Up', options: [{ label: 'Up' }, { label: 'Down' }] }] }
    await say(page, `ask AskUserQuestion ${JSON.stringify(ask)}`)
    // The one question, in the three places: "Applies here" of its item, the Brief page, which the Map's line counts it
    // on and leads to, and the chat's card.
    const waiting = map.getByRole('button', { name: '1 waiting for you' })
    await expect(waiting).toBeVisible()
    await expect(askCard(page).getByRole('button', { name: /Down/ })).toBeEnabled()
    const ofA = await openItem('a')
    await expect(ofA.getByRole('article', { name: /^Question/ })).toContainText('a: Which way up?')
    await toMap()
    await waiting.click()
    const onBrief = page.getByRole('region', { name: 'Brief', exact: true }).getByRole('article', { name: /^Question/ })
    await expect(onBrief).toContainText('a: Which way up?')

    // Answered on the Brief page: the card closes, and what the CLI was sent is that answer.
    await onBrief.getByRole('button', { name: 'Down', exact: true }).click()
    await expect(onBrief).toHaveCount(0)
    await toMap()
    await expect(waiting).toHaveCount(0)
    await expect(askCard(page).getByRole('button', { name: /Down|Up|Send answers/ })).toHaveCount(0)
    await expect(status(page)).toHaveText('Idle')
    const sessionId = await page.evaluate(() => window.__moldaTest!.state().session!.sessionId)
    const history = await page.evaluate(async (id) => (await window.molda.chat.history(id)).items, sessionId)
    const sent = history.find((item) => item.kind === 'tool' && item.name === 'AskUserQuestion')
    expect(sent?.kind === 'tool' && sent.result).toContain('"answers":{"a: Which way up?":"Down"}')

    // Another of Claude's, moved to the other item from its card: still Claude's, with its words as they were.
    await turn(page, 'tool mcp__molda__entry_add {"kind":"question","scope":"a","text":"How thick?","options":["Thin","Thick"]}')
    const again = await openItem('a')
    const thick = again.getByRole('article', { name: /^Question/ }).filter({ hasText: 'How thick?' })
    await thick.getByRole('combobox', { name: /^Move E\d+ to$/ }).selectOption({ label: 'b' })
    await expect(thick).toHaveCount(0)
    await toMap()
    const ofB = await openItem('b')
    const moved = ofB.getByRole('article', { name: /^Question/ }).filter({ hasText: 'How thick?' })
    await expect(moved.locator('.entry-who')).toContainText('Claude')
    await expect(moved.getByRole('button', { name: 'Make it yours' })).toHaveCount(0)
    expect((await entries(page)).at(-1)).toMatchObject({ by: 'agent', text: 'How thick?', scope: { on: 'item', item: 'b' }, question: { state: 'open' } })

    // Left open as the project closes: it waits in the Projects room, and is answered there.
    await closeProject(page)
    await expect(slipsOf(page)).toContainText('lamp · b')
    await expect(slipsOf(page)).toContainText('How thick?')
    await slipsOf(page).getByRole('button', { name: 'Thick', exact: true }).click()
    await expect(slipsOf(page)).toHaveCount(0)

    // The next prompt of the project says the answer.
    await openFolder(page, dir)
    await newSession(page)
    await turn(page, 'say hello')
    expect(await told(page)).toMatch(/Answered since your last prompt: E2 "How thick\?": "Thick" \(in the list\)/)
  } finally {
    await app.close()
  }
})

test("the person's entry is closed to the agent, and so is one of Claude's that they made theirs", async () => {
  const { app, page } = await launch({ agent: true, project: projectOfTwoNotes(), env: { MOLDA_TEST_SIZE: '1280x800' } })
  try {
    await newSession(page)
    await page.evaluate((id) => window.molda.brief.add(id, { kind: 'requirement', scope: { on: 'item', item: 'a' }, text: 'It stands up' }), await projectId(page))
    await turn(page, 'tool mcp__molda__entry_edit {"id":"E1","text":"It lies flat"}')
    await expect(await refusedCard(page)).toContainText('E1 is the person')
    expect((await entries(page))[0]).toMatchObject({ by: 'person', text: 'It stands up' })

    await turn(page, 'tool mcp__molda__entry_add {"kind":"decision","scope":"a","text":"Blue all over"}')
    await mapOf(page).getByRole('button', { name: 'a', exact: true }).click()
    const applies = page.getByRole('region', { name: 'Item a' }).getByRole('complementary', { name: /^Applies to / })
    await applies.locator('.applies-icon').first().click()
    const decision = applies.getByRole('article', { name: 'Decision E2' })
    await decision.getByRole('button', { name: 'Make it yours' }).click()
    await expect(decision).toContainText('Yours, from Claude')
    await expect(decision.getByRole('button', { name: 'Edit' })).toBeVisible()
    await turn(page, 'tool mcp__molda__entry_edit {"id":"E2","text":"Red all over"}')
    await expect(await refusedCard(page)).toContainText('E2 was yours and the person made it theirs.')
    expect((await entries(page))[1]).toMatchObject({ by: 'person', from: { by: 'agent' }, text: 'Blue all over' })
  } finally {
    await app.close()
  }
})
