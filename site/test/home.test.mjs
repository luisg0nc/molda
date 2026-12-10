// What the home page says as built, before any script has run.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { made as car } from './model-data.mjs'
import { read, root, words } from './pages.mjs'

const panel = JSON.parse(readFileSync(join(root, 'site', 'demo', 'made.json'), 'utf8'))
const study = JSON.parse(readFileSync(join(root, 'site', 'demo', 'rc-car', 'wing-load', 'study.json'), 'utf8'))

test('each toolkit has its line, which reads whole', () => {
  const home = words(read('index.html'))
  for (const line of [
    'torno gives Claude the tools to model parts.',
    'pino gives Claude the tools to design circuit boards.',
    'limite lets Claude check whether a part is strong enough.',
    'tunel lets Claude see how air flows round a part.'
  ]) {
    assert(home.includes(line), `the home page does not say "${line}"`)
  }
})

test('the home page quotes the car’s checks as MOLDA said them', () => {
  const home = words(read('index.html'))
  const link = car.checks.find((check) => check.id === car.model.linkChecks[0])
  assert(home.includes(link.requirement), 'the requirement')
  assert(home.includes(link.verdict), 'its verdict')
  assert(home.includes(`factor of ${car.strength.factor} where it needs ${car.strength.needs}`), "the study's factor")
  assert(home.includes(`${car.model.stress.misesMpa} MPa`), "the study's stress, on its legend")
  assert(home.includes(`by its wing: ${car.strength.forceN[2]} N`), "the study's load")
  assert(/estimate/i.test(home), 'a printed part’s result is an estimate, and the page says so')
})

test('the study’s load is what its note says, and the page says the same of it', () => {
  const home = words(read('index.html'))
  assert.deepEqual(car.strength.forceN, study.loads[0].force_n)
  for (const said of ['500 g', '3 times', `${car.strength.forceN[2]} N`]) assert(study.note.includes(said), `the note does not say ${said}`)
  assert(home.includes('three times a 500 g car'), 'the weight and the margin')
})

test('the home page quotes the flow study as MOLDA said it', () => {
  const home = words(read('index.html'))
  const { flow } = car
  assert(home.includes(`${flow.total.dragN} N of drag`), 'the drag')
  assert(home.includes(`drag coefficient of ${flow.total.cd.toFixed(2)}`), 'the drag coefficient')
  assert(home.includes(`down with ${flow.items.wing.downforceN} N`), "the wing's downforce")
  assert(home.includes(`${flow.cells.toLocaleString('en')} cells`), 'the cells')
  assert(home.includes(`It ${flow.settled} on`), 'how well it settled')
  assert(/quick mesh/.test(home) && home.includes('how far to trust it'), 'a quick mesh, and how far to trust it')
  assert(home.includes('The wheels stand still'), 'that the wheels do not turn in it')
})

test('how it works reads from the first sentence to the last with no script', () => {
  const page = words(read('index.html'))
  for (const part of ['A panel for a flight sim', panel.link.verdict, '1 waiting for you', '3 entries', 'Open the Brief', 'J1: USB-C or micro USB?', 'box', 'buttons', 'arm']) assert(page.includes(part), part)
})
