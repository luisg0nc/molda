// Makes the home page's model, its still pictures and the `model` part of `made-car.json` from the builds
// `build-car.mjs` had MOLDA make of the car. Run by hand, after it: `node site/demo/model.mjs`. It reads each build's
// `.glb` and result, places each as `molda.json` does, thins the triangles (KiCad's part models and tunel's skin are
// far finer than a page needs), keeps a few dozen of tunel's flow lines and draws the stills from the same triangles.
// Nothing here runs when the site is built: what it writes is kept in the repository.

import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync, crc32 } from 'node:zlib'
import { MeshoptSimplifier } from 'meshoptimizer'
import { UNITS_PER_MM, UNITS_PER_MS, meshesOf } from '../src/model/format.mjs'
import { arrow, basisOf, fadeOf, LIFT_AT, moveOf, PALETTE, STILLS, VIEWS } from '../src/model/views.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const demo = fileURLToPath(new URL('./rc-car', import.meta.url))
const out = fileURLToPath(new URL('../public/model/', import.meta.url))
const madeFile = fileURLToPath(new URL('./made-car.json', import.meta.url))
const run = join(root, 'site', '.demo-run')
const built = join(run, 'rc-car')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))

const project = json(join(demo, 'molda.json'))
const made = json(madeFile)
const record = (item) => JSON.parse(readFileSync(join(built, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n').at(-1))
const folderOf = (item) => {
  const { toolkit } = project.items.find((one) => one.id === item)
  return join(built, '.molda', toolkit, 'builds', item, String(record(item).number))
}
// The builds this is made from are the ones `made-car.json` says, or it would quote one build and draw another.
for (const [item, build] of Object.entries(made.builds)) {
  if (record(item).number !== build.number) throw new Error(`${item}: made-car.json is of build #${build.number}, the run folder's newest is #${record(item).number}`)
}

// --- Reading a .glb ---

function readGlb(path) {
  const file = readFileSync(path)
  const length = file.readUInt32LE(12)
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + length))
  const binary = file.subarray(28 + length)
  const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }
  const READ = { 5121: [1, (at) => binary.readUInt8(at)], 5123: [2, (at) => binary.readUInt16LE(at)], 5125: [4, (at) => binary.readUInt32LE(at)], 5126: [4, (at) => binary.readFloatLE(at)] }
  const accessor = (index) => {
    const a = gltf.accessors[index]
    const bufferView = gltf.bufferViews[a.bufferView]
    const [bytes, read] = READ[a.componentType]
    const wide = SIZES[a.type]
    const stride = bufferView.byteStride ?? bytes * wide
    const from = (bufferView.byteOffset ?? 0) + (a.byteOffset ?? 0)
    const values = new Array(a.count * wide)
    // A normalised whole number is a share of its largest.
    const scale = a.normalized ? 1 / (2 ** (8 * bytes) - 1) : 1
    for (let i = 0; i < a.count; i++) for (let k = 0; k < wide; k++) values[i * wide + k] = read(from + i * stride + k * bytes) * scale
    return { values, wide }
  }
  return { gltf, accessor }
}

const times = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[(i % 4) + k * 4] * b[Math.floor(i / 4) * 4 + k], 0))
function matrixOf({ matrix, translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1] }) {
  if (matrix) return matrix
  const [x, y, z, w] = rotation
  const [sx, sy, sz] = scale
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    ...translation, 1
  ]
}
const apply = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]
// As the app's `shared/space.ts`: glTF's metres with Y up, in the item's millimetres with Z up.
const FROM_GLTF = [1000, 0, 0, 0, 0, 0, 1000, 0, 0, -1000, 0, 0, 0, 0, 0, 1]

/**
 * Where an item stands. The car turns nothing, so a place is a shift. The strength study stands on the part it
 * studies, and the flow study's files are in the frame of its first item, the body, which stands at the origin.
 */
function placeOf(item) {
  const on = { 'wing-load': 'wing', airflow: json(join(demo, 'airflow', 'flow.json')).items[0] }[item] ?? item
  const { frame } = project.items.find((one) => one.id === on)
  if (frame.rotation.some((turn) => turn !== 0)) throw new Error(`${on} is turned, which this script does not follow`)
  return frame.position
}

/** Every drawn primitive of a file, in the project's frame: what node it is under, its points and its triples. */
function primitivesOf(path, { space, shift }) {
  const { gltf, accessor } = readGlb(path)
  const found = []
  const walk = (index, above, names) => {
    const node = gltf.nodes[index]
    const here = times(above, matrixOf(node))
    const path = node.name ? [...names, node.name] : names
    for (const primitive of gltf.meshes?.[node.mesh]?.primitives ?? []) {
      const mode = primitive.mode ?? 4
      const position = accessor(primitive.attributes.POSITION).values
      const points = []
      for (let i = 0; i < position.length; i += 3) {
        const at = apply(here, position[i], position[i + 1], position[i + 2])
        points.push(at[0] + shift[0], at[1] + shift[1], at[2] + shift[2])
      }
      const indices = primitive.indices === undefined ? points.map((_, i) => i).slice(0, points.length / 3) : accessor(primitive.indices).values
      const colour = gltf.materials?.[primitive.material]?.pbrMetallicRoughness?.baseColorFactor ?? [0.8, 0.8, 0.8, 1]
      const painted = primitive.attributes.COLOR_0 === undefined ? null : accessor(primitive.attributes.COLOR_0)
      found.push({ names: path, mode, points, indices, colour, painted })
    }
    for (const child of node.children ?? []) walk(child, here, path)
  }
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) walk(index, space === 'gltf' ? FROM_GLTF : matrixOf({}), [])
  return found
}

// --- Thinning ---

const snap = (value) => Math.round(value * UNITS_PER_MM)

/** One list of corners with each place and colour once, and the triangles over them with none left flat. */
function weld(points, indices, colours) {
  const seen = new Map()
  const positions = []
  const painted = []
  const extra = []
  const to = new Array(points.length / 3)
  for (let i = 0; i < points.length / 3; i++) {
    const place = [0, 1, 2].map((k) => snap(points[i * 3 + k]))
    const colour = colours ? colours.of(i) : []
    const key = `${place}:${colour}`
    let at = seen.get(key)
    if (at === undefined) {
      at = positions.length / 3
      seen.set(key, at)
      positions.push(...place.map((n) => n / UNITS_PER_MM))
      painted.push(...colour)
      extra.push(i)
    }
    to[i] = at
  }
  const triangles = []
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const [a, b, c] = [to[indices[t]], to[indices[t + 1]], to[indices[t + 2]]]
    if (a !== b && b !== c && c !== a) triangles.push(a, b, c)
  }
  return { positions, indices: triangles, colours: painted, from: extra }
}

/** The same corners, fewer triangles, none moved more than `error` millimetres. Corners nothing uses are dropped. */
function thin({ positions, indices, ...rest }, error, attributes = null) {
  const floats = new Float32Array(positions)
  const whole = new Uint32Array(indices)
  const scale = MeshoptSimplifier.getScale(floats, 3)
  const [kept] = attributes
    ? MeshoptSimplifier.simplifyWithAttributes(whole, floats, 3, attributes.values, attributes.wide, attributes.weights, null, 0, error / scale, [])
    : MeshoptSimplifier.simplify(whole, floats, 3, 0, error / scale, [])
  const used = new Map()
  const corners = []
  const out = Array.from(kept, (old) => {
    if (!used.has(old)) {
      used.set(old, corners.length)
      corners.push(old)
    }
    return used.get(old)
  })
  return { ...rest, positions: corners.flatMap((old) => positions.slice(old * 3, old * 3 + 3)), indices: out, corners }
}

/** A coloured surface thinned with its colours held: what `weld` and `thin` make of a study's skin. */
function thinPainted(primitive, error) {
  const colourOf = (i) => {
    const { values, wide } = primitive.painted
    return [0, 1, 2].map((k) => screen(values[i * wide + k]))
  }
  const welded = weld(primitive.points, primitive.indices, { of: colourOf })
  const attributes = { values: new Float32Array(welded.colours.map((n) => n / 255)), wide: 3, weights: [6, 6, 6] }
  const rest = thin(welded, error, attributes)
  return { welded, rest, colours: rest.corners.flatMap((old) => welded.colours.slice(old * 3, old * 3 + 3)) }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a) => {
  const long = Math.hypot(...a) || 1
  return [a[0] / long, a[1] / long, a[2] / long]
}
const cornerAt = (positions, i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]

/**
 * The edges a drawing shows: where two faces meet at more than `degrees`. An edge of one face alone is left out: in
 * KiCad's meshes it is a seam between two of the same face, not a rim.
 */
function featureEdges({ positions, indices }, degrees, shortest) {
  const sides = new Map()
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => cornerAt(positions, indices[t + k]))
    const normal = unit(cross(sub(b, a), sub(c, a)))
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = [String(p), String(q)].sort().join('|')
      const side = sides.get(key)
      if (side) side.normals.push(normal)
      else sides.set(key, { ends: [p, q], normals: [normal] })
    }
  }
  const limit = Math.cos((degrees * Math.PI) / 180)
  return [...sides.values()]
    .filter(({ ends, normals }) => Math.hypot(...sub(ends[0], ends[1])) >= shortest && normals.some((one) => dot(one, normals[0]) < limit))
    .flatMap(({ ends }) => ends.flat())
}

/** A colour of a file, which glTF says in linear light, as the three bytes a screen takes. */
const screen = (linear) => Math.round(255 * (linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055))
const hex = (colour) => `#${colour.slice(0, 3).map((n) => screen(n).toString(16).padStart(2, '0')).join('')}`
const rgb = (text) => [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16))

await MeshoptSimplifier.ready
const meshes = []
const add = (group, colour, mesh) => mesh.indices.length && meshes.push({ group, colour, ...mesh })

// torno's parts: their triangles as built, and the exact edges torno draws, a mesh for each group of each item.
/** The wheels' axles, across the car, and the tyre's inside: what is farther from its axle is tyre, the rest rim. */
const WHEELS = { axles: [78, -72], height: 27, tyreInside: 17.6 }
const tyreOrRim = ([x, , z]) => {
  const axle = WHEELS.axles.reduce((best, at) => (Math.abs(x - at) < Math.abs(x - best) ? at : best))
  return Math.hypot(x - axle, z - WHEELS.height) > WHEELS.tyreInside ? 'tyres' : 'rims'
}
/** The bought bodies of the chassis, which torno draws and nobody prints: the antenna's mast apart from the rest. */
const chassisGroup = (names) => (names.includes('mast') ? 'mast' : names.some((name) => /^(battery|motor|servo|shock_)/.test(name)) ? 'bought' : 'chassis')
/** How far thinning may move a corner of each group, in millimetres: the wheels most, since there are four alike. */
const ERROR_MM = { shell: 0.2, wing: 0.06, chassis: 0.2, bought: 0.2, mast: 0.06, tyres: 0.6, rims: 0.5 }
/**
 * The groups whose own edges are too many to carry, round every lug, hole and post: their creases are drawn instead,
 * those over `degrees` and at least `shortest` millimetres long.
 */
const CREASES = { tyres: [55, 2.6], rims: [45, 1.2], chassis: [40, 1.5], bought: [40, 1.5] }
const TORNO = [
  ['body', () => 'shell'],
  ['wing', () => 'wing'],
  ['chassis', chassisGroup],
  ['wheels', () => null]
]
for (const [item, groupOf] of TORNO) {
  const parts = primitivesOf(join(folderOf(item), 'part.glb'), { space: 'mm-z-up', shift: placeOf(item) })
  const byGroup = new Map()
  const into = (group) => {
    if (!byGroup.has(group)) byGroup.set(group, { points: [], indices: [], edges: [] })
    return byGroup.get(group)
  }
  for (const one of parts) {
    const fixed = groupOf(one.names)
    if (one.mode === 1) {
      for (let s = 0; s < one.indices.length; s += 2) {
        const [p, q] = [one.indices[s], one.indices[s + 1]].map((i) => one.points.slice(i * 3, i * 3 + 3))
        into(fixed ?? tyreOrRim(p.map((n, k) => (n + q[k]) / 2))).edges.push(...p, ...q)
      }
      continue
    }
    for (let t = 0; t < one.indices.length; t += 3) {
      const corners = [0, 1, 2].map((k) => one.points.slice(one.indices[t + k] * 3, one.indices[t + k] * 3 + 3))
      const bucket = into(fixed ?? tyreOrRim([0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3)))
      const base = bucket.points.length / 3
      for (const corner of corners) bucket.points.push(...corner)
      bucket.indices.push(base, base + 1, base + 2)
    }
  }
  for (const [group, { points, indices, edges }] of byGroup) {
    const mesh = thin(weld(points, indices), ERROR_MM[group])
    add(group, null, { ...mesh, edges: CREASES[group] ? featureEdges(mesh, ...CREASES[group]) : edges })
  }
}

// pino's boards, from KiCad, a mesh for each colour: the controller's board apart from the parts on it, and each of
// the two small boards whole.
const BOARDS = ['controller', 'radio', 'lights']
{
  const buckets = new Map()
  for (const item of BOARDS) {
    const { nodes } = json(join(folderOf(item), 'board.refs.json'))
    for (const one of primitivesOf(join(folderOf(item), 'board.glb'), { space: 'gltf', shift: placeOf(item) })) {
      if (one.mode !== 4) continue
      const named = one.names.map((name) => (Object.hasOwn(nodes, name) ? nodes[name] : null)).find((ref) => ref !== null)
      const group = item !== 'controller' ? item : named === 'board' ? 'board' : 'parts'
      const key = `${group} ${hex(one.colour)}`
      if (!buckets.has(key)) buckets.set(key, { group, colour: hex(one.colour), points: [], indices: [] })
      const bucket = buckets.get(key)
      const base = bucket.points.length / 3
      for (const value of one.points) bucket.points.push(value)
      for (const index of one.indices) bucket.indices.push(base + index)
    }
  }
  for (const { group, colour, points, indices } of buckets.values()) {
    const mesh = thin(weld(points, indices), 0.3)
    add(group, colour, { ...mesh, edges: featureEdges(mesh, 38, group === 'parts' ? 1.3 : 0.9) })
  }
}

// limite's study: the wing coloured by its stress, and the same triangles bent as the solve has it.
const study = json(join(folderOf('wing-load'), 'result.json'))
{
  const [stress, bent] = ['stress', 'bent'].map((name) => primitivesOf(join(folderOf('wing-load'), 'study.glb'), { space: 'mm-z-up', shift: placeOf('wing-load') }).find((one) => one.names.includes(name)))
  const { welded, rest, colours } = thinPainted(stress, 0.8)
  const bentAt = rest.corners.flatMap((old) => bent.points.slice(welded.from[old] * 3, welded.from[old] * 3 + 3))
  // The part's own edges, as torno drew them, so that the study reads as a part.
  add('stress', null, { positions: rest.positions, indices: rest.indices, colours, edges: meshes.find((mesh) => mesh.group === 'wing').edges })
  add('bent', null, { positions: bentAt, indices: rest.indices, colours, edges: [] })
}

// tunel's study: the skins coloured by pressure, as `flow.glb` has them.
const flow = json(join(folderOf('airflow'), 'result.json'))
for (const skin of primitivesOf(join(folderOf('airflow'), 'flow.glb'), { space: 'mm-z-up', shift: placeOf('airflow') })) {
  if (skin.mode !== 4) continue
  // The wheels' skins most, whose lugs the quick mesh rounds off anyway.
  const { rest, colours } = thinPainted(skin, skin.names.includes('wheels') ? 1.8 : 0.9)
  // The torno part's own edges over it, so that the study reads as the parts.
  const itemOf = { shell: 'body', wing: 'wing' }
  const edges = meshes.filter((mesh) => skin.names.includes(itemOf[mesh.group])).flatMap((mesh) => [...mesh.edges])
  add('pressure', null, { positions: rest.positions, indices: rest.indices, colours, edges })
}

// --- tunel's flow lines: a few dozen of them, where they pass the car ---

/** Where a colour of the ramp, given as sRGB bytes, lies on it: 0 at its first stop and 1 at its last. */
function onRamp(colour, ramp) {
  const stops = ramp.map(rgb)
  let best = { far: Infinity, at: 0 }
  for (let i = 0; i + 1 < stops.length; i++) {
    const along = sub(stops[i + 1], stops[i])
    const share = Math.min(1, Math.max(0, dot(sub(colour, stops[i]), along) / dot(along, along)))
    const far = Math.hypot(...sub(colour, stops[i].map((n, k) => n + along[k] * share)))
    if (far < best.far) best = { far, at: (i + share) / (stops.length - 1) }
  }
  return best.at
}

/** How many lines the page draws, and how near the car one has to pass to be among them. */
const MOST_LINES = 36
const NEAR_MM = 14
/** How far ahead of the car's nose and behind its tail a line is kept, in millimetres. */
const AHEAD_MM = 30
const BEHIND_MM = 30
/** Points closer to a line through their neighbours than this are left out. */
const LINE_ERROR_MM = 0.35
const lines = []
{
  const drawn = primitivesOf(join(folderOf('airflow'), 'lines.glb'), { space: 'mm-z-up', shift: placeOf('airflow') }).find((one) => one.names.includes('lines'))
  const topSpeed = flow.air.speed_max_ms
  const speedOf = (i) => {
    const { values, wide } = drawn.painted
    return onRamp([0, 1, 2].map((k) => screen(values[i * wide + k])), flow.ramp) * topSpeed
  }
  // The segments run along each line in order: a new line starts where a segment does not go on from the last.
  const runs = []
  for (let s = 0; s < drawn.indices.length; s += 2) {
    const [a, b] = [drawn.indices[s], drawn.indices[s + 1]]
    if (runs.at(-1)?.at(-1) === a) runs.at(-1).push(b)
    else runs.push([a, b])
  }
  const body = meshes.filter((mesh) => mesh.group === 'pressure')
  const skinPoints = body.flatMap((mesh) => Array.from({ length: mesh.positions.length / 3 }, (_, i) => cornerAt(mesh.positions, i)))
  const front = Math.max(...skinPoints.map((p) => p[0]))
  const back = Math.min(...skinPoints.map((p) => p[0]))
  // A coarse grid of the skin's points, for how near a line comes.
  const CELL = NEAR_MM
  const grid = new Map()
  const keyOf = (p) => p.map((n) => Math.floor(n / CELL)).join()
  for (const p of skinPoints) {
    const key = keyOf(p)
    if (!grid.has(key)) grid.set(key, [])
    grid.get(key).push(p)
  }
  const nearest = (p) => {
    let best = Infinity
    const [x, y, z] = p.map((n) => Math.floor(n / CELL))
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const q of grid.get([x + dx, y + dy, z + dz].join()) ?? []) best = Math.min(best, Math.hypot(...sub(p, q)))
    return best
  }
  const candidates = []
  for (const run of runs) {
    const points = run.map((i) => cornerAt(drawn.points, i))
    // Kept between a little ahead of the nose and a little behind the tail.
    const kept = []
    for (let k = 0; k < points.length; k++) if (points[k][0] <= front + AHEAD_MM && points[k][0] >= back - BEHIND_MM) kept.push(k)
    if (kept.length < 2) continue
    const first = kept[0]
    const last = kept.at(-1)
    const span = run.slice(first, last + 1)
    const at = points.slice(first, last + 1)
    const closest = Math.min(...at.map(nearest))
    if (closest > NEAR_MM) continue
    // When the air reaches each point from the line's first, in milliseconds: a millimetre at 1 m/s takes 1 ms.
    const speeds = span.map(speedOf)
    const when = [0]
    for (let k = 1; k < at.length; k++) when.push(when[k - 1] + Math.hypot(...sub(at[k], at[k - 1])) / Math.max(0.5, (speeds[k] + speeds[k - 1]) / 2))
    candidates.push({ at, when, closest, start: at[0] })
  }
  // Spread over where they begin, across the car and up it, rather than the nearest alone.
  candidates.sort((a, b) => a.start[1] - b.start[1] || a.start[2] - b.start[2])
  const step = Math.max(1, candidates.length / MOST_LINES)
  for (let i = 0; i < candidates.length && lines.length < MOST_LINES; i += step) lines.push(candidates[Math.floor(i)])
  console.log(`flow lines: ${runs.length} in lines.glb, ${candidates.length} pass the car, ${lines.length} kept`)
}

/** A line with the points left out that lie within `error` of the line through those kept on each side. */
function simplified({ at, when }, error) {
  const keep = new Set([0, at.length - 1])
  const split = (from, to) => {
    let far = 0
    let at_ = -1
    const way = sub(at[to], at[from])
    const long = Math.hypot(...way) || 1
    for (let k = from + 1; k < to; k++) {
      const off = Math.hypot(...cross(sub(at[k], at[from]), way)) / long
      if (off > far) [far, at_] = [off, k]
    }
    if (far > error) {
      keep.add(at_)
      split(from, at_)
      split(at_, to)
    }
  }
  split(0, at.length - 1)
  const order = [...keep].sort((a, b) => a - b)
  return { at: order.map((k) => at[k]), when: order.map((k) => when[k]) }
}
{
  const thinned = lines.map((line) => simplified(line, LINE_ERROR_MM))
  meshes.push({
    group: 'lines',
    colour: null,
    positions: thinned.flatMap((line) => line.at.flat()),
    strips: thinned.map((line) => line.at.length),
    along: thinned.flatMap((line) => line.when.map((ms) => Math.min(65535, Math.round(ms * UNITS_PER_MS)))),
    indices: [],
    edges: []
  })
}

// --- Writing the model ---

const chunks = []
let at = 0
function put(Type, values) {
  const typed = Type.from(values)
  const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength)
  const offset = at
  const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)])
  chunks.push(padded)
  at += padded.length
  return { offset, count: typed.length }
}
const whole = (values) => values.map(snap)
const header = {
  format: 1,
  unitsPerMm: UNITS_PER_MM,
  meshes: meshes.map((mesh) => {
    if (mesh.positions.length / 3 > 65535) throw new Error(`a mesh of ${mesh.group} has too many corners for 16 bits`)
    if (mesh.positions.some((n) => Math.abs(snap(n)) > 32767)) throw new Error(`a mesh of ${mesh.group} reaches past 327 mm`)
    return {
      group: mesh.group,
      colour: mesh.colour,
      positions: put(Int16Array, whole(mesh.positions)),
      indices: mesh.indices.length ? put(Uint16Array, mesh.indices) : null,
      edges: mesh.edges.length ? put(Int16Array, whole(mesh.edges)) : null,
      colours: mesh.colours?.length ? put(Uint8Array, mesh.colours) : null,
      ...(mesh.strips && { strips: put(Uint16Array, mesh.strips), along: put(Uint16Array, mesh.along) })
    }
  })
}
const binary = Buffer.concat(chunks)
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'assembly.bin'), binary)
writeFileSync(join(out, 'assembly.json'), JSON.stringify(header))

// --- Where the labels point ---

const drawn = meshesOf(header, binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.byteLength))
const tenth = (p) => p.map((n) => Math.round(n * 10) / 10)

/**
 * The middle of the largest face of some meshes that looks `way` (a unit vector), for a leader to end on: a part's
 * highest points may be its rims, whose middle is in the air.
 */
function faceOf(group, among, way = [0, 0, 1]) {
  let best = { area: 0 }
  for (const mesh of drawn.filter((one) => one.group === group)) {
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const corners = [0, 1, 2].map((k) => [0, 1, 2].map((q) => mesh.positions[mesh.indices[t + k] * 3 + q] / UNITS_PER_MM))
      const normal = cross(sub(corners[1], corners[0]), sub(corners[2], corners[0]))
      const area = Math.hypot(...normal)
      const middle = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3)
      // The files' triangles turn outward, so a face that looks the other way is the far side of a thin part.
      if (area <= best.area || dot(normal, way) < 0.94 * area || !among(middle)) continue
      best = { area, at: tenth(middle) }
    }
  }
  if (!best.at) throw new Error(`no face of ${group} looks ${way}`)
  return best.at
}
/**
 * The point of a group's skin over (`way` 1) or under (`way` -1) a place on the ground, on a face that is near level:
 * the highest such point, or the lowest. A label's leader ends there.
 */
function dropOn(group, [x, y], way = 1) {
  let best = null
  for (const mesh of drawn.filter((one) => one.group === group && one.indices)) {
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((q) => mesh.positions[mesh.indices[t + k] * 3 + q] / UNITS_PER_MM))
      // Either winding: tunel's skins turn inward.
      const normal = cross(sub(b, a), sub(c, a))
      if (Math.abs(normal[2]) < 0.5 * Math.hypot(...normal)) continue
      // Where (x, y) is in the triangle, seen from above.
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
      const u = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / area
      const v = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / area
      const s = 1 - u - v
      if (u < 0 || v < 0 || s < 0) continue
      const z = u * a[2] + v * b[2] + s * c[2]
      if (best === null || z * way > best * way) best = z
    }
  }
  if (best === null) throw new Error(`nothing of ${group} at ${x}, ${y}`)
  return tenth([x, y, best])
}
/** Where a part of a board stands, in the project's frame: the board's place and the part's on it. */
const poseOf = (item, ref) => {
  const { x, y } = json(join(folderOf(item), 'placement.json')).poses[ref]
  const [bx, by] = placeOf(item)
  return [bx + x, by + y]
}
const near = (item, ref, radius) => (p) => Math.hypot(p[0] - poseOf(item, ref)[0], p[1] - poseOf(item, ref)[1]) < radius && p[2] > placeOf(item)[2] + 1.7
const [wingX, wingY] = placeOf('wing')
const anchors = {
  // On the cab's roof, ahead of the scoop.
  roof: dropOn('shell', [10, 8]),
  wing: dropOn('wing', [wingX, wingY + 40]),
  // The top of the antenna's cap.
  antenna: faceOf('mast', () => true),
  tyre: dropOn('tyres', [78, -60]),
  battery: dropOn('bought', [2, 30]),
  motor: dropOn('bought', [-42, 0]),
  // The top of the servo's horn, which the front wheel does not hide.
  servo: dropOn('bought', [52, -13]),
  module: faceOf('parts', near('controller', 'U1', 9)),
  receiver: faceOf('radio', near('radio', 'U1', 9)),
  // The board between its two LEDs, whose own tops are round.
  led: dropOn('lights', [placeOf('lights')[0] + 5, placeOf('lights')[1]]),
  wingSkin: dropOn('pressure', [wingX, wingY + 40]),
  // The shell's flank between the wheels, on the side the camera sees. tunel's skins turn inward, so the face that
  // looks out to the right is the one whose triangles look left.
  roofSkin: faceOf('pressure', ([x, y, z]) => x > -36 && x < -14 && y < -30 && z > 16 && z < 30, [0, 1, 0]),
  // The top of the rear right tyre, near the side the labels stand on, outboard of the wing over it.
  tyreSkin: dropOn('pressure', [-72, -68.5]),
  // Beside the bolt's hole in the foot.
  foot: dropOn('stress', [wingX + 5, wingY - 18], -1),
  lifted: dropOn('stress', [LIFT_AT[0], LIFT_AT[1]], -1)
}
// The arrow is drawn where `views.mjs` says, which has to be on the wing's underside.
if (Math.hypot(...sub(anchors.lifted, LIFT_AT)) > 1) console.log(`LIFT_AT in views.mjs should be ${JSON.stringify(anchors.lifted)}`)

// --- The still pictures: the same triangles, drawn here, so that they need no browser ---

const load = arrow()
const shapes = [...drawn, { group: 'load', colour: null, positions: Int16Array.from(load.positions, snap), indices: Uint16Array.from(load.indices), edges: null, colours: null, strips: null }]
const SUN = unit([0.35, -0.55, 0.76])

const WIDTH = 1200
const HEIGHT = 960
const FINE = 2

function picture(name, theme) {
  const view = VIEWS[name]
  const { toEye, right, up } = basisOf(view)
  const colours = PALETTE[theme]
  const project = (array, i, move) => {
    const p = [0, 1, 2].map((k) => array[i * 3 + k] / UNITS_PER_MM + move[k])
    return [dot(p, right), dot(p, up), dot(p, toEye)]
  }
  const seen = shapes.filter((shape) => fadeOf(view, shape.group) > 0.01)
  const flat = seen.map((shape) => {
    const move = moveOf(view, shape.group)
    const points = Array.from({ length: shape.positions.length / 3 }, (_, i) => project(shape.positions, i, move))
    const lines = shape.edges ? Array.from({ length: shape.edges.length / 3 }, (_, i) => project(shape.edges, i, move)) : []
    return { shape, move, points, lines, solid: fadeOf(view, shape.group) }
  })
  // The picture is framed on what is drawn in it, see-through parts too, with a margin. Flow lines are not framed on: they end where they
  // were cut, and the picture may cut them again.
  const framed = flat.filter((one) => one.solid > 0.1 && !one.shape.strips).flatMap((one) => one.points)
  const low = [0, 1].map((k) => framed.reduce((least, p) => Math.min(least, p[k]), Infinity))
  const high = [0, 1].map((k) => framed.reduce((most, p) => Math.max(most, p[k]), -Infinity))
  const w = WIDTH * FINE
  const h = HEIGHT * FINE
  const margin = view.margin ?? 0.92
  const scale = Math.min((w * margin) / (high[0] - low[0]), (h * margin) / (high[1] - low[1]))
  const toScreen = (p) => [w / 2 + (p[0] - (low[0] + high[0]) / 2) * scale, h / 2 - (p[1] - (low[1] + high[1]) / 2) * scale, p[2]]

  const pixels = new Float32Array(w * h * 4)
  const depth = new Float32Array(w * h).fill(-Infinity)
  const over = (i, colour, alpha) => {
    const under = pixels[i * 4 + 3]
    for (let k = 0; k < 3; k++) pixels[i * 4 + k] = colour[k] * alpha + pixels[i * 4 + k] * (1 - alpha)
    pixels[i * 4 + 3] = alpha + under * (1 - alpha)
  }
  function triangle(a, b, c, shade, alpha, write) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if (area === 0) return
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])))
    const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])))
    const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5
        const py = y + 0.5
        const u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area
        const v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area
        const s = 1 - u - v
        if (u < -1e-6 || v < -1e-6 || s < -1e-6) continue
        const z = u * a[2] + v * b[2] + s * c[2]
        const i = y * w + x
        if (z <= depth[i]) continue
        over(i, shade(u, v, s), alpha)
        if (write) depth[i] = z
      }
    }
  }
  /** A line `FINE` pixels wide, seen where nothing solid is more than `ahead` mm in front of it. */
  function line(a, b, colour, alpha, ahead = 0.9) {
    const steps = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))) + 1
    for (let n = 0; n <= steps; n++) {
      const t = n / steps
      const x = a[0] + (b[0] - a[0]) * t
      const y = a[1] + (b[1] - a[1]) * t
      const z = a[2] + (b[2] - a[2]) * t + ahead
      const strength = typeof alpha === 'function' ? alpha(t) : alpha
      for (let dy = 0; dy < FINE; dy++) {
        for (let dx = 0; dx < FINE; dx++) {
          const px = Math.round(x) + dx - 1
          const py = Math.round(y) + dy - 1
          if (px < 0 || py < 0 || px >= w || py >= h) continue
          const i = py * w + px
          if (z >= depth[i] && pixels[i * 4 + 3] < 2) {
            for (let k = 0; k < 3; k++) pixels[i * 4 + k] = colour[k] * strength + pixels[i * 4 + k] * (1 - strength)
            pixels[i * 4 + 3] = Math.max(pixels[i * 4 + 3], strength)
          }
        }
      }
    }
  }
  // Solid first, then what is seen through, and each group's edges once its own faces are in the depth.
  for (const pass of [flat.filter((one) => one.solid > 0.6), flat.filter((one) => one.solid <= 0.6)]) {
    for (const { shape, points, solid } of pass) {
      if (shape.strips) continue
      const base = rgb(shape.colour ?? colours[shape.group] ?? colours.wing)
      const at = points.map(toScreen)
      for (let t = 0; t < shape.indices.length; t += 3) {
        const [i, j, k] = [shape.indices[t], shape.indices[t + 1], shape.indices[t + 2]]
        let shade
        if (shape.colours) {
          // A study is drawn unlit, as the app draws it: its colour is its value.
          const c = [i, j, k].map((n) => [0, 1, 2].map((q) => shape.colours[n * 3 + q]))
          shade = (u, v, s) => [0, 1, 2].map((q) => u * c[0][q] + v * c[1][q] + s * c[2][q])
        } else {
          const world = [i, j, k].map((n) => [0, 1, 2].map((q) => shape.positions[n * 3 + q]))
          let normal = unit(cross(sub(world[1], world[0]), sub(world[2], world[0])))
          if (dot(normal, toEye) < 0) normal = normal.map((n) => -n)
          const light = shape.group === 'load' ? 1 : 0.68 + 0.26 * Math.max(0, dot(normal, SUN)) + 0.08 * Math.max(0, normal[2])
          const colour = base.map((n) => Math.min(255, n * light))
          shade = () => colour
        }
        triangle(at[i], at[j], at[k], shade, solid, solid > 0.6)
      }
    }
    for (const { shape, lines, solid } of pass) {
      if (shape.strips) continue
      const at = lines.map(toScreen)
      for (let i = 0; i + 1 < at.length; i += 2) line(at[i], at[i + 1], rgb(colours.edge), 0.72 * solid)
    }
  }
  // The flow lines last, in the theme's ink, faded in at their starts and out at their ends.
  for (const { shape, points, solid } of flat.filter((one) => one.shape.strips)) {
    const at = points.map(toScreen)
    let first = 0
    for (const count of shape.strips) {
      const ends = endsOf(shape.positions, first, count)
      for (let k = first; k + 1 < first + count; k++) line(at[k], at[k + 1], rgb(colours.lines), (t) => 0.8 * solid * Math.min(ends[k - first] + t * (ends[k - first + 1] - ends[k - first]), 1), 0.4)
      first += count
    }
  }
  return png(pixels, w, h, COLOURS[name] ?? 256)
}

/** Over each point of a line, how solid it is drawn: from 0 at either end to 1 `FADE_MM` along it. */
const FADE_MM = 24
function endsOf(positions, first, count) {
  const along = [0]
  for (let k = first + 1; k < first + count; k++) along.push(along.at(-1) + Math.hypot(...sub(cornerAt(positions, k), cornerAt(positions, k - 1))) / UNITS_PER_MM)
  const total = along.at(-1)
  return along.map((s) => Math.min(1, s / FADE_MM, (total - s) / FADE_MM))
}

/**
 * A PNG of the picture at half its size each way, which smooths its edges, in 256 colours or fewer. A still has a
 * thousand or two colours, mostly along a ramp or between a part's grey and the ink of its edges, so 256 chosen well
 * cannot be told from them, and the file is a fifth of the size. Colours are not multiplied by the alpha.
 */
/** Fewer colours for a still that would pass its budget with 256: the flow study's, with its ramp and its lines. */
const COLOURS = { tunel: 160 }
function png(pixels, w, h, most) {
  const W = w / FINE
  const H = h / FINE
  const rgba = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sum = [0, 0, 0, 0]
      for (let dy = 0; dy < FINE; dy++) {
        for (let dx = 0; dx < FINE; dx++) {
          const i = ((y * FINE + dy) * w + x * FINE + dx) * 4
          for (let k = 0; k < 3; k++) sum[k] += pixels[i + k]
          sum[3] += pixels[i + 3]
        }
      }
      const alpha = sum[3] / (FINE * FINE)
      const o = (y * W + x) * 4
      for (let k = 0; k < 3; k++) rgba[o + k] = alpha > 0 ? Math.min(255, Math.round(sum[k] / sum[3])) : 0
      rgba[o + 3] = Math.min(255, Math.round((alpha * 255) / 15) * 15)
    }
  }
  const { colours, index } = paletteOf(rgba, most)
  const wide = W + 1
  const rows = Buffer.alloc(wide * H)
  for (let p = 0; p < W * H; p++) rows[Math.floor(p / W) * wide + 1 + (p % W)] = index[p]
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const framed = Buffer.alloc(body.length + 8)
    framed.writeUInt32BE(data.length, 0)
    body.copy(framed, 4)
    framed.writeUInt32BE(crc32(body), body.length + 4)
    return framed
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(W, 0)
  head.writeUInt32BE(H, 4)
  head.set([8, 3, 0, 0, 0], 8)
  const plte = Buffer.from(colours.flatMap((c) => c.slice(0, 3)))
  const trns = Buffer.from(colours.map((c) => c[3]))
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('PLTE', plte),
    chunk('tRNS', trns),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/**
 * At most 256 colours for a picture's pixels, by median cut: the box of colours that spans most, weighed by how many
 * pixels it holds, is cut in two at its middle pixel along its widest channel, until there are 256. Each pixel then
 * takes the nearest of their means. The see-through ones are one colour.
 */
function paletteOf(rgba, most) {
  const counts = new Map()
  const keyOf = (o) => (rgba[o + 3] === 0 ? 0 : ((rgba[o] << 24) | (rgba[o + 1] << 16) | (rgba[o + 2] << 8) | rgba[o + 3]) >>> 0)
  for (let o = 0; o < rgba.length; o += 4) {
    const key = keyOf(o)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const channels = (key) => [key >>> 24, (key >>> 16) & 255, (key >>> 8) & 255, key & 255]
  const all = [...counts].map(([key, count]) => ({ c: channels(key), count }))
  const spread = (box) => {
    let best = { span: -1, k: 0 }
    for (let k = 0; k < 4; k++) {
      let lo = 255
      let hi = 0
      for (const one of box) {
        lo = Math.min(lo, one.c[k])
        hi = Math.max(hi, one.c[k])
      }
      if (hi - lo > best.span) best = { span: hi - lo, k }
    }
    return best
  }
  const boxes = [all]
  while (boxes.length < most) {
    let pick = -1
    let most = 0
    for (let b = 0; b < boxes.length; b++) {
      if (boxes[b].length < 2) continue
      const weight = spread(boxes[b]).span * Math.sqrt(boxes[b].reduce((sum, one) => sum + one.count, 0))
      if (weight > most) {
        most = weight
        pick = b
      }
    }
    if (pick < 0) break
    const box = boxes[pick]
    const { k } = spread(box)
    box.sort((a, b) => a.c[k] - b.c[k])
    const half = box.reduce((sum, one) => sum + one.count, 0) / 2
    let cut = 1
    for (let seen = 0; cut < box.length - 1; cut++) {
      seen += box[cut - 1].count
      if (seen >= half) break
    }
    boxes.splice(pick, 1, box.slice(0, cut), box.slice(cut))
  }
  const colours = boxes.map((box) => {
    const total = box.reduce((sum, one) => sum + one.count, 0)
    return [0, 1, 2, 3].map((k) => Math.round(box.reduce((sum, one) => sum + one.c[k] * one.count, 0) / total))
  })
  const nearest = new Map()
  for (const [key] of counts) {
    const c = channels(key)
    let best = 0
    let least = Infinity
    for (let n = 0; n < colours.length; n++) {
      const d = colours[n].reduce((sum, v, k) => sum + (v - c[k]) ** 2, 0)
      if (d < least) {
        least = d
        best = n
      }
    }
    nearest.set(key, best)
  }
  const index = new Uint8Array(rgba.length / 4)
  for (let o = 0; o < rgba.length; o += 4) index[o / 4] = nearest.get(keyOf(o))
  return { colours, index }
}

const only = process.argv.slice(2)
for (const name of STILLS) {
  if (only.length && !only.includes(name)) continue
  for (const theme of ['light', 'dark']) writeFileSync(join(out, `still-${name}-${theme}.png`), picture(name, theme))
}

// --- What the page quotes, beside what `build-car.mjs` wrote ---

const hashOf = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
made.model = {
  made: new Date().toISOString().slice(0, 10),
  three: json(join(root, 'site', 'package.json')).devDependencies.three,
  of: Object.fromEntries(Object.entries(made.builds).map(([item, build]) => [item, build.number])),
  bytes: binary.length + Buffer.byteLength(JSON.stringify(header)),
  hash: hashOf(join(out, 'assembly.bin')),
  triangles: meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0),
  lines: lines.length,
  // The requirements the link chapter quotes: the brief's on links, the mast's first.
  linkChecks: json(join(demo, '.molda', 'brief.json'))
    .entries.filter((entry) => entry.check && entry.scope.on === 'link')
    .sort((a, b) => (b.scope.link === 'mast') - (a.scope.link === 'mast'))
    .map((entry) => entry.id),
  anchors,
  stress: {
    misesMpa: Math.round(study.mises_max_mpa * 100) / 100,
    drawnTimes: Math.round(study.drawn_scale),
    ramp: study.ramp
  },
  pressure: {
    low: flow.pressure.cp_min < 1 ? flow.pressure.cp_min : 0,
    high: 1,
    ramp: flow.ramp
  }
}
writeFileSync(madeFile, `${JSON.stringify(made, null, 2)}\n`)
for (const name of readdirSync(out)) console.log(name, readFileSync(join(out, name)).length)
const per = {}
for (const mesh of meshes) per[mesh.group] = (per[mesh.group] ?? 0) + (mesh.strips ? mesh.positions.length / 3 : mesh.indices.length / 3)
console.log('triangles by group (points for lines)', JSON.stringify(per))
const bytesPer = {}
for (const [i, mesh] of header.meshes.entries()) {
  const size = ['positions', 'indices', 'edges', 'colours', 'strips', 'along'].reduce((sum, key) => sum + (mesh[key] ? mesh[key].count * { positions: 2, indices: 2, edges: 2, colours: 1, strips: 2, along: 2 }[key] : 0), 0)
  bytesPer[meshes[i].group] = (bytesPer[meshes[i].group] ?? 0) + size
}
console.log('bytes by group', JSON.stringify(bytesPer))
