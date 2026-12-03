// An item made with input, through the real main process, preload and window: what a toolkit's UI asks through the
// bridge, the yes the window draws, and what `create` is handed. The toolkit is made by the spec, and the file dialog is
// answered by the run's switch (none is ever shown).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { openFolder } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

/** The folder of the toolkits of the run, with one whose notes are made from a file, and placed as they are made. */
function toolkits(): string {
  const folder = tempFolder('toolkits')
  const kit = join(folder, 'sample')
  mkdirSync(kit)
  const manifest = { id: 'sample', name: 'Sample', version: '1.0.0', sdk: '^1.0.0', description: 'Takes input', items: [{ kind: 'copy', name: 'Copy' }], dependsOn: [], main: 'main.mjs' }
  writeFileSync(join(kit, 'toolkit.json'), JSON.stringify(manifest))
  // The temporary folder has no packages of its own: zod is the one the app is built with.
  const zod = pathToFileURL(require.resolve('zod')).href
  writeFileSync(
    join(kit, 'main.mjs'),
    `import { z } from ${JSON.stringify(zod)}
export function activate(host) {
  host.items.registerKind({
    kind: 'copy',
    name: 'Copy',
    createInput: { source: z.string().describe('The file to copy'), title: z.string() },
    create: (item, ctx) => ({ 'input.json': JSON.stringify(ctx.input) })
  })
}
`
  )
  return folder
}

/** Asks as the toolkit's UI does, through the bridge; what comes of it is read later, once the person has answered. */
async function askFor(page: Page, projectId: string): Promise<void> {
  await page.evaluate((id) => {
    const asked = { kind: 'copy', input: { title: 'Mine' }, pick: { key: 'source', title: 'Choose a file', extensions: ['txt'] } }
    const seen = window as unknown as { made?: unknown }
    seen.made = undefined
    void window.molda.items.createFor(id, 'sample', asked).then(
      (answer) => (seen.made = { answer }),
      (e: Error) => (seen.made = { problem: e.message })
    )
  }, projectId)
}
const made = (page: Page): Promise<unknown> => page.evaluate(() => (window as unknown as { made?: unknown }).made)

test('the person is asked, by the file’s name alone: a no makes nothing, a yes gives create the whole path', async () => {
  const away = tempFolder('private-place')
  const source = join(away, 'shape.txt')
  writeFileSync(source, 'a shape')
  const dir = tempProject()
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: toolkits(), MOLDA_TEST_FILE: source } })
  try {
    await openFolder(page, dir)
    const projectId = await page.evaluate(async () => (await window.molda.projects.current())!.id)
    const question = page.getByRole('alertdialog', { name: 'Make a new Copy?' })

    await askFor(page, projectId)
    await expect(question.locator('.confirm-line')).toHaveText(['Kind: Copy, of Sample', 'Id: copy-1', 'title: Mine', /^source: shape\.txt \(\d+ bytes?\), the file you chose$/])
    expect(await question.innerText()).not.toContain('private-place')
    // Nothing is made while the question waits.
    expect(existsSync(join(dir, 'copy-1'))).toBe(false)
    await question.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect.poll(() => made(page)).toEqual({ answer: null })
    expect(existsSync(join(dir, 'copy-1'))).toBe(false)

    await askFor(page, projectId)
    await question.getByRole('button', { name: 'Make it', exact: true }).click()
    await expect.poll(() => made(page)).toEqual({ answer: { id: 'copy-1' } })
    await expect(question).toHaveCount(0)
    expect(JSON.parse(readFileSync(join(dir, 'copy-1', 'input.json'), 'utf8'))).toEqual({ title: 'Mine', source })
    await expect(page.getByRole('region', { name: 'Items' }).locator('[data-item="copy-1"]')).toHaveAttribute('data-state', 'ready')
  } finally {
    await app.close()
  }
})
