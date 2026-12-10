// A source of an item changed for the person in its toolkit's panel (`items.writeSource`, SDK 1.3), through the window:
// the example's Lines panel sets a note's title with its own press, the app writes note.md over what the panel read and
// keeps what it had, the build that follows is the person's, and the next prompt says it once. A call made outside a
// press is refused, and writes nothing. With the stand-in agent: never the real claude.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { newItem, newSession, say, screen, status, turn } from './helpers'
import { launch, tempProject } from './launch'

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
const itemPage = (page: Page, id: string) => page.getByRole('region', { name: `Item ${id}` })

/** The records of `todo`'s builds on disk, each with who it was made for. */
function records(dir: string): Array<[number, string, string]> {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'todo.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { number: number; status: string; cause?: { by: string } })
      .map(({ number, status, cause }) => [number, status, cause?.by ?? ''])
  } catch {
    return []
  }
}

test("the person sets a note's title in the example's panel: the app writes it, keeps what it was, builds it as theirs and tells the next prompt once", async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, project: dir })
  try {
    await newItem(page, 'todo')
    await expect(page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true })).toBeVisible()
    const note = join(dir, 'todo', 'note.md')
    // Its first build ends first, so that the save is not what cancels it.
    await expect.poll(() => records(dir).length).toBe(1)
    writeFileSync(note, '# todo\nmilk\n')
    await expect.poll(() => records(dir).map(([, done]) => done)).toEqual(['ok', 'ok'])
    const before = records(dir).length
    await newSession(page)
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'todo', exact: true }).click()

    const panel = itemPage(page, 'todo').getByRole('region', { name: 'Lines', exact: true })
    const field = panel.getByRole('textbox', { name: 'Title', exact: true })
    await expect(field).toHaveValue('todo')

    // A call the window makes with no press of the person's: refused in words, and nothing is written.
    const refused = await page.evaluate(
      (was) => window.molda.toolkitUi.call('example', 'retitle', { item: 'todo', title: 'Not asked', was }),
      sha('# todo\nmilk\n')
    )
    expect(refused).toMatchObject({ ok: false, problem: expect.stringContaining("press in Example's own panel") })
    expect(readFileSync(note, 'utf8')).toBe('# todo\nmilk\n')

    // The press: the file is written, what it held is kept, and the build that follows is the person's.
    await field.fill('Groceries')
    await panel.getByRole('button', { name: 'Set title', exact: true }).click()
    await expect(panel.getByRole('status')).toHaveText('Set. The note builds again.')
    expect(readFileSync(note, 'utf8')).toBe('# Groceries\nmilk\n')
    const kept = sha('# todo\nmilk\n')
    expect(readFileSync(join(dir, '.molda', 'history', 'files', kept.slice(0, 2), kept), 'utf8')).toBe('# todo\nmilk\n')
    await expect.poll(() => records(dir).slice(before)).toEqual([[before + 1, 'ok', 'person']])

    // Changed outside since the panel read it: refused in the app's words, and the panel shows the note again.
    writeFileSync(note, '# Shopping\nmilk\n')
    await expect.poll(() => records(dir).length).toBe(before + 2)
    await field.fill('Errands')
    await panel.getByRole('button', { name: 'Set title', exact: true }).click()
    await expect(panel.getByRole('status')).toContainText('changed since')
    await expect(field).toHaveValue('Shopping')
    expect(readFileSync(note, 'utf8')).toBe('# Shopping\nmilk\n')

    await turn(page, 'say hello')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).toContainText(
      `The person changed todo/note.md in Example's panel; #${before + 1} builds it. Read it again before you change it.`
    )
    await turn(page, 'say again')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).not.toContainText('The person changed')

    // While the turn runs or waits, the press is refused in words.
    await say(page, 'work 3')
    await expect(status(page)).not.toHaveText('Idle')
    await field.fill('Errands')
    await panel.getByRole('button', { name: 'Set title', exact: true }).click()
    await expect(panel.getByRole('status')).toHaveText('Claude is working, or waits for you in the chat: change it when its turn has ended')
    expect(readFileSync(note, 'utf8')).toBe('# Shopping\nmilk\n')
  } finally {
    await app.close()
  }
})
