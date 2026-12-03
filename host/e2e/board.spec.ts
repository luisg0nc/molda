// A kind of the toolkit that comes with MOLDA, from nothing to its problems: made, saved by the stand-in agent, built,
// and what the build found said in the status line and in the next prompt (`pnpm build` first). The engine is the
// toolkit's stand-in, which speaks the real one's lines: no Python or KiCad runs, and never the real claude.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { calls, needsToolkits, newSession, say, screen, turn } from './helpers'
import { launch, tempProject } from './launch'

needsToolkits('pino')

const STAND_IN = resolve(__dirname, '../../toolkits/pino/test/fake-engine.mjs')

interface Recorded {
  number: number
  status: string
  verdict: string
  problems: unknown[]
}

/** The records of `ctl`'s builds on disk. */
function records(dir: string): Recorded[] {
  try {
    return readFileSync(join(dir, '.molda', 'builds', 'ctl.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Recorded)
  } catch {
    return []
  }
}
const verdicts = (dir: string): string[] => records(dir).map(({ number, status, verdict }) => `${number} ${status}: ${verdict}`)

/** What the host added to the last prompt, opened. */
async function added(page: Page) {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

/** One line of a `write` of the stand-in's: a `\n` in it is a new line of the file. */
const saved = (...lines: string[]): string => `write ctl/board.py ${lines.join('\\n')}`
const found = (finding: object): string => `# fake: finding ${JSON.stringify(finding)}`

test('a board is made, saved by the agent, built, and its problems are in the status line and the prompt', async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pino'], items: [], links: [] }))
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_PINO_KERNEL: STAND_IN } })
  try {
    const call = await calls(app, page)
    const made = await call('item_new', { toolkit: 'pino', kind: 'board', id: 'ctl' })
    expect(made.isError).toBeFalsy()
    expect(readdirSync(join(dir, 'ctl'))).toEqual(['board.py'])
    expect(readFileSync(join(dir, 'ctl', 'board.py'), 'utf8')).toContain('b = Board("ctl", layers=2')
    await expect.poll(() => verdicts(dir)).toEqual(['1 ok: On #1: Nothing to show yet: board.py has no parts and no outline'])
    // The stand-in draws its reference board of any other board.py.
    writeFileSync(join(dir, 'ctl', 'board.py'), '# the reference board\n')
    await expect.poll(() => verdicts(dir).at(-1)).toBe('2 ok: On #2: 0 errors, 46 warnings, 80 unrouted')

    await newSession(page)
    await turn(
      page,
      saved(
        '# fake: no-findings',
        found({ source: 'drc', code: 'clearance', severity: 'error', message: 'two pads are too close', refs: ['U1'], at: { space: 'board', x: 2, y: -3, layer: 'F.Cu' } }),
        found({ source: 'board.py', code: 'nc_rest', severity: 'warning', message: 'U2: 2 pins left open', at: { space: 'source', file: 'board.py', line: 31 } })
      )
    )
    await expect.poll(() => verdicts(dir).at(-1)).toBe('3 ok: On #3: 1 errors, 1 warnings, 80 unrouted')
    await expect(page.locator('.status-build')).toHaveText('ctl #3 made, 1 error, 1 warning')
    expect(records(dir).at(-1)!.problems).toEqual([
      { message: 'two pads are too close', severity: 'error', code: 'drc/clearance', ref: 'ctl/U1', at: { view: 'ctl/board', data: { x: 2, y: -3, layer: 'F.Cu' } } },
      { message: 'board.py line 31: U2: 2 pins left open', severity: 'warning', code: 'board.py/nc_rest' }
    ])
    // The build's folder holds what the engine wrote there, and the engine wrote nothing into the board's folder.
    expect(readdirSync(join(dir, '.molda', 'pino', 'builds', 'ctl', '3'))).toEqual(expect.arrayContaining(['board.kicad_pcb', 'circuit.json', 'result.json']))
    expect(readdirSync(join(dir, 'ctl'))).toEqual(['board.py'])

    await turn(page, 'say what is wrong')
    const told = await added(page)
    await expect(told).toContainText('Build ctl #3 made, 1 error, 1 warning: On #3: 1 errors, 1 warnings, 80 unrouted')
    await expect(told).toContainText('Not placed in the Assembly yet: ctl. mcp__molda__item_place places one.')
    await expect(told).toContainText('problem 1: two pads are too close (ctl/U1) (in ctl/board)')
    await expect(told).toContainText('problem 2: warning: board.py line 31: U2: 2 pins left open')

    // One the engine cannot build is a failed one, in pino's words.
    await turn(page, saved('# fake: fail'))
    await expect.poll(() => verdicts(dir).at(-1)).toBe('4 failed: On #4: board.py failed at line 12: invalid syntax')
  } finally {
    await app.close()
  }
})

test("the session of a project with boards is given the toolkit's sub-agent, and its prompt names it", async () => {
  const dir = tempProject()
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['pino'], items: [], links: [] }))
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_PINO_KERNEL: STAND_IN } })
  try {
    await newSession(page)
    // What the agent was started with.
    await say(page, 'argv')
    await expect(screen(page).locator('.chat-text').last()).toContainText('molda:pino:drc: Works through the design-rule errors of one pino board')
  } finally {
    await app.close()
  }
})
