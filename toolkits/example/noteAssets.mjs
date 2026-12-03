// What the scene draws of a note: two named boxes in a binary glTF, millimetres and Z up, and the ref map beside it
// that says which node is which ref. `build.mjs` writes them to `dist/assets/`. A toolkit whose items are built would
// write its own for each item instead.

/** `body` is the sheet, and `title` a bar that lies on it. Each is its two opposite corners, and its colour. */
const BOXES = [
  { name: 'body', from: [-20, -15, 0], to: [20, 15, 2], colour: [0.78, 0.74, 0.62, 1] },
  { name: 'title', from: [-15, 5, 2], to: [15, 11, 4], colour: [0.18, 0.25, 0.38, 1] }
]

/** The same two with the title laid beside the sheet: the note's alternate, which is for looking at only. */
const APART = [BOXES[0], { ...BOXES[1], from: [-15, 22, 0], to: [15, 28, 2] }]

/** The six faces of a box: each its normal, and its corners as which of `from` (0) or `to` (1) each axis takes. */
const FACES = [
  [[-1, 0, 0], ['000', '001', '011', '010']],
  [[1, 0, 0], ['100', '110', '111', '101']],
  [[0, -1, 0], ['000', '100', '101', '001']],
  [[0, 1, 0], ['010', '011', '111', '110']],
  [[0, 0, -1], ['000', '010', '110', '100']],
  [[0, 0, 1], ['001', '101', '111', '011']]
]

/** The `.glb`: for each box a node with a mesh of its own, of 12 triangles. */
function glbOf(boxes) {
  const parts = []
  const bufferViews = []
  const accessors = []
  let length = 0
  /** Adds one array of the binary chunk, and the accessor that reads it. */
  const add = (data, accessor, target) => {
    const bytes = Buffer.from(data.buffer)
    bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, target })
    parts.push(bytes)
    length += bytes.length
    return accessors.push({ bufferView: bufferViews.length - 1, ...accessor }) - 1
  }
  const meshes = boxes.map(({ name, from, to }, material) => {
    const corners = FACES.flatMap(([, face]) => face.map((corner) => [...corner].map((end, axis) => (end === '1' ? to : from)[axis])))
    const normals = FACES.flatMap(([normal]) => [normal, normal, normal, normal])
    const indices = FACES.flatMap((_, face) => [0, 1, 2, 0, 2, 3].map((i) => face * 4 + i))
    const FLOAT = 5126
    const POSITION = add(new Float32Array(corners.flat()), { componentType: FLOAT, count: corners.length, type: 'VEC3', min: from, max: to }, 34962)
    const NORMAL = add(new Float32Array(normals.flat()), { componentType: FLOAT, count: normals.length, type: 'VEC3' }, 34962)
    // 36 numbers of 2 bytes each: a whole number of 4 bytes, as what follows must start on one.
    const index = add(new Uint16Array(indices), { componentType: 5123, count: indices.length, type: 'SCALAR' }, 34963)
    return { name, primitives: [{ attributes: { POSITION, NORMAL }, indices: index, material }] }
  })
  const gltf = {
    asset: { version: '2.0', generator: 'the example toolkit' },
    scene: 0,
    scenes: [{ nodes: boxes.map((_, i) => i) }],
    nodes: boxes.map(({ name }, mesh) => ({ name, mesh })),
    meshes,
    materials: boxes.map(({ colour }) => ({ pbrMetallicRoughness: { baseColorFactor: colour, metallicFactor: 0, roughnessFactor: 0.8 } })),
    accessors,
    bufferViews,
    buffers: [{ byteLength: length }]
  }
  // Each chunk is padded to 4 bytes: the JSON with spaces, the binary one with zeroes.
  const chunk = (type, data, fill) => {
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4, fill)])
    const head = Buffer.alloc(8)
    head.writeUInt32LE(padded.length, 0)
    head.write(type, 4, 'latin1')
    return Buffer.concat([head, padded])
  }
  const body = Buffer.concat([chunk('JSON', Buffer.from(JSON.stringify(gltf)), 0x20), chunk('BIN\0', Buffer.concat(parts), 0)])
  const head = Buffer.alloc(12)
  head.write('glTF', 0, 'latin1')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + body.length, 8)
  return Buffer.concat([head, body])
}

/** The bytes of `note.glb`, the text of `note.refs.json`, and the bytes of `note-apart.glb`, which has no ref map. */
export function noteAssets() {
  // The sheet's front face is its triangles 4 and 5 (the third face of `FACES`), `F2`, and `front` is another name for it.
  const refs = {
    format: 1,
    nodes: Object.fromEntries(BOXES.map(({ name }) => [name, name])),
    ranges: [{ node: 'body', from: 4, to: 6, ref: 'F2' }],
    aliases: { front: ['F2'] }
  }
  return { glb: glbOf(BOXES), refs: `${JSON.stringify(refs, null, 2)}\n`, apart: glbOf(APART) }
}
