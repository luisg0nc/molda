// The demo's model and its stills are made by hand (`demo/build.mjs`, then `demo/model.mjs`) and kept in the
// repository. These hold them to their size, and to the demo project they say they were made from.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { meshesOf } from '../src/model/format.mjs'
import { GROUPS, STILLS, VIEWS } from '../src/model/views.mjs'
import { dist, root } from './pages.mjs'

/** The most the model may weigh, and each still picture. A page's visitor downloads the model and two stills or so. */
const MOST_MODEL_BYTES = 450 * 1024
const MOST_STILL_BYTES = 120 * 1024

const model = join(root, 'site', 'public', 'model')
const demo = join(root, 'site', 'demo', 'sim-panel')
const made = JSON.parse(readFileSync(join(root, 'site', 'demo', 'made.json'), 'utf8'))
const header = JSON.parse(readFileSync(join(model, 'assembly.json'), 'utf8'))

test('the model is under its budget, and so is each still', () => {
  const bytes = statSync(join(model, 'assembly.bin')).size + statSync(join(model, 'assembly.json')).size
  assert(bytes <= MOST_MODEL_BYTES, `the model is ${bytes} bytes`)
  assert.equal(made.bytes.model, bytes, 'made.json is of another model')
  for (const name of STILLS) {
    for (const theme of ['light', 'dark']) {
      const size = statSync(join(model, `still-${name}-${theme}.png`)).size
      assert(size <= MOST_STILL_BYTES, `still-${name}-${theme}.png is ${size} bytes`)
    }
  }
})

test('the model was made from the demo project as it is', () => {
  const now = Object.fromEntries(
    readdirSync(demo, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(demo, join(entry.parentPath, entry.name)).split(sep).join('/'))
      .sort()
      .map((path) => [path, createHash('sha256').update(readFileSync(join(demo, path))).digest('hex')])
  )
  assert.deepEqual(now, made.sources, 'the demo project changed: run site/demo/build.mjs and model.mjs again')
})

test('the model reads whole, and every group it draws is one the views know', () => {
  const file = readFileSync(join(model, 'assembly.bin'))
  const meshes = meshesOf(header, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
  for (const mesh of meshes) {
    assert(GROUPS.includes(mesh.group), mesh.group)
    const corners = mesh.positions.length / 3
    assert(mesh.indices.length % 3 === 0 && mesh.indices.every((i) => i < corners), `${mesh.group} has an index past its corners`)
    if (mesh.colours) assert.equal(mesh.colours.length, mesh.positions.length)
  }
  for (const group of GROUPS.filter((one) => one !== 'load')) assert(meshes.some((mesh) => mesh.group === group), `nothing of ${group}`)
  for (const [name, view] of Object.entries(VIEWS)) for (const group of [...Object.keys(view.move), ...Object.keys(view.fade)]) assert(GROUPS.includes(group), `${name}: ${group}`)
})

test('the demo project passes the checks the home page quotes', () => {
  assert.equal(made.link.state, 'passing')
  assert(made.study.factor >= made.study.needs, 'the study does not hold')
})

test('the home page draws the still and asks for the model only from a script', () => {
  const home = readFileSync(join(dist, 'index.html'), 'utf8')
  assert.match(home, /<img[^>]+src="\/model\/still-whole-light\.png"/)
  assert.match(home, /<source[^>]+srcset="\/model\/still-whole-dark\.png"/)
  assert(!home.includes('assembly.bin'), 'the page itself must not ask for the model')
  assert(existsSync(join(dist, 'model', 'assembly.bin')))
})
