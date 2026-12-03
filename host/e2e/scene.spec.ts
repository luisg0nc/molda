// The shared scene in the real window: the content of items read from the project's protocol under the page's
// Content-Security-Policy, drawn with WebGL, picked by its ref map, and the example's layer over it. `pnpm build`
// first. The window is never shown, and no screenshot is taken: the specs ask the window what it drew.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { needsWebGL } from './helpers'
import { gltfPoint, inGltfSpace, square, testGlb } from '../src/test/glb'
import { launch, tempFolder, tempProject } from './launch'

/** A project with two notes, the second 60 mm along X, and a third whose folder is not there. */
function projectOfNotes(): string {
  const dir = tempProject()
  for (const id of ['todo', 'ideas']) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n`)
  }
  const note = (id: string, x = 0) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [x, 0, 0], rotation: [0, 0, 0] } })
  const items = [note('todo'), note('ideas', 60), note('gone')]
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

// Draws each card from the two files the spec put in its storage; the card `metres` says its file is in glTF's space.
const CARDS = `
import { join } from 'node:path'
export function activate(host) {
  host.items.registerKind({
    kind: 'card', name: 'Card',
    async scene(item, { project }) {
      const dir = await host.storage.dir(project, item.id)
      return { glb: join(dir, 'card.glb'), refs: join(dir, 'card.refs.json'), version: '1', ...(item.id === 'metres' ? { space: 'gltf' } : {}) }
    }
  })
}
`

/** A project of two cards at one place: the same small square, off the middle, in millimetres with Z up and in glTF's own space. */
function projectOfCards(): { project: string; toolkits: string } {
  const toolkits = tempFolder('toolkits')
  const manifest = { id: 'cards', name: 'Cards', version: '1.0.0', sdk: '^1.0.0', description: 'Two spaces', items: [{ kind: 'card', name: 'Card' }], dependsOn: [], main: 'main.mjs' }
  mkdirSync(join(toolkits, 'cards'))
  writeFileSync(join(toolkits, 'cards', 'toolkit.json'), JSON.stringify(manifest))
  writeFileSync(join(toolkits, 'cards', 'main.mjs'), CARDS)
  const project = tempProject()
  const tag = square(8, 12, 20, 10)
  const files = {
    inmm: testGlb([{ name: 'tag', mesh: 0, translation: [30, 0, 0] }], [[tag]]),
    metres: testGlb([{ name: 'tag', mesh: 0, translation: gltfPoint([30, 0, 0]) }], [[inGltfSpace(tag)]])
  }
  for (const [id, glb] of Object.entries(files)) {
    const storage = join(project, '.molda', 'cards', id, 'card.glb')
    mkdirSync(join(project, id))
    mkdirSync(dirname(storage), { recursive: true })
    writeFileSync(storage, Buffer.from(glb))
    writeFileSync(join(dirname(storage), 'card.refs.json'), JSON.stringify({ format: 1, nodes: { tag: 'tag' }, ranges: [] }))
  }
  const items = Object.keys(files).map((id) => ({ id, toolkit: 'cards', kind: 'card', folder: id, frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }))
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['cards'], items }))
  return { project, toolkits }
}

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const selection = (page: Page) => page.evaluate(() => window.molda.selection.get(window.__moldaTest!.state().project!.id))

/** The scene on show once it has read what it draws, and has painted it. It needs WebGL (`needsWebGL`). */
async function drawn(page: Page, ids: string[]): Promise<void> {
  await expect.poll(async () => (await scene(page))?.drawn).toEqual(ids)
  await expect.poll(async () => (await scene(page))?.loading).toBe(false)
  const problem = (await scene(page))!.problem
  needsWebGL(problem)
  await expect.poll(() => page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)
}

test('the Assembly draws the items at their places, and a click on a part selects it by its ref', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    const assembly = page.getByRole('region', { name: 'Assembly' })
    await drawn(page, ['todo', 'ideas'])
    await expect(assembly.getByRole('list', { name: 'Not drawn' }).getByRole('listitem')).toHaveText(['gone: Nothing to draw (The folder gone is not there)'])
    await expect(assembly).toContainText('Drag turns, right drag pans, scroll zooms')
    // The example's layer, once for each note drawn.
    await expect.poll(async () => (await scene(page))!.layers).toEqual({ todo: 1, ideas: 1 })

    for (const ref of ['todo/title', 'ideas/body']) {
      const picked = await page.evaluate((one) => {
        const at = window.__moldaTest!.point(one)!
        return window.__moldaTest!.pick(at.x, at.y)
      }, ref)
      // The middle of the sheet is under no title, which lies toward one edge.
      expect(picked?.ref).toBe(ref)
      await expect.poll(() => selection(page)).toEqual({ refs: [ref], from: 'scene' })
      await expect.poll(async () => (await scene(page))!.highlighted).toEqual([ref])
    }
    // Set by anyone else, it is drawn too.
    await page.evaluate(() => window.molda.selection.set(window.__moldaTest!.state().project!.id, ['ideas/title'], 'person'))
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['ideas/title'])
    expect(await page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)

    await assembly.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await expect.poll(() => scene(page)).toBeNull()
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

// The example's map names the sheet's front face `F2` and gives it the alias `front`.
test("an alias of the ref map lights its triangles when it is shown, and a click on them selects the alias", async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await drawn(page, ['todo', 'ideas'])
    await page.evaluate(() => window.molda.selection.set(window.__moldaTest!.state().project!.id, ['ideas/front'], 'person'))
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['ideas/front'])
    // Its middle is where a click lands: the click answers the alias, not the face's own ref.
    const picked = await page.evaluate(() => {
      const at = window.__moldaTest!.point('ideas/front')!
      return window.__moldaTest!.pick(at.x, at.y)
    })
    expect(picked?.ref).toBe('ideas/front')
    await expect.poll(() => selection(page)).toEqual({ refs: ['ideas/front'], from: 'scene' })
    await expect.poll(async () => (await scene(page))!.highlighted).toEqual(['ideas/front'])
  } finally {
    await app.close()
  }
})

test('each placed item has a switch in the Assembly, to leave it out or draw it alone, kept while the window is up', async () => {
  const { app, page } = await launch({ project: projectOfNotes() })
  try {
    const toAssembly = () => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await toAssembly()
    const assembly = page.getByRole('region', { name: 'Assembly' })
    const bar = assembly.getByRole('region', { name: 'What is drawn' })
    await drawn(page, ['todo', 'ideas'])
    await bar.getByRole('switch', { name: 'Draw todo' }).uncheck()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['ideas'])
    await bar.getByRole('button', { name: 'Draw todo only' }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])
    await expect(bar.getByRole('switch', { name: 'Draw ideas' })).not.toBeChecked()

    // It holds while the person is elsewhere.
    await assembly.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await toAssembly()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['todo'])

    await bar.getByRole('button', { name: 'Show all' }).click()
    await expect.poll(async () => (await scene(page))?.drawn.sort()).toEqual(['ideas', 'todo'])
    await expect(bar.getByRole('button', { name: 'Show all' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test("an item's 3D view draws that item alone, and again after another view; one that cannot be drawn says why", async () => {
  const dir = projectOfNotes()
  const { app, page } = await launch({ project: dir })
  try {
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'ideas', exact: true }).click()
    const item = page.getByRole('region', { name: 'Item ideas' })
    await expect(item.getByRole('tab', { name: '3D', exact: true })).toHaveAttribute('aria-selected', 'true')
    await drawn(page, ['ideas'])
    // What the note's first build wrote into its folder, read back through the project's protocol.
    expect(readdirSync(join(dir, '.molda', 'example', 'builds', 'ideas', '1')).sort()).toEqual(['note-apart.glb', 'note.glb', 'note.md', 'note.refs.json'])

    await item.getByRole('tab', { name: 'Text', exact: true }).click()
    await expect(item.getByRole('tabpanel').locator('pre')).toHaveText('# ideas\n', { useInnerText: false })
    await expect.poll(() => scene(page)).toBeNull()
    await item.getByRole('tab', { name: '3D', exact: true }).click()
    await drawn(page, ['ideas'])

    await item.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await page.getByRole('region', { name: 'Items' }).getByRole('button', { name: 'gone', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Item gone' }).getByRole('list', { name: 'Not drawn' })).toHaveText('gone: Nothing to draw (The folder gone is not there)')
  } finally {
    await app.close()
  }
})

test("content in glTF's own space is drawn and picked where the same content in millimetres with Z up is", async () => {
  const { project, toolkits } = projectOfCards()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await drawn(page, ['inmm', 'metres'])
    const middle = (ref: string) => page.evaluate((one) => window.__moldaTest!.point(one)!, ref)
    const plain = await middle('inmm/tag')
    const turned = await middle('metres/tag')
    expect(turned.x).toBeCloseTo(plain.x, 1)
    expect(turned.y).toBeCloseTo(plain.y, 1)
    // The two lie on each other, so a click there is one of them, by its own ref.
    const picked = await page.evaluate((at) => window.__moldaTest!.pick(at.x, at.y), turned)
    expect(picked?.ref).toMatch(/^(inmm|metres)\/tag$/)
  } finally {
    await app.close()
  }
})
