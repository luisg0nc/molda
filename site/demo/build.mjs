// Has MOLDA build the panel project, `sim-panel/`, says where each build's folder is, and writes `made.json` from what
// MOLDA said of its link. Run by hand, never by a test or CI: it needs uv, KiCad 10 and CalculiX, and a first run
// fetches the toolkits' Python environments (about 1 GB). See README.md.
//
// It drives the built app as the specs do, in a hidden window (`MOLDA_TEST=1`), on a copy of the project. The app has a
// home, a profile and a uv cache of its own under the run folder, so nothing of the person's is read or written. No
// agent is run, and pino asks the network nothing. `drive.mjs` holds what it shares with `build-car.mjs`.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { appEnv, launch, makeReady, newest, openProject, run, sleep, until } from './drive.mjs'

const demo = fileURLToPath(new URL('./sim-panel', import.meta.url))
const project = join(run, 'sim-panel')
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))

mkdirSync(join(run, 'home'), { recursive: true })
// A copy each time, so that what MOLDA keeps in a project never lands in the repository.
rmSync(project, { recursive: true, force: true })
// With the config of an earlier run, MOLDA would open that project at start, before the environments are looked at.
rmSync(join(run, 'config.json'), { force: true })
cpSync(demo, project, { recursive: true })

let verdicts
const { app, page } = await launch(appEnv({ config: join(run, 'config.json') }))
try {
  // The environments, each made by the button a person would press.
  await makeReady(page, ['torno', 'pino', 'limite'])
  await openProject(page, project)

  for (const item of ['box', 'arm', 'buttons', 'arm-load']) {
    const record = await until(`a build of ${item}`, () => newest(project, item), 600_000)
    console.log(`${item}: build #${record.number}, ${record.status}: ${record.verdict}`)
  }
  // The checks of the brief run after the builds are looked at.
  await sleep(5000)
  const state = join(project, '.molda', 'brief-state.json')
  verdicts = existsSync(state) ? json(state).verdicts : {}
  console.log('verdicts:', JSON.stringify(verdicts))
  for (const toolkit of ['torno', 'pino', 'limite']) {
    const builds = join(project, '.molda', toolkit, 'builds')
    if (!existsSync(builds)) continue
    for (const item of readdirSync(builds)) console.log(`${builds}/${item}: ${readdirSync(join(builds, item)).join(' ')}`)
  }
} finally {
  await app.close()
}

// made.json: what "How it works" and the part-and-board quickstart quote of the panel ---------------------------------

const entry = json(join(demo, '.molda', 'brief.json')).entries.find((one) => one.check)
const verdict = verdicts[entry.id]
if (!verdict || verdict.words === 'Not checked yet') {
  console.log(`made.json is left as it was: the link's check (${entry.id}) has no verdict`)
  process.exit(1)
}
const said = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).split('\n')[0].trim()
/** Every file of the panel project, by its path in it, with its SHA-256. */
const sources = Object.fromEntries(
  readdirSync(demo, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile())
    .map((one) => relative(demo, join(one.parentPath, one.name)).split(sep).join('/'))
    .sort()
    .map((path) => [path, createHash('sha256').update(readFileSync(join(demo, path))).digest('hex')])
)
const made = {
  made: new Date().toISOString().slice(0, 10),
  with: {
    uv: said('uv', ['--version']).replace(/ \(.*/, ''),
    kicad: said('kicad-cli', ['version']),
    calculix: execFileSync('sh', ['-c', 'ccx -v 2>&1 || true'], { encoding: 'utf8' }).match(/Version ([\d.]+)/)?.[1] ?? 'unknown'
  },
  sources,
  link: { requirement: entry.text, verdict: verdict.words, state: verdict.state }
}
writeFileSync(fileURLToPath(new URL('./made.json', import.meta.url)), `${JSON.stringify(made, null, 2)}\n`)
console.log('wrote site/demo/made.json')
