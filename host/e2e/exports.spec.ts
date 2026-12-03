// Exports through the real main process, preload and window, with the example toolkit's (`pnpm build` first) and the
// stand-in agent: never the real claude. No file manager is opened: what "Show in folder" would show is kept by main.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { calls, newSession, openFolder, say, screen, turn } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, tempProject } from './launch'

function notesProject(ids: string[]): string {
  const dir = tempProject('lamp')
  for (const id of ids) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n\n## Wood\nOak.\n\n## Glue\nFew.\n`)
  }
  const items = ids.map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items, links: [] }))
  return dir
}

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name })
const section = (page: Page, item: string) => page.getByRole('region', { name: `Exports of ${item}` })
/** Opens a fold of the item under the table; they are closed each time the page is come to. */
async function openFold(page: Page, item: string, name: 'Options and pieces' | 'Saved exports' | 'Sets'): Promise<void> {
  const fold = section(page, item).locator('details.export-fold').filter({ has: page.locator('summary', { hasText: name }) })
  if ((await fold.getAttribute('open')) === null) await fold.locator('summary').first().click()
  await expect(fold).toHaveAttribute('open', '')
}
const tableRow = (page: Page, item: string) => page.locator(`.export-table tr[data-item="${item}"]`)
const read = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '')
const revealed = (app: ElectronApplication): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __moldaMain: { revealed: string[] } }).__moldaMain.revealed)

test('an export is saved once, run with a press, kept up to date, and a file of the person is never written over unasked', async () => {
  const dir = notesProject(['todo', 'lid'])
  const note = join(dir, 'todo', 'note.md')
  const out = join(dir, 'exports', 'todo', 'note.txt')
  const profile = tempFolder('profile')
  const env = { MOLDA_TOOLKITS: exampleToolkitAlone() }
  const first = await launch({ project: dir, env, profile })
  try {
    const { app, page } = first
    // Nothing is saved: the Map has no "Export all".
    await expect(page.getByRole('button', { name: /^Export all/ })).toHaveCount(0)
    await nav(page, 'Export').click()
    const todo = section(page, 'todo')
    await expect(todo).toContainText('Newest good build: #1')

    // A one-off: a numbered set under .molda/, and nothing in exports/.
    await openFold(page, 'todo', 'Options and pieces')
    await todo.getByRole('switch', { name: 'In capitals' }).check()
    await todo.getByRole('button', { name: 'Make Words from todo' }).click()
    const sets = todo.getByRole('list', { name: 'Sets of todo' })
    await expect(sets).toContainText('#1 · Words')
    expect(existsSync(join(dir, 'exports'))).toBe(false)
    const capitals = sets.getByRole('listitem').filter({ hasText: 'In capitals: yes' })
    await capitals.getByRole('button', { name: 'Keep Words of #1' }).click()
    await expect(capitals).toContainText('Kept: never pruned')
    await capitals.getByRole('button', { name: 'Show in folder: Words of #1' }).click()
    await expect.poll(() => revealed(app)).toEqual([expect.stringMatching(/\.molda\/example\/exports\/todo\/1\/words-[0-9a-f]{8}\/note\.txt$/)])

    // The toolkit's suggestion, saved with one click, and run with nothing to choose.
    await todo.getByRole('button', { name: 'Save this export: Words of todo' }).click()
    const saved = todo.getByRole('list', { name: 'Saved exports of todo' })
    await expect(saved).toContainText('Not exported yet')
    await nav(page, 'Map').click()
    await page.getByRole('button', { name: 'Export all (1)' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'todo, Words:' })).toContainText('Written to exports/todo/: note.txt.')
    expect(read(out)).toBe(read(note))

    // Kept up to date: the next good build is exported by itself.
    await nav(page, 'Export').click()
    await expect(tableRow(page, 'todo')).toContainText('1 up to date')
    await openFold(page, 'todo', 'Saved exports')
    await saved.getByRole('button', { name: 'Keep S1 up to date' }).click()
    await expect(saved.getByRole('button', { name: 'Keep S1 up to date' })).toHaveAttribute('aria-pressed', 'true')
    writeFileSync(note, '# todo\nChanged.\n')
    await expect.poll(() => read(out)).toBe('# todo\nChanged.\n')
    await expect(saved).toContainText('from #2')
    await saved.getByRole('button', { name: 'Keep S1 up to date' }).click()
    await expect(page.locator('.export-said')).toContainText('Its files in exports/todo/ stay as they are.')

    // A file the person changed is left alone until they choose.
    writeFileSync(out, 'mine')
    await todo.getByRole('button', { name: 'Export (1)' }).click()
    await expect(saved.getByRole('alert')).toContainText('exports/todo/note.txt was not written by MOLDA')
    await expect(tableRow(page, 'todo')).toContainText('1 with a file in the way')
    expect(read(out)).toBe('mine')
    await saved.getByRole('button', { name: 'Replace it: exports/todo/note.txt' }).click()
    await expect.poll(() => read(out)).toBe('# todo\nChanged.\n')
    await expect(saved.getByRole('alert')).toHaveCount(0)

    // The item's own page has its "Export".
    await nav(page, 'todo').click()
    writeFileSync(note, '# todo\nAgain.\n')
    await expect.poll(async () => (await page.evaluate(() => window.molda.builds.state(window.__moldaTest!.state().project!.id))).find((one) => one.item === 'todo')).toMatchObject({ number: 3, status: 'ok' })
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await expect.poll(() => read(out)).toBe('# todo\nAgain.\n')
    // No half-written file stays beside it.
    expect(readdirSync(join(dir, 'exports', 'todo'))).toEqual(['note.txt'])
  } finally {
    await first.app.close()
  }

  // "Keep" and what is saved are there after a reopen.
  const second = await launch({ project: dir, env, profile, config: first.config })
  try {
    const { page } = second
    await openFolder(page, dir)
    await nav(page, 'Export').click()
    const todo = section(page, 'todo')
    await openFold(page, 'todo', 'Sets')
    await openFold(page, 'todo', 'Saved exports')
    await expect(todo.getByRole('listitem').filter({ hasText: 'In capitals: yes' }).filter({ hasText: '#1 · Words' }).getByRole('button', { name: 'Keep Words of #1' })).toHaveAttribute('aria-pressed', 'true')
    await expect(todo.getByRole('list', { name: 'Saved exports of todo' })).toContainText('from #3')
  } finally {
    await second.app.close()
  }
})

test('a row shows its item under the table, "Make usual" makes what the row says, and "Replace all" asks once with every file listed', async () => {
  const dir = notesProject(['todo', 'lid'])
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await nav(page, 'Export').click()
    // The first item is shown until another is pressed.
    await expect(section(page, 'todo')).toContainText('Newest good build: #1')
    const lid = tableRow(page, 'lid')
    await lid.getByRole('cell').first().click()
    await expect(section(page, 'lid')).toContainText('Newest good build: #1')
    await expect(section(page, 'lid')).toBeFocused()
    await expect(section(page, 'lid')).toBeInViewport()
    await expect(section(page, 'todo')).toHaveCount(0)

    // By the keys: Escape back to the row, the arrows over the rows, Enter to show one.
    await page.keyboard.press('Escape')
    await expect(lid.locator('.export-name')).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(tableRow(page, 'todo').locator('.export-name')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(section(page, 'todo')).toBeFocused()

    // The row says which export and why before the press, and the press makes it of all its pieces.
    await expect(lid).toContainText('Words')
    await expect(lid).toContainText('One text file of the whole note.')
    await lid.getByRole('button', { name: 'Make usual: Words from lid' }).click()
    await expect(page.locator('.export-said')).toContainText('Wrote the words.')
    await expect.poll(() => existsSync(join(dir, '.molda', 'example', 'exports', 'lid', '1'))).toBe(true)
    await tableRow(page, 'todo').locator('.export-name').focus()
    await page.keyboard.press('m')
    await expect.poll(() => existsSync(join(dir, '.molda', 'example', 'exports', 'todo', '1'))).toBe(true)
    expect(existsSync(join(dir, 'exports'))).toBe(false)

    // Two files of the person where a saved export's go.
    mkdirSync(join(dir, 'exports', 'todo'), { recursive: true })
    for (const name of ['wood.txt', 'glue.txt']) writeFileSync(join(dir, 'exports', 'todo', name), 'mine')
    await page.evaluate(() => window.molda.exports.save(window.__moldaTest!.state().project!.id, { item: 'todo', export: 'sections', options: {}, pieces: 'all' }))
    // The item follows the table directly, and what holds for the whole project is at the page's foot, after it.
    const whole = page.getByRole('region', { name: 'The whole project' })
    await expect(whole.getByRole('button', { name: 'Export all (1)' })).toBeVisible()
    const [table, item, foot] = await Promise.all([page.getByRole('table'), section(page, 'todo'), whole].map(async (one) => (await one.boundingBox())!))
    expect(item!.y - (table!.y + table!.height)).toBeCloseTo(12, 0)
    expect(foot!.y).toBeGreaterThan(item!.y + item!.height)
    await whole.getByRole('button', { name: 'Export all (1)' }).click()
    await expect(tableRow(page, 'todo')).toContainText('1 with a file in the way')
    // The fold opens by itself for what wants the person.
    const saved = section(page, 'todo').getByRole('list', { name: 'Saved exports of todo' })
    await expect(saved.getByRole('alert')).toContainText('2 files in exports/todo/ were not written by MOLDA')
    // What came of the press is said at the foot too, and stays in sight though the item above it has grown.
    await expect(whole.getByRole('status')).toBeInViewport({ ratio: 1 })

    await saved.getByRole('button', { name: 'Replace all (2): S1' }).click()
    const question = page.getByRole('alertdialog')
    await expect(question).toContainText('exports/todo/wood.txt')
    await expect(question).toContainText('exports/todo/glue.txt')
    await question.getByRole('button', { name: 'Keep them' }).click()
    expect(read(join(dir, 'exports', 'todo', 'wood.txt'))).toBe('mine')
    await saved.getByRole('button', { name: 'Replace all (2): S1' }).click()
    await question.getByRole('button', { name: 'Replace all' }).click()
    await expect.poll(() => read(join(dir, 'exports', 'todo', 'wood.txt'))).toBe('Wood\nOak.\n')
    expect(read(join(dir, 'exports', 'todo', 'glue.txt'))).toBe('Glue\nFew.\n')
    await expect(saved.getByRole('alert')).toHaveCount(0)
    await expect(tableRow(page, 'todo')).toContainText('1 up to date')
  } finally {
    await app.close()
  }
})

test('the agent runs what is saved once the person has said yes, and is told not to retry a file that is not MOLDA\'s', async () => {
  const dir = notesProject(['todo'])
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await newSession(page)
    const call = await calls(app, page)
    const words = async (name: string, args: object): Promise<string> => (await call(name, args)).content.map((one) => one.text ?? '').join('\n')
    await expect.poll(async () => words('builds', { item: 'todo' })).toContain('todo #1 ok')
    await page.evaluate(() => window.molda.exports.save(window.__moldaTest!.state().project!.id, { item: 'todo', export: 'sections', options: {}, pieces: 'all' }))

    // The CLI asks first: nothing is written until the person allows it.
    await say(page, 'tool mcp__molda__export {"item":"todo"}')
    const allow = screen(page).getByRole('button', { name: 'Allow', exact: true })
    await expect(allow).toBeVisible()
    expect(existsSync(join(dir, 'exports'))).toBe(false)
    await allow.click()
    await expect.poll(() => read(join(dir, 'exports', 'todo', 'wood.txt'))).toBe('Wood\nOak.\n')
    expect(readdirSync(join(dir, 'exports', 'todo')).sort()).toEqual(['glue.txt', 'wood.txt'])

    expect(await words('export', { saved: 'S1', keep_up_to_date: true })).toBe('S1 is kept up to date: it is exported after each good build.')
    expect(await words('builds', { item: 'todo' })).toContain('Export that follows todo: S1, Sections (from #1).')

    // A piece that leaves is reported, and its file stays.
    writeFileSync(join(dir, 'todo', 'note.txt'), 'not a source')
    writeFileSync(join(dir, 'todo', 'note.md'), '# todo\n\n## Wood\nAsh.\n')
    await expect.poll(() => read(join(dir, 'exports', 'todo', 'wood.txt'))).toBe('Wood\nAsh.\n')
    await expect.poll(async () => words('exports', { item: 'todo' })).toContain('glue.txt is from #1: #2 did not make it.')
    expect(read(join(dir, 'exports', 'todo', 'glue.txt'))).toBe('Glue\nFew.\n')

    await expect.poll(async () => words('export', { saved: 'S1', keep_up_to_date: false })).toContain('stay as they are')
    writeFileSync(join(dir, 'exports', 'todo', 'wood.txt'), 'mine')
    const refused = await call('export', { item: 'todo' })
    expect(refused.isError).toBe(true)
    expect(refused.content[0]!.text).toContain('exports/todo/wood.txt was not written by MOLDA, or was changed since, so nothing was exported.')
    expect(refused.content[0]!.text).toContain('Tell the person, and do not try again')
    expect(read(join(dir, 'exports', 'todo', 'wood.txt'))).toBe('mine')

    await turn(page, 'say hello')
  } finally {
    await app.close()
  }
})
