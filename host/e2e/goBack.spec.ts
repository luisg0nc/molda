// Go back, through the window: the question from a row of the Map's build list, the files it writes, the build that
// follows and what the next prompt is told. With the fixture toolkit whose items build by copying a file (`pnpm build`
// first) and the stand-in agent: never the real claude.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { calls, newSession, screen, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

const FIXTURE = resolve(__dirname, '../test/fixtures/toolkits/copy')

/** The records of `box`'s builds on disk. */
function records(dir: string): Array<{ number: number; status: string; backTo?: number }> {
  try {
    const lines = readFileSync(join(dir, '.molda', 'builds', 'box.jsonl'), 'utf8').trim().split('\n')
    return lines.map((line) => JSON.parse(line) as { number: number; status: string; backTo?: number })
  } catch {
    return []
  }
}

const numbers = (dir: string): number[] => records(dir).map((record) => record.number)

test('the person goes back to an earlier build: after their yes the files are written, the item builds anew and the next prompt says so', async () => {
  const toolkits = tempFolder('toolkits')
  cpSync(FIXTURE, join(toolkits, 'copy'), { recursive: true })
  const dir = tempProject()
  const source = join(dir, 'box', 'source.txt')
  mkdirSync(join(dir, 'box'))
  writeFileSync(source, 'first')
  const item = { id: 'box', toolkit: 'copy', kind: 'copy', folder: 'box', frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['copy'], items: [item], links: [] }))
  const file = readFileSync(join(dir, 'molda.json'), 'utf8')

  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: toolkits } })
  try {
    await expect.poll(() => numbers(dir)).toEqual([1])
    writeFileSync(source, 'second')
    await expect.poll(() => numbers(dir)).toEqual([1, 2])

    await page.getByRole('button', { name: 'Builds of box' }).click()
    await page.getByRole('button', { name: 'Go back to #1', exact: true }).click()
    const question = page.getByRole('alertdialog', { name: 'Go back to #1' })
    await expect(question.getByRole('list', { name: 'Files written back' })).toHaveText('source.txt')
    await expect(question.getByRole('button', { name: 'Keep as it is' })).toBeFocused()

    // Changed after it was shown, and built before the yes: refused in words, and nothing is written.
    writeFileSync(source, 'third')
    await expect.poll(() => numbers(dir)).toEqual([1, 2, 3])
    await question.getByRole('button', { name: 'Go back', exact: true }).click()
    await expect(question.getByRole('alert')).toHaveText('source.txt changed since you looked: look again')
    expect(readFileSync(source, 'utf8')).toBe('third')
    await question.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Go back to #1', exact: true }).click()
    await question.getByRole('button', { name: 'Go back', exact: true }).click()
    await expect(question).toHaveCount(0)
    await expect.poll(() => records(dir).map(({ number, status, backTo }) => [number, status, backTo])).toEqual([
      [1, 'ok', undefined],
      [2, 'ok', undefined],
      [3, 'ok', undefined],
      [4, 'ok', 1]
    ])
    expect(readFileSync(source, 'utf8')).toBe('first')
    expect(readFileSync(join(dir, 'molda.json'), 'utf8')).toBe(file)
    expect(existsSync(join(dir, '.molda', 'copy', 'builds', 'box', '3'))).toBe(true)
    await expect(page.getByRole('list', { name: 'The builds of box' })).toContainText('went back to #1')

    await newSession(page)
    await turn(page, 'say hello')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).toContainText('The person went back: box to #1 (1 file written, 0 removed); this is #4.')
    await turn(page, 'say again')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).not.toContainText('went back')

    // The agent reads what a build was made of, and has no tool that goes back.
    const call = await calls(app, page)
    expect((await call('build_sources', { item: 'box', build: 2, path: 'source.txt' })).content[0].text).toBe('second')
  } finally {
    await app.close()
  }
})
