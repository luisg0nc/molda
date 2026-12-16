// A small binary glTF built by hand, for tests: nodes by whatever names a test wants, each with a mesh of triangles.

export interface TestNode {
  name?: string
  /** The index of its mesh. */
  mesh?: number
  translation?: [number, number, number]
  children?: number[]
}

/** One primitive: its triangles, each three corners. */
export type TestPrimitive = Array<[number[], number[], number[]]>

/** A square of side `size` in the XY plane at height `z`, about (`x`, `y`), facing +Z: two triangles. */
export function square(size: number, z = 0, x = 0, y = 0): TestPrimitive {
  const h = size / 2
  const [a, b, c, d] = [
    [x - h, y - h, z],
    [x + h, y - h, z],
    [x + h, y + h, z],
    [x - h, y + h, z]
  ]
  return [
    [a, b, c],
    [a, c, d]
  ]
}

/** A point said in millimetres, Z up, as a glTF says it by its standard: metres, Y up. */
export const gltfPoint = ([x, y, z]: number[]): [number, number, number] => [x / 1000, z / 1000, -y / 1000]

/** The same triangles in the glTF standard's space. */
export const inGltfSpace = (primitive: TestPrimitive): TestPrimitive => primitive.map(([a, b, c]) => [gltfPoint(a), gltfPoint(b), gltfPoint(c)])

/**
 * The bytes of a `.glb` with these nodes and meshes. Every node that is no child of another is in the scene. `claim`
 * changes what the file says of its accessors, whatever its bytes hold. With `colours` each mesh has a material of its
 * own, of that colour (red, green, blue, from 0 to 1, as the file says them); without, no mesh names a material.
 * `modes` says each primitive's mode by mesh, where it is not triangles: 1 for `LINES`, whose points are its corners in
 * order, two to a line.
 */
export function testGlb(
  nodes: TestNode[],
  meshes: TestPrimitive[][],
  claim?: (accessors: Array<{ count: number }>) => void,
  colours?: Array<[number, number, number]>,
  modes?: Array<Array<number | undefined>>
): ArrayBuffer {
  const parts: Buffer[] = []
  const bufferViews: object[] = []
  const accessors: object[] = []
  let offset = 0
  const meshDefs = meshes.map((primitives, mesh) => ({
    primitives: primitives.map((triangles, at) => {
      const corners = triangles.flat()
      const data = Buffer.alloc(corners.length * 12)
      corners.forEach((corner, i) => corner.forEach((n, axis) => data.writeFloatLE(n, i * 12 + axis * 4)))
      bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length })
      offset += data.length
      parts.push(data)
      const across = (pick: (...n: number[]) => number) => [0, 1, 2].map((axis) => pick(...corners.map((corner) => corner[axis])))
      accessors.push({ bufferView: bufferViews.length - 1, componentType: 5126, count: corners.length, type: 'VEC3', min: across(Math.min), max: across(Math.max) })
      const mode = modes?.[mesh]?.[at]
      return { attributes: { POSITION: accessors.length - 1 }, ...(colours ? { material: mesh } : {}), ...(mode === undefined ? {} : { mode }) }
    })
  }))
  claim?.(accessors as Array<{ count: number }>)
  const children = new Set(nodes.flatMap((node) => node.children ?? []))
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i).filter((i) => !children.has(i)) }],
    nodes,
    meshes: meshDefs,
    ...(colours ? { materials: colours.map((colour) => ({ pbrMetallicRoughness: { baseColorFactor: [...colour, 1] } })) } : {}),
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }]
  }
  const pad = (data: Buffer, fill: number): Buffer => Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4, fill)])
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(data.length, 0)
    head.write(type, 4, 'latin1')
    return Buffer.concat([head, data])
  }
  const body = Buffer.concat([chunk('JSON', pad(Buffer.from(JSON.stringify(gltf)), 0x20)), chunk('BIN\0', pad(Buffer.concat(parts), 0))])
  const head = Buffer.alloc(12)
  head.write('glTF', 0, 'latin1')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + body.length, 8)
  const glb = Buffer.concat([head, body])
  return glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength)
}
