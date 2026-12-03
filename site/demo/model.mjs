// Makes the site's model, its still pictures and `made.json` from the builds `build.mjs` had MOLDA make. Run by hand,
// after it: `node site/demo/model.mjs`. It reads each build's `.glb` and record, places each as
// `molda.json` does, thins the triangles (KiCad's part models are far finer than a page needs) and draws the stills
// from the same triangles. Nothing here runs when the site is built: what it writes is kept in the repository.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync, crc32 } from 'node:zlib'
import { MeshoptSimplifier } from 'meshoptimizer'
import { UNITS_PER_MM, meshesOf } from '../src/model/format.mjs'
import { arrow, basisOf, fadeOf, moveOf, PALETTE, STILLS, VIEWS } from '../src/model/views.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const demo = fileURLToPath(new URL('./sim-panel', import.meta.url))
const out = fileURLToPath(new URL('../public/model/', import.meta.url))
const run = join(root, 'site', '.demo-run')
const built = join(run, 'sim-panel')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))

const project = json(join(demo, 'molda.json'))
const record = (item) => JSON.parse(readFileSync(join(built, '.molda', 'builds', `${item}.jsonl`), 'utf8').trim().split('\n').at(-1))
const folderOf = (item) => {
  const { toolkit } = project.items.find((one) => one.id === item)
  return join(built, '.molda', toolkit, 'builds', item, String(record(item).number))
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

/** Where an item stands. The demo turns nothing, so a place is a shift. */
function placeOf(item) {
  const entry = project.items.find((one) => one.id === item)
  const standsOn = item === 'arm-load' ? 'arm' : item
  const frame = entry.frame ?? project.items.find((one) => one.id === standsOn).frame
  if (frame.rotation.some((turn) => turn !== 0)) throw new Error(`${item} is turned, which this script does not follow`)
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

await MeshoptSimplifier.ready
const meshes = []
const add = (group, colour, mesh) => mesh.indices.length && meshes.push({ group, colour, ...mesh })

// torno's parts: their triangles as built, and the exact edges torno draws.
for (const [item, groupOf] of [['box', (names) => (names.includes('lid') ? 'lid' : 'case')], ['arm', () => 'arm']]) {
  const parts = primitivesOf(join(folderOf(item), 'part.glb'), { space: 'mm-z-up', shift: placeOf(item) })
  const byGroup = new Map()
  for (const one of parts) {
    const group = groupOf(one.names)
    if (!byGroup.has(group)) byGroup.set(group, { faces: [], lines: [] })
    byGroup.get(group)[one.mode === 1 ? 'lines' : 'faces'].push(one)
  }
  for (const [group, { faces, lines }] of byGroup) {
    for (const face of faces) {
      const mesh = thin(weld(face.points, face.indices), 0.04)
      const edges = lines.flatMap((line) => line.indices.flatMap((i) => line.points.slice(i * 3, i * 3 + 3)))
      add(group, null, { ...mesh, edges })
    }
  }
}

// pino's board, from KiCad: the board itself apart from the parts on it, a mesh for each colour of each.
{
  const { nodes } = json(join(folderOf('buttons'), 'board.refs.json'))
  const found = primitivesOf(join(folderOf('buttons'), 'board.glb'), { space: 'gltf', shift: placeOf('buttons') })
  const buckets = new Map()
  for (const one of found) {
    if (one.mode !== 4) continue
    const named = one.names.map((name) => (Object.hasOwn(nodes, name) ? nodes[name] : null)).find((ref) => ref !== null)
    const group = named === 'board' ? 'board' : 'parts'
    const key = `${group} ${hex(one.colour)}`
    if (!buckets.has(key)) buckets.set(key, { group, colour: hex(one.colour), points: [], indices: [] })
    const bucket = buckets.get(key)
    const base = bucket.points.length / 3
    for (const value of one.points) bucket.points.push(value)
    for (const index of one.indices) bucket.indices.push(base + index)
  }
  for (const { group, colour, points, indices } of buckets.values()) {
    const mesh = thin(weld(points, indices), 0.12)
    add(group, colour, { ...mesh, edges: featureEdges(mesh, 38, group === 'board' ? 0.9 : 1.3) })
  }
}

// limite's study: the part coloured by its stress, and the same triangles bent as the solve has it.
const study = json(join(folderOf('arm-load'), 'result.json'))
{
  const [stress, bent] = ['stress', 'bent'].map((name) => primitivesOf(join(folderOf('arm-load'), 'study.glb'), { space: 'mm-z-up', shift: placeOf('arm-load') }).find((one) => one.names.includes(name)))
  const colourOf = (i) => {
    const { values, wide } = stress.painted
    return [0, 1, 2].map((k) => screen(values[i * wide + k]))
  }
  const welded = weld(stress.points, stress.indices, { of: colourOf })
  const attributes = { values: new Float32Array(welded.colours.map((n) => n / 255)), wide: 3, weights: [6, 6, 6] }
  const rest = thin(welded, 0.35, attributes)
  const colours = rest.corners.flatMap((old) => welded.colours.slice(old * 3, old * 3 + 3))
  const bentAt = rest.corners.flatMap((old) => bent.points.slice(welded.from[old] * 3, welded.from[old] * 3 + 3))
  // The part's own edges, as torno drew them, so that the study reads as a part.
  add('stress', null, { positions: rest.positions, indices: rest.indices, colours, edges: meshes.find((mesh) => mesh.group === 'arm').edges })
  add('bent', null, { positions: bentAt, indices: rest.indices, colours, edges: [] })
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
    return {
      group: mesh.group,
      colour: mesh.colour,
      positions: put(Int16Array, whole(mesh.positions)),
      indices: put(Uint16Array, mesh.indices),
      edges: mesh.edges.length ? put(Int16Array, whole(mesh.edges)) : null,
      colours: mesh.colours?.length ? put(Uint8Array, mesh.colours) : null
    }
  })
}
const binary = Buffer.concat(chunks)
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'assembly.bin'), binary)
writeFileSync(join(out, 'assembly.json'), JSON.stringify(header))

// --- The still pictures: the same triangles, drawn here, so that they need no browser ---

const drawn = meshesOf(header, binary.buffer.slice(binary.byteOffset, binary.byteOffset + binary.byteLength))
const load = arrow()
const shapes = [...drawn, { group: 'load', colour: null, positions: Int16Array.from(load.positions, snap), indices: Uint16Array.from(load.indices), edges: null, colours: null }]
const rgb = (text) => [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16))
const SUN = unit([0.35, -0.55, 0.76])

const WIDTH = 1200
const HEIGHT = 960
const FINE = 2

function picture(name, theme) {
  const view = VIEWS[name]
  const { toEye, right, up } = basisOf(view)
  const colours = PALETTE[theme]
  const project = (shape, array, i, move) => {
    const p = [0, 1, 2].map((k) => array[i * 3 + k] / UNITS_PER_MM + move[k])
    return [dot(p, right), dot(p, up), dot(p, toEye)]
  }
  const seen = shapes.filter((shape) => fadeOf(view, shape.group) > 0.01)
  const flat = seen.map((shape) => {
    const move = moveOf(view, shape.group)
    const points = Array.from({ length: shape.positions.length / 3 }, (_, i) => project(shape, shape.positions, i, move))
    const lines = shape.edges ? Array.from({ length: shape.edges.length / 3 }, (_, i) => project(shape, shape.edges, i, move)) : []
    return { shape, move, points, lines, solid: fadeOf(view, shape.group) }
  })
  // The picture is framed on what is solid in it, with a margin.
  const framed = flat.filter((one) => one.solid > 0.3).flatMap((one) => one.points)
  const low = [0, 1].map((k) => framed.reduce((least, p) => Math.min(least, p[k]), Infinity))
  const high = [0, 1].map((k) => framed.reduce((most, p) => Math.max(most, p[k]), -Infinity))
  const w = WIDTH * FINE
  const h = HEIGHT * FINE
  const scale = Math.min((w * 0.92) / (high[0] - low[0]), (h * 0.92) / (high[1] - low[1]))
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
  function line(a, b, colour, alpha) {
    const steps = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))) + 1
    for (let n = 0; n <= steps; n++) {
      const t = n / steps
      const x = a[0] + (b[0] - a[0]) * t
      const y = a[1] + (b[1] - a[1]) * t
      // Seen when nothing solid is more than this far in front of it, in mm.
      const z = a[2] + (b[2] - a[2]) * t + 0.9
      for (let dy = 0; dy < FINE; dy++) {
        for (let dx = 0; dx < FINE; dx++) {
          const px = Math.round(x) + dx - 1
          const py = Math.round(y) + dy - 1
          if (px < 0 || py < 0 || px >= w || py >= h) continue
          const i = py * w + px
          if (z >= depth[i] && pixels[i * 4 + 3] < 2) {
            for (let k = 0; k < 3; k++) pixels[i * 4 + k] = colour[k] * alpha + pixels[i * 4 + k] * (1 - alpha)
            pixels[i * 4 + 3] = Math.max(pixels[i * 4 + 3], alpha)
          }
        }
      }
    }
  }
  // Solid first, then what is seen through, and each group's edges once its own faces are in the depth.
  for (const pass of [flat.filter((one) => one.solid > 0.6), flat.filter((one) => one.solid <= 0.6)]) {
    for (const { shape, points, solid } of pass) {
      const base = rgb(shape.colour ?? colours[shape.group] ?? colours.arm)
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
    for (const { lines, solid } of pass) {
      const at = lines.map(toScreen)
      for (let i = 0; i + 1 < at.length; i += 2) line(at[i], at[i + 1], rgb(colours.edge), 0.72 * solid)
    }
  }
  return png(pixels, w, h)
}

/** A PNG of the picture at half its size each way, which smooths its edges. Colours are not multiplied by the alpha. */
function png(pixels, w, h) {
  const W = w / FINE
  const H = h / FINE
  const rows = Buffer.alloc((W * 4 + 1) * H)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sum = [0, 0, 0, 0]
      for (let dy = 0; dy < FINE; dy++) {
        for (let dx = 0; dx < FINE; dx++) {
          const i = ((y * FINE + dy) * w + x * FINE + dx) * 4
          const alpha = pixels[i + 3]
          for (let k = 0; k < 3; k++) sum[k] += pixels[i + k]
          sum[3] += alpha
        }
      }
      const alpha = sum[3] / (FINE * FINE)
      const o = y * (W * 4 + 1) + 1 + x * 4
      // Colours a few steps apart are made one, which a page cannot tell and a file is much smaller for.
      for (let k = 0; k < 3; k++) rows[o + k] = alpha > 0 ? Math.min(255, Math.round(sum[k] / sum[3] / 3) * 3) : 0
      rows[o + 3] = Math.min(255, Math.round((alpha * 255) / 15) * 15)
    }
    // The "up" filter: each byte as its difference from the one above, taken from the last row to the first.
  }
  const wide = W * 4 + 1
  for (let y = H - 1; y > 0; y--) {
    rows[y * wide] = 2
    for (let x = 1; x < wide; x++) rows[y * wide + x] = (rows[y * wide + x] - rows[(y - 1) * wide + x]) & 255
  }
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
  head.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

for (const name of STILLS) for (const theme of ['light', 'dark']) writeFileSync(join(out, `still-${name}-${theme}.png`), picture(name, theme))

// --- What it was made from, and what MOLDA said of it ---

/** Every file of the demo project, by its path in it, with its SHA-256. */
const sources = Object.fromEntries(
  readdirSync(demo, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(demo, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
    .map((path) => [path, createHash('sha256').update(readFileSync(join(demo, path))).digest('hex')])
)
const said = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).split('\n')[0].trim()
const verdicts = json(join(run, 'verdicts.json'))
const entry = json(join(demo, '.molda', 'brief.json')).entries.find((one) => one.check)

/** The middle of the top of what some meshes draw, for a label's leader to end on. */
function topOf(group, among = () => true) {
  const points = drawn.filter((mesh) => mesh.group === group).flatMap((mesh) => Array.from({ length: mesh.positions.length / 3 }, (_, i) => [0, 1, 2].map((k) => mesh.positions[i * 3 + k] / UNITS_PER_MM))).filter(among)
  const top = points.reduce((most, p) => Math.max(most, p[2]), -Infinity)
  const highest = points.filter((p) => p[2] > top - 0.1)
  return [0, 1, 2].map((k) => Math.round((highest.reduce((sum, p) => sum + p[k], 0) / highest.length) * 10) / 10)
}
/**
 * The middle of the largest face of some meshes that looks up, for a leader to end on where a part's highest points
 * are its rims, whose middle may be in the air.
 */
function faceOf(group, among) {
  let best = { area: 0 }
  for (const mesh of drawn.filter((one) => one.group === group)) {
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const corners = [0, 1, 2].map((k) => [0, 1, 2].map((q) => mesh.positions[mesh.indices[t + k] * 3 + q] / UNITS_PER_MM))
      const normal = cross(sub(corners[1], corners[0]), sub(corners[2], corners[0]))
      const area = Math.hypot(...normal)
      const middle = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3)
      if (area <= best.area || Math.abs(normal[2]) < 0.98 * area || !among(middle)) continue
      best = { area, at: middle.map((n) => Math.round(n * 10) / 10) }
    }
  }
  return best.at
}
const { poses } = json(join(folderOf('buttons'), 'placement.json'))
const [, , boardAt] = placeOf('buttons')
const near = (ref, radius) => (p) => Math.hypot(p[0] - poses[ref].x, p[1] - poses[ref].y) < radius && p[2] > boardAt + 1.7

writeFileSync(
  fileURLToPath(new URL('./made.json', import.meta.url)),
  `${JSON.stringify(
    {
      made: new Date().toISOString().slice(0, 10),
      with: {
        uv: said('uv', ['--version']).replace(/ \(.*/, ''),
        kicad: said('kicad-cli', ['version']),
        calculix: execFileSync('sh', ['-c', 'ccx -v 2>&1 || true'], { encoding: 'utf8' }).match(/Version ([\d.]+)/)?.[1] ?? 'unknown',
        three: json(join(root, 'sdk', 'package.json')).dependencies?.three ?? json(join(root, 'site', 'package.json')).devDependencies.three
      },
      sources,
      link: { requirement: entry.text, verdict: verdicts[entry.id].words, state: verdicts[entry.id].state },
      study: {
        factor: Math.floor(study.factor * 10) / 10,
        needs: json(join(demo, 'arm-load', 'study.json')).safety,
        maxMpa: Math.round(study.stress.max_mpa * 10) / 10,
        bendsMm: Math.round(study.deflection.max_mm * 10) / 10,
        drawnTimes: Math.round(study.drawn_scale * 10) / 10,
        forceN: -json(join(demo, 'arm-load', 'study.json')).loads[0].force_n[2],
        verdict: record('arm-load').verdict,
        ramp: study.ramp
      },
      anchors: {
        box: topOf('lid', (p) => p[0] > 30 && p[1] > 20),
        tub: topOf('case', (p) => p[0] > 30 && p[1] > 30),
        arm: topOf('arm', (p) => p[0] < -105),
        button: topOf('parts', near('SW2', 8)),
        usb: topOf('parts', near('J1', 6)),
        module: faceOf('parts', near('U1', 10)),
        held: topOf('stress', (p) => p[0] > -75 && p[0] < -66 && p[2] < -44),
        pushed: [14, 0, 0]
      },
      bytes: { model: binary.length + Buffer.byteLength(JSON.stringify(header)) },
      triangles: meshes.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0)
    },
    null,
    2
  )}\n`
)
for (const name of readdirSync(out)) console.log(name, readFileSync(join(out, name)).length)
const per = {}
for (const mesh of meshes) per[mesh.group] = (per[mesh.group] ?? 0) + mesh.indices.length / 3
console.log('triangles by group', JSON.stringify(per))
