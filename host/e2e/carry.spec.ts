// Refs carried to a new build in the real app, with the example toolkit (`pnpm build` first), whose `face-1` is
// `face-2` after any build and whose `face-3` has no like. No agent runs: the tools are called over MCP, as a session
// would. The window is never shown.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, openFolder } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const ORIGIN = { position: [0, 0, 0], rotation: [0, 0, 0] }

/** A project with two notes, `a` and `b`, placed at the origin and linked. */
function projectOfTwoNotes(): string {
  const dir = tempProject()
  for (const id of ['a', 'b']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\nmilk\n`)
  }
  const items = ['a', 'b'].map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: ORIGIN }))
  const links = [{ id: 'a-b', a: 'a', b: 'b', says: 'sits on' }]
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items, links }))
  return dir
}

const projectId = (page: Page): Promise<string> => page.evaluate(() => window.__moldaTest!.state().project?.id ?? '')
const entries = async (page: Page) => page.evaluate((id) => window.molda.brief.list(id), await projectId(page))
const marks = async (page: Page) => page.evaluate((id) => window.molda.marks.list(id), await projectId(page))

test('a check, a mark and the selection follow a face to the next build, and say so of one that has gone', async () => {
  const dir = projectOfTwoNotes()
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await openFolder(page, dir)
    const call = await calls(app, page)
    const verdictOf = async (id: string): Promise<string | undefined> => (await entries(page)).find((one) => one.id === id)?.verdict?.words
    await expect.poll(async () => (await call('builds', { item: 'a' })).content[0].text).toContain('#1')

    for (const face of ['face-1', 'face-3']) {
      const added = await call('entry_add', { kind: 'requirement', scope: 'a-b', text: `${face} meets b`, check: { test: 'lines-up', a: `a/${face}`, b: 'b/face' } })
      expect(added.isError).toBeFalsy()
    }
    await expect.poll(() => verdictOf('E2')).toBe('Passing, 0.00 mm')
    // A pin and a selection of the person's, as the window asks for them.
    const open = await projectId(page)
    await page.evaluate((id) => window.molda.marks.add(id, { item: 'a', anchor: { in: 'scene', ref: 'a/face-1', point: [1, 2, 2] }, note: 'here' }), open)
    expect(await page.evaluate((id) => window.molda.selection.set(id, ['a/face-1', 'a/title', 'a/face-3'], 'person'), open)).toEqual({ ok: true })

    writeFileSync(join(dir, 'a', 'note.md'), '# a\nmilk and bread\n')

    await expect.poll(async () => (await entries(page)).map((one) => one.check)).toEqual([
      { test: 'lines-up', a: 'a/face-2', b: 'b/face', mm: 0.3 },
      { test: 'lines-up', a: 'a/face-3', b: 'b/face', mm: 0.3 }
    ])
    await expect.poll(() => verdictOf('E1')).toBe('Passing, 0.00 mm')
    await expect.poll(() => verdictOf('E2')).toBe('Not checked: a/face-3 of #1 has no like in #2')
    await expect.poll(async () => (await marks(page)).map((one) => one.anchor)).toEqual([{ in: 'scene', ref: 'a/face-2', point: [1, 2, 2], of: 2 }])
    await expect.poll(() => page.evaluate(async (id) => (await window.molda.selection.get(id)).refs, open)).toEqual(['a/face-2', 'a/title'])
    const kept = JSON.parse(readFileSync(join(dir, '.molda', 'brief.json'), 'utf8')) as { entries: unknown[] }
    expect(kept.entries).toMatchObject([{ of: { 'a/face-2': 2 }, carried: { from: 1, to: 2 } }, { lost: { ref: 'a/face-3', from: 1, to: 2 } }])
  } finally {
    await app.close()
  }
})
