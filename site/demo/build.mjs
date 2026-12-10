// Has MOLDA build the demo project, and says where each build's folder is. Run by hand, never by a test or CI: it needs
// uv, KiCad 10 and CalculiX, and a first run fetches the toolkits' Python environments (about 1 GB). See README.md.
//
// It drives the built app as the specs do, in a hidden window (`MOLDA_TEST=1`), on a copy of the project. The app has a
// home, a profile and a uv cache of its own under the run folder, so nothing of the person's is read or written. No
// agent is run, and pino asks the network nothing. `drive.mjs` holds what it shares with `build-car.mjs`.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { appEnv, launch, makeReady, newest, openProject, run, sleep, until } from './drive.mjs'

const project = join(run, 'sim-panel')

mkdirSync(join(run, 'home'), { recursive: true })
// A copy each time, so that what MOLDA keeps in a project never lands in the repository.
rmSync(project, { recursive: true, force: true })
// With the config of an earlier run, MOLDA would open that project at start, before the environments are looked at.
rmSync(join(run, 'config.json'), { force: true })
cpSync(fileURLToPath(new URL('./sim-panel', import.meta.url)), project, { recursive: true })

const { app, page } = await launch(appEnv({ config: join(run, 'config.json') }))
try {
  // The environments, each made by the button a person would press.
  await makeReady(page, ['torno', 'pino', 'limite'])
  await openProject(page, project)

  for (const item of ['box', 'arm', 'buttons', 'arm-load']) {
    const record = await until(`a build of ${item}`, () => newest(project, item), 600_000)
    console.log(`${item}: build #${record.number}, ok ${record.ok}: ${record.verdict}`)
  }
  // The checks of the brief run after the builds are looked at.
  await sleep(5000)
  const state = join(project, '.molda', 'brief-state.json')
  const verdicts = existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')).verdicts : {}
  console.log('verdicts:', JSON.stringify(verdicts))
  writeFileSync(join(run, 'verdicts.json'), `${JSON.stringify(verdicts, null, 2)}\n`)
  for (const toolkit of ['torno', 'pino', 'limite']) {
    const builds = join(project, '.molda', toolkit, 'builds')
    if (!existsSync(builds)) continue
    for (const item of readdirSync(builds)) console.log(`${builds}/${item}: ${readdirSync(join(builds, item)).join(' ')}`)
  }
} finally {
  await app.close()
}
