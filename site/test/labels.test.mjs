// Where the home page's labels stand, as a pure function of where their points are on the screen: no browser.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ATTACH, GAP, layoutLabels, roomBeside } from '../src/model/labels.mjs'
import { tagsOf } from '../src/model/tags.mjs'
import { extentOf, moveOf, screenOf, VIEWS } from '../src/model/views.mjs'
import { made, meshes } from './model-data.mjs'

const rect = (one, label) => ({ left: one.left, right: one.left + label.width, top: one.top, bottom: one.top + label.height })

/** Whether two straight pieces meet. */
function meet([a, b], [c, d]) {
  const turn = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  const on = (p, q, r) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1])
  const [one, two, three, four] = [turn(a, b, c), turn(a, b, d), turn(c, d, a), turn(c, d, b)]
  if (one !== two && three !== four) return true
  return (one === 0 && on(a, b, c)) || (two === 0 && on(a, b, d)) || (three === 0 && on(c, d, a)) || (four === 0 && on(c, d, b))
}
const piecesOf = (path) => path.slice(1).map((point, i) => [path[i], point])

/** Whether a straight piece goes into a box. */
function enters(piece, box) {
  const inside = ([x, y]) => x > box.left && x < box.right && y > box.top && y < box.bottom
  const corners = [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]]
  return inside(piece[0]) || inside(piece[1]) || corners.some((corner, i) => meet(piece, [corner, corners[(i + 1) % 4]]))
}

/** Everything a layout holds to. `labels` is what it was asked for, `area` the room it had. */
function holds(labels, area, { placed, clean }, where) {
  assert(clean, `${where}: no arrangement without a fault was found`)
  assert.equal(placed.length, labels.length, where)
  placed.forEach((one, i) => {
    const label = labels[i]
    const box = rect(one, label)
    assert(box.left >= area.left - 0.5 && box.right <= area.right + 0.5 && box.top >= area.top - 0.5 && box.bottom <= area.bottom + 0.5, `${where}: label ${i} is out of its room`)
    // From the label's edge to the point, as one straight line or with one bend.
    assert(one.path.length === 2 || one.path.length === 3, `${where}: label ${i}'s leader has more than one bend`)
    assert.deepEqual(one.path.at(-1), [label.x, label.y], `${where}: label ${i}'s leader does not end on its point`)
    const [start] = one.path
    assert(Math.abs(start[1] - (one.top + ATTACH)) < 0.5, `${where}: label ${i}'s leader does not start at its name`)
    assert(one.side === 'right' ? start[0] < box.left && start[0] > label.x : start[0] > box.right && start[0] < label.x, `${where}: label ${i} is not beyond its point on its side`)
    // It leaves the model the shortest way: level, from the point to the bend.
    assert(Math.abs(one.path.at(-2)[1] - label.y) < 0.5, `${where}: label ${i}'s leader does not leave its point level`)
  })
  for (let i = 0; i < placed.length; i++) {
    for (let j = 0; j < placed.length; j++) {
      if (i === j) continue
      const [a, b] = [placed[i], placed[j]]
      for (const piece of piecesOf(a.path)) {
        assert(!enters(piece, rect(b, labels[j])), `${where}: leader ${i} runs across label ${j}`)
        if (i < j) for (const other of piecesOf(b.path)) assert(!meet(piece, other), `${where}: leaders ${i} and ${j} cross`)
      }
      if (a.side === b.side && labels[i].y < labels[j].y - 0.5) {
        assert(b.top - a.top >= labels[i].height + GAP - 0.5, `${where}: labels ${i} and ${j} are closer than a label and a gap, or out of order`)
      }
    }
  }
}

const AREA = { left: 40, top: 80, right: 1400, bottom: 840 }
const label = (x, y, width = 80) => ({ x, y, width, height: 43 })

test('points level with each other get labels a label and a gap apart, in their order', () => {
  const labels = [label(900, 400), label(980, 404), label(1060, 408)]
  const found = layoutLabels({ labels, model: { left: 500, right: 1100 }, area: AREA, prefer: 'right' })
  holds(labels, AREA, found, 'level points')
})

test('a point at the far side of the model is labelled on that side', () => {
  const labels = [label(1250, 300), label(740, 290), label(1080, 330)]
  const found = layoutLabels({ labels, model: { left: 716, right: 1310 }, area: { ...AREA, left: 540 }, prefer: 'right' })
  holds(labels, { ...AREA, left: 540 }, found, 'a far point')
  assert.equal(found.sides[1], 'left')
  assert.equal(found.sides[0], 'right')
})

test('with one side full, labels stand on both', () => {
  // Room for two labels one above the other, and three to place.
  const area = { ...AREA, top: 300, bottom: 420 }
  const labels = [label(800, 340), label(820, 360), label(840, 380)]
  const found = layoutLabels({ labels, model: { left: 600, right: 1000 }, area, prefer: 'right' })
  holds(labels, area, found, 'a full side')
  assert.deepEqual([...new Set(found.sides)].sort(), ['left', 'right'])
})

test('a point low on the model and one high keep their order near the edge of the room', () => {
  const labels = [label(900, 835), label(950, 830), label(700, 90)]
  holds(labels, AREA, layoutLabels({ labels, model: { left: 600, right: 1100 }, area: AREA, prefer: 'right' }), 'edges')
})

test('whatever the points, no leaders cross, none runs across a label, and no two labels crowd', () => {
  let seed = 7
  const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  for (let run = 0; run < 600; run++) {
    const left = 350 + chance() * 250
    const right = left + 400 + chance() * 250
    const labels = Array.from({ length: 1 + (run % 4) }, () => label(left + chance() * (right - left), 100 + chance() * 700, 50 + chance() * 120))
    holds(labels, AREA, layoutLabels({ labels, model: { left, right }, area: AREA, prefer: run % 2 ? 'left' : 'right' }), `run ${run}`)
  }
})

test('the sides it had are kept while they have no fault, so that a swaying model does not throw labels across', () => {
  const labels = [label(850, 300), label(860, 500)]
  const asked = { labels, model: { left: 600, right: 1100 }, area: AREA, prefer: 'right' }
  assert.deepEqual(layoutLabels({ ...asked, keep: ['left', 'right'] }).sides, ['left', 'right'])
  // A kept arrangement with a fault is not: here there is no room on the left.
  const tight = { ...asked, area: { ...AREA, left: 590 }, keep: ['left', 'right'] }
  holds(labels, tight.area, layoutLabels(tight), 'kept with a fault')
})

// The demo's own points at each scroll stop. The room is what the words leave: their outer edge as measured in the
// drawn page, a gap in from it, and the margins of the canvas, which stops at the page's frame in a wide window (so a
// width here is the canvas's, and the words are measured from its left edge).
const SIZES = [
  { width: 1280, height: 720, words: { whole: 531, torno: 502, pino: 768, link: 512, tunel: 768, limite: 512 } },
  { width: 1280, height: 800, words: { whole: 531, torno: 502, pino: 768, link: 512, tunel: 768, limite: 512 } },
  { width: 1440, height: 900, words: { whole: 557, torno: 561, pino: 864, link: 576, tunel: 864, limite: 576 } },
  { width: 1653, height: 940, words: { whole: 599, torno: 659, pino: 990, link: 663, tunel: 990, limite: 663 } },
  { width: 1664, height: 1080, words: { whole: 636, torno: 668, pino: 992, link: 672, tunel: 992, limite: 672 } }
]
/** About what a label measures as drawn: its name, or its note under it. */
const sizeOf = (tag) => ({ width: Math.ceil(Math.max(tag.name.length * 10.5 + (tag.dot ? 17 : 0), tag.note.length * 7.6)), height: 43 })

for (const { width, height, words } of SIZES) {
  for (const [name, tags] of Object.entries(tagsOf(made))) {
    if (!tags.length) continue
    test(`the demo's labels hold on a canvas of ${width} by ${height}, at "${name}"`, () => {
      const view = VIEWS[name]
      const onRight = view.shift >= 0
      const area = roomBeside(words[name], onRight, width, height)
      const model = extentOf(view, meshes(), width, height)
      let sides
      for (const sway of [0, -0.03, 0.03]) {
        const screen = screenOf(view, width, height, sway)
        const labels = tags.map((tag) => {
          const move = moveOf(view, tag.group)
          const [x, y] = screen.project(tag.anchor.map((n, k) => n + move[k]))
          return { x, y, ...sizeOf(tag) }
        })
        const found = layoutLabels({ labels, model, area, prefer: onRight ? 'right' : 'left', keep: sides })
        holds(labels, area, found, `${name} at ${width}, sway ${sway}`)
        // Out of the model the shortest way: no leader runs level across most of it.
        found.placed.forEach((one, i) => {
          const run = Math.abs(one.path.at(-2)[0] - labels[i].x)
          assert(run <= (model.right - model.left) * 0.6, `${name} at ${width}: "${tags[i].name}" runs ${Math.round(run)} px across a model ${Math.round(model.right - model.left)} px wide`)
        })
        if (name === 'whole') assert.deepEqual(found.sides, ['right', 'left', 'right'], 'the body and the antenna by the right, the wing by the left, toward the words')
        // The sway moves no label to the other side.
        if (sides) assert.deepEqual(found.sides, sides)
        sides = found.sides
      }
    })
  }
}
