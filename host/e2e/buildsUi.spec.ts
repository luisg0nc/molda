// What a toolkit's UI hears of builds, in the real window: `UiHost.builds.on` says what the toolkit's own main side is
// told, and a layer is told the build to draw. A fixture toolkit writes down both. `pnpm build` first. The window is
// never shown, and no WebGL is needed: a scene attaches its layers with or without it.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

// What the item's text file says is what a build comes to: `fail` fails it, `slow` makes it take a while. A good one
// draws a glTF of one node, since a scene attaches a layer to an item it has content of.
const MAIN = `
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

function glb() {
  const text = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'lid' }] })
  const json = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4, ' '))
  const head = Buffer.alloc(20)
  head.write('glTF', 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + json.length, 8)
  head.writeUInt32LE(json.length, 12)
  head.write('JSON', 16)
  return Buffer.concat([head, json])
}

export function activate(host) {
  host.items.registerKind({
    kind: 'card', name: 'Card', sources: ['*.txt'],
    build: async (item, { number, out, progress }) => {
      const said = await readFile(join(item.dir, 'card.txt'), 'utf8')
      progress('pressing', 0.5)
      if (said.includes('slow')) await new Promise((done) => setTimeout(done, 1500))
      if (said.includes('fail')) return { ok: false, verdict: 'the card says fail' }
      const files = { glb: join(out, 'card.glb'), refs: join(out, 'card.refs.json') }
      await writeFile(files.glb, glb())
      await writeFile(files.refs, JSON.stringify({ format: 1, nodes: { lid: 'lid' }, ranges: [] }))
      return { ok: true, verdict: 'Made the card.', scene: { ...files, version: String(number) } }
    }
  })
  host.tools.register({
    name: 'state', description: 'How the card stands.', input: {},
    run: async (_input, { project }) => ({ text: JSON.stringify(host.builds.state(project, 'box')) })
  })
}
`

const UI = `
export function activate(host) {
  const ears = { states: [], layer: [], listen: () => void host.builds.on('box', (state) => ears.states.push(state)) }
  if (globalThis.__moldaTest?.probes) globalThis.__moldaTest.probes.ears = ears
  let scenes = 0
  host.scene.layers.register('card', {
    attach(layer, ctx) {
      const n = ++scenes
      ears.layer.push({ n, attached: ctx.build })
      ctx.onBuild((build) => ears.layer.push({ n, onBuild: build, now: ctx.build }))
      return () => {}
    }
  })
}
`

function written(root: string, files: Record<string, string>): string {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), data)
  }
  return root
}

interface Heard {
  states: Array<{ status: string; number: number | null; progress?: { line: string } }>
  /** What each layer, one to a scene, was told: `n` counts the scenes. */
  layer: Array<{ n: number; attached?: unknown; onBuild?: unknown; now?: unknown }>
}

const heard = (page: Page): Promise<Heard> =>
  page.evaluate(() => {
    const { states, layer } = (window.__moldaTest!.probes as unknown as { ears: Heard }).ears
    return { states, layer }
  })

test("a toolkit's UI hears how an item's builds stand as its main side is told, and its layer the build to draw", async () => {
  const toolkits = written(tempFolder('toolkits'), {
    'press/toolkit.json': JSON.stringify({
      id: 'press', name: 'Press', version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', dependsOn: [], main: 'main.mjs', ui: 'ui.mjs',
      items: [{ kind: 'card', name: 'Card' }], views: [], panels: []
    }),
    'press/main.mjs': MAIN,
    'press/ui.mjs': UI
  })
  const project = tempProject()
  const items = [{ id: 'box', toolkit: 'press', kind: 'card', folder: 'box', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }]
  written(project, { 'box/card.txt': 'one', 'molda.json': JSON.stringify({ format: 1, name: 'lamp', toolkits: ['press'], items }) })
  const save = (text: string): void => writeFileSync(join(project, 'box', 'card.txt'), text)
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await expect.poll(() => page.evaluate(() => (window.__moldaTest?.probes as { ears?: unknown } | undefined)?.ears !== undefined)).toBe(true)
    const call = await calls(app, page)
    const main = async (): Promise<unknown> => JSON.parse((await call('press_state', {})).content[0]!.text!)
    await expect.poll(main).toMatchObject({ status: 'ok', number: 1 })
    const last = async (): Promise<unknown> => (await heard(page)).states.at(-1)

    await page.evaluate(() => (window.__moldaTest!.probes as unknown as { ears: { listen(): void } }).ears.listen())
    await expect.poll(async () => (await heard(page)).states.length).toBe(1)
    expect(await last()).toEqual(await main())

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link').filter({ hasText: /^box$/ }).click()
    await expect.poll(async () => (await heard(page)).layer).toContainEqual({ n: expect.any(Number), attached: { number: 1 } })
    /** What `onBuild` has told, of whichever scene's layer. */
    const changes = async (): Promise<Heard['layer']> => (await heard(page)).layer.filter((one) => 'onBuild' in one)

    save('slow')
    await expect.poll(last).toMatchObject({ status: 'building', number: 2, progress: { line: 'pressing' } })
    expect(await last()).toEqual(await main())
    await expect.poll(last).toMatchObject({ status: 'ok', number: 2 })
    expect(await last()).toEqual(await main())
    // Pending while the save settled, which is before any build ran.
    expect((await heard(page)).states.map((one) => `${one.status} ${one.number}`)).toContain('pending 2')
    // The window's layer alone is told: those of the pictures MOLDA takes after a build keep the one they began with.
    await expect.poll(changes).toEqual([{ n: expect.any(Number), onBuild: { number: 2 }, now: { number: 2 } }])

    // A build that fails leaves the newest good one to draw.
    save('fail')
    await expect.poll(last).toMatchObject({ status: 'failed', number: 3 })
    expect(await last()).toEqual(await main())
    expect(await changes()).toHaveLength(1)
  } finally {
    await app.close()
  }
})
