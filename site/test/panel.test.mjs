// The panel project, `demo/sim-panel/`, is built by hand (`demo/build.mjs`), which writes `demo/made.json`. "How it
// works" and the part-and-board quickstart quote its link from there. These hold that file to the project as it is.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { root } from './pages.mjs'

const demo = join(root, 'site', 'demo', 'sim-panel')
const made = JSON.parse(readFileSync(join(root, 'site', 'demo', 'made.json'), 'utf8'))

test('made.json was made from the panel project as it is', () => {
  const now = Object.fromEntries(
    readdirSync(demo, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(demo, join(entry.parentPath, entry.name)).split(sep).join('/'))
      .sort()
      .map((path) => [path, createHash('sha256').update(readFileSync(join(demo, path))).digest('hex')])
  )
  assert.deepEqual(now, made.sources, 'the panel project changed: run site/demo/build.mjs again')
})

test('the panel project passes the check the pages quote', () => {
  const brief = JSON.parse(readFileSync(join(demo, '.molda', 'brief.json'), 'utf8'))
  assert.equal(made.link.requirement, brief.entries.find((entry) => entry.check).text)
  assert.equal(made.link.state, 'passing')
})
