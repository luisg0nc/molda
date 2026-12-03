import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { newSession, say, screen, status, turn } from './helpers'
import { launch, tempProject } from './launch'

/** A project whose file lists these items, each with its folder. */
function projectWith(...ids: string[]): string {
  const dir = tempProject()
  for (const id of ids) mkdirSync(join(dir, id))
  const items = ids.map((id) => ({ id, toolkit: 'example', kind: 'note', folder: id }))
  writeFileSync(join(dir, 'molda.json'), JSON.stringify({ format: 1, name: 'lamp', toolkits: ['example'], items }))
  return dir
}

const selected = (page: Page) => page.evaluate(() => window.molda.selection.get(window.__moldaTest!.state().project!.id))

test('the agent and the window select, each hears it, and the next prompt is told', async () => {
  const { app, page } = await launch({ agent: true, project: projectWith('box', 'buttons') })
  try {
    await newSession(page)
    await page.evaluate(() => {
      const heard: unknown[] = []
      Object.assign(window, { heardSelections: heard })
      window.molda.selection.onChange((m) => heard.push(m.selection))
    })
    await say(page, 'tool mcp__molda__select {"refs":["box/title"]}')
    // The card first: the status may still read Idle when the prompt has only just been sent.
    await expect(screen(page).locator('.chat-tool[data-own]')).toHaveAttribute('data-state', 'done')
    await expect(status(page)).toHaveText('Idle')
    expect(await selected(page)).toEqual({ refs: ['box/title'], from: 'agent' })

    await say(page, 'say again')
    // The first prompt had the toolkit's lines alone; this one has the selection before them.
    await expect(screen(page).getByRole('button', { name: 'Show text' })).toHaveCount(2)
    await expect(status(page)).toHaveText('Idle')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).toContainText('Selected (agent): box/title')

    const answers = await page.evaluate(async () => {
      const id = window.__moldaTest!.state().project!.id
      return [await window.molda.selection.set(id, ['lid'], 'scene'), await window.molda.selection.set(id, ['buttons'], 'agent'), await window.molda.selection.set(id, ['buttons'], 'scene')]
    })
    expect(answers).toEqual([
      { ok: false, problem: 'There is no item "lid", so "lid" cannot be selected. The items are box, buttons.' },
      { ok: false, problem: 'A selection comes from the scene, a view, the person or the agent.' },
      { ok: true }
    ])
    expect(await page.evaluate(() => (window as unknown as { heardSelections: unknown[] }).heardSelections)).toEqual([
      { refs: ['box/title'], from: 'agent' },
      { refs: ['buttons'], from: 'scene' }
    ])
  } finally {
    await app.close()
  }
})

test("the chat says what goes with the next message, as the prompt's line does, and clears it", async () => {
  const { app, page } = await launch({ agent: true, project: projectWith('box') })
  try {
    await newSession(page)
    const chip = screen(page).locator('.chat-selection')
    await expect(chip).toHaveCount(0)
    expect(await page.evaluate(() => window.molda.selection.set(window.__moldaTest!.state().project!.id, ['box/title'], 'scene'))).toEqual({ ok: true })
    await expect(chip).toBeVisible()
    // Main's words for it, which the chip shows once it has them: the label, where the kind has one of its own.
    const said = await page.evaluate(() => window.molda.selection.said(window.__moldaTest!.state().project!.id))
    const { ref, label } = said.entries[0]!
    const shown = label !== undefined && label !== 'box' ? label : ref
    await expect(chip.locator('.chat-selection-words')).toHaveText(`With your message: ${shown}`)

    await turn(page, 'say first')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    // And the agent was told of just that.
    await expect(screen(page).locator('.chat-added-text').last()).toContainText(`Selected (scene): ${ref}${label === undefined ? '' : ` (${label})`}`)
    await expect(chip).toBeVisible()

    await chip.getByRole('button', { name: 'Clear the selection' }).click()
    await expect(chip).toHaveCount(0)
    expect((await selected(page)).refs).toEqual([])
    await turn(page, 'say second')
    await screen(page).getByRole('button', { name: 'Show text' }).last().click()
    await expect(screen(page).locator('.chat-added-text').last()).not.toContainText('Selected')
  } finally {
    await app.close()
  }
})
