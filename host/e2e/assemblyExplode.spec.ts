// The Assembly's explode and the switches on the Items rows, in the real window (`pnpm build` first), with the example
// toolkit's Frame switch on two notes. A switch is turned on a row with no item selected and no card mounted, and the
// toolkit hears it for that item. Explode moves the items out for the run, `look` says it, and the toolkit's own
// switch is left alone by it. The agent is never run, the window is never shown, and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL, newSession } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

function project(): string {
  const dir = tempProject()
  const items = ['todo', 'ideas'].map((id, i) => {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n`)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [i * 100, 0, 0], rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const drawn = (page: Page): Promise<string[]> => page.evaluate(() => window.__moldaTest?.scene()?.drawn ?? [])
const selected = (page: Page): Promise<string[]> => page.evaluate(async () => (await window.molda.selection.get(window.__moldaTest!.state().project!.id)).refs)
/** Where a ref is on the screen, once the window has drawn it. */
async function at(page: Page, ref: string): Promise<number> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  return (await page.evaluate((one) => window.__moldaTest!.point(one), ref))!.x
}

test('a switch on an item\'s row turns for that item with nothing selected and no card, and the toolkit hears it', async () => {
  const { app, page } = await launch({ project: project(), agent: true, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  const heard: string[] = []
  page.on('console', (message) => message.text().startsWith('example: frame ') && heard.push(message.text()))
  try {
    await newSession(page)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(() => drawn(page)).toEqual(['todo', 'ideas'])
    const items = page.getByRole('region', { name: 'Items' })
    // Switches alone: the example has a hold (Point) and a choice (Frame size) too, which a row does not.
    const rows = items.locator('[data-tool]')
    await expect(rows).toHaveCount(2)
    expect(await rows.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))).toEqual(['Frame todo', 'Frame ideas'])
    await expect(items.getByRole('button', { name: /^Point/ })).toHaveCount(0)
    await expect(items.getByRole('button', { name: /^Frame size/ })).toHaveCount(0)

    const ideas = items.getByRole('button', { name: 'Frame ideas', exact: true })
    await expect(ideas).toHaveAttribute('aria-pressed', 'false')
    expect(await selected(page)).toEqual([])
    await ideas.click()
    await expect(ideas).toHaveAttribute('aria-pressed', 'true')
    // The toolkit was told, for ideas alone, though nothing is selected and no card or tool of its is on show.
    await expect.poll(() => heard).toEqual(['example: frame ideas on'])
    await expect(items.getByRole('button', { name: 'Frame todo', exact: true })).toHaveAttribute('aria-pressed', 'false')
    expect(await selected(page)).toEqual([])
    await expect(page.locator('.scene-tool-cards')).toHaveCount(0)
    await expect(page.getByRole('toolbar', { name: 'Tools of the view' }).locator('[data-group="toolkits"] button')).toHaveCount(0)

    await ideas.click()
    await expect.poll(() => heard).toEqual(['example: frame ideas on', 'example: frame ideas off'])
    await expect(ideas).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await app.close()
  }
})

test('Explode in the Assembly moves each item out from the middle, for the run, and look says so', async () => {
  const { app, page } = await launch({ project: project(), env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(() => drawn(page)).toEqual(['todo', 'ideas'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)
    await expect.poll(async () => (await call('builds', { item: 'ideas' })).content[0]!.text).toContain('ideas #1 ok')

    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    const explode = bar.getByRole('button', { name: 'Explode', exact: true })
    await expect(explode).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByLabel('How far the items move apart')).toHaveCount(0)
    const before = [await at(page, 'todo/title'), await at(page, 'ideas/title')]

    await explode.click()
    await expect(explode).toHaveAttribute('aria-pressed', 'true')
    const amount = page.getByLabel('How far the items move apart')
    await expect(amount).toBeVisible()
    await amount.fill('1')
    // Items at 0 and 100: each is twice as far from the middle, so the two are twice as far from each other.
    await expect.poll(async () => (await at(page, 'ideas/title')) - (await at(page, 'todo/title'))).toBeGreaterThan((before[1]! - before[0]!) * 1.5)
    // It is the window's own: no scene control, nothing over the view that says so.
    await expect(page.getByRole('list', { name: 'Scene controls' })).toHaveCount(0)

    // `look` draws what the window shows, and says so; a picture of one item does not.
    const exploded = await call('look', { view: 'assembly' })
    expect(exploded.content[0]!.text).toContain('The person has the Assembly exploded')
    expect((await call('look', { view: 'todo/scene' })).content[0]!.text).not.toContain('exploded')

    // Turned off, it is as it was, and look says nothing of it.
    await explode.click()
    await expect(page.getByLabel('How far the items move apart')).toHaveCount(0)
    await expect.poll(async () => (await at(page, 'ideas/title')) - (await at(page, 'todo/title'))).toBeCloseTo(before[1]! - before[0]!, 0)
    expect((await call('look', { view: 'assembly' })).content[0]!.text).not.toContain('exploded')
  } finally {
    await app.close()
  }
})
