// The chat end to end, against the stand-in agent: never the real claude.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { agentsIn, barName, newSession, openFolder, say, screen, status, tree, turn } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

test('a prompt is answered in the chat, and all that is written in the folder is under .molda', async () => {
  const dir = tempProject()
  const profile = tempFolder('profile')
  // With no toolkit: the chat's own writes alone. What toolkits add to the agent's files is `mcp.spec.ts`'s.
  const { app, page } = await launch({ agent: true, profile, env: { MOLDA_TOOLKITS: tempFolder('toolkits') } })
  try {
    await openFolder(page, dir)
    await expect(barName(page)).toHaveText('lamp')
    await newSession(page)
    expect(agentsIn(dir)).toHaveLength(1)
    await say(page, 'hello')
    await expect(screen(page).locator('.chat-user')).toContainText('hello')
    await expect(screen(page).locator('.chat-text')).toHaveText('hello')
    await expect(screen(page).locator('.chat-turn')).toHaveCount(1)
    await expect(status(page)).toHaveText('Idle')

    // One log of the one conversation, and what says which conversation to resume: nothing else.
    const log = /^\.molda\/chat\/[0-9a-f-]{36}\.jsonl$/
    await expect.poll(() => tree(dir).filter((path) => log.test(path)).length).toBe(1)
    await expect.poll(() => tree(dir).filter((path) => !log.test(path))).toEqual(['.molda', '.molda/.gitignore', '.molda/chat', '.molda/session.json'])
    // MOLDA's own is in its user data: what it was told of models, and the file the agent was given by path.
    await expect.poll(() => existsSync(join(profile, 'models.json'))).toBe(true)
    expect(tree(join(profile, 'agent'))).toEqual([expect.stringMatching(/\.mcp\.json$/)])

    // Closing the project ends its session.
    await page.getByRole('button', { name: 'Close project', exact: true }).click()
    await expect(barName(page)).toHaveCount(0)
    expect(agentsIn(dir)).toEqual([])
    await expect.poll(() => tree(join(profile, 'agent'))).toEqual([])
  } finally {
    await app.close()
  }
})

test('a quit ends the session and keeps the project to be opened again, with its conversation to resume', async () => {
  const dir = tempProject()
  const first = await launch({ agent: true, project: dir })
  try {
    await newSession(first.page)
    await say(first.page, 'say first words')
    await expect(screen(first.page).locator('.chat-text')).toHaveText('first words')
    await expect(status(first.page)).toHaveText('Idle')
    expect(agentsIn(dir)).toHaveLength(1)
  } finally {
    await first.app.close()
  }
  await expect.poll(() => agentsIn(dir)).toEqual([])

  const again = await launch({ agent: true, config: first.config })
  try {
    await expect(barName(again.page)).toHaveText('lamp')
    await expect(screen(again.page).locator('.chat-earlier')).toContainText('first words')
    await expect(screen(again.page).getByRole('button', { name: 'Resume', exact: true })).toBeVisible()
    // Nothing starts until the person acts.
    expect(agentsIn(dir)).toEqual([])
  } finally {
    await again.app.close()
  }
})

test('a run of calls to one tool is one line with its count, which opens to each call', async () => {
  const { app, page } = await launch({ agent: true, project: tempProject() })
  try {
    await newSession(page)
    await turn(page, Array.from({ length: 4 }, () => 'tool mcp__molda__project {}').join('\n'))
    const fold = screen(page).locator('.chat-fold')
    await expect(fold).toHaveCount(1)
    await expect(fold.locator('.chat-tool-label')).toHaveText('MOLDA · project, 4 calls')
    await expect(screen(page).locator('.chat-tool[data-kind="tool"]')).toHaveCount(0)
    await fold.getByRole('button', { name: 'MOLDA · project, 4 calls' }).click()
    await expect(fold.locator('.chat-tool[data-kind="tool"]')).toHaveCount(4)
    // Each call opens as any card does.
    await fold.locator('.chat-tool[data-kind="tool"] .chat-tool-line').first().click()
    await expect(fold.locator('.chat-tool-body')).toContainText('Result')
  } finally {
    await app.close()
  }
})
