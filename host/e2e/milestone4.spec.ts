// The stage 4 milestone, from an empty folder: a part is made, the stand-in agent writes its model, it builds while the
// turn waits, it shows in the Assembly, and the agent looks at it and measures it (`pnpm build` first). The engine is
// torno's stand-in, which speaks the real one's frames: no Python runs, and never the real claude.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, holds, needsToolkits, needsWebGL, newSession, openFolder, say, screen, sizeOf, status, turn } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('torno')

const STAND_IN = resolve(__dirname, '../../toolkits/torno/test/fake-kernel.mjs')
/** What the stand-in agent writes: the stand-in engine takes 3 s over it. */
const MODEL = '# stand-in: long'

/** The records of `box`'s builds on disk. */
function records(dir: string): Array<{ number: number; status: string; sources: Record<string, string> }> {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'box.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  } catch {
    return []
  }
}
const stands = (dir: string): string[] => records(dir).map(({ number, status: how }) => `${number} ${how}`)

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())

test('stage 4: a part is written, builds on save while the turn waits, is drawn, looked at and measured', async () => {
  const dir = tempProject()
  const { app, page } = await launch({ agent: true, env: { MOLDA_TORNO_KERNEL: STAND_IN, MOLDA_DEBUG: '1' } })
  const held = holds(app)
  try {
    await openFolder(page, dir)
    const call = await calls(app, page)
    const made = await call('item_new', { toolkit: 'torno', kind: 'part', id: 'box' })
    expect(made.isError).toBeFalsy()
    await expect.poll(() => stands(dir)).toEqual(['1 ok'])
    // The Assembly draws it once it is placed.
    expect((await call('item_place', { item: 'box', position: [0, 0, 0] })).isError).toBeFalsy()

    await newSession(page)
    const turns = screen(page).locator('.chat-turn')
    const asked = Date.now()
    await say(page, `write box/box.py ${MODEL}`)
    // The build the save started is in the status line, and the turn has not ended: the agent's last word is said, and
    // its Stop is waited for.
    await expect(page.locator('.status-build')).toHaveText('Building box #2')
    expect(await turns.count()).toBe(0)
    await expect(turns).toHaveCount(1)
    expect(Date.now() - asked).toBeGreaterThanOrEqual(3000)
    // Asked at once, of what MOLDA holds: the build had ended when the turn did. Nothing had to be said to hold it.
    expect((await call('builds', { item: 'box' })).content[0].text).toContain('box #2 ok')
    expect(held()).toEqual([])
    await expect(status(page)).toHaveText('Idle')
    await expect(page.locator('.status-build')).toHaveText('')

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['box'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)

    // The source of the build is in the history, under its hash.
    const hash = createHash('sha256').update(MODEL).digest('hex')
    await expect.poll(() => stands(dir)).toEqual(['1 ok', '2 ok'])
    expect(records(dir)[1].sources).toEqual({ 'box.py': hash })
    expect(readFileSync(join(dir, '.molda', 'history', 'files', hash.slice(0, 2), hash), 'utf8')).toBe(MODEL)

    const measured = await call('torno_measure', { kind: 'bbox', a: 'box/placeholder' })
    expect(measured.isError).toBeFalsy()
    expect(measured.content[0].text).toBe('bbox 20 × 20 × 20 mm, from (-10, -10, -10) to (10, 10, 10), axis-aligned box, box/placeholder')

    // What follows is drawn in 3D.
    needsWebGL((await scene(page))!.problem)
    expect((await call('select', { refs: ['box/placeholder/F1'] })).isError).toBeFalsy()
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['box/placeholder/F1'])
    const looked = await call('look', { view: 'assembly', ref: 'box/placeholder/F1' })
    expect(looked.isError).toBeFalsy()
    expect(looked.content[0]).toEqual({ type: 'text', text: 'assembly, box/placeholder/F1 framed, 1280x800.' })
    expect(looked.content[1].mimeType).toBe('image/png')
    expect(sizeOf(Buffer.from(looked.content[1].data!, 'base64'))).toEqual({ width: 1280, height: 800 })

    // A model with an error holds the turn, the last good build stays drawn, and a picture says it is stale.
    await turn(page, 'write box/box.py # stand-in: bad')
    await expect.poll(() => stands(dir)).toEqual(['1 ok', '2 ok', '3 failed'])
    const reason = 'box #3 failed: Python error in the model. Fix it, or say why it stays failed.'
    await expect.poll(held).toEqual([reason])
    const stale = await call('look', { view: 'assembly' })
    expect(stale.content[0]).toEqual({ type: 'text', text: 'assembly, 1280x800.\nStale: box (#3 failed, #2 drawn)' })
  } finally {
    await app.close()
  }
})
