// The person's yes for the shelf, in the chat: the one question of a put is its card, which says what a yes does, and a
// put over an entry that is there is asked about in a mode that edits without asking.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, newSession, say, screen, status, type ToolResult, turn } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, tempProject } from './launch'

const words = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('')

/** Chooses the session's mode, as the person does in the model's menu. */
async function chooseMode(page: Page, label: 'Ask before edits' | 'Accept edits'): Promise<void> {
  await page.locator('.session-model').click()
  await page.getByRole('combobox', { name: 'Edits' }).selectOption({ label })
  await expect(screen(page).locator('.chat-note').last()).toContainText('Edits:')
}

test('a put is asked about on a card that says what a yes does, one over an entry in Accept edits too', async () => {
  const dir = tempProject()
  const shelf = tempFolder('shelf')
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_SHELF: shelf } })
  try {
    await newSession(page)
    const tool = await calls(app, page)
    const ok = async (name: string, args: object): Promise<string> => {
      const result = await tool(name, args)
      expect(result.isError, words(result)).toBeFalsy()
      return words(result)
    }
    await ok('item_new', { toolkit: 'example', kind: 'note', id: 'a' })
    const mine = join(dir, 'a', 'mine')
    mkdirSync(mine)
    writeFileSync(join(mine, 'snippet.md'), '# Hello\n\nSays hello.\n')
    const put = { item: 'a', folder: 'mine', id: 'hello', name: 'A greeting' }
    const why = screen(page).locator('.chat-ask-why')
    const allow = screen(page).getByRole('button', { name: 'Allow', exact: true })

    // In Ask before edits the one question of a put is its card, which says that it is a new entry.
    await say(page, `tool mcp__molda__shelf_put ${JSON.stringify(put)}`)
    await expect(why.last()).toContainText('A yes puts a/mine on the shelf as a new entry, hello.')
    await allow.click()
    await expect(status(page)).toHaveText('Idle')
    writeFileSync(join(mine, 'snippet.md'), '# Hello\n\nSays hello again.\n')

    await chooseMode(page, 'Accept edits')
    const kept = (await page.evaluate(() => window.molda.shelf.list(null))).dir
    const held = (): string => readFileSync(join(kept, 'hello', 'files', 'snippet.md'), 'utf8')
    const replacing = `tool mcp__molda__shelf_put ${JSON.stringify({ ...put, replaces: 1 })}`
    await say(page, replacing)
    await expect(why.last()).toContainText('A yes replaces hello v1 on the shelf with a/mine, which becomes v2. MOLDA cannot give v1 back')
    await expect(allow).toBeVisible()
    await expect(screen(page).getByRole('button', { name: 'Allow for this session' })).toHaveCount(0)
    expect(held()).toContain('Says hello.')
    await screen(page).getByRole('button', { name: 'Deny', exact: true }).click()
    await expect(status(page)).toHaveText('Idle')
    expect(held()).toContain('Says hello.')

    await say(page, replacing)
    await allow.click()
    await expect(status(page)).toHaveText('Idle')
    expect(held()).toContain('Says hello again.')

    // One that destroys nothing goes with no card: a use, and a put of a new entry.
    await turn(page, `tool mcp__molda__shelf_use ${JSON.stringify({ entry: 'hello', item: 'a' })}`)
    const copy = join(dir, 'a', 'shelf', 'hello', 'snippet.md')
    expect(readFileSync(copy, 'utf8')).toContain('Says hello again.')
    await turn(page, `tool mcp__molda__shelf_put ${JSON.stringify({ ...put, id: 'other' })}`)
    expect(readFileSync(join(kept, 'other', 'files', 'snippet.md'), 'utf8')).toContain('Says hello again.')

    // An update from the copy takes the old version too, so it is asked about as one with replaces is.
    writeFileSync(copy, '# Hello\n\nSays goodbye.\n')
    await say(page, `tool mcp__molda__shelf_put ${JSON.stringify({ item: 'a', folder: 'shelf/hello', id: 'hello', name: 'A greeting' })}`)
    await expect(why.last()).toContainText('A yes replaces hello v2 on the shelf with a/shelf/hello, which becomes v3. MOLDA cannot give v2 back')
    expect(held()).toContain('Says hello again.')
    await allow.click()
    await expect(status(page)).toHaveText('Idle')
    expect(held()).toContain('Says goodbye.')
  } finally {
    await app.close()
  }
})
