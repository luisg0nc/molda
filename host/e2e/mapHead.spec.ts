// The head of the Map, one line of the project's words, in the real app with the example toolkit (`pnpm build` first):
// what the line keeps, the room it leaves the board, a file dropped on it, its button for what waits and what an older
// config reads as. With the stand-in agent where a question is asked: never the real claude. The window is never shown,
// and no screenshot is taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { newSession, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const SIZE = { MOLDA_TEST_SIZE: '1440x900' }
const WORDS = 'A desk lamp with a heavy base, a bent arm and a shade that turns, small enough to stand beside a screen and plain enough to be made again from what is on the shelf.'

interface Seed {
  words?: string
  /** Open questions of Claude's. */
  questions?: number
  /** A requirement whose check nothing can run, so it reads as not checked. */
  unchecked?: boolean
  /** A second note out of line with the first, a link between them and its check, which fails. */
  failing?: boolean
}

function projectOfOneNote({ words, questions = 0, unchecked = false, failing = false }: Seed = {}): string {
  const dir = tempProject()
  const items = (failing ? ['todo', 'box'] : ['todo']).map((id, n) => {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [2 * n, 0, 0], rotation: [0, 0, 0] } }
  })
  const links = failing ? [{ id: 'todo-box', a: 'todo', b: 'box', says: 'sits in' }] : []
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items, links }))
  const stamp = { scope: { on: 'project' }, madeAt: '2026-03-01T10:00:00.000Z' }
  const rule = { ...stamp, kind: 'requirement', by: 'person' }
  const entries = [
    ...(words === undefined ? [] : [{ ...stamp, kind: 'words', text: words, by: 'person' }]),
    ...Array.from({ length: questions }, (_, n) => ({ ...stamp, kind: 'question', text: `Which way up, ${n + 1}?`, by: 'agent', question: { options: ['Up', 'Down'], multi: false, state: 'open' } })),
    ...(unchecked ? [{ ...rule, scope: { on: 'item', item: 'todo' }, text: 'It stands', check: { test: 'toolkit', toolkit: 'example', check: 'none', params: {} } }] : []),
    ...(failing ? [{ ...rule, scope: { on: 'link', link: 'todo-box' }, text: 'The faces meet', check: { test: 'lines-up', a: 'todo/face', b: 'box/face', mm: 0.3 } }] : [])
  ].map((entry, n) => ({ id: `E${n + 1}`, seq: n + 1, ...entry }))
  if (entries.length > 0) {
    mkdirSync(join(dir, '.molda'))
    writeFileSync(join(dir, '.molda', 'brief.json'), JSON.stringify({ format: 1, next: entries.length + 1, seq: entries.length, entries }))
  }
  return dir
}

const mapOf = (page: Page): Locator => page.getByRole('region', { name: 'Items' })
const line = (page: Page): Locator => mapOf(page).getByRole('article', { name: 'The project’s words' })
const waitingButton = (page: Page): Locator => line(page).getByRole('button', { name: / waiting for you$/ })
const briefOf = (page: Page): Locator => page.getByRole('region', { name: 'Brief', exact: true })
const bar = (page: Page): Locator => page.getByRole('navigation', { name: 'Project' })
const openFilter = (page: Page): Locator => briefOf(page).getByRole('group', { name: 'State' }).getByRole('button', { name: /^Open questions/ })
const height = async (of: Locator): Promise<number> => Math.round((await of.boundingBox())!.height)
/** The head of the Map: the line and the room round it. */
const headHeight = (page: Page): Promise<number> => height(mapOf(page).locator('.map-top'))
const kept = (config: string): Record<string, unknown> => JSON.parse(readFileSync(config, 'utf8')) as Record<string, unknown>

/** The head is the one line: nothing in it opens, is written in or is listed under it. */
async function isOneLine(page: Page): Promise<void> {
  await expect.poll(() => height(line(page))).toBe(40)
  expect(await headHeight(page)).toBeLessThanOrEqual(60)
  await expect(line(page).locator('[aria-expanded], textarea, input, select')).toHaveCount(0)
  await expect(mapOf(page).getByRole('region', { name: 'Waiting for you' })).toHaveCount(0)
}

/** Drops a real file of the disk on the line: a file input gives the page `File`s that have their paths. */
async function drop(page: Page, path: string): Promise<void> {
  await page.evaluate(() => {
    document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'spec-files' }))
  })
  await page.locator('#spec-files').setInputFiles(path)
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('#spec-files')!
    const dataTransfer = new DataTransfer()
    for (const file of input.files!) dataTransfer.items.add(file)
    const target = document.querySelector('.map-words')!
    for (const type of ['dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }))
    input.remove()
  })
}

test('the head is one line that says what matters, takes a file, and leads to what waits on the Brief page', async () => {
  const photo = join(tempFolder('references'), 'photo.png')
  writeFileSync(photo, 'a photo')
  const { app, page } = await launch({ project: projectOfOneNote({ words: WORDS, questions: 2, unchecked: true }), env: SIZE })
  try {
    const text = line(page).locator('.map-words-text')
    await expect(text).toHaveText(WORDS)
    await isOneLine(page)
    // The first words, cut to one line.
    expect(await text.evaluate((p) => ({ cut: p.scrollWidth > p.clientWidth, lines: Math.round(p.clientHeight / parseFloat(getComputedStyle(p).lineHeight)) }))).toEqual({ cut: true, lines: 1 })
    expect((await text.boundingBox())!.width).toBeGreaterThan(150)
    await expect(line(page).getByRole('link', { name: '4 entries' })).toBeVisible()
    await expect(line(page)).toContainText('1 not checked')
    await expect(waitingButton(page)).toHaveText('2 waiting for you')
    await expect(line(page).getByRole('button', { name: 'Open the Brief' })).toBeVisible()

    await drop(page, photo)
    await expect(line(page).getByRole('link', { name: '5 entries' })).toBeVisible()

    // The button goes to the Brief page, with only what waits shown and the focus on the first of it.
    await waitingButton(page).click()
    const cards = briefOf(page).getByRole('article')
    await expect(openFilter(page)).toHaveAttribute('aria-pressed', 'true')
    await expect(cards).toHaveCount(2)
    await expect(cards.first()).toBeFocused()
    await expect(cards.first()).toContainText('Which way up, 1?')
    // Its answers are next for the Tab key.
    await page.keyboard.press('Tab')
    await expect(cards.first().getByRole('button', { name: 'Up', exact: true })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(cards).toHaveCount(1)

    await bar(page).getByRole('link', { name: 'Map', exact: true }).click()
    await expect(waitingButton(page)).toHaveText('1 waiting for you')

    // Any other way to the page shows everything, and takes no focus for a card.
    await line(page).getByRole('button', { name: 'Open the Brief' }).click()
    await expect(openFilter(page)).toHaveAttribute('aria-pressed', 'false')
    await expect(cards).toHaveCount(5)
    await expect(briefOf(page).locator('.entry:focus')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('an older config that kept the fold is read with no word of it, and your words are added on the Brief page', async () => {
  const config = join(tempFolder('config'), 'config.json')
  writeFileSync(config, JSON.stringify({ projects: [], theme: 'system', chatWidth: 460, wordsFolded: true }))
  const { app, page } = await launch({ project: projectOfOneNote(), config, env: SIZE })
  try {
    await expect(line(page).getByText('Say what you are making')).toBeVisible()
    await isOneLine(page)
    // The rest of what it held is kept, and the key that means nothing now goes at the next write.
    await expect.poll(() => 'wordsFolded' in kept(config)).toBe(false)
    expect(kept(config).chatWidth).toBe(460)
    await expect(page.locator('.notice')).toHaveCount(0)

    await line(page).getByRole('button', { name: 'Open the Brief' }).click()
    await briefOf(page).getByRole('button', { name: 'Add a requirement, your words or a reference' }).click()
    await briefOf(page).getByRole('radio', { name: 'Your words' }).check()
    await briefOf(page).getByRole('textbox', { name: 'The entry’s text' }).fill('A lamp')
    await briefOf(page).getByRole('button', { name: 'Add your words' }).click()
    await expect(briefOf(page).getByRole('article')).toHaveCount(1)
    await bar(page).getByRole('link', { name: 'Map', exact: true }).click()
    await expect(line(page).locator('.map-words-text')).toHaveText('A lamp')
    await isOneLine(page)
  } finally {
    await app.close()
  }
})

test('with no words, the sentence opens the form for your words, and what is typed is the line', async () => {
  const { app, page } = await launch({ project: projectOfOneNote(), env: SIZE })
  try {
    const say = line(page).getByRole('button', { name: 'Say what you are making' })
    const text = briefOf(page).getByRole('textbox', { name: 'The entry’s text' })
    await isOneLine(page)

    // By the keys too: the Enter that presses it writes nothing in the field it leads to.
    await say.press('Enter')
    await expect(text).toBeFocused()
    await expect(text).toHaveValue('')
    await expect(briefOf(page).getByRole('radio', { name: 'Your words' })).toBeChecked()

    // Left unwritten, the page asked for again by the bar has its button and no form.
    await bar(page).getByRole('link', { name: 'Map', exact: true }).click()
    await bar(page).getByRole('link', { name: 'Brief', exact: true }).click()
    await expect(briefOf(page).getByRole('button', { name: 'Add a requirement, your words or a reference' })).toBeVisible()
    await expect(text).toHaveCount(0)

    // One press and typing.
    await bar(page).getByRole('link', { name: 'Map', exact: true }).click()
    await say.click()
    await expect(text).toBeFocused()
    await page.keyboard.type('A lamp for the desk')
    await briefOf(page).getByRole('button', { name: 'Add your words' }).click()
    const card = briefOf(page).getByRole('article')
    await expect(card).toHaveCount(1)
    await expect(briefOf(page).getByRole('region', { name: 'The project' }).getByRole('article')).toContainText('A lamp for the desk')

    await bar(page).getByRole('link', { name: 'Map', exact: true }).click()
    await expect(line(page).locator('.map-words-text')).toHaveText('A lamp for the desk')
    await expect(say).toHaveCount(0)
    await isOneLine(page)
  } finally {
    await app.close()
  }
})

test('a question that arrives changes the count and opens nothing, and the Brief page answers it', async () => {
  const { app, page } = await launch({ agent: true, project: projectOfOneNote({ words: WORDS }), env: SIZE })
  try {
    await newSession(page)
    await expect(waitingButton(page)).toHaveCount(0)
    for (const [n, text] of ['Thicker?', 'Taller?'].entries()) {
      await turn(page, `tool mcp__molda__entry_add {"kind":"question","text":"${text}","options":["Yes","No"]}`)
      await expect(waitingButton(page)).toHaveText(`${n + 1} waiting for you`)
      await isOneLine(page)
    }

    await waitingButton(page).click()
    const asked = briefOf(page).getByRole('article').filter({ hasText: 'Thicker?' })
    await expect(asked).toBeFocused()
    await asked.getByRole('button', { name: 'Yes', exact: true }).click()
    await bar(page).getByRole('link', { name: 'Map', exact: true }).click()
    await expect(waitingButton(page)).toHaveText('1 waiting for you')
  } finally {
    await app.close()
  }
})

for (const [what, seed, entries] of [
  ['one not checked', { unchecked: true }, 10],
  ['one failing and one not checked', { unchecked: true, failing: true }, 11]
] as const) {
  test(`on the narrowest page, with 8 waiting and ${what}, the words and the chips give way and the line stays one`, async () => {
    // The narrowest page there is: the least window, with the chat dragged as wide as it goes.
    const config = join(tempFolder('config'), 'config.json')
    writeFileSync(config, JSON.stringify({ projects: [], theme: 'system', chatWidth: 720 }))
    const { app, page } = await launch({ project: projectOfOneNote({ words: WORDS, questions: 8, ...seed }), config, env: { MOLDA_TEST_SIZE: '1120x700' } })
    try {
      await expect.poll(async () => Math.round((await mapOf(page).boundingBox())!.width)).toBe(640)
      const chips = line(page).locator('.map-words-brief .molda-chip[data-tone="none"], .map-words-brief .molda-chip[data-tone="fail"]')
      await expect(chips).toHaveText('failing' in seed ? ['1 failing', '1 not checked'] : ['1 not checked'])
      await expect(waitingButton(page)).toHaveText('8 waiting for you')
      await isOneLine(page)
      const inside = (one: Locator): Promise<boolean> =>
        one.evaluate((el) => {
          const [box, whole] = [el.getBoundingClientRect(), el.closest('.map-words')!.getBoundingClientRect()]
          return box.width > 0 && box.left >= whole.left && box.right <= whole.right && el.scrollWidth <= el.clientWidth + 1
        })
      for (const one of [waitingButton(page), line(page).getByRole('button', { name: 'Open the Brief' }), line(page).getByRole('link', { name: `${entries} entries` })]) {
        expect(await inside(one)).toBe(true)
      }
      // Each chip shows its count alone, and still says what it counts.
      for (const chip of await chips.all()) {
        expect((await chip.boundingBox())!.width).toBeLessThan(40)
        expect(await chip.getAttribute('title')).toMatch(/^1 (failing|not checked)$/)
      }
      const [words, button] = [(await line(page).locator('.map-words-text').boundingBox())!, (await waitingButton(page).boundingBox())!]
      expect(words.width).toBeGreaterThanOrEqual(40)
      // The button is whole, right after the words, and on their line.
      expect(button.x).toBeGreaterThanOrEqual(words.x + words.width)
      expect(Math.abs(button.y + button.height / 2 - (words.y + words.height / 2))).toBeLessThan(4)
      expect(button.height).toBeLessThanOrEqual(32)
    } finally {
      await app.close()
    }
  })
}

for (const [where, seed, chat, window] of [
  ['a wide page with both chips', { unchecked: true, failing: true }, undefined, '1440x900'],
  // A page of 700 px: the first words are shorter for it, and the one chip is whole.
  ['a narrower page with one chip', { unchecked: true }, 420, '1120x700']
] as const) {
  test(`on ${where}, the words give way and the chips keep theirs`, async () => {
    const config = join(tempFolder('config'), 'config.json')
    writeFileSync(config, JSON.stringify({ projects: [], theme: 'system', ...(chat === undefined ? {} : { chatWidth: chat }) }))
    const { app, page } = await launch({ project: projectOfOneNote({ words: WORDS, questions: 8, ...seed }), config, env: { MOLDA_TEST_SIZE: window } })
    try {
      const what = line(page).locator('.map-words-brief .map-words-what')
      await expect(what).toHaveCount(Object.keys(seed).length)
      await isOneLine(page)
      for (const one of await what.all()) expect((await one.boundingBox())!.width).toBeGreaterThan(30)
      expect((await line(page).locator('.map-words-text').boundingBox())!.width).toBeGreaterThanOrEqual(80)
    } finally {
      await app.close()
    }
  })
}
