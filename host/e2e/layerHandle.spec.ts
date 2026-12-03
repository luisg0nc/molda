// A drag of a layer's handle in the real window (`pnpm build` first): the example toolkit, with one more layer of a note
// that has a ball for a handle, over the note, and takes hold of a press on it. While it holds the pointer the
// camera stays where it is, off the view too, and no click selects; Escape and a lost pointer end it with a cancel, and
// the camera is the person's again once the button is up. The agent is never run, the window is never shown, and no
// screenshot is taken.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { needsWebGL } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

const UI = `
import { activate as example } from './ui.js'

export function activate(host) {
  example(host)
  const probes = globalThis.__moldaTest?.probes
  if (!probes) return
  probes.heard = []
  const { three } = host.scene
  // A layer is attached once in every scene that draws the item, the off-screen scene of a picture too, and the two may
  // attach in either order. So its state is kept per attach, never in one global that the last attach overwrites: the
  // switch below acts on every layer that is attached, and each leaves the set when it is detached.
  const grips = new Set()
  probes.holdsGrip = (is) => grips.forEach((hold) => hold(is))
  host.scene.layers.register('note', {
    attach(layer) {
      const knob = new three.Mesh(new three.SphereGeometry(4, 24, 16), new three.MeshBasicMaterial({ color: 0xff00ff, depthTest: false }))
      knob.position.set(0, -6, 14)
      knob.frustumCulled = false
      // Where it is on the screen, and where it is looked at from: what the scene itself tells no spec.
      knob.onBeforeRender = (renderer, _scene, camera) => {
        // A picture's scene draws the note too, with a camera and a size of its own: only the one on screen, whose
        // canvas is in the page, says where things are.
        if (!renderer.domElement.isConnected) return
        const size = renderer.getSize(new three.Vector2())
        const at = knob.getWorldPosition(new three.Vector3()).project(camera)
        probes.knob = { x: ((at.x + 1) / 2) * size.x, y: ((1 - at.y) / 2) * size.y }
        probes.eye = camera.position.toArray().map((n) => Math.round(n * 1000) / 1000)
      }
      layer.group.add(knob)
      layer.targets.add(knob)
      // A second handle, over the middle of the note, which the layer never captures.
      const grip = new three.Mesh(new three.SphereGeometry(2.5, 24, 16), new three.MeshBasicMaterial({ color: 0x00ffff, depthTest: false }))
      grip.position.set(-12, -6, 5)
      grip.frustumCulled = false
      grip.onBeforeRender = (renderer, _scene, camera) => {
        if (!renderer.domElement.isConnected) return
        const size = renderer.getSize(new three.Vector2())
        const at = grip.getWorldPosition(new three.Vector3()).project(camera)
        probes.grip = { x: ((at.x + 1) / 2) * size.x, y: ((1 - at.y) / 2) * size.y }
      }
      layer.group.add(grip)
      layer.targets.add(grip)
      const hold = (is) => void (is ? layer.targets.add(grip) : layer.targets.remove(grip))
      grips.add(hold)
      layer.onPointer((e) => {
        probes.heard.push([e.type, e.target === knob, e.ray.direction.length])
        if (e.type === 'down' && e.target === knob) e.capture()
      })
      return () => void grips.delete(hold)
    }
  })
}
`

function projectAndToolkit(): { project: string; toolkits: string } {
  const toolkits = exampleToolkitAlone()
  const manifest = join(toolkits, 'example', 'toolkit.json')
  writeFileSync(manifest, JSON.stringify({ ...(JSON.parse(readFileSync(manifest, 'utf8')) as object), ui: 'dist/handle.js' }))
  writeFileSync(join(toolkits, 'example', 'dist', 'handle.js'), UI)
  const project = tempProject()
  mkdirSync(join(project, 'todo'))
  writeFileSync(join(project, 'todo', 'note.md'), '# todo\n')
  const items = [{ id: 'todo', toolkit: 'example', kind: 'note', folder: 'todo', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }]
  writeFileSync(join(project, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return { project, toolkits }
}

type Heard = [type: string, onKnob: boolean, ray: number]
interface Probes {
  heard: Heard[]
  knob?: { x: number; y: number }
  grip?: { x: number; y: number }
  eye?: number[]
}

const probe = <K extends keyof Probes>(page: Page, key: K): Promise<Probes[K]> =>
  page.evaluate((name) => (window.__moldaTest!.probes as unknown as Record<string, unknown>)[name], key) as Promise<Probes[K]>

/** What the layer has heard since this was last asked, once the window has drawn, with each run of alike moves as one. */
async function heard(page: Page): Promise<string[]> {
  await drawn(page)
  const all = await page.evaluate(() => (window.__moldaTest!.probes as unknown as Probes).heard.splice(0))
  const said = all.map(([type, onKnob, ray]) => {
    // Each event had a ray, of three numbers.
    expect(ray).toBe(3)
    return `${type}${onKnob ? ' on the knob' : ''}`
  })
  return said.filter((one, i) => !one.startsWith('move') || one !== said[i - 1])
}

const drawn = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

const eye = async (page: Page): Promise<string> => {
  await drawn(page)
  return JSON.stringify(await probe(page, 'eye'))
}

const selected = (page: Page) => page.evaluate(async () => (await window.molda.selection.get(window.__moldaTest!.state().project!.id)).refs)

test('a captured drag of a handle holds the camera, off the view too, and Escape or a lost pointer cancels it', async () => {
  const { project, toolkits } = projectAndToolkit()
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(() => page.evaluate(() => window.__moldaTest?.scene()?.drawn ?? [])).toEqual(['todo'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)
    await expect.poll(() => probe(page, 'knob')).toBeDefined()
    const canvas = page.locator('.scene-view canvas')
    const view = (await canvas.boundingBox())!
    /** A handle's place in the page, from where it is in the view. */
    const placeOf = async (handle: 'knob' | 'grip'): Promise<{ x: number; y: number }> => {
      await drawn(page)
      const at = (await probe(page, handle))!
      expect(at.x).toBeGreaterThan(0)
      expect(at.x).toBeLessThan(view.width)
      expect(at.y).toBeGreaterThan(0)
      expect(at.y).toBeLessThan(view.height)
      return { x: view.x + at.x, y: view.y + at.y }
    }
    const knob = () => placeOf('knob')
    const holdsGrip = (is: boolean): Promise<void> =>
      page.evaluate((value) => (window.__moldaTest!.probes as unknown as { holdsGrip(is: boolean): void }).holdsGrip(value), is)
    /** A drag over nothing, which turns the view: the camera is the person's. */
    const turns = async (): Promise<void> => {
      const before = await eye(page)
      // Left of the camera's controls, which have the view's top right corner.
      await page.mouse.move(view.x + view.width - 260, view.y + 90)
      await page.mouse.down()
      await page.mouse.move(view.x + view.width - 200, view.y + 110, { steps: 4 })
      await page.mouse.up()
      await expect.poll(() => eye(page)).not.toBe(before)
      expect((await heard(page)).filter((one) => one.includes('knob'))).toEqual([])
    }

    // So that what is below means something.
    await turns()

    // A drag from the knob, across the view and out of it, over the chat, and let go there.
    let from = await knob()
    await page.mouse.move(from.x, from.y)
    expect(await heard(page)).toEqual(['move on the knob'])
    const still = await eye(page)
    await page.mouse.down()
    await page.mouse.move(from.x + 90, from.y - 70, { steps: 5 })
    await page.mouse.move(view.x + view.width + 120, from.y, { steps: 5 })
    await page.mouse.wheel(0, -400)
    await page.mouse.up()
    const dragged = await heard(page)
    expect(dragged[0]).toBe('down on the knob')
    expect(dragged.filter((one) => !one.startsWith('move'))).toEqual(['down on the knob', 'up'])
    // Off the view the layer still heard the moves. Once it is let go there, it hears that the pointer went.
    const up = dragged.indexOf('up')
    expect(dragged[up - 1]).toBe('move')
    expect(dragged.slice(up + 1)).toEqual(['move'])
    expect(await eye(page)).toBe(still)
    await turns()

    // Escape ends the drag: the layer hears cancel and no up, and the camera is held until the button is let go.
    from = await knob()
    await page.mouse.move(from.x, from.y)
    await heard(page)
    const held = await eye(page)
    await page.mouse.down()
    await page.mouse.move(from.x + 30, from.y, { steps: 3 })
    await page.keyboard.press('Escape')
    expect((await heard(page)).filter((one) => !one.startsWith('move'))).toEqual(['down on the knob', 'cancel'])
    await page.mouse.move(from.x + 80, from.y + 40, { steps: 5 })
    await page.mouse.up()
    expect((await heard(page)).filter((one) => !one.startsWith('move'))).toEqual([])
    expect(await eye(page)).toBe(held)
    await turns()

    // A click on the knob that is captured selects nothing, though what is behind it may be the note.
    from = await knob()
    await page.mouse.click(from.x, from.y)
    expect((await heard(page)).filter((one) => !one.startsWith('move'))).toEqual(['down on the knob', 'up on the knob'])
    expect(await selected(page)).toEqual([])

    // Nor does a click on a handle that is not captured, with the note behind it: it places no pin either.
    const onGrip = await placeOf('grip')
    const pins = () => page.evaluate(async () => (await window.molda.marks.list(window.__moldaTest!.state().project!.id)).length)
    const pin = page.getByRole('region', { name: 'Assembly' }).getByRole('button', { name: 'Pin', exact: true })
    await page.mouse.click(onGrip.x, onGrip.y)
    await heard(page)
    expect(await selected(page)).toEqual([])
    await pin.click()
    await page.mouse.click(onGrip.x, onGrip.y)
    await heard(page)
    expect(await pins()).toBe(0)
    // The same two clicks once it is no handle: the note behind it takes the pin, and then is selected.
    await holdsGrip(false)
    await page.mouse.click(onGrip.x, onGrip.y)
    await expect.poll(pins).toBe(1)
    if ((await pin.getAttribute('aria-pressed')) === 'true') await pin.click()
    await expect(pin).toHaveAttribute('aria-pressed', 'false')
    await page.mouse.click(onGrip.x, onGrip.y)
    await expect.poll(async () => (await selected(page)).length).toBe(1)
    await holdsGrip(true)

    // The window loses the pointer: it loses the focus, the system takes the pointer, or a release is never heard.
    const losses: Array<[string, () => Promise<unknown>]> = [
      ['the focus', () => page.evaluate(() => void window.dispatchEvent(new Event('blur')))],
      ['a cancel of the system', () => canvas.evaluate((el) => void el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true })))],
      ['a release never heard', () => canvas.evaluate((el) => void el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 0, bubbles: true })))]
    ]
    for (const [loss, lose] of losses) {
      from = await knob()
      await page.mouse.move(from.x, from.y)
      await heard(page)
      await page.mouse.down()
      await lose()
      expect((await heard(page)).filter((one) => !one.startsWith('move')), loss).toEqual(['down on the knob', 'cancel'])
      await page.mouse.up()
      expect((await heard(page)).filter((one) => !one.startsWith('move')), loss).toEqual([])
      await turns()
    }
  } finally {
    await app.close()
  }
})
