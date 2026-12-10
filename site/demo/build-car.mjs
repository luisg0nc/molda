// Has MOLDA build the car project, `rc-car/`, prints how each build and each check of its brief came out, and writes
// `made-car.json` from those builds. Run by hand, never by a test or CI. See README.md.
//
// It needs uv, KiCad 10 and CalculiX on this computer, and for the flow study either OpenFOAM (ESI's, v2406 or newer)
// or Docker. This script runs tunel's engine in its container with Docker, as a person would choose in the Toolkits
// room ("In a container", then "Get the image", about 634 MB). A first run also fetches the other toolkits' Python
// environments, about 1 GB.
//
// It drives the built app as `build.mjs` does (`drive.mjs`): a hidden window (`MOLDA_TEST=1`), a copy of the project
// in the run folder, a home, a profile and a uv cache of its own there, no agent, and pino asks the network nothing.
// Under test MOLDA asks no container runtime unless one is named, so this names Docker (`MOLDA_CONTAINER_CMD`).

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { appEnv, launch, makeReady, newest, openProject, records, root, run, sleep, until } from './drive.mjs'

const demo = fileURLToPath(new URL('./rc-car', import.meta.url))
const project = join(run, 'rc-car')
const config = join(run, 'config-car.json')
const ITEMS = ['body', 'wing', 'chassis', 'wheels', 'controller', 'radio', 'lights', 'wing-load', 'airflow']
const TOOLKITS = ['torno', 'pino', 'limite', 'tunel']
/**
 * The CPUs the app may run on. tunel solves with all but two of them, so 18 gives a solve of 16 processes and leaves
 * the rest of the computer to whoever is using it. tunel has no setting of its own for this.
 */
const CPUS = '0-17'
const RUNTIME = '/usr/bin/docker'

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const said = (program, args) => {
  try {
    return execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    return 'unknown'
  }
}

if (spawnSync('taskset', ['-a', '-cp', CPUS, String(process.pid)], { stdio: 'ignore' }).status !== 0) {
  console.log(`taskset failed: the app may use every CPU, and a flow study as many processes as tunel picks`)
}

mkdirSync(join(run, 'home'), { recursive: true })
// A copy each time, so that what MOLDA keeps in a project never lands in the repository.
rmSync(project, { recursive: true, force: true })
cpSync(demo, project, { recursive: true })
// A config of this run's own: no project to open at start, and tunel's engine in its container.
writeFileSync(config, `${JSON.stringify({ projects: [], engineIn: { tunel: 'container' } }, null, 2)}\n`)

const started = Date.now()
const { app, page } = await launch(appEnv({ config, more: { MOLDA_CONTAINER_CMD: RUNTIME } }))
let verdicts
try {
  await makeReady(page, TOOLKITS)
  console.log(`toolkits ready after ${Math.round((Date.now() - started) / 1000)} s`)
  await openProject(page, project)

  for (const item of ITEMS) {
    const record = await until(`a build of ${item}`, () => newest(project, item), 3_600_000)
    console.log(`${item}: build #${record.number}, ${record.status}: ${record.verdict}`)
  }
  // Until no build has ended for a while: a reader may be built again after what it reads.
  const count = () => ITEMS.map((item) => records(project, item).length).join()
  let last = count()
  await until('the builds to stop', async () => {
    await sleep(20_000)
    const now = count()
    const quiet = now === last
    last = now
    return quiet
  }, 3_600_000)

  // The checks of the brief run after the builds are looked at.
  const brief = json(join(project, '.molda', 'brief.json'))
  const checked = brief.entries.filter((entry) => entry.check).map((entry) => entry.id)
  const state = join(project, '.molda', 'brief-state.json')
  verdicts = await until('every check to run', () => {
    const found = existsSync(state) ? json(state).verdicts ?? {} : {}
    return checked.every((id) => found[id] && found[id].words !== 'Not checked yet') ? found : null
  }, 120_000)
} finally {
  await app.close()
}

// What came out ---------------------------------------------------------------------------------------------------------

const brief = json(join(project, '.molda', 'brief.json'))
const checks = brief.entries
  .filter((entry) => entry.check)
  .map((entry) => ({ id: entry.id, requirement: entry.text, state: verdicts[entry.id].state, verdict: verdicts[entry.id].words }))
for (const check of checks) console.log(`${check.id} ${check.state}: ${check.verdict}`)

const builds = Object.fromEntries(
  ITEMS.map((item) => {
    const record = newest(project, item)
    const seconds = Math.round((Date.parse(record.endedAt) - Date.parse(record.startedAt)) / 100) / 10
    return [item, { number: record.number, status: record.status, verdict: record.verdict, seconds, counts: record.counts }]
  })
)
writeFileSync(join(run, 'car-builds.json'), `${JSON.stringify({ builds, checks, records: Object.fromEntries(ITEMS.map((item) => [item, records(project, item)])) }, null, 2)}\n`)
console.log(`the records are in ${relative(root, join(run, 'car-builds.json'))}`)
for (const [item, build] of Object.entries(builds)) console.log(`${item}: build #${build.number} took ${build.seconds} s`)

const failed = Object.entries(builds).filter(([, build]) => build.status !== 'ok').map(([item]) => item)
if (failed.length > 0) {
  console.log(`made-car.json is left as it was: ${failed.join(', ')} did not build`)
  process.exit(1)
}

// made-car.json ---------------------------------------------------------------------------------------------------------

const molda = json(join(demo, 'molda.json'))
/** The build's own folder of the newest record of an item. */
const folderOf = (item) => {
  const { toolkit } = molda.items.find((one) => one.id === item)
  return join(project, '.molda', toolkit, 'builds', item, String(newest(project, item).number))
}
const round = (n, places = 3) => Math.round(n * 10 ** places) / 10 ** places
const manifest = (id) => json(join(root, 'toolkits', id, 'toolkit.json'))

/** Every file of the car project, by its path in it, with its SHA-256. */
const sources = Object.fromEntries(
  readdirSync(demo, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(demo, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
    .map((path) => [path, createHash('sha256').update(readFileSync(join(demo, path))).digest('hex')])
)

const flow = json(join(folderOf('airflow'), 'result.json'))
const forces = ({ drag_n: drag, lift_n: lift, cd, cl }) => ({ dragN: round(drag), downforceN: round(-lift), cd: round(cd), cl: round(cl) })
const strength = json(join(folderOf('wing-load'), 'result.json'))
const study = json(join(demo, 'wing-load', 'study.json'))
const tunel = manifest('tunel')

const made = {
  made: new Date().toISOString().slice(0, 10),
  with: {
    molda: json(join(root, 'package.json')).version,
    toolkits: Object.fromEntries(TOOLKITS.map((id) => [id, manifest(id).version])),
    uv: said('uv', ['--version']).replace(/ \(.*/, ''),
    kicad: said('kicad-cli', ['version']),
    calculix: execFileSync('sh', ['-c', 'ccx -v 2>&1 || true'], { encoding: 'utf8' }).match(/Version ([\d.]+)/)?.[1] ?? 'unknown',
    openfoam: flow.versions?.solver ?? 'unknown',
    gmshInTunel: flow.versions?.gmsh ?? 'unknown',
    tunelImage: `${tunel.container.image}@${tunel.container.digests['linux/amd64']}`
  },
  sources,
  builds,
  checks,
  flow: {
    speedMs: flow.wind.speed_ms,
    mesh: flow.mesh.name,
    cells: flow.mesh.cells,
    layersShare: flow.mesh.layers_share,
    yPlus: flow.mesh.yplus,
    settled: flow.settled === 'nearly' ? 'nearly settled' : flow.settled,
    dragMoved: flow.drag_moved,
    iterations: flow.iterations,
    referenceAreaMm2: round(flow.reference.area_mm2, 0),
    total: forces(flow.forces.total),
    items: Object.fromEntries(Object.entries(flow.forces.items).map(([id, of]) => [id, forces(of)])),
    verdict: builds.airflow.verdict
  },
  strength: {
    factor: Math.floor(strength.factor * 10) / 10,
    needs: study.safety,
    governs: strength.governs,
    maxMpa: round(strength.stress.max_mpa, 4),
    bendsMm: round(strength.deflection.max_mm, 4),
    forceN: study.loads[0].force_n,
    verdict: builds['wing-load'].verdict
  }
}
writeFileSync(fileURLToPath(new URL('./made-car.json', import.meta.url)), `${JSON.stringify(made, null, 2)}\n`)
console.log('wrote site/demo/made-car.json')
