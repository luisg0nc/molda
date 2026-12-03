// torno's library of standard parts in the real window (`pnpm build` first): a section in the Shelf room that finds the
// socket head family for "M5 screw", says what its parameters are in words, and draws a picture of it; a part kept on
// the shelf has a picture too; and the agent's `library` tool searches and describes it. The engine's process is its
// stand-in (`toolkits/torno/test/fake-library.mjs`), so no Python runs; the agent is never run, the window is never
// shown, and no screenshot is taken.
import { cpSync, mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { calls, goToRoom, needsToolkits } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno')

const TORNO = resolve(__dirname, '../../toolkits/torno')
const STAND_IN = join(TORNO, 'test', 'fake-kernel.mjs')

/** A folder of toolkits with torno alone, as built. */
function tornoAlone(): string {
  const folder = tempFolder('toolkits')
  const copy = join(folder, 'torno')
  mkdirSync(copy)
  for (const part of ['toolkit.json', 'dist', 'skill', 'icons']) cpSync(join(TORNO, part), join(copy, part), { recursive: true, filter: (from) => basename(from) !== 'node_modules' })
  // The engine's process starts in this folder; the stand-in reads nothing of it.
  mkdirSync(join(copy, 'engine'))
  return folder
}

test('the Shelf room has torno\'s library: "M5 screw" finds the socket head family, with its parameters in words and a picture', async () => {
  test.setTimeout(120_000)
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: tornoAlone(), MOLDA_TORNO_KERNEL: STAND_IN } })
  try {
    await goToRoom(page, 'Shelf')
    await page.getByRole('tab', { name: 'Standard parts of torno' }).click()
    const library = page.getByRole('region', { name: 'Library Standard parts of torno' })

    await library.getByRole('searchbox', { name: 'Search Standard parts of torno' }).fill('M5 screw')
    const screw = library.locator('[data-library-entry="fastener/SocketHeadCapScrew"]')
    await expect(screw.getByText('Socket head cap screw', { exact: true })).toBeVisible()
    await expect(library.locator('[data-library-entry]')).toHaveCount(1)

    // Its picture is torno's, a `.glb` the window draws as an <img>.
    await expect(screw.locator('img.shelf-preview-img')).toBeVisible({ timeout: 60_000 })

    await screw.click()
    const pane = page.getByRole('complementary', { name: 'Chosen entry' })
    await expect(pane.getByText('- length, number, in millimetres')).toBeVisible()
    await expect(pane.getByText('- fastener_type, one of asme_b18.3, iso4762')).toBeVisible()
  } finally {
    await app.close()
  }
})

test("the agent's `library` tool searches torno's library and describes an entry of it", async () => {
  test.setTimeout(120_000)
  const dir = tempProject()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: tornoAlone(), MOLDA_TORNO_KERNEL: STAND_IN } })
  try {
    const call = await calls(app, page)
    const listed = await call('library', {})
    expect(listed.content.map((one) => one.text ?? '').join('')).toContain('torno/warehouse: Standard parts, of torno. Ready.')
    const found = await call('library', { toolkit: 'torno', library: 'warehouse', query: 'M5 screw' })
    expect(found.content.map((one) => one.text ?? '').join('')).toContain('fastener/SocketHeadCapScrew: Socket head cap screw [Screws].')
    const described = await call('library', { toolkit: 'torno', library: 'warehouse', entry: 'fastener/SocketHeadCapScrew' })
    expect(described.content.map((one) => one.text ?? '').join('')).toContain('- fastener_type, one of asme_b18.3, iso4762')
  } finally {
    await app.close()
  }
})
