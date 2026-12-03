// A build's record says why it was made, as the app works it out, and the Map's build list says it in words. With the
// fixture toolkit whose items build by copying a file (`pnpm build` first) and the stand-in agent: never the real
// claude.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { newSession, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/copy')

interface Recorded {
  number: number
  cause?: { by: string; turn?: { prompt: string }; note?: string }
  changed?: string[]
}

/** The records of `box`'s builds on disk. */
function records(dir: string): Recorded[] {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'box.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Recorded)
  } catch {
    return []
  }
}

test("each build says why it was made: opened, saved outside, written or asked for by the agent, asked for in the window", async () => {
  const toolkits = tempFolder('toolkits')
  cpSync(FIXTURE, join(toolkits, 'copy'), { recursive: true })
  const dir = tempProject()
  mkdirSync(join(dir, 'box'))
  writeFileSync(join(dir, 'box', 'source.txt'), 'first')
  const item = { id: 'box', toolkit: 'copy', kind: 'copy', folder: 'box', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['copy'], items: [item], links: [] }))

  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    /** The record of build `number`, once it is written. */
    const built = async (number: number): Promise<Recorded> => {
      await expect.poll(() => records(dir).map((one) => one.number)).toContain(number)
      return records(dir).find((one) => one.number === number)!
    }
    expect((await built(1)).cause).toEqual({ by: 'open' })

    writeFileSync(join(dir, 'box', 'source.txt'), 'second')
    expect(await built(2)).toMatchObject({ cause: { by: 'outside' }, changed: ['source.txt'] })

    await newSession(page)
    await turn(page, 'write box/source.txt third')
    const written = await built(3)
    expect(written.cause).toEqual({ by: 'agent', turn: { prompt: expect.any(String) } })

    await turn(page, 'tool mcp__molda__copy_again {}')
    expect(await built(4)).toMatchObject({ cause: { by: 'agent', turn: { prompt: expect.any(String) }, note: 'the tool asked' }, changed: [] })
    expect(records(dir)[3].cause!.turn!.prompt).not.toBe(written.cause!.turn!.prompt)

    await page.evaluate(() => window.molda.toolkitUi.call('copy', 'again', null))
    expect((await built(5)).cause).toEqual({ by: 'person', note: 'the window asked' })

    await page.evaluate(() => window.molda.builds.request(window.__moldaTest!.state().project!.id, 'box'))
    expect((await built(6)).cause).toEqual({ by: 'person' })

    await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Map' }).click()
    await page.getByRole('button', { name: 'Builds of box' }).click()
    const rows = page.getByRole('list', { name: 'The builds of box' }).getByRole('listitem')
    // The prompts' words are the chat's: no record has them.
    await expect(rows.filter({ hasText: '#4' })).toContainText('Claude, prompt 2: tool mcp__molda__copy_again {} · the tool asked')
    await expect(rows.filter({ hasText: '#5' })).toContainText('you · the window asked')
    await expect(rows.filter({ hasText: '#3' })).toContainText('Claude, prompt 1: write box/source.txt third')
    await expect(rows.filter({ hasText: '#2' })).toContainText('a file changed outside')
    await expect(rows.filter({ hasText: '#2' })).toContainText('Changed source.txt')
    await expect(rows.filter({ hasText: '#1' })).toContainText('when the project opened')
    expect(readFileSync(join(dir, '.molda', 'builds', 'box.jsonl'), 'utf8')).not.toContain('write box/source.txt third')
  } finally {
    await app.close()
  }
})
