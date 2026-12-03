import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { type AddressInfo, createServer, type Socket } from 'node:net'
import { basename, join, resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { goToRoom } from './helpers'
import { launch, tempFolder } from './launch'

const EXAMPLE = resolve(__dirname, '../../toolkits/example')
const PACK = resolve(__dirname, '../../sdk/bin/molda-pack.mjs')

const row = (page: Page, id: string) => page.locator(`.toolkit-row[data-toolkit="${id}"]`)
const question = (page: Page) => page.getByRole('alertdialog')
const addButton = (page: Page) => page.getByRole('button', { name: 'Add a toolkit', exact: true })

/** The example, as built, packed by `molda-pack` at this version. */
function packedExample(version: string): { file: string; sha256: string } {
  const folder = join(tempFolder('example'), 'example')
  cpSync(EXAMPLE, folder, { recursive: true, filter: (from) => basename(from) !== 'node_modules' })
  const manifest = JSON.parse(readFileSync(join(folder, 'toolkit.json'), 'utf8')) as Record<string, unknown>
  writeFileSync(join(folder, 'toolkit.json'), JSON.stringify({ ...manifest, version, description: `The example at ${version}` }))
  const out = tempFolder('packed')
  execFileSync(process.execPath, [PACK, '--out', out], { cwd: folder })
  const file = join(out, `example-${version}.tgz`)
  return { file, sha256: createHash('sha256').update(readFileSync(file)).digest('hex') }
}

/** Asks to add the toolkit in an archive, with no dialog. What came of it is kept on the page, once it has. */
async function askToAdd(page: Page, file: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.__moldaTest !== undefined)).toBe(true)
  await page.evaluate((path) => {
    const seen = window as unknown as { moldaAdded?: unknown }
    delete seen.moldaAdded
    void window.__moldaTest!.addToolkit({ file: path }).then((result) => (seen.moldaAdded = result))
  }, file)
}
const added = (page: Page) => page.evaluate(() => (window as unknown as { moldaAdded?: unknown }).moldaAdded)

/** Presses "Add" on the question, which stands beside the room's button. */
async function sayYes(page: Page): Promise<void> {
  await addButton(page).scrollIntoViewIfNeeded()
  await question(page).getByRole('button', { name: 'Add', exact: true }).click()
}

test('the example is added from its archive, and a newer one replaces it', async () => {
  const first = packedExample('0.1.0')
  const second = packedExample('0.2.0')
  const profile = tempFolder('profile')
  // With none that comes with the app, the added one is the one that runs, and so the one a replace stops.
  const { app, page } = await launch({ profile, env: { MOLDA_TOOLKITS: tempFolder('none') } })
  try {
    await goToRoom(page, 'Toolkits')
    await askToAdd(page, first.file)
    await expect(question(page).getByRole('heading')).toHaveText('Add Example 0.1.0?')
    await expect(question(page)).toContainText(`From ${first.file}`)
    await expect(question(page)).toContainText(`SHA-256 ${first.sha256}`)
    await expect(question(page)).not.toContainText('replaces')
    await sayYes(page)
    await expect.poll(() => added(page)).toEqual({ ok: true, id: 'example' })
    await expect(row(page, 'example').locator('.toolkit-status')).toHaveText('Ready')
    await expect(row(page, 'example').locator('.toolkit-version')).toHaveText('0.1.0')

    await askToAdd(page, second.file)
    await expect(question(page).getByRole('heading')).toHaveText('Add Example 0.2.0?')
    await expect(question(page)).toContainText('This replaces 0.1.0. Its builds and jobs that run now are stopped.')
    await expect(question(page)).toContainText(`SHA-256 ${second.sha256}`)
    await sayYes(page)
    await expect.poll(() => added(page)).toEqual({ ok: true, id: 'example' })
    await expect(row(page, 'example').locator('.toolkit-version')).toHaveText('0.2.0')
    await expect(row(page, 'example').locator('.toolkit-status')).toHaveText('Ready')
    await expect(row(page, 'example')).toContainText('The example at 0.2.0')
    await expect(row(page, 'example')).not.toContainText('Also here')
    expect(readdirSync(join(profile, 'toolkits'))).toEqual(['example'])
    expect(readFileSync(join(profile, 'toolkits', 'example', 'toolkit.json'), 'utf8')).toContain('0.2.0')
    expect(existsSync(join(profile, 'cache', 'downloads'))).toBe(false)

    // The same one again is refused in words, with no question.
    await askToAdd(page, second.file)
    await expect(page.getByRole('alert')).toHaveText('example 0.2.0 is already added.')
    await expect(question(page)).toHaveCount(0)
  } finally {
    await app.close()
  }
})

/** An address on this computer that takes the connection and then says nothing, so that a download of it never gets on. */
async function silent(): Promise<{ url: string; connected: () => number; close: () => void }> {
  const held: Socket[] = []
  const server = createServer((socket) => void held.push(socket.on('error', () => {})))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  return {
    url: `https://127.0.0.1:${port}/kit.tgz?key=secret`,
    connected: () => held.length,
    close: () => {
      for (const socket of held) socket.destroy()
      server.close()
    }
  }
}

test('a download is shown with its Cancel, which leaves nothing behind and frees the button at once', async () => {
  const address = await silent()
  const profile = tempFolder('profile')
  const { app, page } = await launch({ profile })
  try {
    await goToRoom(page, 'Toolkits')
    await addButton(page).click()
    const offered = page.getByRole('dialog', { name: 'Add a toolkit' })
    await offered.getByRole('button', { name: 'From an address', exact: true }).click()
    const field = offered.getByRole('textbox', { name: "The https address of a toolkit's archive" })
    await field.fill(address.url)
    await field.press('Enter')
    const line = page.locator('.toolkit-download')
    await expect(line).toContainText('Downloading: 0 KB')
    await expect(addButton(page)).toBeDisabled()
    await expect.poll(address.connected).toBeGreaterThan(0)

    await line.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(addButton(page)).toBeEnabled()
    await expect(line).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(question(page)).toHaveCount(0)
    await expect.poll(() => readdirSync(join(profile, 'toolkits'))).toEqual([])
    await expect.poll(() => readdirSync(join(profile, 'cache', 'downloads'))).toEqual([])
  } finally {
    await app.close()
    address.close()
  }
})

test('the add button offers a folder, a file and an address, and an address that is not https is refused', async () => {
  const profile = tempFolder('profile')
  const { app, page } = await launch({ profile })
  try {
    await goToRoom(page, 'Toolkits')
    await addButton(page).click()
    const offered = page.getByRole('dialog', { name: 'Add a toolkit' })
    for (const name of ['From a folder', 'From a file', 'From an address']) await expect(offered.getByRole('button', { name, exact: true })).toBeVisible()
    await offered.getByRole('button', { name: 'From an address', exact: true }).click()
    const address = offered.getByRole('textbox', { name: "The https address of a toolkit's archive" })
    await expect(address).toBeFocused()
    await address.fill('http://example.invalid/kit.tgz?key=secret')
    await address.press('Enter')
    await expect(offered).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveText('Only an https address can be downloaded.')
    await expect(question(page)).toHaveCount(0)

    // Escape puts the card away.
    await addButton(page).click()
    await offered.getByRole('button', { name: 'From a folder', exact: true }).press('Escape')
    await expect(offered).toHaveCount(0)
  } finally {
    await app.close()
  }
})
