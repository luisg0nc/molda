import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, test } from '@playwright/test'
import { newSession, say, status } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

// What only a real window can say: that its page, which is a file, may load and fetch from the two protocols under
// its Content-Security-Policy. What each refuses is held by the unit tests of `protocols.ts`.

const MAIN = `
export function activate(host) {
  host.items.registerKind({ kind: 'note', name: 'Note' })
  host.tools.register({
    name: 'rebuild', description: 'Says an item has new content', input: {},
    run: async (_input, { project }) => (host.scene.changed(project, 'todo'), { text: 'done' })
  })
}
`
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

function written(root: string, files: Record<string, string | Buffer>): string {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), data)
  }
  return root
}

test('the window loads a module of a toolkit and the files of the open project, and hears of new content', async () => {
  const toolkits = written(tempFolder('toolkits'), {
    'sample/toolkit.json': JSON.stringify({
      id: 'sample', name: 'Sample', version: '1.0.0', sdk: '^1.0.0', description: 'Has files for the window', items: [{ kind: 'note', name: 'Note' }],
      dependsOn: [], main: 'main.mjs'
    }),
    'sample/main.mjs': MAIN,
    'sample/dist/ui.js': `import { word } from './word.js'\nexport const said = word\n`,
    'sample/dist/word.js': `export const word = 'loaded'\n`
  })
  const project = tempProject()
  written(project, {
    'private.json': '"no"', '.molda/sample/note.json': '"kept"', '.molda/sample/dot.png': PIXEL,
    'todo/note.md': '# todo\n',
    'molda.json': JSON.stringify({ format: 1, name: 'lamp', toolkits: ['sample'], items: [{ id: 'todo', toolkit: 'sample', kind: 'note', folder: 'todo' }] })
  })
  const { app, page } = await launch({ agent: true, project, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    const id = await page.evaluate(async () => (await window.molda.projects.current())!.id)

    // As a string, so that nothing between here and the window rewrites `import()`.
    expect(await page.evaluate(`import('molda-toolkit://sample/dist/ui.js?load=1').then((module) => module.said)`)).toBe('loaded')

    const fetched = await page.evaluate(async (urls) => Promise.all(urls.map(async (url) => {
      const answer = await fetch(url)
      return [answer.status, await answer.text()]
    })), [
      `molda-project://${id}/sample/note.json?v=1`,
      'molda-toolkit://sample/dist/word.js',
      // The window's own URL parser takes the `..` out, so this asks for `.molda/private.json`.
      `molda-project://${id}/sample/../../private.json`,
      `molda-project://${id}/sample/..%2f..%2fprivate.json`,
      'molda-project://p000000000000/sample/note.json',
      'molda-toolkit://nothing/dist/word.js'
    ])
    expect(fetched).toEqual([
      [200, '"kept"'],
      [200, "export const word = 'loaded'\n"],
      [404, ''], [404, ''], [404, ''], [404, '']
    ])
    expect(await page.evaluate((url) => fetch(url, { method: 'POST' }).then((answer) => answer.status), `molda-project://${id}/sample/note.json`)).toBe(404)

    const width = await page.evaluate((url) => new Promise<number>((done, fail) => {
      const image = new Image()
      image.onload = () => done(image.naturalWidth)
      image.onerror = () => fail(new Error('the picture did not load'))
      image.src = url
    }), `molda-project://${id}/sample/dot.png`)
    expect(width).toBe(1)

    // A picture embedded in a `.glb` is made a `blob:` URL by whoever loads the model, and fetched.
    expect(await page.evaluate(async () => {
      const url = URL.createObjectURL(new Blob(['embedded']))
      try {
        return await (await fetch(url)).text()
      } finally {
        URL.revokeObjectURL(url)
      }
    })).toBe('embedded')

    expect(await page.evaluate((project) => window.molda.scene.content(project, 'lid'), id)).toEqual({ ok: false, problem: 'there is no item "lid"' })
    expect(await page.evaluate((project) => window.molda.scene.content(project, 'todo'), id)).toEqual({ ok: false, problem: 'its kind draws nothing' })
    await page.evaluate(() => {
      const heard: unknown[] = []
      Object.assign(window, { heard })
      window.molda.scene.onChanged((change) => heard.push(change))
    })
    await newSession(page)
    await say(page, 'tool mcp__molda__sample_rebuild {}')
    await expect.poll(() => page.evaluate(() => (window as unknown as { heard: unknown[] }).heard)).toEqual([{ projectId: id, itemId: 'todo' }])
    await expect(status(page)).toHaveText('Idle')
  } finally {
    await app.close()
  }
})
