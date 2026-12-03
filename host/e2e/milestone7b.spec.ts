// Stage 7b's milestone, in the real app (`pnpm build` first), with the stand-in agent: never the real claude. A torno
// part is checked with a study of limite's: the study waits for its part, stands on it and covers it, a requirement of
// the person's follows the part, a long solve outlives the turn, every way a study can fail or be stopped is said, and
// a part switched off or removed is told of. Both toolkits run their stand-in engines, so no Python, gmsh or CalculiX
// runs. The window is never shown, and no screenshot is taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type ElectronApplication, expect, type Locator, type Page, test } from '@playwright/test'
import { calls, closeToolkitList, holds, needsToolkits, needsWebGL, newSession, openFolder, screen, sizeOf, toolkitList, type ToolResult, turn } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno', 'limite')

const TORNO = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')
const LIMITE = resolve(__dirname, '../../toolkits/limite/test/fake-engine.mjs')
/** A build with a scene on screen: after it, software WebGL can keep the window busy for several seconds. */
const SLOW = 30_000
/** Past the 15 s a turn is held for a long build, and short enough to see it end. */
const LONG_MS = 22_000
const ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0] }

interface Recorded {
  number: number
  status: string
  verdict: string
  reads?: Record<string, number>
  problems: Array<{ message: string; severity: string; code?: string }>
}

function records(dir: string, item: string): Recorded[] {
  try {
    return readFileSync(join(dir, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Recorded)
  } catch {
    return []
  }
}
const newest = (dir: string, item: string): Recorded | undefined => records(dir, item).at(-1)

/** The next record of `item` after `before`, once it is there. */
async function after(dir: string, item: string, before: number): Promise<Recorded> {
  await expect.poll(() => newest(dir, item)?.number ?? 0, { timeout: SLOW * 2 }).toBeGreaterThan(before)
  return newest(dir, item)!
}

const words = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('\n')
const projectId = (page: Page): Promise<string> => page.evaluate(() => window.__moldaTest!.state().project!.id)
const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Project' }).getByRole('link').filter({ hasText: new RegExp(`^${name}$`) })
const itemState = (page: Page, id: string) => page.evaluate(async (item) => (await window.molda.items.list(window.__moldaTest!.state().project!.id)).find((one) => one.id === item), id)
const buildState = (page: Page, id: string) => page.evaluate(async (item) => (await window.molda.builds.state(window.__moldaTest!.state().project!.id)).find((one) => one.item === item), id)

/** What the stand-in engines are told from now on: each engine process reads the app's environment as it starts. */
const switches = (app: ElectronApplication, set: Record<string, string | null>): Promise<void> =>
  app.evaluate((_electron, given) => {
    for (const [name, value] of Object.entries(given)) {
      if (value === null) delete process.env[name]
      else process.env[name] = value
    }
  }, set)

/** What the host added to the last prompt, opened. */
async function added(page: Page): Promise<Locator> {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

/** A study of `bracket`, as Claude writes one, with 200 N on one face and the other held. */
const study = (note: string): object => ({
  format: 1,
  part: 'bracket',
  of_build: 1,
  body: 'placeholder',
  fixed: [{ name: 'wall', faces: ['bracket/placeholder/F0'] }],
  loads: [{ name: 'hook', force_n: [0, 0, -200], faces: ['bracket/placeholder/F5'] }],
  safety: 1,
  note
})
/** The agent's `write` of the study, which changes its note and nothing else. */
const edit = (note: string): string => `write s1/study.json ${JSON.stringify(study(note))}`

function lampProject(): string {
  const dir = tempProject()
  mkdirSync(join(dir, 'bracket'))
  writeFileSync(join(dir, 'bracket', 'bracket.py'), '# stand-in: fine\n')
  writeFileSync(join(dir, 'bracket', 'making.json'), JSON.stringify({ format: 1, process: 'machined', material: 'PETG' }))
  const item = { id: 'bracket', toolkit: 'torno', kind: 'part', folder: 'bracket', frame: ORIGIN }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [item], links: [] }))
  return dir
}

test('a torno part is checked by a study that stands on it, is checked again with it, and says why when it cannot be', async () => {
  test.setTimeout(420_000)
  const dir = lampProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TORNO_KERNEL: TORNO, MOLDA_LIMITE_ENGINE: LIMITE, MOLDA_DEBUG: '1' } })
  const held = holds(app)
  const statusLine = page.locator('[data-region="status"]')
  const map = page.getByRole('region', { name: 'Items' })
  const own = page.getByRole('region', { name: 'Item s1' })
  const result = own.getByRole('region', { name: 'Result', exact: true })
  const assembly = page.getByRole('region', { name: 'Assembly' })
  const legend = page.getByRole('figure', { name: 'Legend of s1' })
  const settled = async (): Promise<void> => {
    await expect.poll(async () => (await scene(page))?.loading, { timeout: SLOW }).toBe(false)
  }
  try {
    await expect.poll(() => newest(dir, 'bracket')?.status, { timeout: SLOW }).toBe('ok')

    // limite is switched on: ready, and drawn with its logo.
    const toolkits = await toolkitList(page)
    await toolkits.getByRole('checkbox', { name: 'limite' }).click()
    await expect(toolkits.getByRole('img', { name: 'limite, ready', exact: true })).toBeVisible()
    await expect.poll(() => toolkits.locator('img.toolkit-logo[src*="limite"]').first().evaluate((one: HTMLImageElement) => (one.complete ? one.naturalWidth : 0))).toBeGreaterThan(0)
    await closeToolkitList(page)

    // Claude makes a study of the part. Its first files say nothing of what holds the part, so it fails in words.
    await newSession(page)
    const call = await calls(app, page)
    const made = await call('item_new', { toolkit: 'limite', kind: 'study', id: 's1', input: { part: 'bracket' } })
    expect(made.isError, words(made)).toBeFalsy()
    // A study stands where its part does, so Claude is never told to place it.
    expect(words(made)).toContain('It stands on bracket and moves with it')
    expect(words(made)).not.toContain('item_place')
    await expect.poll(() => newest(dir, 's1')?.status, { timeout: SLOW }).toBe('failed')

    // It waits for its part, which is being built, and is solved after it.
    writeFileSync(join(dir, 'bracket', 'bracket.py'), '# stand-in: long\n')
    await expect.poll(async () => (await buildState(page, 'bracket'))?.status).toBe('building')
    writeFileSync(join(dir, 's1', 'study.json'), JSON.stringify(study('first')))
    await expect.poll(async () => (await buildState(page, 's1'))?.waitsFor).toEqual(['bracket'])
    const solved = await after(dir, 's1', records(dir, 's1').at(-1)!.number)
    expect(solved, solved.verdict).toMatchObject({ status: 'ok', reads: { bracket: newest(dir, 'bracket')!.number } })
    expect(solved.verdict).toContain('Holds with a factor of 1.0 (needs 1)')

    // It stands where its part does, and its own view draws it with a legend. The panel says the factor.
    expect(await itemState(page, 's1')).toMatchObject({ placedWith: 'bracket', reads: ['bracket'], frame: (await itemState(page, 'bracket'))!.frame })
    // The Map draws that as a line of its own, which is no link's: its card is beside its part's.
    await nav(page, 'Map').click()
    await expect(map.getByRole('img', { name: 's1 stands on bracket' })).toBeAttached()
    await expect(map.getByRole('img', { name: 's1 stands on bracket' }).locator('.map-read-line')).toHaveAttribute('d', /^M /)
    const order = await map.locator('li.map-item').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.item))
    expect(order.indexOf('s1')).toBe(order.indexOf('bracket') + 1)
    await nav(page, 's1').click()
    await expect(result).toContainText('Factor', { timeout: SLOW })
    await expect(result.locator('dd').first()).toHaveText('1.0')
    await expect.poll(async () => (await scene(page))?.drawn, { timeout: SLOW }).toEqual(['s1'])
    await settled()
    needsWebGL((await scene(page))!.problem)
    await expect(legend).toContainText('Stress, von Mises (MPa)', { timeout: SLOW })

    // In the Assembly it is listed under its part, switched off. Switched on, it is drawn and covers the part.
    await nav(page, 'Assembly').click()
    const under = assembly.getByRole('region', { name: 'What is drawn' })
    await expect(under).toContainText('On bracket')
    const draw = under.getByRole('switch', { name: 'Draw s1' })
    await expect(draw).not.toBeChecked()
    await expect.poll(async () => (await scene(page))?.drawn, { timeout: SLOW }).toEqual(['bracket'])
    await expect(legend).toHaveCount(0)
    await draw.check()
    await expect.poll(async () => (await scene(page))?.covered, { timeout: SLOW }).toEqual(['bracket'])
    expect((await scene(page))!.drawn.sort()).toEqual(['bracket', 's1'])
    await expect(legend).toBeVisible()

    // Both of the study's toggles off draw the part again, in the Assembly too.
    await nav(page, 's1').click()
    const stress = result.getByRole('button', { name: 'Stress', exact: true })
    const bent = result.getByRole('button', { name: 'Bent', exact: true })
    await stress.click({ timeout: SLOW })
    await bent.click()
    await expect(result).toContainText('Nothing of the result is drawn')
    await nav(page, 'Assembly').click()
    await expect(draw).toBeChecked()
    await expect.poll(async () => (await scene(page))?.drawn.sort(), { timeout: SLOW }).toEqual(['bracket', 's1'])
    await settled()
    expect((await scene(page))!.covered).toEqual([])
    await expect(legend).toHaveCount(0)
    await nav(page, 's1').click()
    await stress.click({ timeout: SLOW })
    await bent.click()

    // A study has no place of its own: moving its part moves it.
    const refused = await call('item_place', { item: 's1', position: [5, 0, 0] })
    expect(refused.isError).toBe(true)
    expect(words(refused)).toContain('s1 stands on bracket and moves with it: move bracket instead.')
    expect((await call('item_place', { item: 'bracket', position: [40, 0, 0] })).isError).toBeFalsy()
    await expect.poll(async () => (await itemState(page, 's1'))?.frame?.position).toEqual([40, 0, 0])

    // The person's requirement follows the part: unchecked while the study is of an older one, then passing again.
    const entry = await page.evaluate(
      async (id) => window.molda.brief.add(id, { kind: 'requirement', scope: { on: 'item', item: 's1' }, text: 'It holds the lamp', check: { test: 'toolkit', toolkit: 'limite', check: 'holds', params: {} } }),
      await projectId(page)
    )
    const verdict = async () => page.evaluate(async ([id, one]) => (await window.molda.brief.list(id!)).find((each) => each.id === one)?.verdict, [await projectId(page), entry.id])
    await expect.poll(async () => (await verdict())?.words, { timeout: SLOW }).toBe('Passing: a factor of 1.0, needs 1')
    await switches(app, { FAKE_LIMITE_DELAY_MS: '4000' })
    let last = newest(dir, 's1')!.number
    writeFileSync(join(dir, 'bracket', 'bracket.py'), '# stand-in: moved\n')
    await expect.poll(async () => (await verdict())?.words, { timeout: SLOW }).toContain('Not checked: bracket changed since s1')
    const again = await after(dir, 's1', last)
    expect(again, again.verdict).toMatchObject({ status: 'ok', reads: { bracket: newest(dir, 'bracket')!.number } })
    await expect.poll(async () => (await verdict())?.state, { timeout: SLOW }).toBe('passing')

    // A solve that outlives the wait ends no turn late: after 15 s the turn may end, and the next prompt says so.
    await switches(app, { FAKE_LIMITE_DELAY_MS: String(LONG_MS) })
    last = newest(dir, 's1')!.number
    let asked = Date.now()
    await turn(page, edit('long'), 60_000)
    expect(Date.now() - asked).toBeGreaterThanOrEqual(15_000)
    expect(held()).toEqual([])
    await turn(page, 'say still there?', SLOW)
    const running = await added(page)
    await expect(running).toContainText(`Building: s1 #${last + 1}`)
    await expect(running).toContainText('It is a long build: call mcp__molda__build_wait again')
    expect((await after(dir, 's1', last)).status).toBe('ok')
    await turn(page, 'say how did it end', SLOW)
    await expect(await added(page)).toContainText(new RegExp(`s1 #${last + 1}[^]*Holds with a factor of 1\\.0`))

    // The person cancels a long solve: it leaves no record.
    last = newest(dir, 's1')!.number
    writeFileSync(join(dir, 's1', 'study.json'), JSON.stringify(study('cancelled')))
    await expect(statusLine).toContainText(`Building s1 #${last + 1}`)
    await statusLine.getByRole('button', { name: 'Cancel the build of s1' }).click()
    await expect(statusLine.getByRole('button', { name: 'Cancel the build of s1' })).toHaveCount(0)
    expect(newest(dir, 's1')!.number).toBe(last)

    // A solve that fails after its turn has ended holds the next turn's Stop, once, with its words.
    await switches(app, { FAKE_LIMITE_DELAY_MS: String(LONG_MS), FAKE_LIMITE_FAIL: 'solve' })
    asked = Date.now()
    await turn(page, edit('fails later'), 60_000)
    expect(Date.now() - asked).toBeGreaterThanOrEqual(15_000)
    expect(held()).toEqual([])
    const broken = await after(dir, 's1', last)
    expect(broken).toMatchObject({ status: 'failed', verdict: expect.stringContaining('nonpositive jacobian') })
    await switches(app, { FAKE_LIMITE_DELAY_MS: null, FAKE_LIMITE_FAIL: null })
    await turn(page, 'say next', SLOW)
    expect(held()).toEqual([expect.stringContaining('nonpositive jacobian')])
    await turn(page, 'say once more', SLOW)
    expect(held()).toHaveLength(1)

    // A face the engine cannot find fails the build in words, and the last good result stays drawn, marked stale.
    await switches(app, { FAKE_LIMITE_FAIL: 'face' })
    last = newest(dir, 's1')!.number
    writeFileSync(join(dir, 's1', 'study.json'), JSON.stringify(study('no face')))
    const lost = await after(dir, 's1', last)
    expect(lost).toMatchObject({ status: 'failed', verdict: expect.stringContaining('matches no surface of the mesh') })
    await nav(page, 's1').click()
    await expect.poll(async () => (await scene(page))?.stale?.map((one) => one.id), { timeout: SLOW }).toEqual(['s1'])
    expect((await scene(page))!.drawn).toEqual(['s1'])
    await switches(app, { FAKE_LIMITE_FAIL: null })
    last = lost.number
    writeFileSync(join(dir, 's1', 'study.json'), JSON.stringify(study('found')))
    expect((await after(dir, 's1', last)).status).toBe('ok')

    // The agent's picture of the study is answered.
    const looked = await call('look', { view: 's1/scene', size: 900 })
    expect(looked.isError, words(looked)).toBeFalsy()
    const picture = looked.content.find((one) => one.type === 'image')!
    expect(sizeOf(Buffer.from(picture.data!, 'base64')).width).toBe(900)

    // With the part's toolkit switched off, the study is not built, and says why until it is switched on again.
    await nav(page, 'Map').click()
    last = newest(dir, 's1')!.number
    const torno = (await toolkitList(page)).getByRole('checkbox', { name: 'torno' })
    await torno.click()
    await expect(torno).not.toBeChecked()
    const why = "Not built: bracket's toolkit is off in this project"
    await expect(statusLine).toContainText(why, { timeout: SLOW })
    await expect(map.locator('[data-item="s1"]')).toContainText(why)
    expect(newest(dir, 's1')!.number).toBe(last)
    await torno.click()
    await expect(torno).toBeChecked()
    await closeToolkitList(page)
    await expect(statusLine).not.toContainText('Not built', { timeout: SLOW })
    expect((await after(dir, 's1', last)).status).toBe('ok')

    // The part leaves the project: the study's next build is the app's own, which says so, with a number.
    last = newest(dir, 's1')!.number
    await page.evaluate(() => window.molda.projects.close())
    // The study has a picture, though its builds end within a minute of its part's: taken when the minute was over, or
    // as the project was left.
    expect(sizeOf(readFileSync(join(dir, '.molda', 'pictures', 's1.png'))).width).toBe(320)
    const file = JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')) as { items: Array<{ id: string }> }
    writeFileSync(join(dir, 'molda.json'), JSON.stringify({ ...file, items: file.items.filter((one) => one.id !== 'bracket') }))
    await openFolder(page, dir)
    const gone = await after(dir, 's1', last)
    expect(gone).toMatchObject({ number: last + 1, status: 'failed', verdict: 'Not built: it reads bracket, which is not in the project' })
    expect(gone.problems).toEqual([expect.objectContaining({ code: 'reads' })])
  } finally {
    await app.close()
  }
})
