// What a session hears of builds, with the fixture toolkit whose items build by copying a file (`pnpm build` first) and
// the stand-in agent: never the real claude.
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type ElectronApplication, expect, type Page, test } from '@playwright/test'
import { holds, newSession, screen, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/copy')

/** A project with one item, `box`, of the fixture toolkit, which is the one toolkit there is. */
function copyProject(): { dir: string; toolkits: string } {
  const toolkits = tempFolder('toolkits')
  cpSync(FIXTURE, join(toolkits, 'copy'), { recursive: true })
  const dir = tempProject()
  mkdirSync(join(dir, 'box'))
  writeFileSync(join(dir, 'box', 'source.txt'), 'first')
  const item = { id: 'box', toolkit: 'copy', kind: 'copy', folder: 'box', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['copy'], items: [item], links: [] }))
  return { dir, toolkits }
}

/** The records of `box`'s builds on disk, as `<number> <status>`. */
function records(dir: string): string[] {
  try {
    const lines = readFileSync(join(dir, '.molda', 'builds', 'box.jsonl'), 'utf8').trim().split('\n')
    return lines.map((line) => JSON.parse(line) as { number: number; status: string }).map(({ number, status }) => `${number} ${status}`)
  } catch {
    return []
  }
}

/** What the end of each turn in the chat's log says it built; null for a turn that built nothing. */
function turnBuilds(dir: string): unknown[] {
  try {
    const folder = join(dir, '.molda', 'chat')
    const lines = readdirSync(folder).flatMap((name) => readFileSync(join(folder, name), 'utf8').trim().split('\n'))
    const items = lines.map((line) => JSON.parse(line) as { kind: string; builds?: unknown })
    return items.filter((item) => item.kind === 'turn').map((item) => item.builds ?? null)
  } catch {
    return []
  }
}

/** Opened, its item built once as it opens, and a session that takes prompts. */
async function started(): Promise<{ app: ElectronApplication; page: Page; dir: string; held: () => string[] }> {
  const { dir, toolkits } = copyProject()
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: toolkits, MOLDA_DEBUG: '1' } })
  const held = holds(app)
  await expect.poll(() => records(dir)).toEqual(['1 ok'])
  await newSession(page)
  return { app, page, dir, held }
}

/** What the last card of a tool of MOLDA's holds, opened. */
async function lastCard(page: Page) {
  const card = screen(page).locator('.chat-tool[data-own]').last()
  await expect(card).toHaveAttribute('data-state', 'done')
  await card.locator('.chat-tool-line').click()
  return card
}

/** What the host added to the last prompt, opened. */
async function added(page: Page) {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

test("a save by the agent builds, the Stop waits for it, the next prompt says how it went and `builds` lists it", async () => {
  const { app, page, dir, held } = await started()
  try {
    await turn(page, 'say hello')
    await expect(await added(page)).toContainText('Build box #1 ok: Copied 5 bytes.')

    const asked = Date.now()
    await turn(page, 'write box/source.txt slow 3000 second')
    // The turn did not end before the build did, and nothing had to be said for that.
    expect(Date.now() - asked).toBeGreaterThanOrEqual(3000)
    await expect.poll(() => records(dir)).toEqual(['1 ok', '2 ok'])
    expect(held()).toEqual([])
    await expect.poll(() => turnBuilds(dir)).toEqual([null, [{ item: 'box', count: 1, from: 1, to: 2 }]])

    await turn(page, 'tool mcp__molda__builds {"item":"box"}')
    await expect(await added(page)).toContainText('Build box #2 ok: Copied 16 bytes.')
    const card = await lastCard(page)
    await expect(card).toContainText('box #2 ok')
    await expect(card).toContainText('box #1 ok')
    await expect(card).toContainText('copied source.txt to copy.txt')

    await turn(page, 'write box/source.txt slow 1500 third\ntool mcp__molda__build_wait {}')
    await expect(await lastCard(page)).toContainText('Build box #3 ok: Copied 15 bytes.')
  } finally {
    await app.close()
  }
})

test('a build that stays failed holds the turn once, with its verdict: the agent answers, and the turn ends', async () => {
  const { app, page, dir, held } = await started()
  try {
    await turn(page, 'write box/source.txt broken')
    await expect.poll(() => records(dir)).toEqual(['1 ok', '2 failed'])
    const reason = 'box #2 failed: The source says it is broken. Fix it, or say why it stays failed.'
    // The turn has ended, so this is every hold it had.
    expect(held()).toEqual([reason])
  } finally {
    await app.close()
  }
})

test('a build that runs past the wait holds the turn with words that name it, until it has ended', async () => {
  test.setTimeout(90_000)
  const { app, page, dir, held } = await started()
  try {
    await turn(page, 'write box/source.txt slow 17000', 45_000)
    await expect.poll(() => records(dir)).toEqual(['1 ok', '2 ok'])
    await expect.poll(held).toEqual(['A build of box (#2) is running: call mcp__molda__build_wait.'])
  } finally {
    await app.close()
  }
})
