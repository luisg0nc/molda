// A toolkit's engine in a container, with the fixture toolkit `boxed` and the stand-in runtime of `test/` that keeps a
// book of its images and containers: no real Docker or Podman, and no real container, is ever started. The person
// chooses the container in the Toolkits room and gets the image there; a build runs the engine in it, and a cancel, a
// change of where it runs, a quit and the next start each leave no container behind.
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { goToRoom, openFolder, toolkitList } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/boxed')
const STAND_IN = resolve(__dirname, '../test/fake-container.mjs')
const DIGEST = process.arch === 'arm64' ? `sha256:${'2'.repeat(64)}` : `sha256:${'1'.repeat(64)}`
const REF = `localhost/molda-test/boxed-engine@${DIGEST}`

interface Book {
  registry: Record<string, unknown>
  images: Record<string, unknown>
  containers: Record<string, { labels?: Record<string, string> }>
  calls: string[][]
}

/** The toolkits' folder with `boxed` alone, a book whose registry has its image, and a project with one box. */
function setUp(): { toolkits: string; book: string; project: string; env: Record<string, string> } {
  const toolkits = tempFolder('toolkits')
  cpSync(FIXTURE, join(toolkits, 'boxed'), { recursive: true })
  const lock = createHash('sha256').update(readFileSync(join(toolkits, 'boxed', 'engine', 'uv.lock'))).digest('hex')
  const book = join(tempFolder('runtime'), 'book.json')
  const image = { platform: process.arch === 'arm64' ? 'linux/arm64' : 'linux/amd64', size: 3_000_000, labels: { 'me.luisg.molda.lock': lock } }
  writeFileSync(book, JSON.stringify({ registry: { [REF]: image }, images: {}, containers: {}, calls: [] }))
  const project = tempProject()
  mkdirSync(join(project, 'crate'))
  writeFileSync(join(project, 'crate', 'box.txt'), 'first')
  const item = { id: 'crate', toolkit: 'boxed', kind: 'box', folder: 'crate' }
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['boxed'], items: [item], links: [] }))
  const env = {
    MOLDA_TOOLKITS: toolkits,
    MOLDA_CONTAINER_CMD: JSON.stringify([process.execPath, STAND_IN]),
    MOLDA_FAKE_CONTAINER_BOOK: book,
    MOLDA_FAKE_CONTAINER_PULL_MS: '20'
  }
  return { toolkits, book, project, env }
}

const read = (book: string): Book => JSON.parse(readFileSync(book, 'utf8')) as Book
const containers = (book: string): string[] => Object.keys(read(book).containers)
const row = (page: Page) => page.locator('.toolkit-row[data-toolkit="boxed"]')
const status = (page: Page) => page.locator('[data-region="status"]')
const records = (project: string): Array<{ status: string; verdict?: string; where?: string }> => {
  try {
    return readFileSync(join(project, '.molda', 'builds', 'crate.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { status: string })
  } catch {
    return []
  }
}
const configOf = (config: string): { engineIn?: Record<string, string> } => JSON.parse(readFileSync(config, 'utf8')) as { engineIn?: Record<string, string> }

test('an engine in a container: chosen in the room, its image got there, built in, and no container is left behind', async () => {
  test.setTimeout(120_000)
  const { book, project, env } = setUp()
  const { app, page, config } = await launch({ env })
  try {
    // The choice, where the manifest offers a container and the runtime is here.
    await goToRoom(page, 'Toolkits')
    const choice = row(page).getByRole('group', { name: "Where Boxed's engine runs" })
    await expect(choice).toContainText('With Docker. Its image is about 3 MB to download.')
    await expect(choice.getByRole('radio', { name: 'On this computer' })).toBeChecked()
    await choice.getByRole('radio', { name: 'In a container' }).click()
    await expect(choice.getByRole('radio', { name: 'In a container' })).toBeChecked()
    expect(configOf(config).engineIn).toEqual({ boxed: 'container' })

    // The image is a first-run step, with its size on the button.
    await expect(row(page).locator('.toolkit-status')).toHaveText('Not set up yet')
    const checks = row(page).locator('.toolkit-checks > li .toolkit-check-label')
    await expect(checks).toHaveText(["○ The engine's image is not here yet", '✓ Docker is here'])
    await row(page).getByRole('button', { name: 'Get the image, about 3 MB', exact: true }).click()
    await expect(row(page).locator('.toolkit-status')).toHaveText('Ready')
    await expect(checks).toContainText(["✓ The engine's image is here"])
    expect(Object.keys(read(book).images)).toEqual([REF])

    // A build runs the engine in it: a container of this run, with no network and nothing pulled.
    await openFolder(page, project)
    await expect.poll(() => records(project).at(-1)?.status, { timeout: 30_000 }).toBe('ok')
    expect(records(project).at(-1)!.verdict).toMatch(/^Boxed: first at .+_home$/)
    expect(records(project).at(-1)!.where).toBe(`container:${DIGEST.slice('sha256:'.length, 'sha256:'.length + 12)}`)
    const run = read(book).calls.find((call) => call[0] === 'run')!
    expect(run.join(' ')).toContain('--network none')
    expect(run.join(' ')).toContain('--pull never')
    expect(run).toContain(REF)
    expect(read(book).calls.filter((call) => call[0] === 'pull')).toHaveLength(1)
    await expect.poll(() => containers(book)).toEqual([])

    // A cancel ends its container.
    writeFileSync(join(project, 'crate', 'box.txt'), 'slow')
    await expect(status(page)).toContainText('boxing (50%)', { timeout: 30_000 })
    await expect.poll(() => containers(book)).toHaveLength(1)
    await status(page).getByRole('button', { name: 'Cancel the build of crate' }).click()
    await expect.poll(() => containers(book), { timeout: 15_000 }).toEqual([])

    // A change of where it runs while it builds asks first, and the yes stops the build and its container.
    writeFileSync(join(project, 'crate', 'box.txt'), 'slow')
    await expect(status(page)).toContainText('boxing (50%)', { timeout: 30_000 })
    await expect.poll(() => containers(book)).toHaveLength(1)
    await (await toolkitList(page)).getByRole('link', { name: 'Toolkits room', exact: true }).click()
    await row(page).getByRole('radio', { name: 'On this computer' }).click()
    const asked = page.getByRole('alertdialog', { name: 'crate is building with Boxed. Changing where its engine runs stops that build.' })
    await asked.getByRole('button', { name: 'Stop it and change' }).click()
    await expect(row(page).getByRole('radio', { name: 'On this computer' })).toBeChecked()
    await expect.poll(() => containers(book), { timeout: 15_000 }).toEqual([])
    expect(configOf(config).engineIn).toBeUndefined()

    // Back in a container, a quit while it builds ends its container too.
    await row(page).getByRole('radio', { name: 'In a container' }).click()
    await expect(row(page).locator('.toolkit-status')).toHaveText('Ready')
    await page.getByRole('button', { name: 'Back to the project', exact: true }).click()
    writeFileSync(join(project, 'crate', 'box.txt'), 'slow')
    await expect(status(page)).toContainText('boxing (50%)', { timeout: 30_000 })
    await expect.poll(() => containers(book)).toHaveLength(1)
  } finally {
    await app.close()
  }
  await expect.poll(() => containers(book), { timeout: 15_000 }).toEqual([])

  // What a crash left, a container of another run, goes at the next start, which opens the project again and builds.
  writeFileSync(join(project, 'crate', 'box.txt'), 'second')
  const left = read(book)
  left.containers['molda-boxed-0badc0de'] = { labels: { 'me.luisg.molda.run': 'a-run-that-crashed' } }
  writeFileSync(book, JSON.stringify(left))
  const again = await launch({ env, config })
  try {
    await expect.poll(() => containers(book), { timeout: 20_000 }).not.toContain('molda-boxed-0badc0de')
    await expect.poll(() => records(project).at(-1)?.verdict, { timeout: 30_000 }).toMatch(/^Boxed: second /)
    await expect.poll(() => containers(book)).toEqual([])
  } finally {
    await again.app.close()
  }
})

// A toolkit's check asks about its image before anything has named its Python project: the image from before, in a new
// profile, is not out of date.
test('an image that is here from before is found current in a new profile, with nothing pulled', async () => {
  const { book, env } = setUp()
  const seeded = read(book)
  seeded.images = seeded.registry
  writeFileSync(book, JSON.stringify(seeded))
  const { app, page } = await launch({ env })
  try {
    await goToRoom(page, 'Toolkits')
    await row(page).getByRole('radio', { name: 'In a container' }).click()
    await expect(row(page).locator('.toolkit-status')).toHaveText('Ready')
    await expect(row(page).locator('.toolkit-checks > li .toolkit-check-label')).toContainText(["✓ The engine's image is here"])
    expect(read(book).calls.filter((call) => call[0] === 'pull')).toEqual([])
  } finally {
    await app.close()
  }
})

// A runtime that does not answer about the image says nothing of whether it is here: the check says that it could not
// be asked, with why, and offers no pull. The runtime itself answers, so what waits for it does not.
test('an image MOLDA could not ask about is not said to be missing, and no pull is offered', async () => {
  const { book, env } = setUp()
  const { app, page } = await launch({ env: { ...env, MOLDA_FAKE_CONTAINER_INSPECT_FAILS: 'permission denied' } })
  try {
    await goToRoom(page, 'Toolkits')
    await row(page).getByRole('radio', { name: 'In a container' }).click()
    await expect(row(page).locator('.toolkit-status')).toHaveText('Needs 1 thing')
    await expect(row(page).locator('.toolkit-checks > li .toolkit-check-label')).toHaveText(['✓ Docker is here', "✗ MOLDA could not ask about the engine's image"])
    await row(page).getByText('How to fix it').click()
    await expect(row(page).locator('.toolkit-fix')).toHaveText('MOLDA could not ask Docker about the image: permission denied')
    await expect(row(page).getByRole('button', { name: /Get the image/ })).toHaveCount(0)
    expect(read(book).calls.filter((call) => call[0] === 'pull')).toEqual([])
  } finally {
    await app.close()
  }
})
