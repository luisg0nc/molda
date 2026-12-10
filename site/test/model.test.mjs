// The home page's model and its stills are made by hand from the car's builds (`demo/build-car.mjs`, then
// `demo/model.mjs`) and kept in the repository. These hold them to their size, and to the builds `made-car.json` says.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { meshesOf } from '../src/model/format.mjs'
import { GROUPS, STILLS, VIEWS } from '../src/model/views.mjs'
import { made } from './model-data.mjs'
import { dist, root } from './pages.mjs'

/** The most the model may weigh, and each still picture. A page's visitor downloads the model and two stills or so. */
const MOST_MODEL_BYTES = 450 * 1024
const MOST_STILL_BYTES = 120 * 1024

const model = join(root, 'site', 'public', 'model')
const header = JSON.parse(readFileSync(join(model, 'assembly.json'), 'utf8'))

test('the model is under its budget, and so is each still', () => {
  const bytes = statSync(join(model, 'assembly.bin')).size + statSync(join(model, 'assembly.json')).size
  assert(bytes <= MOST_MODEL_BYTES, `the model is ${bytes} bytes`)
  for (const name of STILLS) {
    for (const theme of ['light', 'dark']) {
      const size = statSync(join(model, `still-${name}-${theme}.png`)).size
      assert(size <= MOST_STILL_BYTES, `still-${name}-${theme}.png is ${size} bytes`)
    }
  }
})

test('the model was made from the builds made-car.json quotes', () => {
  assert(made.model, 'made-car.json has no model: run site/demo/model.mjs after build-car.mjs')
  const bytes = statSync(join(model, 'assembly.bin')).size + statSync(join(model, 'assembly.json')).size
  assert.equal(made.model.bytes, bytes, 'made-car.json is of another model')
  assert.equal(made.model.hash, createHash('sha256').update(readFileSync(join(model, 'assembly.bin'))).digest('hex'), 'made-car.json is of another model')
  for (const [item, build] of Object.entries(made.builds)) assert.equal(made.model.of[item], build.number, `${item}: the model is of another build`)
})

test('the model reads whole, and every group it draws is one the views know', () => {
  const file = readFileSync(join(model, 'assembly.bin'))
  const meshes = meshesOf(header, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
  for (const mesh of meshes) {
    assert(GROUPS.includes(mesh.group), mesh.group)
    const corners = mesh.positions.length / 3
    if (mesh.strips) {
      // Flow lines: runs of points, and when the air reaches each.
      assert.equal(mesh.strips.reduce((sum, n) => sum + n, 0), corners, `${mesh.group}: its lines do not add up to its points`)
      assert(mesh.strips.every((n) => n >= 2), `${mesh.group} has a line of one point`)
      assert.equal(mesh.along.length, corners)
      let first = 0
      for (const count of mesh.strips) {
        for (let k = first + 1; k < first + count; k++) assert(mesh.along[k] >= mesh.along[k - 1], `${mesh.group}: the air goes back in time`)
        first += count
      }
      continue
    }
    assert(mesh.indices.length % 3 === 0 && mesh.indices.every((i) => i < corners), `${mesh.group} has an index past its corners`)
    if (mesh.colours) assert.equal(mesh.colours.length, mesh.positions.length)
  }
  for (const group of GROUPS.filter((one) => one !== 'load')) assert(meshes.some((mesh) => mesh.group === group), `nothing of ${group}`)
  for (const [name, view] of Object.entries(VIEWS)) for (const group of [...Object.keys(view.move), ...Object.keys(view.fade)]) assert(GROUPS.includes(group), `${name}: ${group}`)
})

test('the home page draws the still and asks for the model only from a script', () => {
  const home = readFileSync(join(dist, 'index.html'), 'utf8')
  assert.match(home, /<img[^>]+src="\/model\/still-whole-light\.png"/)
  assert.match(home, /<source[^>]+srcset="\/model\/still-whole-dark\.png"/)
  for (const name of STILLS) assert(home.includes(`/model/still-${name}-light.png`), `no still of ${name}`)
  assert(!home.includes('assembly.bin'), 'the page itself must not ask for the model')
  assert(existsSync(join(dist, 'model', 'assembly.bin')))
})
