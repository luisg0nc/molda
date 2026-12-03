// A long build, with the fixture toolkit whose slow item says what it is doing and ends only when it is cancelled
// (`pnpm build` first) and the stand-in agent: never the real claude.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { holds, newSession, screen, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/reader')

/** A project with one slow item, `solve`, of the fixture toolkit, which is the one toolkit there is. */
function slowProject(): { dir: string; toolkits: string } {
  const toolkits = tempFolder('toolkits')
  cpSync(FIXTURE, join(toolkits, 'reader'), { recursive: true })
  const dir = tempProject()
  mkdirSync(join(dir, 'solve'))
  writeFileSync(join(dir, 'solve', 'slow.txt'), 'first')
  const item = { id: 'solve', toolkit: 'reader', kind: 'slow', folder: 'solve' }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['reader'], items: [item], links: [] }))
  return { dir, toolkits }
}

/** The records of `solve`'s builds on disk; none while there is no file. */
function records(dir: string): string {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'solve.jsonl'), 'utf8')
  } catch {
    return ''
  }
}

test('a long build shows its progress with Cancel, holds no turn past the wait, and Cancel leaves no record', async () => {
  test.setTimeout(90_000)
  const { dir, toolkits } = slowProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: toolkits, MOLDA_DEBUG: '1' } })
  const held = holds(app)
  try {
    const status = page.locator('[data-region="status"]')
    await expect(status).toContainText('Building solve #1')
    await expect(status).toContainText('solving (50%)')
    await newSession(page)

    // The turn saves a source, so it started the build that runs on, and ends all the same.
    const asked = Date.now()
    await turn(page, 'write solve/slow.txt second', 45_000)
    expect(Date.now() - asked).toBeGreaterThanOrEqual(15_000)
    expect(held()).toEqual([])
    await expect(status).toContainText('solving (50%)')

    await turn(page, 'tool mcp__molda__builds {"item":"solve"}')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    const added = screen(page).locator('.chat-added-text').last()
    await expect(added).toContainText('Building: solve #1')
    await expect(added).toContainText('solving (50%). It is a long build: call mcp__molda__build_wait again')

    await status.getByRole('button', { name: 'Cancel the build of solve' }).click()
    await expect(status).not.toContainText('solving')
    await expect(status.getByRole('button', { name: 'Cancel the build of solve' })).toHaveCount(0)
    expect(records(dir)).toBe('')
  } finally {
    await app.close()
  }
})
