// Long jobs, with the example toolkit's `slow_count` (`pnpm build` first) and the stand-in agent: never the real claude.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { newSession, openFolder, screen, turn } from './helpers'
import { exampleToolkitAlone, launch, tempProject } from './launch'

/** `molda.json` with these notes of the example toolkit. */
function writeNotes(dir: string, ids: string[]): void {
  const items = ids.map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id, frame: { position: [0, 0, 0], rotation: [0, 0, 0] } }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items, links: [] }))
}

function notesProject(name: string, ids: string[]): string {
  const dir = tempProject(name)
  for (const id of ids) {
    mkdirSync(join(dir, id))
    writeFileSync(join(dir, id, 'note.md'), `# ${id}\n`)
  }
  writeNotes(dir, ids)
  return dir
}

const jobsIn = (page: Page) => page.locator('[data-region="status"] .status-job')
const count = (item: string): string => `tool mcp__molda__example_slow_count {"item":"${item}","to":1000,"every_ms":100}`

/** What the last card of a tool of MOLDA's holds, opened. */
async function lastCard(page: Page) {
  const card = screen(page).locator('.chat-tool[data-own]').last()
  await expect(card).toHaveAttribute('data-state', /^(done|error)$/)
  await card.locator('.chat-tool-line').click()
  return card
}

/** What the host added to the last prompt, opened. */
async function added(page: Page) {
  await screen(page).getByRole('button', { name: 'Show text' }).last().click()
  return screen(page).locator('.chat-added-text').last()
}

test('a job shows in the status line with its last line, Cancel ends it, and the next prompt says so once', async () => {
  const { app, page } = await launch({ agent: true, project: notesProject('lamp', ['todo']), env: { MOLDA_TOOLKITS: exampleToolkitAlone() } })
  try {
    await newSession(page)
    // The tool answers at once: the turn ends while the job runs.
    await turn(page, count('todo'))
    await expect(await lastCard(page)).toContainText('Counting to 1000 on todo.')
    await expect(jobsIn(page)).toContainText('Counting for todo')
    await expect(jobsIn(page).locator('.status-job-line')).toHaveText(/^Counted \d+ of 1000\.$/)

    await turn(page, count('todo'))
    const second = await lastCard(page)
    await expect(second).toHaveAttribute('data-state', 'error')
    await expect(second).toContainText('todo is already running Counting.')

    await turn(page, 'tool mcp__molda__builds {"item":"todo"}')
    await expect(await lastCard(page)).toContainText(/Job running on todo: Counting, since \S+\. Last line: Counted \d+ of 1000\./)

    await page.getByRole('button', { name: 'Cancel Counting for todo' }).click()
    await expect(jobsIn(page)).toHaveCount(0)

    await turn(page, 'say hello')
    await expect(await added(page)).toContainText(/Counting for todo ended: Cancelled at \d+ of 1000\./)
    await turn(page, 'tool mcp__molda__jobs {}')
    await expect(await added(page)).not.toContainText('ended:')
    await expect(await lastCard(page)).toContainText(/Counting for todo ended \S+: Cancelled at \d+ of 1000\./)
  } finally {
    await app.close()
  }
})

test('a job is cancelled when its item leaves the project, its project is closed or its toolkit switched off, and a quit ends one', async () => {
  const dir = notesProject('lamp', ['todo', 'lid'])
  const other = notesProject('other', [])
  const { app, page } = await launch({ agent: true, project: dir, env: { MOLDA_TOOLKITS: exampleToolkitAlone(), MOLDA_TEST_SIZE: '1120x700' } })
  let closed = false
  try {
    await newSession(page)
    await turn(page, count('todo'))
    await turn(page, count('lid'))
    await expect(jobsIn(page)).toHaveCount(2)
    // The window is at its smallest: each job's Cancel is there whole.
    for (const item of ['todo', 'lid']) await expect(page.getByRole('button', { name: `Cancel Counting for ${item}` })).toBeInViewport({ ratio: 1 })

    // Taken out by hand: the next write finds the file changed, and the app takes it as it is.
    writeNotes(dir, ['todo'])
    await turn(page, 'tool mcp__molda__item_place {"item":"todo","position":[60,0,0]}')
    await expect(jobsIn(page)).toHaveCount(1)
    await expect(jobsIn(page)).toContainText('Counting for todo')

    expect(await openFolder(page, other)).toMatchObject({ ok: true })
    await expect(jobsIn(page)).toHaveCount(0)
    expect(await openFolder(page, dir)).toMatchObject({ ok: true })
    await expect(jobsIn(page)).toHaveCount(0)
    await newSession(page)
    await turn(page, 'say hello')
    await expect(await added(page)).toContainText(/Counting for todo ended: Cancelled at \d+ of 1000\./)

    await turn(page, count('todo'))
    await expect(jobsIn(page)).toHaveCount(1)

    // Switched off in the project: its job is cancelled, and the session that still has its tool starts none.
    await page.evaluate(() => window.molda.project.setToolkit('example', false))
    await expect(jobsIn(page)).toHaveCount(0)
    await turn(page, count('todo'))
    await expect(await added(page)).toContainText(/Counting for todo ended: Cancelled at \d+ of 1000\./)
    const refused = await lastCard(page)
    await expect(refused).toHaveAttribute('data-state', 'error')
    await expect(refused).toContainText('Example is switched off in this project.')
    await expect(jobsIn(page)).toHaveCount(0)
    await page.evaluate(() => window.molda.project.setToolkit('example', true))

    await turn(page, count('todo'))
    await expect(jobsIn(page)).toHaveCount(1)
    const asked = Date.now()
    closed = true
    await app.close()
    // The job heeds its signal: the quit waits no 10 s for it.
    expect(Date.now() - asked).toBeLessThan(8000)
  } finally {
    if (!closed) await app.close()
  }
})
