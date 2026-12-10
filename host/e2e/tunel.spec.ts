// tunel in the app, on its stand-in engine and torno's stand-in kernel (`pnpm build` first), with the stand-in agent:
// never the real claude, and no OpenFOAM, gmsh or Python runs. A flow study of a torno part is made, built, drawn with
// its legend, read in its panel, and told out of date when a part moves. The window is never shown, and no screenshot is
// taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, goToRoom, needsToolkits, needsWebGL, newSession, toolkitList, type ToolResult } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno', 'tunel')

const TORNO = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')
const TUNEL = resolve(__dirname, '../../toolkits/tunel/test/fake-engine.mjs')
/** A build with a scene on screen: after it, software WebGL can keep the window busy for several seconds. */
const SLOW = 30_000
const ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0] }

interface Recorded {
  number: number
  status: string
  verdict: string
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
const words = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('\n')
const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Project' }).getByRole('link').filter({ hasText: new RegExp(`^${name}$`) })

/** A project with one torno part, `body`, placed at the origin. */
function windProject(): string {
  const dir = tempProject()
  mkdirSync(join(dir, 'body'))
  writeFileSync(join(dir, 'body', 'body.py'), '# stand-in: fine\n')
  writeFileSync(join(dir, 'body', 'making.json'), JSON.stringify({ format: 1, process: 'machined', material: 'PETG' }))
  const body = { id: 'body', toolkit: 'torno', kind: 'part', folder: 'body', frame: ORIGIN }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'wind', toolkits: ['torno', 'tunel'], items: [body], links: [] }))
  return dir
}

test('a torno part is put in the air by a flow study, which is drawn, read in its panel, and out of date when the part moves', async () => {
  test.setTimeout(420_000)
  const dir = windProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TORNO_KERNEL: TORNO, MOLDA_TUNEL_ENGINE: TUNEL } })
  const own = page.getByRole('region', { name: 'Item w1' })
  const result = own.getByRole('region', { name: 'Result', exact: true })
  const legend = page.getByRole('figure', { name: 'Legend of w1' })
  try {
    await expect.poll(() => newest(dir, 'body')?.status, { timeout: SLOW }).toBe('ok')

    // Claude makes a study of the part. Its first file is a whole study: 100 km/h along x, a road, the quick mesh.
    await newSession(page)
    const call = await calls(app, page)
    const said = async (name: string, args: object): Promise<string> => {
      const answer = await call(name, args)
      expect(answer.isError, words(answer)).toBeFalsy()
      return words(answer)
    }
    expect(await said('item_new', { toolkit: 'tunel', kind: 'flow', id: 'w1', input: { items: ['body'] } })).toContain('It stands on body and moves with it')
    await expect.poll(() => newest(dir, 'w1')?.status, { timeout: SLOW }).toBe('ok')
    const first = newest(dir, 'w1')!
    // One part in the stand-in's air: 4.97 N of drag, how it settled first, and what a quick mesh is for.
    expect(first.verdict).toBe('Settled: drag 4.97 N, lift 0 N at 100 km/h (quick). Good for comparing, not for a final number.')
    expect(first.problems.map((one) => one.code)).toContain('trust')

    // Its own view draws it with a legend, and its panel has the numbers.
    await nav(page, 'w1').click()
    await expect(result).toContainText('Settled: drag 4.97 N', { timeout: SLOW })
    await expect(result.getByRole('row', { name: /^body 4\.97 N/ })).toBeVisible()
    await expect(result.getByRole('row', { name: /^All 4\.97 N/ })).toBeVisible()
    await expect(result).not.toContainText('Out of date')
    await expect.poll(async () => (await scene(page))?.loading, { timeout: SLOW }).toBe(false)
    needsWebGL((await scene(page))!.problem)
    await expect(legend).toContainText('Pressure coefficient', { timeout: SLOW })

    // The views the build answered are switches in the panel: friction and flow lines, each with a legend of its own.
    const views = result.getByRole('group', { name: 'View', exact: true })
    for (const [name, pressed] of [['Pressure', 'true'], ['Friction', 'false'], ['Flow lines', 'false']]) await expect(views.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', pressed)
    await views.getByRole('button', { name: 'Friction', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.alternates, { timeout: SLOW }).toEqual(['w1 friction'])
    await expect(legend).toContainText('Wall shear', { timeout: SLOW })
    await views.getByRole('button', { name: 'Flow lines', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.alternates, { timeout: SLOW }).toEqual(['w1 lines'])
    await expect(legend).toContainText('Speed', { timeout: SLOW })

    // Cut is a switch of the view's bar, offered for a study with the air. It stays on as the view goes back to the pressure.
    const bar = own.getByRole('toolbar', { name: 'Tools of the view' })
    const cut = bar.getByRole('button', { name: 'Cut', exact: true })
    await cut.click({ timeout: SLOW })
    await expect(cut).toHaveAttribute('aria-pressed', 'true')
    await views.getByRole('button', { name: 'Pressure', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.alternates, { timeout: SLOW }).toEqual([])
    await expect(legend).toContainText('Pressure coefficient', { timeout: SLOW })
    await expect(cut).toHaveAttribute('aria-pressed', 'true')
    await cut.click()
    await expect(cut).toHaveAttribute('aria-pressed', 'false')

    // Two requirements on the study's drag: one that holds and one that does not, said in numbers.
    const requirement = (n: number, text: string) =>
      page.evaluate(
        async ([limit, said]) => window.molda.brief.add(window.__moldaTest!.state().project!.id, { kind: 'requirement', scope: { on: 'item', item: 'w1' }, text: said as string, check: { test: 'toolkit', toolkit: 'tunel', check: 'drag-under', params: { n: limit } } }),
        [n, text] as const
      )
    const verdictOf = (id: string) => page.evaluate(async (one) => (await window.molda.brief.list(window.__moldaTest!.state().project!.id)).find((entry) => entry.id === one)?.verdict, id)
    const holds = await requirement(20, 'The drag stays under 20 N')
    const breaks = await requirement(4, 'The drag stays under 4 N')
    await expect.poll(() => verdictOf(holds.id), { timeout: SLOW }).toMatchObject({ state: 'passing', words: 'Drag 4.98 N, under 20 N.' })
    await expect.poll(() => verdictOf(breaks.id), { timeout: SLOW }).toMatchObject({ state: 'failing', words: 'Drag 4.98 N, over 4 N.' })

    // A quick study is built again by itself when its part moves.
    // A shift along the ground is nothing to the flow: turning the thing against the wind is.
    await said('item_place', { item: 'body', position: [0, 0, 100], rotation: [0, 0, 0] })
    await said('item_place', { item: 'body', position: [0, 0, 100], rotation: [0, 0, 30] })
    await expect.poll(() => newest(dir, 'w1')!.number, { timeout: SLOW }).toBeGreaterThan(first.number)
    await expect.poll(() => newest(dir, 'w1')!.status, { timeout: SLOW }).toBe('ok')
    await expect(result).not.toContainText('Out of date')

    // A normal one is not: it waits, says so, and is built again when the person presses Build again.
    const study = JSON.parse(readFileSync(join(dir, 'w1', 'flow.json'), 'utf8')) as { mesh: string }
    writeFileSync(join(dir, 'w1', 'flow.json'), JSON.stringify({ ...study, mesh: 'normal' }))
    await expect.poll(() => newest(dir, 'w1')!.verdict, { timeout: SLOW }).toBe('Settled: drag 4.97 N, lift 0 N at 100 km/h (normal).')
    const solved = newest(dir, 'w1')!.number
    await said('item_place', { item: 'body', position: [0, 0, 0], rotation: [0, 0, 0] })
    await expect(result).toContainText('Out of date: an item moved.', { timeout: SLOW })
    expect(newest(dir, 'w1')!.number).toBe(solved)
    await result.getByRole('button', { name: 'Build again', exact: true }).click()
    await expect.poll(() => newest(dir, 'w1')!.number, { timeout: SLOW }).toBe(solved + 1)
    await expect(result).not.toContainText('Out of date', { timeout: SLOW })

    // Compare says what changed between the quick solve and the normal one: here the meshes, and nothing else moved.
    const compared = await said('compare', { item: 'w1', from: first.number, to: solved })
    expect(compared).toContain(`w1, from #${first.number} to #${solved}:`)
    expect(compared).toContain(`Mesh: quick in #${first.number}, normal in #${solved}. These are different meshes: compare with care.`)

    // The agent's tool says the same.
    expect(await said('tunel_result', { study: 'w1' })).toContain(`w1 #${solved + 1} solved body #`)
    expect(await said('tunel_rebuild', { study: 'w1' })).toContain('w1 is being built again.')
    await expect.poll(() => newest(dir, 'w1')!.number, { timeout: SLOW }).toBe(solved + 2)
  } finally {
    await app.close()
  }
})

/** A project with one torno part, `duct`, placed at the origin. torno's stand-in kernel draws one body for it, `placeholder`. */
function ductProject(): string {
  const dir = tempProject()
  mkdirSync(join(dir, 'duct'))
  writeFileSync(join(dir, 'duct', 'duct.py'), '# stand-in: fine\n')
  writeFileSync(join(dir, 'duct', 'making.json'), JSON.stringify({ format: 1, process: 'machined', material: 'PETG' }))
  const duct = { id: 'duct', toolkit: 'torno', kind: 'part', folder: 'duct', frame: ORIGIN }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'ducts', toolkits: ['torno', 'tunel'], items: [duct], links: [] }))
  return dir
}

// The stand-in kernel gives a part one body, `placeholder`, and not a second for the air, so the air here is that body
// (a cube, whose faces F0 and F1 face -x and +x): the study is whole all the same, from the file to the panel and the checks.
test('air through a torno part: a study names its body and faces, is built, read in its panel, checked, built again with its part, and out of date when a slower one waits', async () => {
  test.setTimeout(420_000)
  const dir = ductProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TORNO_KERNEL: TORNO, MOLDA_TUNEL_ENGINE: TUNEL } })
  const own = page.getByRole('region', { name: 'Item d1' })
  const result = own.getByRole('region', { name: 'Result', exact: true })
  const legend = page.getByRole('figure', { name: 'Legend of d1' })
  try {
    await expect.poll(() => newest(dir, 'duct')?.status, { timeout: SLOW }).toBe('ok')
    await newSession(page)
    const call = await calls(app, page)
    const said = async (name: string, args: object): Promise<string> => {
      const answer = await call(name, args)
      expect(answer.isError, words(answer)).toBeFalsy()
      return words(answer)
    }

    // A new study of one part, through. Its starter names a body `air` that the part does not have, and the build says so.
    await said('item_new', { toolkit: 'tunel', kind: 'flow', id: 'd1', input: { items: ['duct'], type: 'through' } })
    await expect.poll(() => newest(dir, 'd1')?.status, { timeout: SLOW }).toBe('failed')
    expect(newest(dir, 'd1')!.problems.map((one) => one.message).join('\n')).toContain('duct has no body "air": its bodies are placeholder.')

    // Claude names the body and the faces: the air comes in at one end at 6 m/s and leaves at the other, open to the room.
    const study = JSON.parse(readFileSync(join(dir, 'd1', 'flow.json'), 'utf8')) as { of_build?: number }
    writeFileSync(
      join(dir, 'd1', 'flow.json'),
      JSON.stringify({
        ...study,
        body: 'placeholder',
        inlets: [{ name: 'in', faces: ['duct/placeholder/F0'], speed_ms: 6 }],
        outlets: [{ name: 'out', faces: ['duct/placeholder/F1'], pressure_pa: 0 }]
      })
    )
    await expect.poll(() => newest(dir, 'd1')!.status, { timeout: SLOW }).toBe('ok')
    const first = newest(dir, 'd1')!
    // The verdict says how it settled first, then the drop at the flow in, and what a quick mesh is for.
    expect(first.verdict).toMatch(/^Settled: [\d.]+ Pa lost at 2\.4 l\/s \(quick\)\. Good for comparing, not for a final number\.$/)

    // Its page: a row for each opening, the pressure legend in Pa, and the numbers of the stand-in's solve.
    await nav(page, 'd1').click()
    await expect(result).toContainText('Pressure drop', { timeout: SLOW })
    await expect(result.getByRole('row', { name: /^in \(inlet\) 2\.4 l\/s 6 m\/s/ })).toBeVisible()
    await expect(result.getByRole('row', { name: /^out \(outlet\) 2\.4 l\/s/ })).toBeVisible()
    await expect(result).not.toContainText('Out of date')
    await expect(result).not.toContainText('Drag')
    await expect.poll(async () => (await scene(page))?.loading, { timeout: SLOW }).toBe(false)
    needsWebGL((await scene(page))!.problem)
    await expect(legend).toContainText('Pa', { timeout: SLOW })
    await expect(legend).not.toContainText('coefficient')

    // The views are the same switches, and Cut is offered.
    const views = result.getByRole('group', { name: 'View', exact: true })
    await expect(views.getByRole('button', { name: 'Friction', exact: true })).toBeVisible()
    const cut = own.getByRole('toolbar', { name: 'Tools of the view' }).getByRole('button', { name: 'Cut', exact: true })
    await cut.click({ timeout: SLOW })
    await expect(cut).toHaveAttribute('aria-pressed', 'true')
    await cut.click()

    // Two requirements: a drop under a limit that holds, and a flow at an outlet that does not.
    const requirement = (check: string, params: object, text: string) =>
      page.evaluate(
        async ([name, given, said]) => window.molda.brief.add(window.__moldaTest!.state().project!.id, { kind: 'requirement', scope: { on: 'item', item: 'd1' }, text: said as string, check: { test: 'toolkit', toolkit: 'tunel', check: name as string, params: given as Record<string, unknown> } }),
        [check, params, text] as const
      )
    const verdictOf = (id: string) => page.evaluate(async (one) => (await window.molda.brief.list(window.__moldaTest!.state().project!.id)).find((entry) => entry.id === one)?.verdict, id)
    const holds = await requirement('pressure-drop-under', { pa: 500 }, 'The duct loses under 500 Pa')
    const breaks = await requirement('flow-at-least', { l_s: 5, outlet: 'out' }, 'At least 5 l/s leaves')
    await expect.poll(() => verdictOf(holds.id), { timeout: SLOW }).toMatchObject({ state: 'passing', words: expect.stringMatching(/^Pressure drop [\d.]+ Pa, under 500 Pa\.$/) })
    await expect.poll(() => verdictOf(breaks.id), { timeout: SLOW }).toMatchObject({ state: 'failing', words: 'Flow at outlet out 2.4 l/s, under 5 l/s.' })

    // The agent's tools say the same, and a study of this kind is out of date when its part builds again, not when it moves.
    const text = await said('tunel_result', { study: 'd1' })
    expect(text).toContain('d1 #')
    expect(text).toContain('in (inlet): 2.4 l/s at 6 m/s')
    expect(text).not.toContain('Wind')
    expect(await said('tunel_studies', {})).toContain('1 inlet, 1 outlet')
    const solved = newest(dir, 'd1')!.number
    await said('item_place', { item: 'duct', position: [0, 0, 100], rotation: [0, 0, 30] })
    await new Promise((done) => setTimeout(done, 1500))
    expect(newest(dir, 'd1')!.number).toBe(solved)
    await expect(result).not.toContainText('Out of date')
    // A quick study is built again by itself when its part builds again.
    writeFileSync(join(dir, 'duct', 'duct.py'), '# stand-in: fine, and built again\n')
    await expect.poll(() => newest(dir, 'd1')!.number, { timeout: SLOW }).toBeGreaterThan(solved)
    await expect(result).toContainText('duct #2', { timeout: SLOW })
    await expect(result).not.toContainText('Out of date')

    // A normal one waits and says it is out of date, with Build again.
    const quick = JSON.parse(readFileSync(join(dir, 'd1', 'flow.json'), 'utf8')) as { mesh: string }
    writeFileSync(join(dir, 'd1', 'flow.json'), JSON.stringify({ ...quick, mesh: 'normal' }))
    await expect.poll(() => newest(dir, 'd1')!.verdict, { timeout: SLOW }).toMatch(/\(normal\)\.$/)
    const normal = newest(dir, 'd1')!.number
    writeFileSync(join(dir, 'duct', 'duct.py'), '# stand-in: fine, and built a third time\n')
    await expect(result).toContainText('Out of date: duct built since.', { timeout: SLOW })
    expect(newest(dir, 'd1')!.number).toBe(normal)
    await result.getByRole('button', { name: 'Build again', exact: true }).click()
    await expect.poll(() => newest(dir, 'd1')!.number, { timeout: SLOW }).toBe(normal + 1)
    await expect(result).not.toContainText('Out of date', { timeout: SLOW })
  } finally {
    await app.close()
  }
})

test('tunel loads after torno and is ready on its stand-in engine, which says which OpenFOAM it found', async () => {
  const project = tempProject()
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'wind', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launch({ project, env: { MOLDA_TUNEL_ENGINE: TUNEL } })
  try {
    const toolkits = await toolkitList(page)
    const box = toolkits.getByRole('checkbox', { name: 'tunel' })
    await box.click()
    await expect(box).toBeChecked()
    await expect(toolkits.getByRole('img', { name: 'tunel, ready', exact: true })).toBeVisible()
    expect((JSON.parse(readFileSync(join(project, 'molda.json'), 'utf8')) as { toolkits: string[] }).toolkits).toEqual(['torno', 'tunel'])

    await page.evaluate(() => window.molda.projects.close())
    await goToRoom(page, 'Toolkits')
    const row = page.locator('.toolkit-row[data-toolkit="tunel"]')
    await expect(row.locator('.toolkit-status')).toHaveText('Ready')
    await expect.poll(() => row.locator('img.toolkit-logo').evaluate((one: HTMLImageElement) => (one.complete ? one.naturalWidth : 0))).toBe(64)
    // The solver's line is OpenFOAM, as the person knows it, and says which flavour and version.
    await expect(row).toContainText('OpenFOAM')
    for (const found of ['ESI v2606', '4.15.2']) await expect(row).toContainText(found)
  } finally {
    await app.close()
  }
})
