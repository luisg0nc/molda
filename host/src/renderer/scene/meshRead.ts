// A mesh's corners as plain arrays, however the file packed them, for work that goes through a million of them; and how
// far off a corner may be, kept as a float.

import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute } from 'three'

export interface MeshRead {
  /** A corner's x, y and z are at `offset + corner * stride` and the two after it. */
  xyz: Float32Array | Float64Array
  stride: number
  offset: number
  corners: number
  /** Which corner each corner of each triangle is; none where they come one after the other. */
  index: ArrayLike<number> | null
  triangles: number
}

export function readMesh(geometry: BufferGeometry): MeshRead {
  const position = geometry.getAttribute('position') as BufferAttribute | InterleavedBufferAttribute | undefined
  const corners = position?.count ?? 0
  const index = geometry.getIndex()?.array ?? null
  const triangles = Math.floor((index ? index.length : corners) / 3)
  const laid = position as InterleavedBufferAttribute | undefined
  const array = laid?.isInterleavedBufferAttribute ? laid.data.array : position?.array
  if (array instanceof Float32Array && !position!.normalized) {
    const stride = laid!.isInterleavedBufferAttribute ? laid!.data.stride : position!.itemSize
    return { xyz: array, stride, offset: laid!.isInterleavedBufferAttribute ? laid!.offset : 0, corners, index, triangles }
  }
  const xyz = new Float64Array(corners * 3)
  for (let i = 0; i < corners; i++) xyz.set([position!.getX(i), position!.getY(i), position!.getZ(i)], i * 3)
  return { xyz, stride: 3, offset: 0, corners, index, triangles }
}

/** The largest number any corner of the mesh has, its sign left off, in the mesh's own space. */
export function reachOf(geometry: BufferGeometry): number {
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const reach = Math.max(-min.x, -min.y, -min.z, max.x, max.y, max.z)
  return Number.isFinite(reach) ? Math.max(reach, 0) : 0
}
