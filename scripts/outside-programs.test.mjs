import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasKicad, heldWords, outsideStanding } from './outside-programs.mjs'

const HOME = '/srv/me'
const CCX = `${HOME}/.local/bin/ccx`
const LINKED = '/opt/homebrew/bin/kicad-cli'
const IN_THE_APP = '/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli'

const standing = (there, env = {}) => outsideStanding({ home: HOME, env, exists: (path) => there.includes(path) })

test('with ccx linked and kicad-cli in either of its places, the specs run, under CI or not', () => {
  for (const kicad of [LINKED, IN_THE_APP]) {
    assert.deepEqual(standing([CCX, kicad]), { run: true })
    assert.deepEqual(standing([CCX, kicad], { CI: 'true' }), { run: true })
  }
})

test('off CI, a program that is not installed has the specs skipped, in words that name it', () => {
  const { skip } = standing([CCX])
  assert.match(skip, /kicad-cli/)
  assert.doesNotMatch(skip, /ccx/)
  assert.match(skip, /docs\/manual\/install\.md/)
  const both = standing([]).skip
  assert.match(both, /kicad-cli/)
  assert.match(both, /ccx/)
})

test('under CI, a program that is not installed fails', () => {
  for (const there of [[], [CCX], [LINKED]]) {
    const answer = standing(there, { CI: 'true' })
    assert.deepEqual(Object.keys(answer), ['fail'])
  }
  assert.match(standing([LINKED], { CI: 'true' }).fail, /ccx/)
})

// A run asked for by hand with the programs turned off (macos.yml).
test('under CI with the programs turned off by hand, the specs are skipped and say so', () => {
  const answer = standing([], { CI: 'true', MOLDA_OUTSIDE_PROGRAMS: 'off' })
  assert.deepEqual(Object.keys(answer), ['skip'])
  assert.match(answer.skip, /turned off by hand/)
})

test('KiCad is there with kicad-cli in either of its places', () => {
  for (const kicad of [LINKED, IN_THE_APP]) assert.equal(hasKicad((path) => path === kicad), true)
  assert.equal(hasKicad((path) => path === CCX), false)
})

const SETTINGS = '/cache/toolkits/pino/kicad/config/10.0/kicad_common.json'
const COPY = '/tmp/a copy/MOLDA.app'
const settings = (more = {}) => JSON.stringify({ system: { working_dir: `${COPY}/Contents/engine`, language: 'Default' }, ...more })

test("of KiCad's settings in pino's cache, the folder kicad-cli ran in is taken out, and nothing else", () => {
  const held = heldWords(SETTINGS, settings())
  assert.ok(!held.includes(COPY))
  assert.deepEqual(JSON.parse(held), { system: { language: 'Default' } })
})

test('a second key of that file with the path is still held', () => {
  for (const more of [{ working_dir: COPY }, { other: { working_dir: COPY } }, { recent: [`${COPY}/x`] }]) {
    assert.ok(heldWords(SETTINGS, settings(more)).includes(COPY), JSON.stringify(more))
  }
})

test('any other file is held whole, that name elsewhere too', () => {
  for (const file of [
    '/envs/pino/kicad/config/10.0/kicad_common.json',
    '/cache/toolkits/limite/kicad/config/10.0/kicad_common.json',
    '/cache/toolkits/pino/kicad/config/10.0/pcbnew.json',
    '/cache/toolkits/pino/kicad/config/10.0/old/kicad_common.json',
    `/envs${SETTINGS}`
  ]) {
    assert.equal(heldWords(file, settings()), settings(), file)
  }
})

test('settings that are no JSON are held as they are', () => {
  assert.equal(heldWords(SETTINGS, `{ "working_dir": "${COPY}"`), `{ "working_dir": "${COPY}"`)
})

test('any other word of the switch turns nothing off', () => {
  assert.deepEqual(Object.keys(standing([], { CI: 'true', MOLDA_OUTSIDE_PROGRAMS: 'on' })), ['fail'])
  assert.deepEqual(Object.keys(standing([], { CI: 'true', MOLDA_OUTSIDE_PROGRAMS: '' })), ['fail'])
})
