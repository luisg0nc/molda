// A board in the shared scene beside a part of another toolkit (`pnpm build` first): drawn from KiCad's own model, in
// metres with Y up, and picked by its designators, with no code written for the two to stand together. Both engines are
// the toolkits' stand-ins: no Python or KiCad runs, and never the real claude. The board's model is the one KiCad 10
// wrote of pino's reference board.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL, newSession, turn } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno', 'pino')

const STAND_INS = {
  MOLDA_TORNO_KERNEL: resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs'),
  MOLDA_PINO_KERNEL: resolve(__dirname, '../../toolkits/pino/test/fake-engine.mjs')
}

/** The number and status of the item's newest build on disk. */
function newest(dir: string, item: string): string {
  try {
    const last = readFileSync(join(dir, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n').at(-1)!
    const { number, status } = JSON.parse(last) as { number: number; status: string }
    return `${number} ${status}`
  } catch {
    return 'none'
  }
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const selection = (page: Page) => page.evaluate(() => window.molda.selection.get(window.__moldaTest!.state().project!.id))

test('a board and a part are drawn together in the Assembly, and the board is picked by its designators', async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno', 'pino'], items: [], links: [] }))
  const { app, page } = await launch({ agent: true, project: dir, env: STAND_INS })
  try {
    const call = await calls(app, page)
    expect((await call('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })).isError).toBeFalsy()
    expect((await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })).isError).toBeFalsy()
    await expect.poll(() => [newest(dir, 'ctl'), newest(dir, 'box')]).toEqual(['1 ok', '1 ok'])
    // Both are empty until written, and in the Assembly only once placed.
    writeFileSync(join(dir, 'ctl', 'board.py'), '# the reference board\n')
    writeFileSync(join(dir, 'box', 'box.py'), '# stand-in: fine\n')
    await expect.poll(() => [newest(dir, 'ctl'), newest(dir, 'box')]).toEqual(['2 ok', '2 ok'])
    for (const item of ['ctl', 'box']) expect((await call('item_place', { item, position: [0, 0, 0] })).isError).toBeFalsy()

    // A pin on a part stands at the middle of what is drawn of it, in the board's own millimetres, Z up: D1 is where
    // the build's placement.json has it, on the board's top face.
    const pinned = await call('mark_add', { ref: 'ctl/D1', note: 'which way round' })
    expect(pinned.content[0].text).toContain('a pin at [24.6, 15.25, 2.145] mm in the frame of ctl.')
    const board = await call('mark_add', { ref: 'ctl/board', note: 'the whole of it' })
    expect(board.content[0].text).toMatch(/a pin at \[-?0(\.\d+)?, -?0(\.\d+)?, /)

    // A part of the circuit and a net are known by name; what the build does not have is refused.
    expect((await call('select', { refs: ['ctl/U2', 'ctl/net:VBUS', 'ctl/U2.1'] })).isError).toBeFalsy()
    for (const ref of ['ctl/U99', 'ctl/U2.99', 'ctl/net:NOPE']) {
      const refused = await call('show', { view: 'assembly', ref })
      expect(refused.content[0].text).toContain(`${ref} is not one of ctl's.`)
    }

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['ctl', 'box'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)
    needsWebGL((await scene(page))!.problem)
    await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)

    // A click on a footprint selects it by its designator. SW1 stands at the board's left edge, clear of the cube.
    const picked = await page.evaluate(() => {
      const at = window.__moldaTest!.point('ctl/SW1')!
      return window.__moldaTest!.pick(at.x, at.y)
    })
    expect(picked?.ref).toBe('ctl/SW1')
    await expect.poll(() => selection(page)).toEqual({ refs: ['ctl/SW1'], from: 'scene' })
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['ctl/SW1'])
    expect((await call('show', { view: 'assembly', ref: 'ctl/D1' })).isError).toBeFalsy()

    // What board.py names lasts: the selection stays when a new build is drawn.
    await newSession(page)
    await turn(page, 'write ctl/board.py # the same board, saved again')
    await expect.poll(() => newest(dir, 'ctl')).toBe('3 ok')
    await expect.poll(async () => (await scene(page))!.loading).toBe(false)
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['ctl/SW1'])
    expect(await selection(page)).toEqual({ refs: ['ctl/SW1'], from: 'scene' })
    expect((await scene(page))!.drawn).toEqual(['ctl', 'box'])
  } finally {
    await app.close()
  }
})
