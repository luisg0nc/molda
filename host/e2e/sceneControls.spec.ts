// Scene controls in the real window, with a toolkit written for it (`pnpm build` first): what a picture with a clip
// leaves out, what a pick answers on what is cut or drawn moved, and a toolkit's show, with its pill, its chip and both
// ways back. The agent is never run: the toolkit's tools are called on the MCP server. The window is never shown, and
// no screenshot is taken: what is read is the PNG a tool answers and what the window says it draws.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { square, testGlb } from '../src/test/glb'
import { calls, needsWebGL } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const MAIN = `
import { join } from 'node:path'
export function activate(host) {
  host.items.registerKind({
    kind: 'card', name: 'Card',
    async scene(item, { project }) {
      const dir = await host.storage.dir(project, item.id)
      return { glb: join(dir, 'card.glb'), refs: join(dir, 'card.refs.json'), version: '1' }
    }
  })
  host.tools.register({
    name: 'picture', description: 'A picture of the Assembly.', input: {},
    run: async (_input, { project }) => {
      const picture = await host.scene.look(project, { view: 'assembly' })
      return { text: 'plain', images: [{ data: picture.data, mimeType: picture.mimeType }] }
    }
  })
  host.tools.register({
    name: 'cut_picture', description: 'The same, cut at z 5.', input: {},
    run: async (_input, { project }) => {
      const picture = await host.scene.look(project, { view: 'assembly', controls: { card: { clip: { at: [0, 0, 5], normal: [0, 0, 1] } } } })
      return { text: picture.width + 'x' + picture.height, images: [{ data: picture.data, mimeType: picture.mimeType }] }
    }
  })
  host.tools.register({
    name: 'show_cut', description: 'Shows the Assembly, cut at z 5.', input: {},
    run: async (_input, { project }) => {
      await host.scene.show(project, { view: 'assembly', controls: { card: { clip: { at: [0, 0, 5], normal: [0, 0, 1] } } } })
      return { text: 'Shown.' }
    }
  })
  host.ui.handle('show.outside', async (_body, { project }) => {
    try {
      await host.scene.show(project, { view: 'assembly', controls: { card: { hidden: ['card/low'] } } })
      return 'shown'
    } catch (e) {
      return e.message
    }
  })
}
`

// A square over the card, in a colour of its own, which no control of the card's is to touch. The probes are for the spec.
const UI = `
export function activate(host) {
  const { three } = host.scene
  host.scene.layers.register('card', {
    attach(layer) {
      const shape = new three.PlaneGeometry(8, 8)
      const paint = new three.MeshBasicMaterial({ color: 0xff00ff, side: three.DoubleSide, toneMapped: false })
      const mesh = new three.Mesh(shape, paint)
      mesh.position.set(0, 20, 20)
      layer.group.add(mesh)
      layer.redraw()
      return () => (layer.group.remove(mesh), shape.dispose(), paint.dispose())
    }
  })
  const probes = globalThis.__moldaTest?.probes
  if (probes) {
    probes.cards = {
      get: (item) => host.scene.controls.get(item),
      set: (item, change) => host.scene.controls.set(item, change),
      showOutside: () => host.call('show.outside')
    }
  }
}
`

const NONE = { clip: null, offsets: {}, hidden: [] }
const AT_5 = { at: [0, 0, 5], normal: [0, 0, 1] }

/** A project with one card: two squares of a size side by side, one at z 0 and one, to its right, at z 10. */
function projectOfCard(): { project: string; toolkits: string } {
  const toolkits = tempFolder('toolkits')
  const manifest = {
    id: 'cards', name: 'Cards', version: '1.0.0', sdk: '^1.0.0', description: 'A card to cut', dependsOn: [], main: 'main.mjs', ui: 'ui.mjs',
    items: [{ kind: 'card', name: 'Card' }], views: [], panels: []
  }
  mkdirSync(join(toolkits, 'cards'))
  writeFileSync(join(toolkits, 'cards', 'toolkit.json'), JSON.stringify(manifest))
  writeFileSync(join(toolkits, 'cards', 'main.mjs'), MAIN)
  writeFileSync(join(toolkits, 'cards', 'ui.mjs'), UI)
  const project = tempProject()
  const storage = join(project, '.molda', 'cards', 'card', 'card.glb')
  mkdirSync(join(project, 'card'))
  mkdirSync(dirname(storage), { recursive: true })
  writeFileSync(storage, Buffer.from(testGlb([{ name: 'low', mesh: 0 }, { name: 'high', mesh: 1 }], [[square(20, 0, -20)], [square(20, 10, 20)]])))
  writeFileSync(join(dirname(storage), 'card.refs.json'), JSON.stringify({ format: 1, nodes: { low: 'low', high: 'high' }, ranges: [] }))
  const items = [{ id: 'card', toolkit: 'cards', kind: 'card', folder: 'card', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }]
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['cards'], items }))
  return { project, toolkits }
}

type Probes = {
  cards: { get(item: string): unknown; set(item: string, change: object): void; showOutside(): Promise<string> }
}
const probe = <T>(page: Page, run: (cards: Probes['cards'], arg: never) => T | Promise<T>, arg?: unknown): Promise<T> =>
  page.evaluate(
    ([source, given]) => (new Function(`return (${source as string})`)() as typeof run)((window.__moldaTest!.probes as unknown as Probes).cards, given as never),
    [run.toString(), arg] as const
  ) as Promise<T>

async function launched(): Promise<{ app: ElectronApplication; page: Page }> {
  const { project, toolkits } = projectOfCard()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  await expect.poll(() => page.evaluate(() => (window.__moldaTest?.probes as { cards?: unknown } | undefined)?.cards !== undefined)).toBe(true)
  return { app, page }
}

interface Painted {
  count: number
  /** Where their middle is, across the picture. */
  x: number
}

/** The pixels of a PNG that are drawn on, decoded by the window: the layer's own colour apart from the card's. */
const paintedIn = (page: Page, base64: string): Promise<{ card: Painted; layer: Painted }> =>
  page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const on = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    on.drawImage(bitmap, 0, 0)
    const pixels = on.getImageData(0, 0, bitmap.width, bitmap.height).data
    const sums = { card: { count: 0, x: 0 }, layer: { count: 0, x: 0 } }
    const far = (i: number, [r, g, b]: ArrayLike<number> & Iterable<number>): number =>
      Math.abs(pixels[i]! - r!) + Math.abs(pixels[i + 1]! - g!) + Math.abs(pixels[i + 2]! - b!)
    const ground = [pixels[0]!, pixels[1]!, pixels[2]!]
    for (let i = 0; i < pixels.length; i += 4) {
      if (far(i, ground) < 12) continue
      const into = far(i, [255, 0, 255]) < 60 ? sums.layer : sums.card
      into.count++
      into.x += (i / 4) % bitmap.width
    }
    for (const one of Object.values(sums)) one.x /= one.count || 1
    return sums
  }, base64)

test('a picture with a clip leaves out what is above it, draws the layer whole, and leaves the window as it was', async () => {
  const { app, page } = await launched()
  try {
    needsWebGL(await page.evaluate(() => (document.createElement('canvas').getContext('webgl2') === null ? 'the page gets no webgl2 context' : null)))
    const call = await calls(app, page)
    // The window's own: its high square hidden. Neither picture draws that.
    await probe(page, (cards) => cards.set('card', { hidden: ['card/high'] }))

    const plain = await call('cards_picture', {})
    expect(plain.isError).toBeFalsy()
    const whole = await paintedIn(page, plain.content[1]!.data!)
    const answered = await call('cards_cut_picture', {})
    expect(answered.content[0]).toEqual({ type: 'text', text: '1280x800' })
    const cut = await paintedIn(page, answered.content[1]!.data!)

    expect(whole.card.count).toBeGreaterThan(2000)
    // One square of the two is left, the one to the left, below the plane.
    expect(cut.card.count / whole.card.count).toBeGreaterThan(0.3)
    expect(cut.card.count / whole.card.count).toBeLessThan(0.7)
    expect(cut.card.x).toBeLessThan(whole.card.x - 20)
    // The layer's square is above the plane too, and is drawn as it was.
    expect(whole.layer.count).toBeGreaterThan(100)
    expect(cut.layer).toEqual(whole.layer)

    expect(await probe(page, (cards) => cards.get('card'))).toEqual({ ...NONE, hidden: ['card/high'] })
  } finally {
    await app.close()
  }
})

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
/** What a click at the middle of a ref, as it is drawn now, would pick. */
const pickAt = (page: Page, at: { x: number; y: number }) => page.evaluate(({ x, y }) => window.__moldaTest!.pick(x, y), at)
const pointOf = async (page: Page, ref: string) => (await page.evaluate((one) => window.__moldaTest!.point(one), ref))!

test('on the screen, a pick hits nothing where the content is cut, and answers what is drawn moved where it was built', async () => {
  const { app, page } = await launched()
  try {
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['card'])
    await expect.poll(async () => (await scene(page))?.loading).toBe(false)
    needsWebGL((await scene(page))!.problem)
    const high = await pointOf(page, 'card/high')
    const low = await pointOf(page, 'card/low')
    const asBuilt = (await pickAt(page, low))!
    expect(asBuilt.ref).toBe('card/low')

    await probe(page, (cards, clip) => cards.set('card', { clip }), AT_5)
    expect(await pickAt(page, high)).toEqual({ ref: null, item: null, point: null })
    expect((await pickAt(page, low))!.ref).toBe('card/low')

    await probe(page, (cards) => cards.set('card', { clip: null, offsets: { 'card/low': [10, 0, 0] } }))
    const moved = await pointOf(page, 'card/low')
    expect(moved.x).toBeGreaterThan(low.x + 10)
    const picked = (await pickAt(page, moved))!
    expect(picked.ref).toBe('card/low')
    picked.point!.forEach((n, i) => expect(n).toBeCloseTo(asBuilt.point![i]!, 0))
    // The window still paints with what it was given.
    expect(await page.evaluate(() => window.__moldaTest!.painted())).toBeGreaterThan(500)
  } finally {
    await app.close()
  }
})

test("a toolkit's show is for a call of the session: inside one it cuts the window's view, which Clear and Back to my view undo", async () => {
  const { app, page } = await launched()
  try {
    const call = await calls(app, page)
    const items = page.getByRole('region', { name: 'Items' })
    const assembly = page.getByRole('region', { name: 'Assembly' })
    const pill = page.locator('.show-pill')
    const chip = page.getByRole('list', { name: 'Scene controls' })

    expect(await probe(page, (cards) => cards.showOutside())).toBe('scene.show is for a tool call of the session: cards has none running.')
    expect(await probe(page, (cards) => cards.get('card'))).toEqual(NONE)
    await expect(items).toBeVisible()
    await expect(pill).toHaveCount(0)

    expect(await call('cards_show_cut', {})).toMatchObject({ content: [{ text: 'Shown.' }] })
    await expect(assembly).toBeVisible()
    await expect(pill).toContainText('Claude is showing assembly')
    await expect(chip.getByRole('listitem')).toHaveText(['Cut in cardClear'])
    expect(await probe(page, (cards) => cards.get('card'))).toEqual({ ...NONE, clip: AT_5 })

    await chip.getByRole('button', { name: 'Clear the cut of card', exact: true }).click()
    await expect(chip).toHaveCount(0)
    expect(await probe(page, (cards) => cards.get('card'))).toEqual(NONE)
    await pill.getByRole('button', { name: 'Back to my view', exact: true }).click()
    await expect(items).toBeVisible()

    // The person had hidden one square. What is shown takes its place, and the way back puts theirs again.
    await probe(page, (cards) => cards.set('card', { hidden: ['card/low'] }))
    await call('cards_show_cut', {})
    await expect(chip.getByRole('listitem')).toHaveText(['Cut in cardClear'])
    await pill.getByRole('button', { name: 'Back to my view', exact: true }).click()
    await expect(items).toBeVisible()
    expect(await probe(page, (cards) => cards.get('card'))).toEqual({ ...NONE, hidden: ['card/low'] })
    // And their scene says so, with the same way to take it off.
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect(chip.getByRole('listitem')).toHaveText(['Hidden in cardShow all'])

    // Each chip says one thing and takes that alone off: Clear of the cut keeps what is hidden and moved apart.
    await probe(page, (cards) => cards.set('card', { clip: { at: [0, 0, 5], normal: [0, 0, 1] }, offsets: { 'card/high': [0, 0, 4] } }))
    await expect(chip.getByRole('listitem')).toHaveText(['Hidden in cardShow all', 'Cut in cardClear', 'Moved apart in cardClear'])
    await chip.getByRole('button', { name: 'Clear the cut of card', exact: true }).click()
    await expect(chip.getByRole('listitem')).toHaveText(['Hidden in cardShow all', 'Moved apart in cardClear'])
    expect(await probe(page, (cards) => cards.get('card'))).toEqual({ clip: null, offsets: { 'card/high': [0, 0, 4] }, hidden: ['card/low'] })
    await chip.getByRole('button', { name: 'Show all that is hidden in card', exact: true }).click()
    await expect(chip.getByRole('listitem')).toHaveText(['Moved apart in cardClear'])
    expect(await probe(page, (cards) => cards.get('card'))).toEqual({ ...NONE, offsets: { 'card/high': [0, 0, 4] } })
  } finally {
    await app.close()
  }
})
