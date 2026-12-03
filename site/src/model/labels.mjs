// Where the labels on the model stand and how their leaders run, from where their points are on the screen. It draws
// nothing and reads no page. All lengths are CSS pixels, y down.
//
// A label stands in a column beside the model, on its right or its left, in the order of the points from top to
// bottom. Its leader leaves the point level, bends at one line at the model's edge that its whole side shares, and
// goes straight to the label. So two leaders of a side cannot cross: they are in one order where they are level and in
// the same order where they end. And none reaches the column, so none runs across a label of its side.

/** The least room between a label and the next on its side. */
export const GAP = 18
/** How far under a label's top its leader meets it: the middle of its name. */
export const ATTACH = 13
/** From the model's edge to the column, where there is room. */
const REACH = 56
/** Between the end of a leader and its label. */
const SPACE = 6
/** The least run from the bend to the label. */
const BEND = 20
/** The window's own margin at its sides, under its head and over its foot. */
const MARGIN = { side: 16, top: 80, bottom: 64 }
/** Between the words and a label. */
const FROM_WORDS = 16
/** The least level run from a point to the bend. */
const OUT = 12
/** Level runs and points closer than this read as one. */
const CLEAR = 14

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

/**
 * The room for labels on a screen beside a chapter's words, which reach to `words`: their right edge where the words
 * stand left of the model (`onRight`: the model is on the right), and their left edge where they stand right of it.
 */
export function roomBeside(words, onRight, width, height) {
  const sides = onRight ? { left: words + FROM_WORDS, right: width - MARGIN.side } : { left: MARGIN.side, right: words - FROM_WORDS }
  return { ...sides, top: MARGIN.top, bottom: height - MARGIN.bottom }
}

/**
 * Tops for labels of one side, given in order, each as near its own wish as the order and the gaps allow (the pool of
 * adjacent violators). Null when they do not fit between `top` and `bottom`.
 */
function stack(wishes, heights, top, bottom) {
  const offsets = []
  let used = 0
  for (const height of heights) {
    offsets.push(used)
    used += height + GAP
  }
  const most = bottom - (used - GAP)
  if (most < top) return null
  const pools = []
  wishes.forEach((wish, i) => {
    let pool = { sum: wish - offsets[i], count: 1 }
    while (pools.length && pools.at(-1).sum / pools.at(-1).count >= pool.sum / pool.count) {
      const above = pools.pop()
      pool = { sum: above.sum + pool.sum, count: above.count + pool.count }
    }
    pools.push(pool)
  })
  return pools.flatMap((pool) => Array(pool.count).fill(clamp(pool.sum / pool.count, top, most))).map((base, i) => base + offsets[i])
}

/** One side's labels laid out: `way` is 1 for the right side and -1 for the left. */
function column(way, members, labels, model, area) {
  const wide = Math.max(...members.map((i) => labels[i].width))
  // Everything below is reckoned as for the right side, with x turned over for the left.
  const edge = way > 0 ? model.right : -model.left
  const limit = way > 0 ? area.right : -area.left
  const start = Math.min(Math.max(edge + REACH, way > 0 ? area.left : -area.right), limit - wide)
  const end = start - SPACE
  const farthest = Math.max(...members.map((i) => way * labels[i].x))
  const bend = Math.min(Math.max(edge + 8, farthest + OUT), end - BEND)
  const room = bend >= farthest + OUT - 0.001
  const ordered = [...members].sort((a, b) => labels[a].y - labels[b].y || way * (labels[a].x - labels[b].x))
  const heights = ordered.map((i) => labels[i].height)
  const tops = stack(ordered.map((i) => labels[i].y - ATTACH), heights, area.top, area.bottom)
  // A full side is still drawn, one under the other, for when nothing better is there.
  let fallen = area.top
  const placed = new Map()
  ordered.forEach((i, n) => {
    const label = labels[i]
    const top = tops ? tops[n] : fallen
    fallen += label.height + GAP
    const left = way > 0 ? start : -start - label.width
    const from = [way * end, top + ATTACH]
    const level = Math.abs(from[1] - label.y) < 0.5
    placed.set(i, {
      side: way > 0 ? 'right' : 'left',
      left,
      top,
      path: level ? [[from[0], label.y], [label.x, label.y]] : [from, [way * bend, label.y], [label.x, label.y]]
    })
  })
  return { placed, faults: (room ? 0 : 1) + (tops ? 0 : 1) }
}

function meet([a, b], [c, d]) {
  const turn = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  const on = (p, q, r) => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1])
  const [one, two, three, four] = [turn(a, b, c), turn(a, b, d), turn(c, d, a), turn(c, d, b)]
  if (one !== two && three !== four) return true
  return (one === 0 && on(a, b, c)) || (two === 0 && on(a, b, d)) || (three === 0 && on(c, d, a)) || (four === 0 && on(c, d, b))
}
const piecesOf = (path) => path.slice(1).map((point, i) => [path[i], point])
const boxOf = (one, label) => ({ left: one.left, right: one.left + label.width, top: one.top, bottom: one.top + label.height })
const within = ([x, y], box) => x > box.left && x < box.right && y > box.top && y < box.bottom
const enters = (piece, box) => {
  const corners = [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]]
  return within(piece[0], box) || within(piece[1], box) || corners.some((corner, i) => meet(piece, [corner, corners[(i + 1) % 4]]))
}

/** One choice of sides, laid out, with how many faults it has and what else is against it. */
function arrange(sides, labels, model, area, prefer) {
  const placed = Array(labels.length)
  let faults = 0
  for (const [side, way] of [['right', 1], ['left', -1]]) {
    const members = sides.flatMap((one, i) => (one === side ? [i] : []))
    if (!members.length) continue
    const laid = column(way, members, labels, model, area)
    faults += laid.faults
    for (const [i, one] of laid.placed) placed[i] = one
  }
  let cost = 0
  placed.forEach((one, i) => {
    const box = boxOf(one, labels[i])
    if (box.left < area.left - 0.5 || box.right > area.right + 0.5) faults += 1
    // The way out of the model, how far the label is from its point's height, and any of it lying on the model.
    const bend = one.path.at(-2)[0]
    cost += Math.abs(bend - labels[i].x) + Math.abs(one.top + ATTACH - labels[i].y) * 1.5
    cost += Math.max(0, Math.min(box.right, model.right) - Math.max(box.left, model.left)) * 3
    if (one.side !== prefer) cost += 80
    placed.forEach((other, j) => {
      if (i === j) return
      const away = boxOf(other, labels[j])
      for (const piece of piecesOf(one.path)) {
        if (enters(piece, away)) faults += 1
        if (i < j) for (const second of piecesOf(other.path)) if (meet(piece, second)) faults += 1
      }
      if (i < j && one.side === other.side && box.top < away.bottom && away.top < box.bottom) faults += 1
      // A level run close by another point, or by another run of its side, reads as that one's.
      const [x, y] = [labels[j].x, labels[j].y]
      const level = piecesOf(one.path).at(-1)
      if (Math.abs(y - level[0][1]) < CLEAR && x > Math.min(level[0][0], level[1][0]) && x < Math.max(level[0][0], level[1][0])) cost += 150
      if (i < j && one.side === other.side && Math.abs(y - labels[i].y) < CLEAR) cost += 150
    })
  })
  return { sides, placed, faults, cost }
}

/**
 * Lays out labels. Each of `labels` is its point (`x`, `y`) and its size. `model` is how far the drawn model reaches
 * (`left`, `right`), `area` the room a label may stand in, and `prefer` the side where the model has no words beside it.
 * `keep` is the sides they had, kept while that has no fault. Answers each one's side, place and leader, from the label
 * to the point, and `clean`: that nothing crosses, crowds or leaves the room.
 */
export function layoutLabels({ labels, model, area, prefer = 'right', keep }) {
  const had = keep?.length === labels.length ? arrange(keep, labels, model, area, prefer) : null
  let best = had && had.faults === 0 ? had : null
  if (!best) {
    for (let choice = 0; choice < 2 ** labels.length; choice++) {
      const sides = labels.map((_, i) => (choice & (1 << i) ? 'left' : 'right'))
      const one = arrange(sides, labels, model, area, prefer)
      if (!best || one.faults < best.faults || (one.faults === best.faults && one.cost < best.cost)) best = one
    }
  }
  return { sides: best.sides, placed: best.placed, clean: best.faults === 0 }
}
