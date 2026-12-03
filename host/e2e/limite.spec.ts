// limite in the app, on its stand-in engine: it loads after torno, which it depends on, and is ready, with its logo. A
// study that weighs its part says so when the part is turned, until it is built again.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, goToRoom, needsToolkits, newSession, screen, toolkitList, type ToolResult, turn } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno', 'limite')

const ENGINE = resolve(__dirname, '../../toolkits/limite/test/fake-engine.mjs')
const TORNO = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')
const SLOW = 30_000

const words = (result: ToolResult): string => result.content.map((one) => one.text ?? '').join('\n')
const builds = (dir: string, item: string): Array<{ number: number; status: string; verdict: string }> => {
  try {
    return readFileSync(join(dir, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { number: number; status: string; verdict: string })
  } catch {
    return []
  }
}
const verdictOf = (page: Page, entry: string): Promise<string | undefined> =>
  page.evaluate(async (id) => (await window.molda.brief.list(window.__moldaTest!.state().project!.id)).find((one) => one.id === id)?.verdict?.words, entry)

test('a study that weighs its part says when the part is turned, in its verdict, its panel and the prompt, and is built again when asked', async () => {
  test.setTimeout(180_000)
  const project = tempProject()
  mkdirSync(join(project, 'bracket'))
  writeFileSync(join(project, 'bracket', 'bracket.py'), '# stand-in: fine\n')
  writeFileSync(join(project, 'bracket', 'making.json'), JSON.stringify({ format: 1, process: 'machined', material: 'PETG' }))
  const bracket = { id: 'bracket', toolkit: 'torno', kind: 'part', folder: 'bracket', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno', 'limite'], items: [bracket], links: [] }))
  const { app, page } = await launch({ agent: true, project, env: { MOLDA_TORNO_KERNEL: TORNO, MOLDA_LIMITE_ENGINE: ENGINE } })
  try {
    await expect.poll(() => builds(project, 'bracket').at(-1)?.status, { timeout: SLOW }).toBe('ok')
    const call = await calls(app, page)
    const said = async (name: string, args: object): Promise<string> => {
      const result = await call(name, args)
      expect(result.isError, words(result)).toBeFalsy()
      return words(result)
    }
    await said('item_new', { toolkit: 'limite', kind: 'study', id: 's1', input: { part: 'bracket' } })
    await expect.poll(() => builds(project, 's1').at(-1)?.status, { timeout: SLOW }).toBe('failed')
    const study = { format: 1, part: 'bracket', of_build: 1, fixed: [{ name: 'wall', faces: ['bracket/placeholder/F0'] }], loads: [{ name: 'own weight', gravity: true }], safety: 1 }
    writeFileSync(join(project, 's1', 'study.json'), JSON.stringify(study))
    await expect.poll(() => builds(project, 's1').at(-1)?.status, { timeout: SLOW }).toBe('ok')
    const solved = builds(project, 's1').at(-1)!.number
    const turned = `the part was turned since #${solved}: build again`
    const openStudy = (): Promise<void> => page.getByRole('navigation', { name: 'Project' }).getByRole('link').filter({ hasText: /^s1$/ }).click()
    const result = page.getByRole('region', { name: 'Item s1' }).getByRole('region', { name: 'Result', exact: true })

    // The panel is open, and the study has no requirement whose verdict could change: it hears of the turn by itself.
    await openStudy()
    await expect(result).toContainText('Factor', { timeout: SLOW })
    await expect(result).not.toContainText('was turned')
    await said('item_place', { item: 'bracket', position: [0, 0, 0], rotation: [90, 0, 0] })
    await expect(result).toContainText(`The part was turned since #${solved}: build again.`, { timeout: SLOW })
    await said('item_place', { item: 'bracket', position: [0, 0, 0], rotation: [0, 0, 0] })
    await expect(result).not.toContainText('was turned', { timeout: SLOW })
    expect(builds(project, 's1').at(-1)!.number).toBe(solved)

    const entry = await page.evaluate(
      async () => window.molda.brief.add(window.__moldaTest!.state().project!.id, { kind: 'requirement', scope: { on: 'item', item: 's1' }, text: 'It holds itself', check: { test: 'toolkit', toolkit: 'limite', check: 'holds', params: {} } })
    )
    await expect.poll(() => verdictOf(page, entry.id), { timeout: SLOW }).toMatch(/^Passing: /)

    // A quarter turn about x: no build, and what was solved says it is old.
    await said('item_place', { item: 'bracket', position: [0, 0, 0], rotation: [90, 0, 0] })
    await expect.poll(() => verdictOf(page, entry.id), { timeout: SLOW }).toBe(`Not checked: ${turned}`)
    expect(builds(project, 's1').at(-1)!.number).toBe(solved)
    await newSession(page)
    await turn(page, 'say what now', SLOW)
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).toContainText(`s1 (bracket): ${turned} with limite_rebuild`)

    // The panel says it too, and its Build again solves it as the part stands now.
    await openStudy()
    await expect(result).toContainText(`The part was turned since #${solved}: build again.`, { timeout: SLOW })
    await result.getByRole('button', { name: 'Build again', exact: true }).click()
    await expect.poll(() => builds(project, 's1').at(-1)!.number, { timeout: SLOW }).toBe(solved + 1)
    await expect.poll(() => verdictOf(page, entry.id), { timeout: SLOW }).toMatch(/^Passing: /)
    await expect(result).not.toContainText('was turned')

    // The agent's tool asks the same.
    expect(await said('limite_rebuild', { study: 's1' })).toContain('s1 is being built again.')
    await expect.poll(() => builds(project, 's1').at(-1)!.number, { timeout: SLOW }).toBe(solved + 2)
  } finally {
    await app.close()
  }
})

test('limite loads and is ready on its stand-in engine, and a project can switch it on', async () => {
  const project = tempProject()
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launch({ project, env: { MOLDA_LIMITE_ENGINE: ENGINE } })
  try {
    const toolkits = await toolkitList(page)
    const box = toolkits.getByRole('checkbox', { name: 'limite' })
    await box.click()
    await expect(box).toBeChecked()
    await expect(toolkits.getByRole('img', { name: 'limite, ready', exact: true })).toBeVisible()
    expect((JSON.parse(readFileSync(join(project, 'molda.json'), 'utf8')) as { toolkits: string[] }).toolkits).toEqual(['torno', 'limite'])

    await page.evaluate(() => window.molda.projects.close())
    await goToRoom(page, 'Toolkits')
    const row = page.locator('.toolkit-row[data-toolkit="limite"]')
    await expect(row.locator('.toolkit-status')).toHaveText('Ready')
    await expect.poll(() => row.locator('img.toolkit-logo').evaluate((one: HTMLImageElement) => (one.complete ? one.naturalWidth : 0))).toBe(64)
    for (const found of ['limite-kernel 0.1.0', '4.15.0', '2.21']) await expect(row).toContainText(found)
  } finally {
    await app.close()
  }
})
