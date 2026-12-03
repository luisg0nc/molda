import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, test } from '@playwright/test'
import { newSession, say, screen, status } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

// The engine is Electron's own Node, as a toolkit with no Python would start one.
const MAIN = `
import { join } from 'node:path'
export async function activate(host) {
  let engine
  await host.cache.dir('lookups')
  host.readiness.register(async () => [{ id: 'node', label: 'Node is here', ok: true, found: process.version }])
  host.tools.register({
    name: 'ping', description: 'Asks the engine', input: {},
    run: async () => {
      engine ??= host.engine.start({ command: [process.execPath, join(host.toolkit.dir, 'engine.mjs')], env: { ELECTRON_RUN_AS_NODE: '1' } })
      // One line each way, over the engine's pipes.
      const answer = new Promise((resolve) => engine.stdout.once('data', (data) => resolve(JSON.parse(String(data)))))
      engine.stdin.write('{"id":1,"op":"ping"}\\n')
      return { text: 'The engine answered: ' + (await answer).word }
    }
  })
  host.session.contribute({ promptContext: () => 'The sample toolkit is loaded.' })
}
`
const ENGINE = `
import { createInterface } from 'node:readline'
createInterface({ input: process.stdin }).on('line', (line) => console.log(JSON.stringify({ id: JSON.parse(line).id, word: 'pong' })))
`

/** A folder of toolkits with one in it, which has a tool, an engine, a skill and a sub-agent. */
function toolkits(): string {
  const folder = tempFolder('toolkits')
  const files: Record<string, string> = {
    'toolkit.json': JSON.stringify({
      id: 'sample', name: 'Sample', version: '1.0.0', sdk: '^1.0.0', description: 'Shows the wiring', items: [], dependsOn: [],
      main: 'main.mjs', skill: 'skill', agents: 'agents'
    }),
    'main.mjs': MAIN,
    'engine.mjs': ENGINE,
    'skill/notes/SKILL.md': '---\nname: sample-notes\ndescription: Notes.\n---\nNotes.\n',
    'agents/counter.md': '---\nname: counter\ndescription: Counts the words of a text.\nmodel: haiku\n---\nCount.\n'
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, 'sample', path)), { recursive: true })
    writeFileSync(join(folder, 'sample', path), text)
  }
  return folder
}

test('a toolkit found at start gives the session its tool, its engine, its lines, its skills and its sub-agents', async () => {
  const profile = tempFolder('profile')
  const { app, page } = await launch({ agent: true, project: tempProject(), profile, env: { MOLDA_TOOLKITS: toolkits() } })
  try {
    // A toolkit's cache folder: under test it is in the run's profile, apart from the toolkits a person adds.
    expect(existsSync(join(profile, 'cache', 'toolkits', 'sample', 'lookups'))).toBe(true)
    expect(existsSync(join(profile, 'toolkits', 'sample'))).toBe(false)
    await newSession(page)
    const last = () => screen(page).locator('.chat-tool[data-own]').last()
    await say(page, 'tool mcp__molda__sample_ping {}')
    await expect(last()).toHaveAttribute('data-state', 'done')
    await last().locator('.chat-tool-line').click()
    await expect(last()).toContainText('The engine answered: pong')
    await expect(status(page)).toHaveText('Idle')

    await screen(page).getByRole('button', { name: 'Show text' }).first().click()
    await expect(screen(page).locator('.chat-added-text')).toContainText('Sample:\nThe sample toolkit is loaded.')

    await say(page, 'tool mcp__molda__project {}')
    await expect(screen(page).locator('.chat-tool[data-own]')).toHaveCount(2)
    await expect(last()).toHaveAttribute('data-state', 'done')
    await last().locator('.chat-tool-line').click()
    await expect(last()).toContainText('Toolkits: sample (ready).')
    await expect(status(page)).toHaveText('Idle')

    // What the agent was started with.
    await say(page, 'argv')
    const argv = screen(page).locator('.chat-text').last()
    const plugin = join(profile, 'agent', 'plugin')
    await expect(argv).toContainText('"--plugin-dir"')
    await expect(argv).toContainText(plugin)
    await expect(argv).toContainText('Sample: Shows the wiring')
    await expect(argv).toContainText('molda:sample:counter: Counts the words of a text.')
    for (const file of ['.claude-plugin/plugin.json', 'skills/sample-notes/SKILL.md', 'agents/sample/counter.md']) {
      expect(existsSync(join(plugin, file))).toBe(true)
    }
  } finally {
    await app.close()
  }
})
