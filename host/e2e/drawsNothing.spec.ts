// A kind that draws nothing (SDK 1.4), in the real app with the example toolkit's tally (`pnpm build` first): its card on
// the Map says a line and shows a picture its build answered, its page opens on its own view with no 3D, and neither the
// prompt nor the `project` tool lists it as not placed. No agent runs but the stand-in, and the window is never shown.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, newSession, screen, turn } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

/** A project with notes `a` and `b`, neither placed, that need bolts, and a tally `t` that reads both. */
function projectOfATally(): string {
  const dir = tempProject()
  for (const [id, count] of [['a', 2], ['b', 3]] as const) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nneed: ${count} bolt\n`)
  }
  mkdirSync(join(dir, 't'))
  writeFileSync(join(dir, 't', 'tally.json'), JSON.stringify({ reads: ['a', 'b'] }))
  const items = [
    { id: 'a', toolkit: 'example', kind: 'note', folder: 'a' },
    { id: 'b', toolkit: 'example', kind: 'note', folder: 'b' },
    // Nothing of a tally has a place: it draws nothing.
    { id: 't', toolkit: 'example', kind: 'tally', folder: 't' }
  ]
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items, links: [] }))
  return dir
}

/** The records of an item's builds on disk, oldest first. */
function records(dir: string, id: string): Array<{ number: number; status: string; card?: string }> {
  try {
    return readFileSync(join(dir, '.molda', 'builds', `${id}.jsonl`), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { number: number; status: string; card?: string })
  } catch {
    return []
  }
}

const mapOf = (page: Page) => page.getByRole('region', { name: 'Items' })
const cardOf = (page: Page, id: string) => mapOf(page).locator(`li[data-item="${id}"]`)

/** What the host added to the last prompt, opened. */
async function added(page: Page) {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

/** The tally's card, once its chip says the line, with the picture its build answered. */
async function expectCard(page: Page): Promise<void> {
  const card = cardOf(page, 't')
  await expect(card.locator('.map-card-line')).toHaveText('1 thing')
  await expect(card).not.toContainText('Nothing built yet')
  const picture = card.locator('.map-pic img')
  await expect(picture).toHaveAttribute('src', /\/builds\/t\/.*card\.svg$/)
  await expect.poll(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
}

test("the Map card says the tally's line and shows its picture, and the line is asked again at the next open", async () => {
  const dir = projectOfATally()
  const env = { MOLDA_TOOLKITS: exampleToolkitAlone() }
  const first = await launch({ project: dir, env })
  try {
    await expect.poll(() => records(dir, 't').map((one) => one.status)).toEqual(['ok'])
    expect(records(dir, 't')[0]!.card).toBe('card.svg')
    await expectCard(first.page)
  } finally {
    await first.app.close()
  }

  const again = await launch({ project: dir, config: first.config, env })
  try {
    // The line is asked for at the open, with no build.
    await expectCard(again.page)
    expect(records(dir, 't').map((one) => one.number)).toEqual([1])
  } finally {
    await again.app.close()
  }
})

test("the tally's page opens on its own view, with no 3D", async () => {
  const dir = projectOfATally()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await expect.poll(() => records(dir, 't').map((one) => one.status)).toEqual(['ok'])
    await cardOf(page, 't').getByRole('button', { name: 't', exact: true }).click()
    const itemPage = page.getByRole('region', { name: 'Item t' })
    await expect(itemPage.getByRole('tab', { name: 'Sum', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(itemPage.getByRole('tab', { name: '3D', exact: true })).toHaveCount(0)
    await expect(itemPage).toContainText('5 bolt')
    // Nothing of it can be picked or pinned: the view has no bar of tools, and its keys are nobody's.
    await expect(page.getByRole('toolbar', { name: 'Tools of the view' })).toHaveCount(0)
    await itemPage.locator('.item-view').click()
    await page.keyboard.press('?')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('the prompt and the project tool do not list the tally as not placed', async () => {
  const dir = projectOfATally()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await expect.poll(() => records(dir, 't').map((one) => one.status)).toEqual(['ok'])
    await newSession(page)
    await turn(page, 'say what is there')
    const told = await added(page)
    await expect(told).toContainText('Not placed in the Assembly yet: a, b. ')
    await expect(told).not.toContainText(/Not placed in the Assembly yet: [^.]*\bt\b/)

    const call = await calls(app, page)
    const text = (await call('project', {})).content[0]!.text!
    const line = text.split('\n').find((one) => one.startsWith('- t: '))
    expect(line).toContain('Draws nothing, so it has no place in the Assembly.')
    expect(line).not.toContain('Not placed')
    expect(text.split('\n').find((one) => one.startsWith('- a: '))).toContain('Not placed in the Assembly yet')
  } finally {
    await app.close()
  }
})
