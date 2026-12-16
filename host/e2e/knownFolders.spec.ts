// A folder a toolkit knows opens with its items: the offer, the person's yes, what is brought over and what is left
// alone. The example toolkit knows a folder with a `notes.txt`; a fixture knows the same one. Never the real claude.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { newSession, openFolder, screen, tree, turn, closeProject } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const OFFERS = resolve(__dirname, '../test/fixtures/toolkits/offers')

/** A folder the example knows: two notes, a folder with no note, and what `notes.txt` says of them. */
function notes(): string {
  const dir = tempProject('notes')
  const files: Record<string, string> = {
    'notes.txt': 'box: It is blue\nbox pin: Move this\nlid says lid: It says lid\n',
    'box/note.md': '# box\n',
    'lid/note.md': '# lid\n',
    'photos/a.txt': 'a photo'
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

/** Every file of the folder with the hash of its bytes, MOLDA's own two aside. */
const hashed = (dir: string): string[] =>
  tree(dir)
    .filter((path) => path !== 'molda.json' && path !== '.molda' && !path.startsWith('.molda/') && statSync(join(dir, path)).isFile())
    .map((path) => `${path} ${createHash('sha256').update(readFileSync(join(dir, path))).digest('hex')}`)

const offer = (page: Page) => page.getByRole('region', { name: 'A folder a toolkit knows' })
const molda = (dir: string) => JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { toolkits: string[]; items: Array<{ id: string; toolkit: string; kind: string }> }
const kept = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, '.molda', name), 'utf8'))

/** The example, the fixture that knows the same folder, and a toolkit whose recognizer throws, as asked for. */
function toolkits(...more: Array<'offers' | 'broken'>): string {
  const folder = exampleToolkitAlone()
  if (more.includes('offers')) cpSync(OFFERS, join(folder, 'offers'), { recursive: true })
  if (more.includes('broken')) {
    const broken = join(folder, 'broken')
    mkdirSync(broken)
    const manifest = { id: 'broken', name: 'Broken', version: '1.0.0', sdk: '^1.0.0', description: 'Throws', items: [], dependsOn: [], main: 'main.mjs' }
    writeFileSync(join(broken, 'toolkit.json'), JSON.stringify(manifest))
    writeFileSync(join(broken, 'main.mjs'), "export function activate(host) {\n  host.folders.recognize(async () => { throw new Error('boom') })\n}\n")
  }
  return folder
}

test('the offer says what it takes and leaves; "Open it empty" writes nothing, and its yes makes the items and changes nothing else', async () => {
  const dir = notes()
  const before = tree(dir)
  const files = hashed(dir)
  const { app, page } = await launch({ agent: true, env: { MOLDA_TOOLKITS: toolkits('broken') } })
  try {
    await openFolder(page, dir)
    // A recognizer that throws costs only itself.
    await expect(offer(page)).toContainText('Example knows this folder: A folder of 2 notes')
    await expect(offer(page).locator('[data-offer]')).toHaveCount(1)
    await expect(offer(page)).toContainText('photos: it has no note.md')
    await expect(offer(page).getByRole('button', { name: 'Take what Example offers' })).toHaveAttribute('aria-pressed', 'true')
    await offer(page).getByRole('button', { name: 'Open it empty', exact: true }).click()
    await expect(offer(page)).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Items' })).toContainText('No items yet.')
    expect(tree(dir)).toEqual(before)

    // Opened again, it has no molda.json still, and is offered again.
    await closeProject(page)
    await openFolder(page, dir)
    await offer(page).getByRole('button', { name: 'Make them items', exact: true }).click()
    await expect(offer(page)).toHaveCount(0)
    const row = (id: string) => page.getByRole('region', { name: 'Items' }).locator(`[data-item="${id}"]`)
    await expect(row('box')).toHaveAttribute('data-state', 'ready')
    await expect(row('lid')).toHaveAttribute('data-state', 'ready')
    expect(molda(dir).items.map(({ id, toolkit, kind }) => [id, toolkit, kind])).toEqual([['box', 'example', 'note'], ['lid', 'example', 'note']])
    expect(molda(dir).toolkits).toContain('example')

    await expect(page.locator('.notice-text', { hasText: 'Example brought this folder in. Brought 2 notes in' })).toBeVisible()
    await expect.poll(() => (existsSync(join(dir, '.molda', 'marks.json')) ? kept(dir, 'marks.json').marks : [])).toMatchObject([{ item: 'box', note: 'Move this', by: 'person', adopted: 'example' }])
    expect(kept(dir, 'brief.json').entries.map((one: { scope: { item: string }; adopted: string; by: string }) => [one.scope.item, one.by, one.adopted])).toEqual([['box', 'person', 'example'], ['lid', 'agent', 'example']])
    await expect(page.getByRole('region', { name: 'Marks' }).locator('[data-mark="1"]')).toContainText('You, brought from Example')
    // Nothing that was in the folder has changed, and nothing of the toolkit's is in an item's folder.
    expect(hashed(dir)).toEqual(files)
    expect(readdirSync(join(dir, 'box'))).toEqual(['note.md'])

    // The first prompt carries the lines, and no later one does.
    await newSession(page)
    await turn(page, 'say one')
    const added = screen(page).locator('.chat-added')
    await added.first().getByRole('button', { name: 'Show text' }).click()
    await expect(added.first().locator('.chat-added-text')).toContainText('Brought into this project from its folder, by Example')
    await turn(page, 'say two')
    // Whatever the second prompt has added to it, the adoption is not in it.
    for (let n = 1; n < (await added.count()); n++) {
      await added.nth(n).getByRole('button', { name: 'Show text' }).click()
      await expect(added.nth(n).locator('.chat-added-text')).not.toContainText('Brought into this project')
    }

    // Its cards, in the item's list of what applies.
    await page.getByRole('navigation', { name: 'Project' }).locator('.bar-page-item', { hasText: 'box' }).click()
    await expect(page.locator('[data-entry="E1"]')).toContainText('You, brought from Example')
  } finally {
    await app.close()
  }
})

test('a folder with a molda.json is never offered', async () => {
  const dir = notes()
  writeFileSync(join(dir, 'molda.json'), `${JSON.stringify({ format: 1, name: 'notes', toolkits: ['example'], items: [], links: [] })}\n`)
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: toolkits() } })
  try {
    await openFolder(page, dir)
    await expect(page.getByRole('region', { name: 'Items' })).toContainText('No items yet.')
    expect(await page.evaluate(() => window.molda.folders.offers(window.__moldaTest!.state().project!.id))).toBeNull()
    await expect(offer(page)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('two toolkits that know one folder show two blocks, and either can be taken alone', async () => {
  const dir = notes()
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: toolkits('offers') } })
  try {
    await openFolder(page, dir)
    await expect(offer(page).locator('[data-offer]')).toHaveCount(2)
    await expect(offer(page)).toContainText('Offers knows this folder: The same folder, as sheets')
    await offer(page).getByRole('button', { name: 'Take what Example offers' }).click()
    await offer(page).getByRole('button', { name: 'Make them items', exact: true }).click()
    await expect(offer(page)).toHaveCount(0)
    // The offer goes from the page before its items are written.
    await expect.poll(() => (existsSync(join(dir, 'molda.json')) ? molda(dir).items : []).map((one) => [one.id, one.toolkit])).toEqual([['box', 'offers'], ['lid', 'offers']])
    expect(existsSync(join(dir, '.molda', 'brief.json'))).toBe(false)
  } finally {
    await app.close()
  }
})

test("both taken with ids in common: the first takes its items, and the second is refused with a notice", async () => {
  const dir = notes()
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: toolkits('offers') } })
  try {
    await openFolder(page, dir)
    await offer(page).getByRole('button', { name: 'Make them items', exact: true }).click()
    await expect(page.locator('.notice-text', { hasText: "Offers's offer names box, which Example's took: it was not taken" })).toBeVisible()
    expect(molda(dir).items.map((one) => [one.id, one.toolkit])).toEqual([['box', 'example'], ['lid', 'example']])
  } finally {
    await app.close()
  }
})
