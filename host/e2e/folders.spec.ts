// A test run puts nothing in MOLDA's own folders (`main/paths.ts`). The run's home and XDG folders are temporary
// ones, so what would have landed in a person's lands where it can be seen.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { composer, newSession, openFolder, say, screen, status } from './helpers'
import { launch, tempFolder, tempProject } from './launch'

/** Where each platform's folders are under a home, whose XDG folders are the usual ones (`launch.ts`). */
const PARENTS = ['.config', '.local/share', '.cache', 'Library/Application Support', 'Library/Caches', 'AppData/Roaming', 'AppData/Local']

/** MOLDA's folders under a home, by either of its names. */
const moldaFolders = (home: string): string[] =>
  PARENTS.flatMap((parent) => (existsSync(join(home, parent)) ? readdirSync(join(home, parent)).filter((name) => /^molda$/i.test(name)).map((name) => `${parent}/${name}`) : []))

test('a test run that writes all MOLDA writes leaves its settings, data and cache folders alone', async () => {
  const dir = tempProject()
  // A folder with settings of its own: MOLDA asks before the first chat, and keeps the answer in its data.
  mkdirSync(join(dir, '.claude'))
  writeFileSync(join(dir, '.claude', 'settings.json'), '{}\n')
  const profile = tempFolder('profile')
  const { app, page, home } = await launch({ agent: true, profile, unnamedConfig: true })
  try {
    // Electron's own are the run's profile, all of them.
    expect(await app.evaluate(({ app: main }) => [main.getPath('userData'), main.getPath('sessionData'), main.getPath('crashDumps')])).toEqual([profile, profile, join(profile, 'crashes')])
    await openFolder(page, dir)
    await screen(page).getByRole('button', { name: 'New session', exact: true }).click()
    await screen(page).getByRole('button', { name: 'Trust and start', exact: true }).click()
    await expect(composer(page)).toBeVisible()
    await say(page, 'hello')
    await expect(status(page)).toHaveText('Idle')
    // What was written is in the profile: the check below is not of a run that wrote nothing.
    await expect.poll(() => ['trusted.json', 'models.json', 'agent'].filter((name) => existsSync(join(profile, name)))).toEqual(['trusted.json', 'models.json', 'agent'])
  } finally {
    await app.close()
  }
  expect(moldaFolders(home)).toEqual([])
})

test('nor does a run that makes its own profile, with a config file named', async () => {
  const dir = tempProject()
  const { app, page, config, home } = await launch({ agent: true })
  try {
    await openFolder(page, dir)
    await newSession(page)
    await expect.poll(() => existsSync(config)).toBe(true)
  } finally {
    await app.close()
  }
  expect(moldaFolders(home)).toEqual([])
})
