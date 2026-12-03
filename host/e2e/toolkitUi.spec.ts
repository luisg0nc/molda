// A toolkit's UI in the real window: loaded from its protocol under the page's Content-Security-Policy, its views on an
// item's page, and the calls between its two sides. `pnpm build` first, and the stand-in agent: never the real claude.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { calls, goToRoom, newItem, newSession, say, status } from './helpers'
import { exampleToolkitAlone, launch, tempFolder, tempProject } from './launch'

const items = (page: Page): Locator => page.getByRole('region', { name: 'Items' })
const itemPage = (page: Page, id: string): Locator => page.getByRole('region', { name: `Item ${id}` })
const view = (page: Page, id: string): Locator => itemPage(page, id).getByRole('tabpanel')

async function openItem(page: Page, id: string): Promise<void> {
  await items(page).getByRole('button', { name: id, exact: true }).click()
  await expect(itemPage(page, id)).toBeVisible()
}

function written(root: string, files: Record<string, string>): string {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), data)
  }
  return root
}

const manifest = (id: string, name: string, kind: string, views: string[], more: Record<string, unknown> = {}): string =>
  JSON.stringify({
    id, name, version: '1.0.0', sdk: '^1.0.0', description: 'A fixture', dependsOn: [], ui: 'dist/ui.js',
    items: [{ kind, name: 'Card' }], views: views.map((view) => ({ id: view, kind, name: view })), ...more
  })

test("an item's Text tab shows its note, and the view selects the title", async () => {
  const dir = tempProject()
  const { app, page } = await launch({ project: dir })
  try {
    await newItem(page, 'todo')
    await openItem(page, 'todo')
    await itemPage(page, 'todo').getByRole('tab', { name: 'Text', exact: true }).click()
    await expect(view(page, 'todo').locator('pre')).toHaveText('# todo\n', { useInnerText: false })

    await view(page, 'todo').getByRole('button', { name: 'Select the title', exact: true }).click()
    await expect
      .poll(() => page.evaluate(async () => window.molda.selection.get((await window.molda.projects.current())!.id)))
      .toEqual({ refs: ['todo/title'], from: 'view:example' })

    await itemPage(page, 'todo').getByRole('button', { name: 'Back to the map', exact: true }).click()
    await expect(itemPage(page, 'todo')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test("the example's panel says its note's line count beside the Text view", async () => {
  const dir = tempProject()
  const { app, page } = await launch({ project: dir })
  try {
    await newItem(page, 'todo')
    await expect(items(page).getByRole('button', { name: 'todo', exact: true })).toBeVisible()
    writeFileSync(join(dir, 'todo', 'note.md'), '# todo\nmilk\neggs\n')
    await openItem(page, 'todo')
    await itemPage(page, 'todo').getByRole('tab', { name: 'Text', exact: true }).click()

    const panel = itemPage(page, 'todo').getByRole('region', { name: 'Lines', exact: true })
    await expect(panel.getByRole('heading', { name: 'Lines', exact: true })).toBeVisible()
    await expect(panel.locator('.example-lines')).toHaveText('3 lines')
    await expect(view(page, 'todo').locator('pre')).toHaveText('# todo\nmilk\neggs\n', { useInnerText: false })
    // Beside the view and level with it: before it, which is where the look's workspace has the panels.
    const [at, of] = [(await panel.boundingBox())!, (await view(page, 'todo').boundingBox())!]
    expect(at.x + at.width).toBeLessThanOrEqual(of.x)
    expect(at.y).toBeLessThan(of.y + of.height)
  } finally {
    await app.close()
  }
})

/** A token's value in the window now, and what an element is painted with, both as the browser writes a colour. */
const painted = (page: Page, selector: string, property: 'color' | 'backgroundColor', token: string): Promise<[string, string]> =>
  page.evaluate(
    ([selector, property, token]) => {
      const probe = document.body.appendChild(document.createElement('i'))
      probe.style.color = `var(${token})`
      const wanted = getComputedStyle(probe).color
      probe.remove()
      return [getComputedStyle(document.querySelector(selector!)!)[property as 'color'], wanted] as [string, string]
    },
    [selector, property, token] as const
  )

test("the example's view, panel and picture are in the theme's tokens, light and dark", async () => {
  const dir = tempProject()
  const { app, page } = await launch({ project: dir })
  // Playwright's driver otherwise holds the page at light, whatever the app asks for.
  await page.emulateMedia({ colorScheme: null })
  try {
    await newItem(page, 'todo')
    await openItem(page, 'todo')
    await itemPage(page, 'todo').getByRole('tab', { name: 'Text', exact: true }).click()
    await expect(view(page, 'todo').locator('pre')).toHaveText('# todo\n', { useInnerText: false })
    const call = await calls(app, page)

    /** The colour of the corner of the view's picture, which is its ground, as `rgb()`. */
    const pictureGround = async (): Promise<string> => {
      const { content } = await call('look', { view: 'todo/text', size: 400 })
      return page.evaluate(async (data) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        const on = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
        on.drawImage(bitmap, 0, 0)
        return `rgb(${[...on.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(', ')})`
      }, content[1]!.data!)
    }

    const seen: string[] = []
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((theme) => window.molda.theme.set(theme), theme)
      await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(theme === 'dark')
      for (const [selector, property, token] of [
        ['.example-note', 'color', '--ink'],
        ['.example-note', 'backgroundColor', '--raised'],
        ['.example-select', 'color', '--ink'],
        ['.example-select', 'backgroundColor', '--raised'],
        ['.example-lines', 'color', '--ink-2']
      ] as const) {
        const [is, wanted] = await painted(page, selector, property, token)
        expect([theme, selector, property, is]).toEqual([theme, selector, property, wanted])
      }
      const [, raised] = await painted(page, '.example-note', 'color', '--raised')
      expect(await pictureGround()).toBe(raised)
      seen.push(raised)
    }
    // And the two themes are two.
    expect(seen[0]).not.toBe(seen[1])
  } finally {
    await app.close()
  }
})

test('a toolkit that depends on the example uses what it publishes', async () => {
  const toolkits = exampleToolkitAlone()
  cpSync(resolve(__dirname, '../test/fixtures/toolkits/words'), join(toolkits, 'words'), { recursive: true })
  const project = tempProject()
  written(project, { 'molda.json': JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example', 'words'], items: [] }) })
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    const call = await calls(app, page)
    expect((await call('words_count', {})).content).toEqual([{ type: 'text', text: '3 words' }])
  } finally {
    await app.close()
  }
})

// A kind that builds, with two problems, one of them a place in its view; a panel that lists them, as the host numbers
// them, and shows one as the person's own act.
const PAGES_UI = `
export function activate(host) {
  host.views.register('page', 'face', {
    mount(el, ctx) {
      const say = (words) => el.append(Object.assign(el.ownerDocument.createElement('p'), { textContent: words }))
      say('the face')
      ctx.onShow((data) => say('shown ' + JSON.stringify(data)))
      return () => {}
    }
  })
  host.views.register('page', 'other', { mount: (el) => ((el.textContent = 'the other'), () => {}) })
  host.panels.register('page', 'list', {
    mount(el, ctx) {
      const note = el.appendChild(el.ownerDocument.createElement('p'))
      const button = (words, where) => {
        const made = el.appendChild(el.ownerDocument.createElement('button'))
        made.textContent = words
        made.onclick = () => host.show(where).then(() => (note.textContent = 'done'), (e) => (note.textContent = e.message))
      }
      const draw = async () => {
        if (!ctx.build) return
        const problems = await host.builds.problems(ctx.project, ctx.item.id, ctx.build.number)
        problems.forEach((problem, i) => button('problem ' + (i + 1) + ': ' + problem.message, { view: ctx.item.id, problem: i + 1 }))
        button('no such problem', { view: ctx.item.id, problem: 9 })
        button('the edge in the face', { view: ctx.item.id + '/face', ref: ctx.item.id + '/edge' })
        host.builds.problems(ctx.project, ctx.item.id, 99).catch((e) => button(e.message, { view: ctx.item.id }))
      }
      draw()
      const off = ctx.onBuild(draw)
      return off
    }
  })
}
`
const PAGES_MAIN = `
export function activate(host) {
  host.items.registerKind({
    kind: 'page',
    name: 'Page',
    create: () => ({ 'page.txt': 'one' }),
    sources: ['*.txt'],
    build: (item) => ({
      ok: true,
      verdict: 'Made',
      problems: [
        { message: 'thin', severity: 'warning', at: { view: item.id + '/face', data: { line: 4 } } },
        { message: 'close', ref: item.id + '/edge' }
      ]
    }),
    describe: (ref) => (ref.endsWith('/edge') ? { label: 'edge', line: 'the edge' } : null)
  })
}
`

test("a toolkit's panel lists a build's problems and shows one as the person's own act: no pill, and the view is told", async () => {
  const toolkits = written(tempFolder('toolkits'), {
    'pages/toolkit.json': manifest('pages', 'Pages', 'page', ['face', 'other'], { main: 'main.mjs', panels: [{ id: 'list', kind: 'page', name: 'list' }] }),
    'pages/main.mjs': PAGES_MAIN,
    'pages/dist/ui.js': PAGES_UI
  })
  const project = tempProject()
  written(project, {
    'one/page.txt': 'one',
    'molda.json': JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pages'], items: [{ id: 'one', toolkit: 'pages', kind: 'page', folder: 'one' }] })
  })
  const { app, page } = await launch({ project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await openItem(page, 'one')
    await itemPage(page, 'one').getByRole('tab', { name: 'other', exact: true }).click()
    const panel = itemPage(page, 'one').getByRole('region', { name: 'list', exact: true })
    await expect(panel.getByRole('button', { name: 'problem 1: thin', exact: true })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'one has no build #99.', exact: true })).toBeVisible()

    await panel.getByRole('button', { name: 'problem 1: thin', exact: true }).click()
    await expect(view(page, 'one')).toContainText('the face')
    await expect(view(page, 'one')).toContainText('shown {"line":4}')
    await expect(page.getByText(/Claude is showing/)).toHaveCount(0)

    await panel.getByRole('button', { name: 'no such problem', exact: true }).click()
    await expect(panel.locator('p')).toHaveText('one #1, its latest build, has no problem 9: it has 2.')

    // A ref in a view that is no scene is selected, as the person's.
    await panel.getByRole('button', { name: 'the edge in the face', exact: true }).click()
    await expect(panel.locator('p')).toHaveText('done')
    await expect
      .poll(() => page.evaluate(async () => window.molda.selection.get((await window.molda.projects.current())!.id)))
      .toEqual({ refs: ['one/edge'], from: 'person' })
  } finally {
    await app.close()
  }
})

// A view that hears its main side, loads a file of the project, and says what it was refused.
const LIVE_UI = `
export function activate(host) {
  host.views.register('card', 'face', {
    mount(el, ctx) {
      const say = (words) => el.append(Object.assign(el.ownerDocument.createElement('p'), { textContent: words }))
      host.on('told', (body) => say('told ' + body.word))
      fetch(host.storage.url(ctx.project, 'kept.txt')).then((a) => a.text()).then((text) => say('kept ' + text))
      host.call('nothing').catch((e) => say(e.message))
      host.call('boom').catch((e) => say(e.message))
      return () => {}
    }
  })
  host.views.register('card', 'broken', { mount() { throw new Error('no paper') } })
  host.panels.register('card', 'torn', { mount() { throw new Error('no ruler') } })
  host.panels.register('card', 'whole', { mount(el, ctx) { el.textContent = 'beside ' + ctx.item.id } })
}
`
const LIVE_MAIN = `
export function activate(host) {
  host.items.registerKind({ kind: 'card', name: 'Card' })
  host.ui.handle('boom', () => { throw new Error('boom was refused') })
  host.tools.register({ name: 'tell', description: 'Tells the UI a word', input: {}, run: () => (host.ui.send('told', { word: 'hello' }), { text: 'done' }) })
}
`

test("a view and its main side call each other, a mount that throws says why, and a UI that fails is said in the room", async () => {
  const toolkits = written(tempFolder('toolkits'), {
    'live/toolkit.json': manifest('live', 'Live', 'card', ['face', 'broken'], {
      main: 'main.mjs', panels: ['torn', 'whole'].map((id) => ({ id, kind: 'card', name: id }))
    }),
    'live/main.mjs': LIVE_MAIN,
    'live/dist/ui.js': LIVE_UI,
    'odd/toolkit.json': manifest('odd', 'Odd', 'slip', ['face']),
    'odd/dist/ui.js': `export function activate() { throw new Error('no paint today') }\n`
  })
  const project = tempProject()
  written(project, {
    '.molda/live/kept.txt': 'safe',
    'one/a.txt': '', 'two/a.txt': '',
    'molda.json': JSON.stringify({
      format: 1, name: 'lamp', toolkits: ['live', 'odd'],
      items: [{ id: 'one', toolkit: 'live', kind: 'card', folder: 'one' }, { id: 'two', toolkit: 'odd', kind: 'slip', folder: 'two' }]
    })
  })
  const { app, page } = await launch({ agent: true, project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await openItem(page, 'one')
    for (const words of ['kept safe', 'Live has no "nothing"', 'boom was refused']) await expect(view(page, 'one')).toContainText(words)
    // Both panels at once, each in its box: the one that throws says why, and costs the other nothing.
    const panel = (name: string): Locator => itemPage(page, 'one').getByRole('region', { name, exact: true })
    await expect(panel('torn')).toContainText('This panel could not be drawn: no ruler')
    await expect(panel('whole')).toContainText('beside one')
    await newSession(page)
    await say(page, 'tool mcp__molda__live_tell {}')
    await expect(view(page, 'one')).toContainText('told hello')
    await expect(status(page)).toHaveText('Idle')

    await itemPage(page, 'one').getByRole('tab', { name: 'broken', exact: true }).click()
    await expect(view(page, 'one')).toHaveText('This view could not be drawn: no paper')

    await itemPage(page, 'one').getByRole('button', { name: 'Back to the map', exact: true }).click()
    await openItem(page, 'two')
    await expect(view(page, 'two')).toHaveText('Its views did not load: no paint today')

    await page.getByRole('button', { name: 'Close project', exact: true }).click()
    await goToRoom(page, 'Toolkits')
    await expect(page.locator('.toolkit-row[data-toolkit="odd"]')).toContainText('Its views did not load: no paint today')
    await expect(page.locator('.toolkit-row[data-toolkit="live"]')).not.toContainText('Its views did not load')
  } finally {
    await app.close()
  }
})
