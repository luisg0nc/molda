// Stage 7's milestone, in the real app (`pnpm build` first), with the stand-in agent: never the real claude. An old
// torno workspace is opened and worked on: how a part is made, a value tried, a requirement from the Measure tool that
// follows its faces, a cut, exports, Go back and the shelf. Then pino's fab files and its sub-agent. Both toolkits run
// their stand-in engines, so no Python, KiCad or router runs. The window is never shown, and no screenshot is taken.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL, newSession, openFolder, say, screen, type ToolResult, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno', 'pino')

const TORNO = resolve(__dirname, '../../toolkits/torno/test')
const PINO = resolve(__dirname, '../../toolkits/pino/test/fake-engine.mjs')
/** A build with a scene on screen: after it, software WebGL can keep the window busy for several seconds. */
const SLOW = 30_000

interface Recorded {
  number: number
  status: string
  verdict: string
  backTo?: number
  problems: Array<{ message: string; severity: string; code?: string }>
  data?: { overrides?: Record<string, { value: unknown; default: unknown }>; routing?: { state: string } | null }
}

interface Entry {
  id: string
  kind: string
  text: string
  adopted?: string
  check?: { check: string; params: Record<string, unknown> }
}

function records(dir: string, item: string): Recorded[] {
  try {
    return readFileSync(join(dir, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Recorded)
  } catch {
    return []
  }
}
const newest = (dir: string, item = 'bracket'): Recorded | undefined => records(dir, item).at(-1)

/** The number of the next record of `item`, once it is there and good. */
async function builtAfter(dir: string, before: number, item = 'bracket'): Promise<Recorded> {
  await expect.poll(() => newest(dir, item)?.number ?? 0, { timeout: SLOW }).toBeGreaterThan(before)
  expect(newest(dir, item)!.status).toBe('ok')
  return newest(dir, item)!
}

/** A file of `.molda/`; null while it is not there. */
const kept = (dir: string, name: string) => (existsSync(join(dir, '.molda', name)) ? JSON.parse(readFileSync(join(dir, '.molda', name), 'utf8')) : null)
const entries = (dir: string): Entry[] => kept(dir, 'brief.json')?.entries ?? []
const verdict = (dir: string, id: string): { state: string; words: string; builds?: Record<string, number> } | undefined => kept(dir, 'brief-state.json')?.verdicts[id]

const words = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('\n')
const picture = (result: ToolResult): string => result.content.find((one) => one.type === 'image')?.data ?? ''
const digest = (data: string): string => createHash('sha256').update(data).digest('hex')

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const projectId = (page: Page): Promise<string> => page.evaluate(() => window.__moldaTest!.state().project!.id)
/** A page's link in the project's bar, by its words alone: an item's name says its toolkit too. */
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Project' }).getByRole('link').filter({ hasText: new RegExp(`^${name}$`) })
const panelOf = (own: Locator, name: string): Locator => own.getByRole('region', { name, exact: true })

/** What the host added to the last prompt, opened. */
async function added(page: Page): Promise<Locator> {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

/** The fixture workspace, in a folder of its own, its kept scan's source a file that is there. */
function workspace(): string {
  const dir = tempProject('workspace')
  cpSync(join(TORNO, 'fixtures', 'workspace'), dir, { recursive: true })
  const source = join(tempFolder('scans-source'), 'shelf-edge.stl')
  writeFileSync(source, 'solid shelf')
  const scans = join(dir, 'bracket', '.torno', 'scans.json')
  writeFileSync(scans, readFileSync(scans, 'utf8').replace('/scans/shelf-edge.ply', source))
  // A shelf part as torno reads one.
  writeFileSync(join(dir, 'common', 'parts', 'm3_insert', 'part.py'), '"""M3 heat-set insert"""\n\nclass Params:\n    pass\n\ndef body(p):\n    return None\n')
  return dir
}

test('an old workspace is opened, and its part is made, measured, cut, exported, taken back and shelved', async () => {
  test.setTimeout(240_000)
  const dir = workspace()
  const model = join(dir, 'bracket', 'bracket.py')
  const { app, page } = await launch({ agent: true, env: { MOLDA_TORNO_KERNEL: join(TORNO, 'fake-kernel.mjs'), MOLDA_TEST_SHELF: tempFolder('shelf') } })
  try {
    // The offer, its yes, and what came with it.
    await openFolder(page, dir)
    const offer = page.getByRole('region', { name: 'A folder a toolkit knows' })
    await expect(offer).toContainText('torno knows this folder: A torno workspace of 1 part')
    await offer.getByRole('button', { name: 'Make them items', exact: true }).click()
    await expect(offer).toHaveCount(0)
    await expect.poll(() => newest(dir)?.data?.overrides?.wall?.value, { timeout: SLOW }).toBe(2.4)
    await expect.poll(() => entries(dir).map((one) => one.kind)).toEqual(['words', 'requirement'])
    expect(entries(dir)[0]!.text).toContain('A bracket that holds a lamp to a shelf edge')
    expect(kept(dir, 'marks.json').marks[0]).toMatchObject({ item: 'bracket', note: 'Room for a label here.' })
    const map = page.getByRole('region', { name: 'Items' })
    await expect(map.locator('[data-item="bracket"]')).toBeVisible()
    await nav(page, 'bracket').click()
    const own = page.getByRole('region', { name: 'Item bracket' })
    // The part's page has no panel of meshes. The scan the workspace kept is told by torno_scans, with what it is made with.
    await expect(panelOf(own, 'Meshes')).toHaveCount(0)
    const call = await calls(app, page)
    const told = words(await call('torno_scans', {}))
    expect(told).toContain('Kept from the old workspace, not items yet.')
    const input = JSON.parse(/- bracket-s1 \(.*\): input (\{.*\})/.exec(told)![1]!) as object
    expect((await call('item_new', { toolkit: 'torno', kind: 'scan', id: 'bracket-s1', input })).isError).toBeFalsy()
    await expect.poll(() => kept(dir, 'torno/scans/bracket-s1/read.json'), { timeout: SLOW }).not.toBeNull()
    await nav(page, 'Map').click()
    await expect(map.locator('[data-item="bracket-s1"]')).toBeVisible()
    expect(words(await call('torno_scans', {}))).not.toContain('Kept from the old workspace')

    const said = async (name: string, args: object): Promise<string> => {
      const result = await call(name, args)
      expect(result.isError, words(result)).toBeFalsy()
      return words(result)
    }
    const refused = async (name: string, args: object): Promise<string> => {
      const result = await call(name, args)
      expect(result.isError, words(result)).toBe(true)
      return words(result)
    }
    await newSession(page)

    // How the part is made: a broken field is a problem that names it, and the part is still built and drawn.
    const making = (): string[] => newest(dir)!.problems.filter((one) => one.code === 'making').map((one) => one.message)
    let last = newest(dir)!.number
    await turn(page, 'write bracket/making.json {"format":1,"process":"printed"}', SLOW)
    last = (await builtAfter(dir, last)).number
    expect(making()).toContainEqual(expect.stringContaining('making.json: process must be one of print'))
    await nav(page, 'bracket').click()
    await expect.poll(async () => (await scene(page))?.drawn, { timeout: SLOW }).toEqual(['bracket'])
    await expect.poll(async () => (await scene(page))?.loading, { timeout: SLOW }).toBe(false)
    needsWebGL((await scene(page))!.problem)
    await turn(page, 'write bracket/making.json {"format":1,"process":"print","material":"PETG","print":{"down":"-z"}}', SLOW)
    last = (await builtAfter(dir, last)).number
    expect(making()).toEqual([])

    // The person tries a value: a build with it, which the record says and the next prompt is told.
    const params = panelOf(own, 'Parameters')
    const wall = params.getByRole('spinbutton', { name: 'Try wall' })
    await expect(wall).toHaveValue('2.4', { timeout: SLOW })
    await wall.fill('3')
    await wall.press('Enter')
    await expect.poll(() => newest(dir)?.data?.overrides?.wall, { timeout: SLOW }).toEqual({ value: 3, default: 2 })
    last = newest(dir)!.number
    await turn(page, 'say what is tried', SLOW)
    await expect(await added(page)).toContainText(/bracket tries Params: wall=3(\.0)? \(file 2(\.0)?\)\./)

    // A requirement kept from the Measure tool, with two real clicks on faces of what is drawn.
    const bar = own.getByRole('toolbar', { name: 'Tools of the view' })
    // torno's own Measure, among the toolkits' tools: the app has one of its own too.
    const measure = bar.locator('[data-group="toolkits"]').getByRole('button', { name: 'Measure', exact: true })
    await measure.click()
    const card = own.locator('.scene-tool-cards').getByRole('region', { name: 'Measure', exact: true })
    await expect(card).toContainText('Click a face on the part.')
    const click = async (ref: string): Promise<void> => {
      await expect.poll(async () => (await scene(page))?.loading, { timeout: SLOW }).toBe(false)
      const at = await page.evaluate((face) => window.__moldaTest!.point(face), ref)
      const view = (await own.locator('.scene-view canvas').boundingBox())!
      await page.mouse.click(view.x + at!.x, view.y + at!.y)
    }
    // The two faces of the cube that the first view looks at: -Y and +Z.
    await click('bracket/placeholder/F2')
    await expect(card).toContainText('Click the second face.', { timeout: SLOW })
    await click('bracket/placeholder/F5')
    await expect(card.getByRole('button', { name: 'Show it', exact: true })).toBeVisible({ timeout: SLOW })
    await card.getByRole('textbox', { name: 'Tolerance' }).fill('0.1')
    await card.getByRole('button', { name: 'Keep as a requirement', exact: true }).click()
    // Kept, the tool is put down.
    await expect(measure).toHaveAttribute('aria-pressed', 'false', { timeout: SLOW })
    const mine = () => entries(dir).find((one) => one.kind === 'requirement' && one.adopted === undefined)
    await expect.poll(() => mine()?.check, { timeout: SLOW }).toMatchObject({ check: 'dimension', params: { a: 'bracket/placeholder/F2', b: 'bracket/placeholder/F5', expected: 20, tolerance: 0.1 } })
    const id = mine()!.id
    await expect.poll(() => verdict(dir, id), { timeout: SLOW }).toMatchObject({ state: 'passing', builds: { bracket: last } })

    // An edit numbers the faces otherwise: the requirement's refs follow them, and it still passes.
    const source = readFileSync(model, 'utf8')
    writeFileSync(model, `${source}# stand-in-faces: [0,1,5,3,4,2]\n`)
    last = (await builtAfter(dir, last)).number
    await expect.poll(() => mine()!.check!.params, { timeout: SLOW }).toMatchObject({ a: 'bracket/placeholder/F5', b: 'bracket/placeholder/F2' })
    await expect.poll(() => verdict(dir, id), { timeout: SLOW }).toMatchObject({ state: 'passing', builds: { bracket: last } })

    // A size that is only shown is no entry of the brief.
    const before = entries(dir).length
    expect(await said('torno_dimension_show', { item: 'bracket', measure: 'distance', a: 'bracket/placeholder/F0', b: 'bracket/placeholder/F1' })).toContain('is not a requirement')
    expect(entries(dir)).toHaveLength(before)
    expect(kept(dir, 'torno/dimensions/bracket.json').shown).toHaveLength(1)

    // A face is removed: the requirement is not checked, in words, and nothing says it fails.
    const had = last
    writeFileSync(model, `${source}# stand-in-faces: [0,1,3,4,2]\n`)
    last = (await builtAfter(dir, last)).number
    await expect.poll(() => verdict(dir, id), { timeout: SLOW }).toMatchObject({ state: 'unchecked', words: `Not checked: bracket/placeholder/F2 of #${had} has no like in #${last}` })

    // A cut part is pictured cut. Cut and drawn apart at once is refused, by the tool and by the panel.
    writeFileSync(model, source.replace('stand-in: fine', 'stand-in: moved'))
    last = (await builtAfter(dir, last)).number
    const whole = await call('torno_view', { view: 'bracket', section: null })
    expect(whole.isError, words(whole)).toBeFalsy()
    // The same view pictures the same, so that what differs below is the cut's doing.
    expect(digest(picture(await call('torno_view', { view: 'bracket', section: null })))).toBe(digest(picture(whole)))
    const cut = await call('torno_view', { view: 'bracket', section: { axis: 'z', at: 0 } })
    expect(words(cut)).toContain('bracket: cut at z = 0 mm, the +Z side removed.')
    expect(words(cut)).not.toContain('The cut faces are not drawn')
    expect(digest(picture(cut))).not.toBe(digest(picture(whole)))
    expect(await refused('torno_view', { view: 'bracket', section: { axis: 'z', at: 0 }, explode: 0.5 })).toBe('A part cut and drawn apart reads wrong: ask for one')
    const section = bar.locator('[data-group="toolkits"]').getByRole('button', { name: 'Section', exact: true })
    await section.click({ timeout: SLOW })
    const explode = bar.locator('[data-group="toolkits"]').getByRole('button', { name: 'Explode', exact: true })
    await explode.click()
    const exploding = own.locator('.scene-tool-cards').getByRole('region', { name: 'Explode', exact: true })
    await expect(exploding.getByRole('status')).toHaveText('Take the section away to draw the parts apart', { timeout: SLOW })
    await explode.click()
    await own.locator('.scene-tool-cards').getByRole('button', { name: 'Off', exact: true }).click()
    await section.click()
    // A whole part takes a pin and is shown, though each of its triangles has a face's ref.
    expect(await said('mark_add', { ref: 'bracket/placeholder', note: 'This part.' })).toContain('on bracket/placeholder: a pin at [0, 0, 0] mm')
    await said('show', { view: 'bracket', ref: 'bracket/placeholder' })

    // An export made twice is one set.
    const sets = (): Array<{ build: number; kept: boolean }> =>
      ((kept(dir, 'exports.json')?.sets ?? []) as Array<{ export: string; build: number; kept: boolean }>).filter((one) => one.export === 'stl')
    const stl = { item: 'bracket', export: 'stl' }
    const first = await said('export', stl)
    expect(await said('export', stl)).toContain('Made earlier')
    expect(sets()).toHaveLength(1)
    const setOf = /In \.molda\/([^:]+):/.exec(first)![1]!
    await page.evaluate(([project, set]) => window.molda.exports.keep(project!, set!, true), [await projectId(page), setOf])
    const keptBuild = sets()[0]!.build

    // Four more builds' sets leave the newest three beside the kept one.
    const exported: number[] = []
    for (let n = 1; n <= 4; n++) {
      writeFileSync(model, `${source}# edit ${n}\n`)
      last = (await builtAfter(dir, last)).number
      await said('export', stl)
      exported.push(last)
    }
    expect(sets().map((one) => one.build).sort((a, b) => a - b)).toEqual([keptBuild, ...exported.slice(1)])
    expect(sets().find((one) => one.build === keptBuild)!.kept).toBe(true)
    expect(existsSync(join(dir, '.molda', setOf))).toBe(true)

    // Go back. A file changed after it was shown refuses the whole.
    const target = exported[0]!
    await nav(page, 'Map').click()
    await page.getByRole('button', { name: 'Builds of bracket' }).click()
    await page.getByRole('button', { name: `Go back to #${target}`, exact: true }).click()
    const question = page.getByRole('alertdialog', { name: `Go back to #${target}` })
    await expect(question.getByRole('list', { name: 'Files written back' })).toHaveText('bracket.py')
    writeFileSync(model, `${source}# changed meanwhile\n`)
    last = (await builtAfter(dir, last)).number
    await question.getByRole('button', { name: 'Go back', exact: true }).click()
    await expect(question.getByRole('alert')).toHaveText('bracket.py changed since you looked: look again')
    expect(readFileSync(model, 'utf8')).toBe(`${source}# changed meanwhile\n`)
    await question.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: `Go back to #${target}`, exact: true }).click()
    await question.getByRole('button', { name: 'Go back', exact: true }).click()
    await expect(question).toHaveCount(0)
    const back = await builtAfter(dir, last)
    expect(back).toMatchObject({ number: last + 1, backTo: target })
    expect(readFileSync(model, 'utf8')).toBe(`${source}# edit 1\n`)
    await expect(page.getByRole('list', { name: 'The builds of bracket' })).toContainText(`went back to #${target}`)
    await turn(page, 'say where it stands', SLOW)
    await expect(await added(page)).toContainText(`The person went back: bracket to #${target} (1 file written, 0 removed); this is #${back.number}.`)

    // A shelf part is put and used. Put again, the drawer says the item has the earlier one.
    const put = { item: 'bracket', from: 'project', folder: 'common/parts/m3_insert', id: 'm3_insert', name: 'M3 insert' }
    expect(await said('shelf_put', put)).toBe('common/parts/m3_insert is on the shelf as m3_insert v1, a Part.')
    expect(await said('shelf_use', { entry: 'm3_insert', item: 'bracket' })).toBe('m3_insert v1 is in bracket/shelf/m3_insert.')
    writeFileSync(join(dir, 'common', 'parts', 'm3_insert', 'part.py'), `${readFileSync(join(dir, 'common', 'parts', 'm3_insert', 'part.py'), 'utf8')}# longer\n`)
    expect(await said('shelf_put', { ...put, replaces: 1 })).toBe('common/parts/m3_insert is on the shelf as m3_insert v2, a Part. common/parts/m3_insert is now marked as a copy of v2.')
    await page.getByRole('banner').getByRole('button', { name: 'Shelf', exact: true }).click()
    const shelf = page.getByRole('dialog', { name: 'Shelf', exact: true })
    await expect(shelf).toContainText('M3 insert')
    await expect(shelf).toContainText('v2 on the shelf, bracket has v1')
  } finally {
    await app.close()
  }
})

test("a routed board's fab files are an export, and the session is told of the DRC sub-agent", async () => {
  test.setTimeout(120_000)
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pino'], items: [], links: [] }))
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_PINO_KERNEL: PINO, FAKE_PINO_ROUTE_MS: '20' } })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })).isError).toBeFalsy()
    const stood = () => records(dir, 'ctl').map((one) => [one.status, one.data?.routing?.state])
    await expect.poll(() => stood().length).toBe(1)
    writeFileSync(join(dir, 'ctl', 'board.py'), '# the reference board\n')
    await expect.poll(stood).toEqual([['ok', undefined], ['ok', 'none']])

    const unrouted = await call('export', { item: 'ctl', export: 'fab' })
    expect(unrouted.isError).toBe(true)
    expect(words(unrouted)).toContain('the board is not routed')

    await newSession(page)
    // What the agent was started with.
    await say(page, 'argv')
    await expect(screen(page).locator('.chat-text').last()).toContainText('molda:pino:drc: Works through the design-rule errors of one pino board')
    await turn(page, 'tool mcp__molda__pino_route_start {"item":"ctl"}')
    await expect.poll(() => stood().at(-1), { timeout: SLOW }).toEqual(['ok', 'current'])

    const made = await call('export', { item: 'ctl', export: 'fab' })
    expect(made.isError, words(made)).toBeFalsy()
    const [, set] = /In \.molda\/([^:]+):/.exec(words(made))!
    for (const name of ['README.md', 'manifest.json']) expect(existsSync(join(dir, '.molda', set!, name)), name).toBe(true)
    expect(kept(dir, 'exports.json').sets).toMatchObject([{ item: 'ctl', toolkit: 'pino', export: 'fab', build: 3 }])
  } finally {
    await app.close()
  }
})
