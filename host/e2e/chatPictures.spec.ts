// The pictures in the chat's tool cards (`pnpm build` first): another tool's, from the data the CLI's stream carries,
// and MOLDA's own `look`, kept as MOLDA answers it while the stand-in's stream names only a file. No screenshot is
// taken: what is read is the picture's element, its size as the window decoded it, and the files of the project.
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, needsWebGL, newSession, openFolder, screen, turn } from './helpers'
import { launch, tempProject } from './launch'

const folder = (project: string): string => join(project, '.molda', 'chat', 'pictures')

/** The newest tool card, opened. */
async function opened(page: Page): Promise<Locator> {
  const card = screen(page).locator('.chat-tool:not([data-kind="fold"])').last()
  await card.locator('.chat-tool-line').click()
  return card
}

/** The size of a picture as the window decoded it: zeros for one it could not read. */
const natural = (image: Locator): Promise<[number, number]> => image.evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight])

test('another tool’s picture is on its card from the stream’s data, opens large in the window and closes with Escape', async () => {
  const project = tempProject()
  const { app, page } = await launch({ agent: true, project })
  try {
    await newSession(page)
    await turn(page, 'picture mcp__other__snap')
    const card = await opened(page)
    const small = card.getByRole('img', { name: 'other · snap picture, 64 by 48', exact: true })
    await expect.poll(() => natural(small)).toEqual([64, 48])
    await expect(card.locator('.chat-pre').last()).toHaveText('took a picture')
    await expect(card).not.toContainText('[Image: source:')

    // The file is named by the hash of its bytes, and the log names the picture by it, with no path and no data.
    const [file] = readdirSync(folder(project))
    expect(file).toBe(`${createHash('sha256').update(readFileSync(join(folder(project), file))).digest('hex')}.png`)
    await expect(small).toHaveAttribute('src', new RegExp(`^molda-project://[a-z0-9]+/chat/pictures/${file}$`))

    await card.getByRole('button', { name: 'other · snap picture, 64 by 48' }).click()
    const large = page.getByRole('dialog', { name: 'other · snap picture, 64 by 48' })
    await expect.poll(() => natural(large.getByRole('img'))).toEqual([64, 48])
    await page.keyboard.press('Escape')
    await expect(large).toHaveCount(0)
    await expect(card.getByRole('button', { name: 'other · snap picture, 64 by 48' })).toBeFocused()
    expect(app.windows()).toHaveLength(1)

    // Only a line that names a file: nothing is opened, and the card says so.
    await turn(page, 'picture mcp__other__snap nodata')
    const without = await opened(page)
    await expect(without).toContainText('A picture, not kept here')
    await expect(without.getByRole('img')).toHaveCount(0)
    await expect(without).not.toContainText('[Image: source:')
    expect(readdirSync(folder(project))).toEqual([file])

    // The file gone, as the oldest go: a card drawn anew says so.
    rmSync(join(folder(project), file))
    await card.locator('.chat-tool-line').click()
    await card.locator('.chat-tool-line').click()
    await page.reload()
    await expect(screen(page).locator('.chat-turn')).toHaveCount(2)
    const first = screen(page).locator('.chat-tool').first()
    await first.locator('.chat-tool-line').click()
    await expect(first).toContainText('This picture is no longer kept')
  } finally {
    await app.close()
  }
})

test('a look’s picture is the one MOLDA answered, kept though the stream names only a file', async () => {
  const project = tempProject()
  mkdirSync(join(project, 'todo'))
  writeFileSync(join(project, 'todo', 'note.md'), '# todo\n\none\n')
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items: [{ id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }] }))
  const { app, page } = await launch({ agent: true, project, env: { FAKE_AGENT_HIDE_PICTURES: '1' } })
  try {
    await openFolder(page, project)
    const call = await calls(app, page)
    needsWebGL(await page.evaluate(() => (document.createElement('canvas').getContext('webgl2') === null ? 'the page gets no webgl2 context' : null)))
    await expect.poll(async () => (await call('builds', { item: 'todo' })).content[0]!.text).toContain('todo #1 ok')
    await newSession(page)
    await turn(page, 'tool mcp__molda__look {"view":"assembly","size":600}', 30_000)
    const card = await opened(page)
    const small = card.getByRole('img', { name: 'look picture, 600 by 375', exact: true })
    await expect.poll(() => natural(small)).toEqual([600, 375])
    await expect(card).not.toContainText('[Image: source:')
  } finally {
    await app.close()
  }
})
