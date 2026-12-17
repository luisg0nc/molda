// The stage 5a milestone, SDK 0.4.0 end to end (`pnpm build` first): a part builds through a raw engine into its own
// folder, is measured in a hold of its turn once no engine holds it, keeps a selected part and not a selected face
// across a build, and two of its builds are compared; a build made with errors says its counts; and a job of the example
// toolkit is told to the agent. torno's engine is its stand-in, which speaks the real one's frames, the build made with
// errors is the `copy` fixture's, since torno answers none, and the agent is the stand-in: no Python, never the real
// claude.
import { cpSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, holds, needsToolkits, newSession, screen, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno')

const TOOLKITS = resolve(__dirname, '../../toolkits')
const STAND_IN = join(TOOLKITS, 'torno/test/fake-kernel.mjs')
const COPY = resolve(__dirname, '../test/fixtures/toolkits/copy')
/** The stand-in engine takes 3 s over a model that says this: time for a build to come due while it is measured. */
const LONG = '# stand-in: long\n'
const BBOX = 'bbox 20 × 20 × 20 mm, from (-10, -10, -10) to (10, 10, 10), axis-aligned box, box/placeholder'

/** torno, the example and the fixture, in a folder of their own. */
function threeToolkits(): string {
  const folder = tempFolder('toolkits')
  for (const id of ['torno', 'example']) symlinkSync(join(TOOLKITS, id), join(folder, id))
  cpSync(COPY, join(folder, 'copy'), { recursive: true })
  return folder
}

/** A part, a note and a copy, each with its sources. */
function project(): string {
  const dir = tempProject()
  const made = [
    { id: 'box', toolkit: 'torno', kind: 'part', file: 'box.py', text: LONG },
    { id: 'todo', toolkit: 'example', kind: 'note', file: 'note.md', text: '# todo\n' },
    { id: 'card', toolkit: 'copy', kind: 'copy', file: 'source.txt', text: 'first' }
  ]
  for (const { id, file, text } of made) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, file), text)
  }
  const items = made.map(({ id, toolkit, kind }) => ({ id, toolkit, kind, folder: id }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno', 'example', 'copy'], items, links: [] }))
  return dir
}

/** The records of an item's builds on disk, as `<number> <status>`. */
function stands(dir: string, item: string): string[] {
  try {
    const lines = readFileSync(join(dir, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n')
    return lines.map((line) => JSON.parse(line) as { number: number; status: string }).map(({ number, status }) => `${number} ${status}`)
  } catch {
    return []
  }
}

const selected = (page: Page) => page.evaluate(async () => (await window.molda.selection.get(window.__moldaTest!.state().project!.id)).refs)

/** What the host added to the last prompt, opened. */
async function added(page: Page) {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

test('stage 5a: a part through a raw engine, measured in a hold and compared, a build made with errors, and a job told', async () => {
  test.slow()
  const dir = project()
  const env = { MOLDA_TOOLKITS: threeToolkits(), MOLDA_TORNO_KERNEL: STAND_IN, MOLDA_DEBUG: '1' }

  // Opened once, so that each item that builds has a build.
  const first = await launch({ project: dir, env })
  try {
    await expect.poll(() => stands(dir, 'box'), { timeout: 15_000 }).toEqual(['1 ok'])
    await expect.poll(() => stands(dir, 'card')).toEqual(['1 ok'])
  } finally {
    await first.app.close()
  }
  // The part's files are in the folder of that build, which the app made.
  expect(readdirSync(join(dir, '.molda', 'torno', 'builds', 'box', '1')).sort()).toEqual(['faces.json', 'facts.json', 'params.json', 'part.glb', 'part.refs.json', 'prints.json', 'solids'])

  const { app, page } = await launch({ agent: true, project: dir, env })
  const held = holds(app)
  try {
    const call = await calls(app, page)
    const builds = async (): Promise<string> => (await call('builds', { item: 'box' })).content[0].text!
    const inStatus = page.locator('.status-build')

    // Reopened with the same sources: nothing is built, and no engine holds the part. To measure it, torno builds it
    // quietly in a hold of its turn: a build asked for meanwhile waits for the hold, and no record is made of the quiet one.
    expect(await builds()).not.toContain('Building:')
    const measuring = call('torno_measure', { kind: 'bbox', a: 'box/placeholder' })
    // Into the 3 s of the quiet build.
    await page.waitForTimeout(1000)
    await page.evaluate(() => window.molda.builds.request(window.__moldaTest!.state().project!.id, 'box'))
    // Long past the 300 ms a change settles in: with no hold, the build would be running and said to be.
    await page.waitForTimeout(800)
    expect(await builds()).toContain('Building: box #2')
    await expect(inStatus).toHaveText('', { timeout: 1 })
    expect(stands(dir, 'box')).toEqual(['1 ok'])
    const measured = await measuring
    expect(measured.isError).toBeFalsy()
    expect(measured.content[0].text).toBe(`${BBOX}. box is building: measured on #1, its last good build.`)
    await expect.poll(() => stands(dir, 'box'), { timeout: 15_000 }).toEqual(['1 ok', '2 ok'])

    // Made, with errors: said with its counts, to the person and the agent, and no turn is held for it.
    await newSession(page)
    await turn(page, 'write card/source.txt torn')
    await expect.poll(() => stands(dir, 'card')).toEqual(['1 ok', '2 ok'])
    await expect(inStatus).toHaveText('card #2 made, 1 error, 1 warning')
    await turn(page, 'say hello')
    const told = await added(page)
    await expect(told).toContainText('Build card #2 made, 1 error, 1 warning: Copied 4 bytes.')
    await expect(told).toContainText('problem 1: a corner is torn')
    await expect(told).toContainText('problem 2: warning: the paper is thin')
    expect(held()).toEqual([])

    // A job of the example's: its tool answers at once, and a later prompt says how it ended.
    await turn(page, 'tool mcp__molda__example_slow_count {"item":"todo","to":3,"every_ms":100}')
    await expect.poll(async () => (await call('jobs', { item: 'todo' })).content[0].text).toMatch(/^Counting for todo ended \S+: Counted to 3\.$/)
    await turn(page, 'say again')
    await expect(await added(page)).toContainText('Counting for todo ended: Counted to 3.')

    // A part and one of its faces, selected; the next build adds a part. The part's name lasts. A face's number is each
    // build's own, and torno finds the face again on the new one, where it is still F1.
    expect((await call('select', { refs: ['box/placeholder', 'box/placeholder/F1'] })).isError).toBeFalsy()
    expect(await selected(page)).toEqual(['box/placeholder', 'box/placeholder/F1'])
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: moved\n')
    await expect.poll(() => stands(dir, 'box'), { timeout: 15_000 }).toEqual(['1 ok', '2 ok', '3 ok'])
    await expect.poll(() => selected(page)).toEqual(['box/placeholder', 'box/placeholder/F1'])

    // Compare of the last two, as the agent reads it and as the window shows it.
    const lines = 'Added lid: 6 faces, 12 edges, 8000 mm³.'
    expect((await call('compare', { item: 'box' })).content[0].text).toBe(`box, from #2 to #3:\n${lines}`)
    await page.getByRole('button', { name: 'Builds of box' }).click()
    await page.getByRole('button', { name: 'Compare', exact: true }).click()
    const compare = page.getByRole('region', { name: 'Compare box' })
    await expect(compare.getByRole('list', { name: 'What changed' })).toHaveText(lines)
    await expect(compare.getByRole('region', { name: 'Build #2' })).toBeVisible()
    await expect(compare.getByRole('region', { name: 'Build #3' })).toBeVisible()
  } finally {
    await app.close()
  }
})
