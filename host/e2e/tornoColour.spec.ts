// A coloured part in the real window (`pnpm build` first): what is selected is still drawn in the accent over it, a
// follower's content lies over it by the depth offset and is highlighted a step past that, and one that covers it stands
// in its place. The part is torno's, on its stand-in engine, which draws its cube red. The follower is a limite study of
// it, in a copy of that toolkit with a few lines over its main side: its content is the same cube in blue, a hair inside
// the part's, and it covers only when its study.json says so. What is drawn is read off the pictures the
// agent's `look` takes. No Python runs, the agent is never run, the window is never shown, and no screenshot is taken.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, needsWebGL } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

needsToolkits('torno', 'limite')

const TOOLKITS = resolve(__dirname, '../../toolkits')
const TORNO_ENGINE = join(TOOLKITS, 'torno', 'test', 'fake-kernel.mjs')
const LIMITE_ENGINE = join(TOOLKITS, 'limite', 'test', 'fake-engine.mjs')
const SLOW = 30_000

/**
 * How far inside the part's cube the follower's is, of its size: a thousandth of a millimetre. Without the depth offset
 * the part is the one seen there, and with it the follower. In the very same place the follower would be seen anyway,
 * being drawn last.
 */
const INSIDE = 0.0001

/** The cube's `.glb` with its faces blue, a hair inside the part's. */
function blueCube(): Buffer {
  const glb = readFileSync(join(TOOLKITS, 'torno', 'test', 'placeholder.glb'))
  const length = glb.readUInt32LE(12)
  const document = JSON.parse(glb.toString('utf8', 20, 20 + length)) as { nodes: Array<{ scale?: number[] }>; materials: Array<{ pbrMetallicRoughness: { baseColorFactor: number[] } }> }
  // The faces' material: the edges' comes first.
  document.materials[1].pbrMetallicRoughness.baseColorFactor = [0.016, 0.06, 0.6, 1]
  document.nodes[0].scale = [1 - INSIDE, 1 - INSIDE, 1 - INSIDE]
  const text = Buffer.from(JSON.stringify(document))
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')])
  const rest = glb.subarray(20 + length)
  const head = Buffer.from(glb.subarray(0, 20))
  head.writeUInt32LE(20 + json.length + rest.length, 8)
  head.writeUInt32LE(json.length, 12)
  return Buffer.concat([head, json, rest])
}

const wrapper = (cube: string, refs: string): string => `
const limite = require('./main.js')
const { copyFileSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

module.exports = {
  ...limite,
  activate(host) {
    const registerKind = (kind) =>
      host.items.registerKind({
        ...kind,
        build: async (item, ctx) => {
          const answer = await kind.build(item, ctx)
          if (!answer.ok || !answer.scene) return answer
          const glb = join(ctx.out, 'follower.glb')
          const refs = join(ctx.out, 'follower.refs.json')
          copyFileSync(${JSON.stringify(cube)}, glb)
          copyFileSync(${JSON.stringify(refs)}, refs)
          const covers = JSON.parse(readFileSync(join(item.dir, 'study.json'), 'utf8')).note === 'cover'
          return { ...answer, scene: { glb, refs, version: String(ctx.number), ...(covers ? { covers: true } : {}) } }
        }
      })
    return limite.activate({ ...host, items: { ...host.items, registerKind } })
  }
}
`

/** A folder of toolkits with torno as built and limite under the lines above. */
function toolkits(): string {
  const folder = tempFolder('toolkits')
  for (const id of ['torno', 'limite']) {
    const copy = join(folder, id)
    mkdirSync(copy)
    for (const part of ['toolkit.json', 'dist', 'skill', 'icons']) cpSync(join(TOOLKITS, id, part), join(copy, part), { recursive: true, filter: (from) => basename(from) !== 'node_modules' })
    mkdirSync(join(copy, 'engine'))
  }
  const cube = join(folder, 'blue.glb')
  writeFileSync(cube, blueCube())
  const manifest = join(folder, 'limite', 'toolkit.json')
  writeFileSync(manifest, JSON.stringify({ ...(JSON.parse(readFileSync(manifest, 'utf8')) as object), main: 'dist/probe.js' }))
  // The follower's ref map: its face +Z, the cube's last two triangles, is a ref the study's kind knows.
  const refs = join(folder, 'blue.refs.json')
  writeFileSync(refs, JSON.stringify({ format: 1, nodes: {}, ranges: [{ node: 'placeholder', from: 10, to: 12, ref: 'stress' }] }))
  writeFileSync(join(folder, 'limite', 'dist', 'probe.js'), wrapper(cube, refs))
  return folder
}

interface Seen {
  red: number
  blue: number
  yellow: number
}

/** How many pixels of a picture are the part's red, the follower's blue and the accent's yellow, as lit. */
const coloursOf = (page: Page, png: string): Promise<Seen> =>
  page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const picture = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const pen = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!
    pen.drawImage(picture, 0, 0)
    const { data: pixels } = pen.getImageData(0, 0, picture.width, picture.height)
    const seen = { red: 0, blue: 0, yellow: 0 }
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]]
      if (r > 60 && g < r * 0.5 && b < r * 0.5) seen.red++
      else if (b > 60 && r < b * 0.5 && g < b * 0.75) seen.blue++
      else if (r > 90 && g > r * 0.65 && b < g * 0.45) seen.yellow++
    }
    return seen
  }, png)

/** A face of the cube, or a few stray pixels of one along an edge: the picture's cube is tens of thousands. */
const MUCH = 1500
const NONE = 60

test('over a coloured part, the highlight, a follower and a follower that covers are each drawn as they should be', async () => {
  test.setTimeout(180_000)
  const dir = tempProject()
  mkdirSync(join(dir, 'bracket'))
  writeFileSync(join(dir, 'bracket', 'bracket.py'), '# stand-in: fine\n# stand-in-colour: #cc2222\n')
  writeFileSync(join(dir, 'bracket', 'making.json'), JSON.stringify({ format: 1, process: 'machined', material: 'PETG' }))
  const bracket = { id: 'bracket', toolkit: 'torno', kind: 'part', folder: 'bracket', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['torno', 'limite'], items: [bracket], links: [] }))
  const { app, page } = await launch({ project: dir, env: { MOLDA_TOOLKITS: toolkits(), MOLDA_TORNO_KERNEL: TORNO_ENGINE, MOLDA_LIMITE_ENGINE: LIMITE_ENGINE } })
  try {
    const call = await calls(app, page)
    const newest = (item: string): string => {
      try {
        const last = readFileSync(join(dir, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n').at(-1)!
        const record = JSON.parse(last) as { number: number; status: string }
        return `${record.number} ${record.status}`
      } catch {
        return 'none'
      }
    }
    await expect.poll(() => newest('bracket'), { timeout: SLOW }).toBe('1 ok')
    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Assembly', exact: true }).click()
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.drawn, { timeout: SLOW }).toEqual(['bracket'])
    needsWebGL((await page.evaluate(() => window.__moldaTest!.scene()))!.problem)

    const look = async (): Promise<Seen> => {
      const result = await call('look', { view: 'assembly' })
      expect(result.isError).toBeFalsy()
      const picture = result.content.find((one) => one.type === 'image') as { data?: string } | undefined
      expect(picture?.data).toBeDefined()
      return coloursOf(page, picture!.data!)
    }
    const select = async (...refs: string[]): Promise<void> => {
      expect((await call('select', { refs })).isError).toBeFalsy()
      await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))!.highlighted).toHaveLength(refs.length)
    }

    // The part is drawn in its colour.
    const plain = await look()
    expect(plain.red).toBeGreaterThan(MUCH)
    expect(plain.blue).toBeLessThan(NONE)
    expect(plain.yellow).toBeLessThan(NONE)

    // A face of it selected is drawn in the accent over that colour, and the others keep theirs. Then the whole of it.
    await select('bracket/placeholder/F5')
    const face = await look()
    expect(face.yellow).toBeGreaterThan(MUCH)
    expect(face.red).toBeGreaterThan(MUCH)
    await select('bracket/placeholder')
    const whole = await look()
    expect(whole.yellow).toBeGreaterThan(MUCH)
    expect(whole.red).toBeLessThan(NONE)
    await select()

    // A follower that covers nothing lies on the part's surface: by the depth offset, it is the one seen.
    expect((await call('item_new', { toolkit: 'limite', kind: 'study', id: 's1', input: { part: 'bracket' } })).isError).toBeFalsy()
    await expect.poll(() => newest('s1'), { timeout: SLOW }).toBe('1 failed')
    const study = { format: 1, part: 'bracket', of_build: 1, fixed: [{ name: 'wall', faces: ['bracket/placeholder/F0'] }], loads: [{ name: 'push', force_n: [0, 0, -10], faces: ['bracket/placeholder/F5'] }], safety: 1 }
    writeFileSync(join(dir, 's1', 'study.json'), JSON.stringify(study))
    await expect.poll(() => newest('s1'), { timeout: SLOW }).toBe('2 ok')
    await page.getByRole('switch', { name: 'Draw s1', exact: true }).check({ timeout: SLOW })
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.drawn).toEqual(['bracket', 's1'])
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.loading).toBe(false)
    const followed = await look()
    expect(followed.blue).toBeGreaterThan(MUCH)
    expect(followed.red).toBeLessThan(NONE)

    // The part's face selected under the follower is still seen: the highlight goes one step past the offset.
    await select('bracket/placeholder/F5')
    const under = await look()
    expect(under.yellow).toBeGreaterThan(MUCH)
    expect(under.blue).toBeGreaterThan(MUCH)
    await select()

    // The same face of the follower itself, some of its triangles: the overlay goes a step past the follower's own
    // offset, or the follower would be drawn over it.
    await select('s1/stress')
    const own = await look()
    expect(own.yellow).toBeGreaterThan(MUCH)
    expect(own.blue).toBeGreaterThan(MUCH)
    await select()

    // One that covers stands in the part's place: none of the part's colour is drawn.
    writeFileSync(join(dir, 's1', 'study.json'), JSON.stringify({ ...study, note: 'cover' }))
    await expect.poll(() => newest('s1'), { timeout: SLOW }).toBe('3 ok')
    await expect.poll(async () => (await page.evaluate(() => window.__moldaTest!.scene()))?.loading).toBe(false)
    await expect.poll(look, { timeout: SLOW }).toMatchObject({ red: 0 })
    expect((await look()).blue).toBeGreaterThan(MUCH)
  } finally {
    await app.close()
  }
})
