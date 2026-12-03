import { describe, expect, test } from 'vitest'
import type { RefMap } from '../shared/refMap'
import { gltfPoint, inGltfSpace, square, testGlb } from '../test/glb'
import { drawnBox, refCentre } from './refCentre'

const map = (nodes: RefMap['nodes'], ranges: RefMap['ranges'] = []): RefMap => ({ format: 1, nodes, ranges })
/** A slab about the origin, and a smaller square over it, off its middle. */
const glb = Buffer.from(testGlb([{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }], [[square(40, 0)], [square(10, 4, 0, 10)]]))

describe('the box of all a file draws', () => {
  test("is in the item's frame, where the nodes put what they draw", () => {
    const nested = Buffer.from(testGlb([{ name: 'lid', translation: [100, 0, 0], children: [1] }, { translation: [0, 0, 5], mesh: 0 }], [[square(2)]]))
    expect(drawnBox(nested, map({}))).toEqual({ min: [99, -1, 5], max: [101, 1, 5] })
  })

  test('is none for a file that draws nothing', () => {
    expect(drawnBox(Buffer.from(testGlb([{ name: 'body' }], [])), map({}))).toBeNull()
  })
})

describe('the centre of a ref in what the scene draws of an item', () => {
  test('is the middle of the box of the parts the ref map names by it', () => {
    expect(refCentre(glb, map({ body: 'body', title: 'title' }), 'title')).toEqual({ ok: true, point: [0, 10, 4] })
  })

  test('of the item itself is the middle of all of it', () => {
    expect(refCentre(glb, map({}), null)).toEqual({ ok: true, point: [0, 0, 2] })
  })

  test('follows the places of the nodes, and a node takes the ref of the one above it', () => {
    const nested = Buffer.from(testGlb([{ name: 'lid', translation: [100, 0, 0], children: [1] }, { translation: [0, 0, 5], mesh: 0 }], [[square(2)]]))
    expect(refCentre(nested, map({ lid: 'lid' }), 'lid')).toEqual({ ok: true, point: [100, 0, 5] })
  })

  test('of a range is of its triangles alone, over every primitive of the mesh', () => {
    const two = Buffer.from(testGlb([{ name: 'body', mesh: 0 }], [[square(2, 0, 0, 0), square(2, 0, 20, 0)]]))
    const ranged = map({ body: 'body' }, [{ node: 'body', from: 2, to: 4, ref: 'tab' }])
    expect(refCentre(two, ranged, 'tab')).toEqual({ ok: true, point: [20, 0, 0] })
    // A node the map names by a ref is all of it, as the scene lights and frames it (`picking.ts`): its ranges too.
    expect(refCentre(two, ranged, 'body')).toEqual({ ok: true, point: [10, 0, 0] })
    // The second triangle of the first square alone.
    expect(refCentre(two, map({}, [{ node: 'body', from: 1, to: 2, ref: 'half' }]), 'half')).toEqual({ ok: true, point: [0, 0, 0] })
  })

  // A part whose every triangle has a ref of its own, such as a face's, is still all of its node.
  test('of a node whose every triangle has another ref is the middle of all of it, with all under it', () => {
    const nested = Buffer.from(testGlb([{ name: 'lid', mesh: 0, children: [1] }, { name: 'knob', translation: [0, 0, 10], mesh: 1 }], [[square(2)], [square(2)]]))
    const faces = map({ lid: 'lid', knob: 'knob' }, [{ node: 'lid', from: 0, to: 2, ref: 'lid/F0' }])
    expect(refCentre(nested, faces, 'lid')).toEqual({ ok: true, point: [0, 0, 5] })
    expect(refCentre(nested, faces, 'lid/F0')).toEqual({ ok: true, point: [0, 0, 0] })
  })

  test('of an alias is of all that it leads to', () => {
    const two = Buffer.from(testGlb([{ name: 'body', mesh: 0 }], [[square(2, 0, 0, 0), square(2, 0, 20, 0)]]))
    const ranged: RefMap = {
      ...map({ body: 'body' }, [{ node: 'body', from: 0, to: 2, ref: 'a' }, { node: 'body', from: 2, to: 4, ref: 'b' }]),
      aliases: { top: ['b'], both: ['a', 'b'], whole: ['body'] }
    }
    expect(refCentre(two, ranged, 'top')).toEqual({ ok: true, point: [20, 0, 0] })
    expect(refCentre(two, ranged, 'both')).toEqual({ ok: true, point: [10, 0, 0] })
    expect(refCentre(two, ranged, 'whole')).toEqual({ ok: true, point: [10, 0, 0] })
  })

  test('is not there for a ref nothing drawn has, and the refs there are, aliases too, are answered', () => {
    const aliased: RefMap = { ...map({ body: 'body' }, [{ node: 'body', from: 9, to: 10, ref: 'gone' }]), aliases: { top: ['gone'] } }
    expect(refCentre(glb, aliased, 'top')).toEqual({ ok: false, rests: ['body', 'gone', 'top'] })
  })

  test('is not there for a ref nothing drawn has, and the refs there are are answered', () => {
    expect(refCentre(glb, map({ body: 'body', title: 'title' }), 'lid')).toEqual({ ok: false, rests: ['body', 'title'] })
  })

  test('is not there where the file draws nothing', () => {
    expect(refCentre(Buffer.from(testGlb([{ name: 'body' }], [])), map({ body: 'body' }), null)).toEqual({ ok: false, rests: ['body'] })
  })
})

describe("the centre of a ref in a file in the glTF standard's space", () => {
  test("is in the item's frame, where that of the same file in millimetres with Z up is", () => {
    const metres = Buffer.from(testGlb([{ name: 'body', mesh: 0 }, { name: 'title', mesh: 1 }], [[inGltfSpace(square(40, 0))], [inGltfSpace(square(10, 4, 0, 10))]]))
    for (const rest of ['title', 'body', null]) {
      expect(refCentre(metres, map({ body: 'body', title: 'title' }), rest, 'gltf')).toEqual(refCentre(glb, map({ body: 'body', title: 'title' }), rest, 'mm-z-up'))
    }
    expect(refCentre(metres, map({ title: 'title' }), 'title', 'gltf')).toEqual({ ok: true, point: [0, 10, 4] })
  })

  test("follows the places of the nodes, and reads a range's corners", () => {
    const nested = Buffer.from(testGlb([{ name: 'lid', translation: gltfPoint([100, 0, 0]), children: [1] }, { translation: gltfPoint([0, 0, 5]), mesh: 0 }], [[inGltfSpace(square(2))]]))
    expect(refCentre(nested, map({ lid: 'lid' }), 'lid', 'gltf')).toEqual({ ok: true, point: [100, 0, 5] })
    const two = Buffer.from(testGlb([{ name: 'body', mesh: 0 }], [[inGltfSpace(square(2, 0, 0, 0)), inGltfSpace(square(2, 0, 20, 30))]]))
    expect(refCentre(two, map({ body: 'body' }, [{ node: 'body', from: 2, to: 4, ref: 'tab' }]), 'tab', 'gltf')).toEqual({ ok: true, point: [20, 30, 0] })
  })
})

// A file is a toolkit's word, and main reads it while everything else waits.
describe('a file made to hold main up', () => {
  /** `depth` nodes, each naming the one after it twice, over a square. */
  const twice = (depth: number) =>
    Buffer.from(testGlb([...Array.from({ length: depth }, (_, i) => ({ children: [i + 1, i + 1] })), { name: 'leaf', mesh: 0 }], [[square(2)]]))

  test('walks a node once, however often it is named', () => {
    const glb = twice(40)
    const before = performance.now()
    expect(refCentre(glb, map({}), null)).toEqual({ ok: true, point: [0, 0, 0] })
    expect(performance.now() - before).toBeLessThan(100)
  })

  const tooMany = { ok: false, problem: 'its 3D file has over 200000 nodes and primitives to walk' }

  test('is refused where it has too many nodes to walk', () => {
    const many = Array.from({ length: 200_001 }, () => ({}))
    expect(refCentre(Buffer.from(testGlb(many, [])), map({}), null)).toEqual(tooMany)
  })

  test('is refused where many nodes share a mesh of many primitives', () => {
    const nodes = Array.from({ length: 1000 }, () => ({ mesh: 0 }))
    const primitives = Array.from({ length: 200 }, () => square(2))
    expect(refCentre(Buffer.from(testGlb(nodes, [primitives])), map({}), null)).toEqual(tooMany)
  })

  /** 100000 ranges on the node `body`, a triangle each, each a ref of its own. */
  const each = (): RefMap => map({}, Array.from({ length: 100_000 }, (_, i) => ({ node: 'body', from: i, to: i + 1, ref: `r${i}` })))
  /** A square whose file says it is of 100000 triangles. */
  const long = (nodes: number) =>
    Buffer.from(testGlb(Array.from({ length: nodes }, () => ({ name: 'body', mesh: 0 })), [[square(2)]], ([points]) => (points.count = 300_000)))

  test('looks a triangle up among 100000 ranges of one node without reading them all', { timeout: 30_000 }, () => {
    const [glb, ranged] = [long(1), each()]
    const before = performance.now()
    // The last range: the longest way through a list. Its points are not in the file, so the mesh's box stands.
    expect(refCentre(glb, ranged, 'r99999')).toEqual({ ok: true, point: [0, 0, 0] })
    // About 100 ms on an idle desktop, with the index of the ranges made on the way, and up to 3 s with the machine
    // many times over busy. Reading the ranges one by one for each triangle takes over 9 s, which the bound stays under.
    expect(performance.now() - before).toBeLessThan(4000)
  })

  test('is refused where many nodes are cut by the same many ranges', () => {
    expect(refCentre(long(11), each(), 'r99999')).toEqual({ ok: false, problem: 'its ref map cuts what it draws into over 1000000 stretches' })
  })

  const tooLarge ={ ok: false, problem: 'what it names is over 5000000 corners to read one by one' }

  test('is refused where a ref is of more corners than are read, whatever the file holds', () => {
    const lying = Buffer.from(testGlb([{ name: 'body', mesh: 0 }], [[square(2)]], ([points]) => (points.count = 3_000_000_000)))
    const ranged = map({}, [{ node: 'body', from: 0, to: 2_000_000, ref: 'much' }])
    expect(refCentre(lying, ranged, 'much')).toEqual(tooLarge)
    // All of a mesh is read from its box, so its count costs nothing.
    expect(refCentre(lying, map({}), null)).toEqual({ ok: true, point: [0, 0, 0] })
  })

  test('counts the corners of every primitive and node a ref is of together', () => {
    const lying = Buffer.from(
      testGlb([{ name: 'body', mesh: 0 }], [[square(2), square(2)]], (accessors) => accessors.forEach((one) => (one.count = 3_000_000)))
    )
    // All but one triangle of each: either alone is under the cap.
    const ranged = map({}, [{ node: 'body', from: 1, to: 1_999_999, ref: 'much' }])
    expect(refCentre(lying, ranged, 'much')).toEqual(tooLarge)
  })
})
