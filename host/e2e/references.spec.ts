// Reference items in the real window (`pnpm build` first), with the example toolkit's fixture, whose items start as
// references. A reference's switch in the Assembly begins off; a `show` of one of its refs, and the person, turn it on;
// a `look` of the Assembly names the references it drew, and the pictures MOLDA takes for itself leave them out; the
// Map card carries a "Reference" tag; and `item_new`'s `reference` and `item_reference` change what an item is. The
// agent is never run, the window is never shown, and no screenshot is taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsWebGL } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const frame = (x: number) => ({ position: [x, 0, 0], rotation: [0, 0, 0] })

function project(): string {
  const dir = tempProject()
  for (const id of ['todo', 'rig', 'room']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n`)
  }
  const items = [
    { id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: frame(0) },
    // Placed, and a reference: its switch begins off.
    { id: 'rig', toolkit: 'example', kind: 'fixture', folder: 'rig', frame: frame(100), reference: true },
    // A reference that is not placed yet.
    { id: 'room', toolkit: 'example', kind: 'fixture', folder: 'room', reference: true }
  ]
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const files = (dir: string): { items: Array<Record<string, unknown>> } => JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8'))

test('a reference is off in the Assembly until switched on, shows on the Map, and is named by a look', async () => {
  const dir = project()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    for (const id of ['todo', 'rig']) await expect.poll(async () => (await call('builds', { item: id })).content[0]!.text).toContain(`${id} #1 ok`)

    // The Map: a tag on each reference and none on the note.
    const card = (id: string) => page.getByRole('region', { name: 'Items' }).locator(`li[data-item="${id}"]`)
    await expect(card('rig').getByText('Reference', { exact: true })).toBeVisible()
    await expect(card('room').getByText('Reference', { exact: true })).toBeVisible()
    await expect(card('todo').getByText('Reference', { exact: true })).toHaveCount(0)
    // The agent is told which items are references.
    expect((await call('project', {})).content[0]!.text).toContain('- rig: Fixture of example, ready. A reference. At [100, 0, 0] mm')

    // The Assembly begins with the reference's switch off, and the one not placed is listed as that.
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    const assembly = page.getByRole('region', { name: 'Assembly' })
    const bar = assembly.getByRole('region', { name: 'What is drawn' })
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    needsWebGL((await scene(page))!.problem)
    await expect(bar.getByRole('switch', { name: 'Draw rig', exact: true })).not.toBeChecked()
    await expect(bar.getByRole('switch', { name: 'Draw todo', exact: true })).toBeChecked()
    await expect(assembly.getByRole('region', { name: 'Not placed yet' }).locator('[data-item="room"]')).toBeVisible()
    // That it began off is no switching off by the person, so there is nothing to show all of.
    await expect(bar.getByRole('button', { name: 'Show all' })).toHaveCount(0)

    // A look of it names nothing of references, and says the one that is not placed is not.
    const first = (await call('look', { view: 'assembly' })).content[0]!.text
    expect(first).toBe('assembly, 1280x800.\nNot placed, so not in the Assembly: room.')

    // A show of a part of the reference turns its switch on, and the scene draws it.
    expect((await call('show', { view: 'assembly', ref: 'rig/body' })).content[0]!.text).toContain('Showing assembly with rig/body framed.')
    await expect(bar.getByRole('switch', { name: 'Draw rig', exact: true })).toBeChecked()
    await expect.poll(async () => (await scene(page))?.drawn.sort()).toEqual(['rig', 'todo'])
    // And the look names it, as the window drew it.
    expect((await call('look', { view: 'assembly' })).content[0]!.text).toContain('References in the picture: rig.')

    // Off again by the person: now it is switched off, and the look says nothing of it.
    await bar.getByRole('switch', { name: 'Draw rig', exact: true }).uncheck()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    const off = (await call('look', { view: 'assembly' })).content[0]!.text
    expect(off).toContain('Switched off in the Assembly by the person, so not in the picture: rig.')
    expect(off).not.toContain('References in the picture')

    // That the picture the app takes for itself leaves the reference out, whatever the switch says, is held by the
    // unit test of `scenePicture` (`bare`): its file is no part of what a window can be asked.
  } finally {
    await app.close()
  }
})

test('item_new takes a `reference` over where its kind starts, and item_reference sets and clears it', async () => {
  const dir = project()
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    const call = await calls(app, page)
    const keyOf = (id: string): unknown => files(dir).items.find((one) => one.id === id)?.reference

    // The kind starts a fixture as a reference, and a note as none.
    expect((await call('item_new', { toolkit: 'example', kind: 'fixture', id: 'bench' })).content[0]!.text).toContain('It is a reference: it exists and is not made here.')
    expect(keyOf('bench')).toBe(true)
    await call('item_new', { toolkit: 'example', kind: 'note', id: 'plain' })
    expect(keyOf('plain')).toBeUndefined()
    // The argument is over the kind either way.
    await call('item_new', { toolkit: 'example', kind: 'fixture', id: 'made', reference: false })
    expect(keyOf('made')).toBeUndefined()
    expect((await call('item_new', { toolkit: 'example', kind: 'note', id: 'bought', reference: true })).content[0]!.text).toContain('It is a reference')
    expect(keyOf('bought')).toBe(true)
    // The file has no format change: `reference` is a key beside the others, and never false.
    expect(JSON.parse(readFileSync(join(dir, 'molda.json'), 'utf8')).format).toBe(1)
    expect(readFileSync(join(dir, 'molda.json'), 'utf8')).not.toContain('"reference": false')

    // item_reference clears and sets it, and the Map says so.
    const tag = page.getByRole('region', { name: 'Items' }).locator('li[data-item="bought"]').getByText('Reference', { exact: true })
    await expect(tag).toBeVisible()
    expect((await call('item_reference', { item: 'bought', reference: false })).content[0]!.text).toBe('bought is not a reference now.')
    expect(keyOf('bought')).toBeUndefined()
    await expect(tag).toHaveCount(0)
    await call('item_reference', { item: 'plain', reference: true })
    expect(keyOf('plain')).toBe(true)
    const gone = await call('item_reference', { item: 'nothing', reference: true })
    expect(gone.isError).toBe(true)
  } finally {
    await app.close()
  }
})
