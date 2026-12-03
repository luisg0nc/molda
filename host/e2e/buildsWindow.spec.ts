// Builds as the window has them, and a readiness action, with a fixture toolkit whose kind "builds" a one-node glTF.
// `pnpm build` first. The window is never shown.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { goToRoom, needsWebGL } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

// What the item's text file says is what a build comes to: `fail` fails it, `slow` makes it take a while.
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

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

export function activate(host) {
  host.items.registerKind({
    kind: 'card', name: 'Card', sources: ['*.txt'],
    // The lid keeps its name from one build to the next; what is below it does not.
    lasting: (rest) => rest === 'lid',
    build: async (item, { number, out }) => {
      const said = await readFile(join(item.dir, 'card.txt'), 'utf8')
      if (said.includes('slow')) await wait(2000)
      if (said.includes('fail')) return { ok: false, verdict: 'the card says fail' }
      const files = { glb: join(out, 'card.glb'), refs: join(out, 'card.refs.json') }
      await writeFile(files.glb, glb())
      await writeFile(files.refs, JSON.stringify({ format: 1, nodes: { lid: 'lid' }, ranges: [] }))
      const problems = said.includes('torn') ? [{ message: 'a corner is torn' }, { message: 'thin', severity: 'warning' }] : []
      return { ok: true, verdict: 'Made the card.', problems, scene: { ...files, version: String(number) } }
    }
  })
  let made = false
  host.readiness.register(async () => [
    made
      ? { id: 'env', label: 'The press is made', ok: true }
      : { id: 'env', label: 'The press is not made', ok: false, fix: 'Make it.', action: { id: 'make', label: 'Make it now' } }
  ])
  host.readiness.onAction('make', async (say) => {
    say('Fetching the press')
    say('Setting it up')
    await wait(1500)
    made = true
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

const toolkits = (): string =>
  written(tempFolder('toolkits'), {
    'press/toolkit.json': JSON.stringify({
      id: 'press', name: 'Press', version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', dependsOn: [], main: 'main.mjs',
      items: [{ kind: 'card', name: 'Card' }]
    }),
    'press/main.mjs': MAIN
  })

const scene = (page: Page) => page.evaluate(() => window.__moldaTest!.scene())
const selected = (page: Page) => page.evaluate(async () => (await window.molda.selection.get(window.__moldaTest!.state().project!.id)).refs)

test('a build shows in the status line and the Map; a failed one leaves the last good scene, said to be stale', async () => {
  const project = tempProject()
  written(project, {
    'box/card.txt': 'one',
    'molda.json': JSON.stringify({ format: 1, name: 'lamp', toolkits: ['press'], items: [{ id: 'box', toolkit: 'press', kind: 'card', folder: 'box' }] })
  })
  const save = (text: string): void => writeFileSync(join(project, 'box', 'card.txt'), text)
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits() } })
  const errors: string[] = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  try {
    const items = page.getByRole('region', { name: 'Items' })
    const line = items.locator('li[data-item="box"] .item-build')
    // Built as the project opened.
    await expect(line).toContainText(/#1 ok, [\d.]+ s/)

    save('slow')
    const inStatus = page.locator('.status-build')
    await expect(inStatus).toHaveText('Building box #2')
    await expect(line).toContainText('#2 building')
    // A click opens the item.
    await inStatus.getByRole('button').click()
    const item = page.getByRole('region', { name: 'Item box' })
    await expect(item).toBeVisible()
    await expect(inStatus).toHaveText('')
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['box'])
    // The rest is of the scene, and a window with no WebGL logs errors of its own, which the last line is not about.
    needsWebGL((await scene(page))!.problem)

    await page.evaluate(() => window.molda.selection.set(window.__moldaTest!.state().project!.id, ['box', 'box/lid', 'box/lid/F12'], 'person'))
    save('three')
    await expect.poll(() => selected(page)).toEqual(['box', 'box/lid'])

    await page.evaluate(() => window.molda.selection.set(window.__moldaTest!.state().project!.id, ['box/lid/F12'], 'person'))
    save('fail')
    await expect(inStatus).toHaveText('box #4 failed')
    await expect(item.getByRole('list', { name: 'Not drawn, or stale' }).getByRole('listitem')).toHaveText(['box: stale (#4 failed)'])
    expect((await scene(page))!.drawn).toEqual(['box'])
    expect(await selected(page)).toEqual(['box/lid/F12'])

    await item.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await expect(line).toContainText('#4 failed: the card says fail')
    await items.getByRole('button', { name: 'Rebuild box', exact: true }).click()
    await expect(line).toContainText('#5 failed: the card says fail')

    // Drawn from the record, and still said to be stale, when the scene is made anew.
    await items.getByRole('button', { name: 'box', exact: true }).click()
    await expect(item.getByRole('list', { name: 'Not drawn, or stale' })).toHaveText('box: stale (#5 failed)')
    save('six')
    await expect(item.getByRole('list', { name: 'Not drawn, or stale' })).toHaveCount(0)
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['box'])

    // Made, with errors: said with its counts, drawn, and not stale.
    save('torn')
    await item.getByRole('button', { name: 'Back to the map', exact: true }).click()
    await expect(line).toContainText('#7 made, 1 error, 1 warning')
    await expect(inStatus).toHaveText('box #7 made, 1 error, 1 warning')
    await inStatus.getByRole('button').click()
    await expect.poll(async () => (await scene(page))?.drawn).toEqual(['box'])
    await expect(item.getByRole('list', { name: 'Not drawn, or stale' })).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await app.close()
  }
})

test("a readiness check's action runs, says its lines under the button, and the check turns ready", async () => {
  const { app, page } = await launch({ env: { MOLDA_TOOLKITS: toolkits() } })
  try {
    await goToRoom(page, 'Toolkits')
    const row = page.locator('.toolkit-row[data-toolkit="press"]')
    await expect(row).toContainText('Needs 1 thing')
    await row.getByRole('button', { name: 'Make it now', exact: true }).click()
    await expect(row.getByRole('button', { name: 'Working…', exact: true })).toBeDisabled()
    await expect(row.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
    await expect(row.getByRole('log')).toHaveText('Fetching the press\nSetting it up', { useInnerText: false })
    await expect(row.locator('.toolkit-status')).toHaveText('Ready')
    await expect(row).toContainText('✓ The press is made')
    await expect(row.getByRole('button', { name: 'Make it now', exact: true })).toHaveCount(0)
    await expect(row.getByRole('log')).toContainText('Setting it up')
  } finally {
    await app.close()
  }
})
