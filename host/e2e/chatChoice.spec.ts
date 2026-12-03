// A new chat starts on the model and effort last chosen, against the stand-in agent (which says its argv).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { newSession, openFolder, say, screen } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

/** The config as the run has written it so far: nothing until it has. */
const kept = (path: string): Record<string, unknown> => {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  } catch {
    return {}
  }
}

const argvOf = async (page: import('@playwright/test').Page): Promise<string[]> => {
  await say(page, 'argv')
  const text = screen(page).locator('.chat-text').last()
  await expect(text).toContainText('--session-id')
  return JSON.parse((await text.textContent()) ?? '[]') as string[]
}

test('what is chosen before a chat is kept, and the next chat and the next run start on it', async () => {
  const dir = tempProject()
  const config = join(tempFolder('config'), 'config.json')
  const profile = tempFolder('profile')
  const first = await launch({ agent: true, config, profile, env: { MOLDA_TOOLKITS: tempFolder('toolkits') } })
  try {
    await openFolder(first.page, dir)
    await screen(first.page).getByRole('combobox', { name: 'Model for new chats' }).selectOption('haiku')
    await screen(first.page).getByRole('combobox', { name: 'Effort for new chats' }).selectOption('high')
    await expect.poll(() => kept(config)).toMatchObject({ agentModel: 'haiku', agentEffort: 'high' })
    await newSession(first.page)
    const argv = await argvOf(first.page)
    expect(argv).toContain('--model=haiku')
    expect(argv).toContain('--effort=high')
  } finally {
    await first.app.close()
  }

  // Another run: the menus show it, and a chat started with no word of the menus' goes by it.
  const again = await launch({ agent: true, config, profile, project: dir, env: { MOLDA_TOOLKITS: tempFolder('toolkits') } })
  try {
    await expect(screen(again.page).getByRole('combobox', { name: 'Model for new chats' })).toHaveValue('haiku')
    await expect(screen(again.page).getByRole('combobox', { name: 'Effort for new chats' })).toHaveValue('high')
    await newSession(again.page)
    expect(await argvOf(again.page)).toContain('--model=haiku')
  } finally {
    await again.app.close()
  }
})

test('a kept model the list no longer has is passed over with a quiet note, and the chat starts', async () => {
  const dir = tempProject()
  const config = join(tempFolder('config'), 'config.json')
  writeFileSync(config, JSON.stringify({ projects: [], theme: 'system', agentModel: 'retired-model', agentEffort: 'low' }))
  const { app, page } = await launch({ agent: true, config, env: { MOLDA_TOOLKITS: tempFolder('toolkits') } })
  try {
    await openFolder(page, dir)
    await expect(screen(page).getByRole('combobox', { name: 'Model for new chats' })).toHaveValue('')
    await newSession(page)
    await expect(screen(page).locator('[data-kind="note"][data-tone="quiet"]')).toContainText('retired-model')
    const argv = await argvOf(page)
    expect(argv.some((a) => a.startsWith('--model'))).toBe(false)
    expect(argv).toContain('--effort=low')
  } finally {
    await app.close()
  }
})

test('a choice made in the chat menus is kept for the next chat', async () => {
  const dir = tempProject()
  const config = join(tempFolder('config'), 'config.json')
  const { app, page } = await launch({ agent: true, config, env: { MOLDA_TOOLKITS: tempFolder('toolkits') } })
  try {
    await openFolder(page, dir)
    await newSession(page)
    await say(page, 'say hi')
    await expect(screen(page).locator('.chat-text')).toHaveText('hi')
    await screen(page).locator('.session-model').click()
    await page.getByRole('combobox', { name: 'Model', exact: true }).selectOption('haiku')
    await expect.poll(() => kept(config).agentModel).toBe('haiku')
  } finally {
    await app.close()
  }
})

test('"What are you making?" has the same menus', async () => {
  const config = join(tempFolder('config'), 'config.json')
  const { app, page } = await launch({ agent: true, config, env: { MOLDA_TOOLKITS: tempFolder('toolkits') } })
  try {
    await expect(page.getByRole('heading', { name: 'What are you making?' })).toBeVisible()
    await page.getByRole('combobox', { name: 'Model for new chats' }).selectOption('sonnet')
    await expect.poll(() => kept(config).agentModel).toBe('sonnet')
  } finally {
    await app.close()
  }
})
