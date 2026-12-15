// What moves on the site moves only for someone who has not asked for less of it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { mascotHTML, watchMascots } from '../src/mascot.mjs'
import { whenMotion } from '../src/motion.mjs'
import { words } from './pages.mjs'

/** A media query whose answer a test changes. */
function query(matches) {
  const heard = new Set()
  return {
    matches,
    addEventListener: (_, listener) => heard.add(listener),
    set(next) {
      this.matches = next
      for (const listener of heard) listener()
    }
  }
}
const settled = () => new Promise((done) => setImmediate(done))

/** A drawing that counts how often it is started and stopped. */
function drawing() {
  const seen = { started: 0, stopped: 0 }
  return {
    seen,
    start: async () => {
      seen.started++
      return () => seen.stopped++
    }
  }
}

test('with less motion asked for, nothing is loaded and nothing listens to the scroll', async () => {
  const { seen, start } = drawing()
  whenMotion([query(true)], start)
  await settled()
  assert.deepEqual(seen, { started: 0, stopped: 0 })
})

test('a preference that changes stops the drawing, and starts it again', async () => {
  const { seen, start } = drawing()
  const less = query(false)
  whenMotion([less], start)
  await settled()
  assert.deepEqual(seen, { started: 1, stopped: 0 })
  less.set(true)
  await settled()
  assert.deepEqual(seen, { started: 1, stopped: 1 })
  less.set(false)
  await settled()
  assert.deepEqual(seen, { started: 2, stopped: 1 })
})

test('a drawing that arrives after less motion was asked for is stopped at once', async () => {
  let arrive
  let stopped = 0
  const less = query(false)
  whenMotion([less], () => new Promise((done) => (arrive = done)))
  less.set(true)
  arrive(() => stopped++)
  await settled()
  assert.equal(stopped, 1)
})

test('any one of the queries holds it still, and a drawing that fails leaves the page as it was', async () => {
  const { seen, start } = drawing()
  whenMotion([query(false), query(true)], start)
  whenMotion([query(false)], async () => {
    throw new Error('no WebGL here')
  })
  await settled()
  assert.equal(seen.started, 0)
})

const TOOLKITS = ['torno', 'pino', 'limite', 'tunel', 'guia']

test('the mascot stands in a sentence that reads whole without it', () => {
  for (const toolkit of TOOLKITS) {
    const html = mascotHTML(toolkit, true)
    assert.equal(words(`${toolkit} gives ${html} the tools.`), `${toolkit} gives Claude the tools.`)
    assert.match(html, /<svg[^>]+role="img"[^>]+aria-label="Claude"/)
    assert.equal(mascotHTML(toolkit, false), 'Claude')
  }
})

test('a toolkit with no drawing of its own has the word, with or without the mascot on', () => {
  assert.equal(mascotHTML('example', true), 'Claude')
  assert.equal(mascotHTML('example', false), 'Claude')
})

test('the mascot is one creature, and each scene brings only its own things', () => {
  /** What each scene alone draws: a class of it. */
  const own = { torno: 'cc-vise', pino: 'cc-pcb', limite: 'cc-seg', tunel: 'cc-fan', guia: 'cc-page' }
  for (const toolkit of TOOLKITS) {
    const html = mascotHTML(toolkit, true)
    assert(html.includes('cc-critter'), toolkit)
    for (const [other, name] of Object.entries(own)) {
      assert.equal(new RegExp(`class="${name}\\b`).test(html), other === toolkit, `${toolkit}: ${name}`)
    }
  }
})

/** A page with this many mascots, and the observer that watches which are on screen. */
function page(count) {
  const mascots = Array.from({ length: count }, () => {
    const classes = new Set()
    return { classes, classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } }
  })
  let tell
  const watched = new Set()
  return {
    mascots,
    watched,
    doc: { querySelectorAll: () => mascots },
    Observer: class {
      constructor(heard) {
        tell = heard
      }
      observe(one) {
        watched.add(one)
      }
      disconnect() {
        watched.clear()
      }
    },
    see: (one, isIntersecting) => tell([{ target: one, isIntersecting }])
  }
}

test('an animation runs only while it is on screen, and the word stands where less motion is asked for', () => {
  const { mascots, watched, doc, Observer, see } = page(2)
  const less = query(false)
  watchMascots({ doc, less, Observer })
  assert.deepEqual(mascots.map((one) => [...one.classes]), [['mascot-on'], ['mascot-on']])
  see(mascots[0], true)
  assert.deepEqual(mascots.map((one) => [...one.classes]), [['mascot-on', 'mascot-run'], ['mascot-on']])
  see(mascots[0], false)
  assert.deepEqual([...mascots[0].classes], ['mascot-on'])
  less.set(true)
  assert.deepEqual(mascots.map((one) => [...one.classes]), [[], []])
  assert.equal(watched.size, 0)
})

test('the stylesheet keeps the word where less motion is asked for, and holds each animation until it runs', () => {
  const css = readFileSync(new URL('../src/styles/mascot.css', import.meta.url), 'utf8')
  assert.match(css, /prefers-reduced-motion: reduce/)
  assert.match(css, /\.mascot-art\s*\{[^}]*display: none/)
  for (const [rule] of css.matchAll(/[^{}]*\{[^{}]*\banimation:[^{}]*\}/g)) assert.match(rule, /\.mascot-on/, rule)
  // `!important`: each `animation` above is more specific than this rule, and its shorthand says "running".
  assert.match(css, /\.mascot-on:not\(\.mascot-run\) \*\s*\{\s*animation-play-state: paused !important;/)
})

test('every movement the stylesheet and the scenes name is one the stylesheet has', () => {
  const css = readFileSync(new URL('../src/styles/mascot.css', import.meta.url), 'utf8')
  const has = new Set([...css.matchAll(/@keyframes ([\w-]+)/g)].map(([, name]) => name))
  const named = [...css.matchAll(/\banimation: ([\w-]+)/g), ...css.matchAll(/\banimation-name: ([\w-]+)/g)].map(([, name]) => name)
  for (const name of named) assert(has.has(name), `no @keyframes ${name}`)
  // limite's beam is in pieces, and each piece says how far it goes and how red it gets.
  const pieces = [...mascotHTML('limite', true).matchAll(/class="cc-seg cc-seg-\d+" style="([^"]*)"/g)].map(([, style]) => style)
  assert(pieces.length > 1, 'the beam is one piece')
  for (const style of pieces) assert.match(style, /^--bend:[\d.]+px;--skew:-[\d.]+deg;--heat:[\d.]+$/)
  for (const name of ['--bend', '--skew', '--heat']) assert(css.includes(`var(${name})`), `the stylesheet does not read ${name}`)
})
