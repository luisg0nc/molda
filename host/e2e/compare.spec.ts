// Compare: two builds of a part of torno, made with its stand-in engine (`pnpm build` first), shown side by side with
// what torno says changed. No Python runs, and never the real claude.
import { rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno')

const STAND_IN = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')

const compared = (page: Page) => page.evaluate(() => window.__moldaTest!.compared())

test('two builds of a part are picked in the Map, and Compare shows both with what torno says changed', async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno'], items: [], links: [] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TORNO_KERNEL: STAND_IN } })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    const built = async (number: number): Promise<void> => {
      await expect.poll(async () => (await call('builds', { item: 'box' })).content[0].text, { timeout: 15_000 }).toContain(`box #${number} ok`)
    }
    // #1 is of the empty model a new part has; #2 of the stand-in's cube.
    await built(1)
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: fine\n')
    await built(2)
    // The stand-in builds a model that says so with a second part.
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: moved\n')
    await built(3)

    const lines = 'Added lid: 6 faces, 12 edges, 8000 mm³.'
    expect((await call('compare', { item: 'box' })).content[0].text).toBe(`box, from #2 to #3:\n${lines}`)

    await page.getByRole('button', { name: 'Builds of box' }).click()
    // The newest good one and the one before are picked already.
    await expect(page.getByRole('checkbox', { name: 'Build #2 of box' })).toBeChecked()
    await expect(page.getByRole('checkbox', { name: 'Build #3 of box' })).toBeChecked()
    await page.getByRole('button', { name: 'Compare', exact: true }).click()

    const compare = page.getByRole('region', { name: 'Compare box' })
    await expect(compare.getByRole('list', { name: 'What changed' })).toHaveText(lines)
    await expect(compare.getByRole('region', { name: 'Build #2' })).toBeVisible()
    await expect(compare.getByRole('region', { name: 'Build #3' })).toBeVisible()

    await expect.poll(async () => (await compared(page)).map((one) => [one.side, one.drawn, one.loading]).sort()).toEqual([
      ['from', ['box'], false],
      ['to', ['box'], false]
    ])
    needsWebGL((await compared(page))[0].problem)
    await expect.poll(async () => (await compared(page)).every((one) => one.painted > 500)).toBe(true)

    // A build whose folder has gone is refused in words, and the rest of the window works.
    await page.getByRole('button', { name: 'Back to the map', exact: true }).click()
    expect(await compared(page)).toEqual([])
    rmSync(join(dir, '.molda', 'torno', 'builds', 'box', '1'), { recursive: true })
    const refused = await call('compare', { item: 'box', from: 1, to: 2 })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toBe('#1 is no longer kept: the newest 5 and the newest good one are')
    await page.getByRole('button', { name: 'Builds of box' }).click()
    await expect(page.getByText('(not kept)')).toBeVisible()
  } finally {
    await app.close()
  }
})
