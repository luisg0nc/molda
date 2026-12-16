import { NO_CONTROLS, ORIGIN } from '@molda/sdk'
import * as THREE from 'three'
import { describe, expect, test } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { square, testGlb } from '../../test/glb'
import { parseGlb, type SceneItem } from './content'
import { contentMeshes, NODE, nodeRefOfHit, partsOfRef, refOfHit, TRIANGLES_BEFORE } from './picking'
import { Scene } from './Scene'

const map = (nodes: RefMap['nodes'] = {}, ranges: RefMap['ranges'] = []): RefMap => ({ format: 1, nodes, ranges })

/** A mesh of `triangles` triangles, tagged as the mesh of a glTF node of this name. */
function mesh(node: string | null, triangles = 4, before = 0): THREE.Mesh {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(triangles * 9), 3))
  const made = new THREE.Mesh(geometry)
  if (node !== null) made.userData[NODE] = node
  if (before) made.userData[TRIANGLES_BEFORE] = before
  return made
}

describe('the ref at a hit', () => {
  const refs = map({ board: 'board' }, [{ node: 'board', from: 1, to: 3, ref: 'J1' }])

  test("is a range's before the node's own, and the node's outside every range", () => {
    const board = mesh('board')
    expect([0, 1, 2, 3].map((faceIndex) => refOfHit('box', refs, { object: board, faceIndex }))).toEqual(['box/board', 'box/J1', 'box/J1', 'box/board'])
  })

  test('counts the triangles of the primitives before this one', () => {
    expect(refOfHit('box', refs, { object: mesh('board', 2, 2), faceIndex: 0 })).toBe('box/J1')
    expect(refOfHit('box', refs, { object: mesh('board', 2, 2), faceIndex: 1 })).toBe('box/board')
  })

  test('is the alias of one rest that leads to the map’s own ref and sorts first, and never an alias of several', () => {
    const aliased: RefMap = { ...refs, aliases: { both: ['J1', 'board'], top: ['J1'], again: ['J1'] } }
    const board = mesh('board')
    expect([0, 1, 3].map((faceIndex) => refOfHit('box', aliased, { object: board, faceIndex }))).toEqual(['box/board', 'box/again', 'box/board'])
  })

  test('with no face is the node as a whole', () => {
    expect(refOfHit('box', refs, { object: mesh('board') })).toBe('box/board')
  })

  test("is the nearest node's above that the map knows, and null where it knows none", () => {
    const parent = new THREE.Group()
    parent.userData[NODE] = 'lid'
    const child = mesh('screw')
    parent.add(child)
    expect(refOfHit('box', map({ lid: 'lid' }), { object: child, faceIndex: 0 })).toBe('box/lid')
    expect(refOfHit('box', map({ other: 'x' }), { object: child, faceIndex: 0 })).toBeNull()
  })

  test("a range of a node above does not reach a child's triangles", () => {
    const parent = new THREE.Group()
    parent.userData[NODE] = 'lid'
    const child = mesh('screw')
    parent.add(child)
    expect(refOfHit('box', map({}, [{ node: 'lid', from: 0, to: 9, ref: 'J1' }]), { object: child, faceIndex: 0 })).toBeNull()
  })
})

describe("the row of the list of parts at a hit", () => {
  test("is the nearest node the map names, never a range of one, and null where it names none", () => {
    const refs = map({ board: 'board', lid: 'cover' }, [{ node: 'board', from: 1, to: 3, ref: 'J1' }])
    const board = mesh('board')
    expect(nodeRefOfHit('box', refs, board)).toBe('box/board')
    const inner = mesh('screw')
    const lid = new THREE.Group()
    lid.userData[NODE] = 'lid'
    lid.add(inner)
    expect(nodeRefOfHit('box', refs, inner)).toBe('box/cover')
    expect(nodeRefOfHit('box', refs, mesh('loose'))).toBeNull()
  })
})

describe('the node names of a loaded file are the file’s, not what the loader made of them', () => {
  // The loader takes spaces, dots and slashes out of names, and numbers the second of two.
  const glb = () =>
    testGlb(
      [{ name: 'my lid.v2/a', mesh: 0 }, { name: 'twin', mesh: 1 }, { name: 'twin', mesh: 1, translation: [20, 0, 0] }, { name: 'split', mesh: 2 }],
      [[square(10)], [square(4)], [square(2, 1, -3, 0), square(2, 1, 3, 0)]]
    )

  test('each mesh resolves by its raw node name, and a second primitive goes on counting', async () => {
    const root = await parseGlb(glb())
    expect(root.getObjectByName('my lid.v2/a')).toBeUndefined()
    const refs = map({ 'my lid.v2/a': 'lid', twin: 'peg' }, [{ node: 'split', from: 2, to: 4, ref: 'J2' }, { node: 'split', from: 0, to: 2, ref: 'J1' }])
    expect(contentMeshes(root).map((object) => refOfHit('box', refs, { object, faceIndex: 0 }))).toEqual(['box/lid', 'box/peg', 'box/peg', 'box/J1', 'box/J2'])
  })
})

describe('the parts of a ref', () => {
  /** What each mesh gives: its node, and the whole of it or the spans of its own triangles. */
  const read = (parts: ReturnType<typeof partsOfRef>) => parts.map(({ mesh, spans }) => [mesh.userData[NODE], spans])

  // A ref that `nodes` names is a whole part: it is all of its node, as the scene's controls move and hide it. What is
  // under the node or in its ranges may have refs of its own, which a hit answers, and is still of the part. Else a
  // part whose every triangle has a face's ref would light nothing when it is selected.
  test('are all of a node the map names by the ref, with all under it, whatever refs of their own those have', () => {
    const root = new THREE.Group()
    const lid = mesh('lid')
    lid.add(mesh('hinge'), mesh('knob'))
    root.add(lid, mesh('body'))
    const refs = map({ lid: 'lid', knob: 'knob' })
    expect(read(partsOfRef(root, refs, 'lid'))).toEqual([['lid', 'all'], ['hinge', 'all'], ['knob', 'all']])
    expect(read(partsOfRef(root, refs, 'knob'))).toEqual([['knob', 'all']])
  })

  test('are all of a node named by the ref when ranges cover its every triangle', () => {
    const root = new THREE.Group()
    root.add(mesh('lid', 2), mesh('lid', 2, 2), mesh('body'))
    const refs = map({ lid: 'lid', body: 'body' }, [{ node: 'lid', from: 0, to: 1, ref: 'lid/F0' }, { node: 'lid', from: 1, to: 4, ref: 'lid/F1' }])
    expect(read(partsOfRef(root, refs, 'lid'))).toEqual([['lid', 'all'], ['lid', 'all']])
    expect(read(partsOfRef(root, refs, 'lid/F0'))).toEqual([['lid', [[0, 1]]]])
  })

  test('are the triangles of its ranges where no node is named by it', () => {
    const root = new THREE.Group()
    root.add(mesh('board', 6))
    const refs = map({ board: 'board' }, [{ node: 'board', from: 1, to: 3, ref: 'J1' }, { node: 'board', from: 2, to: 5, ref: 'J2' }])
    expect(read(partsOfRef(root, refs, 'J1'))).toEqual([['board', [[1, 3]]]])
    expect(read(partsOfRef(root, refs, 'J2'))).toEqual([['board', [[3, 5]]]])
    expect(read(partsOfRef(root, refs, 'board'))).toEqual([['board', 'all']])
  })

  test('are a named node and the ranges of the same ref in other nodes', () => {
    const root = new THREE.Group()
    root.add(mesh('pin'), mesh('board', 6))
    const refs = map({ pin: 'J1', board: 'board' }, [{ node: 'board', from: 1, to: 3, ref: 'J1' }])
    expect(read(partsOfRef(root, refs, 'J1'))).toEqual([['pin', 'all'], ['board', [[1, 3]]]])
  })

  test('are spans of each primitive, counted from its own first triangle', () => {
    const root = new THREE.Group()
    root.add(mesh('board', 2), mesh('board', 3, 2))
    expect(read(partsOfRef(root, map({}, [{ node: 'board', from: 1, to: 3, ref: 'J1' }]), 'J1'))).toEqual([['board', [[1, 2]]], ['board', [[0, 1]]]])
  })

  test('of an alias are all that it leads to, each by the rules that exist for it', () => {
    const root = new THREE.Group()
    root.add(mesh('pin'), mesh('board', 8))
    const refs = {
      ...map({ pin: 'P', board: 'board' }, [{ node: 'board', from: 1, to: 3, ref: 'J1' }, { node: 'board', from: 5, to: 6, ref: 'J2' }]),
      aliases: { top: ['J1'], both: ['J1', 'J2'], mixed: ['P', 'J2'], whole: ['board'] }
    }
    expect(read(partsOfRef(root, refs, 'top'))).toEqual([['board', [[1, 3]]]])
    expect(read(partsOfRef(root, refs, 'both'))).toEqual([['board', [[1, 3], [5, 6]]]])
    expect(read(partsOfRef(root, refs, 'mixed'))).toEqual([['pin', 'all'], ['board', [[5, 6]]]])
    expect(read(partsOfRef(root, refs, 'whole'))).toEqual([['board', 'all']])
  })

  test('are every mesh for the item itself, and none for a ref the map does not have', () => {
    const root = new THREE.Group()
    root.add(mesh('a'), mesh(null))
    expect(partsOfRef(root, map(), null).map((part) => part.spans)).toEqual(['all', 'all'])
    expect(partsOfRef(root, map({ a: 'a' }), 'nope')).toEqual([])
  })
})

describe('a pick where one content covers another', () => {
  // Both draw one slab at one place: only what is not drawn tells them apart.
  const glb = () => testGlb([{ name: 'slab', mesh: 0 }], [[square(40, 0)]])
  const item = (id: string, rest: string, over: Partial<SceneItem> = {}): SceneItem => ({
    id, toolkit: 'example', kind: 'note', frame: ORIGIN, content: { glb: id, refs: map({ slab: rest }), version: '1' }, ...over
  })
  const covering = (): SceneItem => item('s1', 'stress', { placedWith: 'bracket', content: { glb: 's1', refs: map({ slab: 'stress' }), version: '1', covers: true } })

  async function picked(list: SceneItem[], hidden: Record<string, string[]> = {}) {
    const scene = new Scene(null, { project: { id: 'p1', dir: '/projects/lamp', name: 'lamp' }, load: async () => parseGlb(glb()) })
    scene.resize(800, 600)
    scene.setItems(list)
    await scene.settled()
    scene.setControls(Object.fromEntries(Object.entries(hidden).map(([id, refs]) => [id, { ...NO_CONTROLS, hidden: refs }])))
    const at = scene.screenPoint('bracket')!
    const found = scene.pick(at.x, at.y).ref
    scene.dispose()
    return found
  }

  test('answers the ref of the one that covers', async () => {
    expect(await picked([item('bracket', 'body'), covering()])).toBe('s1/stress')
  })

  test("answers the covered one's own again while the other is hidden whole, or not here", async () => {
    expect(await picked([item('bracket', 'body'), covering()], { s1: ['s1/stress'] })).toBe('bracket/body')
    expect(await picked([item('bracket', 'body')])).toBe('bracket/body')
  })

  // The highlight's own mesh lies on triangles that already carry a depth offset: it goes one step further.
  test('lights some triangles of a content with a depth offset in front of it', async () => {
    const scene = new Scene(null, { project: { id: 'p1', dir: '/projects/lamp', name: 'lamp' }, load: async () => parseGlb(glb()) })
    const refs = map({ slab: 'body' }, [{ node: 'slab', from: 0, to: 1, ref: 'F0' }])
    scene.setItems([item('s1', 'body', { placedWith: 'gone', content: { glb: 's1', refs, version: '1' } })])
    await scene.settled()
    scene.select(['s1/F0'])
    const offsets: number[] = []
    const world = (scene as unknown as { held: THREE.Group }).held
    world.traverse((object) => {
      const material = (object as THREE.Mesh).material as THREE.Material | undefined
      if (material) offsets.push(material.polygonOffsetFactor)
    })
    expect(offsets).toEqual([-1, -2])
    scene.dispose()
  })
})
