import { describe, expect, test } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { gltfPoint } from '../test/glb'
import { spaceMatrix } from './space'

const placed = (space: Parameters<typeof spaceMatrix>[0], point: number[]): number[] =>
  new Vector3().fromArray(point).applyMatrix4(new Matrix4().fromArray(spaceMatrix(space))).toArray()

describe("what takes a .glb's space to the item's, millimetres with Z up", () => {
  test('changes nothing of what is said to be so, or says nothing', () => {
    for (const space of [undefined, 'mm-z-up'] as const) expect(placed(space, [10, 20, 30])).toEqual([10, 20, 30])
  })

  test("takes glTF's own metres with Y up to millimetres with Z up", () => {
    // One metre along each of the file's axes: its Y is up, and its +Z comes toward the front, the item's -Y.
    expect(placed('gltf', [1, 0, 0])).toEqual([1000, 0, 0])
    expect(placed('gltf', [0, 1, 0])).toEqual([0, 0, 1000])
    expect(placed('gltf', [0, 0, 1])).toEqual([0, -1000, 0])
    expect(placed('gltf', gltfPoint([10, 20, 30]))).toEqual([10, 20, 30])
  })
})
