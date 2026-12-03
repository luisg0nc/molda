// The signal of a tool's call under way, as main wires it to the open project, with the stand-in agent: never the real
// claude. What else aborts it (a cancel, a dropped connection, a release) the unit tests hold.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { newSession, openFolder, say, screen, status } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

/** A tool that answers only once its signal aborts, and writes down, beside the toolkits, that it began and ended. */
const MAIN = `
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
export function activate(host) {
  const note = (line) => appendFileSync(join(host.toolkit.dir, '..', 'calls.log'), line + '\\n')
  host.tools.register({
    name: 'wait', description: 'Waits to be given up', input: {},
    run: async (_input, { project, signal }) => {
      note('began ' + project.name)
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
      note('aborted ' + project.name)
      return { text: 'The call was given up.' }
    }
  })
}
`

function toolkits(): string {
  const folder = tempFolder('toolkits')
  mkdirSync(join(folder, 'sample'))
  const manifest = { id: 'sample', name: 'Sample', version: '1.0.0', sdk: '^1.0.0', description: 'Waits', items: [], dependsOn: [], main: 'main.mjs' }
  writeFileSync(join(folder, 'sample', 'toolkit.json'), JSON.stringify(manifest))
  writeFileSync(join(folder, 'sample', 'main.mjs'), MAIN)
  return folder
}

test("a tool's call under way hears its toolkit switched off, and its project closed", async () => {
  const kits = toolkits()
  const log = (): string[] => (existsSync(join(kits, 'calls.log')) ? readFileSync(join(kits, 'calls.log'), 'utf8').trim().split('\n') : [])
  const { app, page } = await launch({ agent: true, project: tempProject('lamp'), env: { MOLDA_TOOLKITS: kits } })
  try {
    await newSession(page)
    await say(page, 'tool mcp__molda__sample_wait {}')
    await expect.poll(log).toEqual(['began lamp'])

    await page.evaluate(() => window.molda.project.setToolkit('sample', false))
    await expect.poll(log).toEqual(['began lamp', 'aborted lamp'])
    // It answered once it heard, and the turn went on to its end with that answer.
    await expect(status(page)).toHaveText('Idle')
    const card = screen(page).locator('.chat-tool[data-own]').last()
    await card.locator('.chat-tool-line').click()
    await expect(card).toContainText('The call was given up.')

    await page.evaluate(() => window.molda.project.setToolkit('sample', true))
    await say(page, 'tool mcp__molda__sample_wait {}')
    await expect.poll(() => log().length).toBe(3)
    expect(await openFolder(page, tempProject('other'))).toMatchObject({ ok: true })
    await expect.poll(log).toEqual(['began lamp', 'aborted lamp', 'began lamp', 'aborted lamp'])
  } finally {
    await app.close()
  }
})
