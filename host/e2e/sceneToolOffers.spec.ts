// What a toolkit says of its tools for one item (`UiHost.scene.tools.state(...).offer`), in the real window (`pnpm build`
// first), with the example toolkit's Frame size on three notes: as defined for one, not drawn for a note that says it is
// plain, and dimmed with its reason for one that says it is locked. The agent is never run, the window is never shown,
// and no screenshot is taken.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { needsWebGL, newSession } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const NOTES: Record<string, string> = { todo: '# todo\n', plain: '# plain\n[plain]\n', locked: '# locked\n[locked]\n' }

function project(): string {
  const dir = tempProject()
  const items = Object.entries(NOTES).map(([id, text], i) => {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), text)
    return { id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [i * 100, 0, 0], rotation: [0, 0, 0] } }
  })
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const drawn = (page: Page): Promise<string[]> => page.evaluate(() => window.__moldaTest?.scene()?.drawn ?? [])

test("a toolkit's offer for a tool: drawn as defined, not drawn, or dimmed with its words, for each note", async () => {
  const { app, page } = await launch({ project: project(), agent: true, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await newSession(page)
    const bar = page.getByRole('toolbar', { name: 'Tools of the view' })
    const slot = bar.locator('[data-group="toolkits"]')
    const size = bar.getByRole('button', { name: 'Frame size', exact: true })
    // The item's own page, where its panel mounts and the toolkit reads the note.
    const open = async (id: string): Promise<void> => {
      await page.getByRole('navigation', { name: 'Project' }).getByRole('link').filter({ hasText: new RegExp(`^${id}$`) }).click()
      await expect.poll(() => drawn(page)).toEqual([id])
    }
    const names = (): Promise<Array<string | null>> => slot.locator('button.view-tool').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))

    await open('todo')
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)
    expect(await names()).toEqual(['Point', 'Frame', 'Frame size'])
    await expect(size).not.toHaveAttribute('aria-disabled', 'true')

    // A note that says it is plain: the tool is not drawn for it, and the others are.
    await open('plain')
    await expect(size).toHaveCount(0)
    expect(await names()).toEqual(['Point', 'Frame'])

    // One that says it is locked: dimmed, its words as the accessible description and the tooltip, and no press opens it.
    await open('locked')
    await expect(size).toHaveAttribute('aria-disabled', 'true')
    await expect(size).toHaveAccessibleDescription('This note is locked.')
    await size.hover()
    await expect(size.locator('.view-tip')).toContainText('This note is locked.')
    // Playwright holds an aria-disabled button not enabled, so the press is forced.
    await size.click({ force: true })
    await expect(page.getByRole('menu', { name: 'Frame size' })).toHaveCount(0)
    expect(await names()).toEqual(['Point', 'Frame', 'Frame size'])

    // The first note has its tool as defined still: an offer is for one item.
    await open('todo')
    await expect(size).not.toHaveAttribute('aria-disabled', 'true')
    await size.click()
    await expect(page.getByRole('menu', { name: 'Frame size' }).getByRole('menuitem')).toHaveText(['Small', 'Large'])
  } finally {
    await app.close()
  }
})
