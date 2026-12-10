// The car project, `demo/rc-car/`, is built by hand (`demo/build-car.mjs`), which writes `demo/made-car.json`. These
// hold that file to the project as it is, so that a change to a source fails here until the project is built again.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { root } from './pages.mjs'

const demo = join(root, 'site', 'demo', 'rc-car')
const made = JSON.parse(readFileSync(join(root, 'site', 'demo', 'made-car.json'), 'utf8'))

test('made-car.json was made from the car project as it is', () => {
  const now = Object.fromEntries(
    readdirSync(demo, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(demo, join(entry.parentPath, entry.name)).split(sep).join('/'))
      .sort()
      .map((path) => [path, createHash('sha256').update(readFileSync(join(demo, path))).digest('hex')])
  )
  assert.deepEqual(now, made.sources, 'the car project changed: run site/demo/build-car.mjs again')
})

test('every build of the car project ended well', () => {
  for (const [item, build] of Object.entries(made.builds)) assert.equal(build.status, 'ok', `${item}: ${build.verdict}`)
})

test('every check of the car project passes', () => {
  const brief = JSON.parse(readFileSync(join(demo, '.molda', 'brief.json'), 'utf8'))
  const checked = brief.entries.filter((entry) => entry.check).map((entry) => entry.id)
  assert.deepEqual(made.checks.map((check) => check.id), checked)
  for (const check of made.checks) assert.equal(check.state, 'passing', `${check.id}: ${check.verdict}`)
  assert(made.strength.factor >= made.strength.needs, 'the wing-load study does not hold')
  assert.notEqual(made.flow.settled, 'not settled', 'the flow study did not settle')
})
