// The Section's own sums: its plane, which meshes are cut together, the boxes its bars are made of, and its faces.

import { BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Ray, Vector3 } from 'three'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { RefMap } from '../../shared/refMap'
import { COLOUR, NODE } from './picking'
import { boxTogether, colourOf, cutAway, cutPartsOf, cutPlane, isWhole, MOST_LIVE_TRIANGLES, SectionFaces, SETTLE_MS, type ToCut } from './section'

const INKS = { inks: { onLight: '#1E2427', onDark: '#E6EAEC' }, pixelRatio: 1 }

/** A node of a file, named as the ref map names it. */
function node(name: string, ...children: Array<Group | Mesh>): Group {
  const group = new Group()
  group.userData[NODE] = name
  group.add(...children)
  return group
}

const box = (w = 10, d = 10, h = 10, colour?: string): Mesh => {
  const mesh = new Mesh(new BoxGeometry(w, d, h), new MeshBasicMaterial())
  if (colour) mesh.userData[COLOUR] = colour
  return mesh
}

/** The five sides of a box with no side towards +X: open where a cut across Z goes. */
function openBox(): Mesh {
  const whole = new BoxGeometry(10, 10, 10).toNonIndexed()
  const position = whole.getAttribute('position')
  const kept: number[] = []
  for (let t = 0; t < position.count / 3; t++) {
    const xs = [0, 1, 2].map((k) => position.getX(t * 3 + k))
    if (xs.every((x) => x > 4.9)) continue
    for (let k = 0; k < 3; k++) kept.push(position.getX(t * 3 + k), position.getY(t * 3 + k), position.getZ(t * 3 + k))
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(kept), 3))
  return new Mesh(geometry, new MeshBasicMaterial())
}

const map: RefMap = { format: 1, nodes: { body: 'body', lid: 'lid', knob: 'lid/knob' }, ranges: [] }

afterEach(() => vi.useRealTimers())

describe('the plane of a cut', () => {
  test('keeps what lies short of the place along its axis, and flipped what lies past it', () => {
    const plane = cutPlane({ axis: 'y', at: 5, flip: false })
    expect([cutAway(plane, new Vector3(0, 4, 0)), cutAway(plane, new Vector3(0, 5, 0)), cutAway(plane, new Vector3(0, 6, 0))]).toEqual([false, false, true])
    const flipped = cutPlane({ axis: 'y', at: 5, flip: true })
    expect([cutAway(flipped, new Vector3(0, 4, 0)), cutAway(flipped, new Vector3(0, 6, 0))]).toEqual([true, false])
    const z = cutPlane({ axis: 'z', at: -2, flip: false })
    expect([cutAway(z, new Vector3(9, 9, -3)), cutAway(z, new Vector3(9, 9, -1))]).toEqual([false, true])
  })
})

describe('the parts a cut takes together', () => {
  test('are the top parts, a part within one with it, and what is within none is the item', () => {
    const [body, lid, knob, loose] = [box(), box(), box(), box()]
    const root = new Group()
    root.add(node('body', body), node('lid', lid, node('knob', knob)), loose)
    const parts = cutPartsOf('lamp', root, map)
    expect(parts.map(({ ref, name, meshes }) => [ref, name, meshes.length])).toEqual([
      ['lamp/body', 'body', 1],
      ['lamp/lid', 'lid', 2],
      [null, 'lamp', 1]
    ])
    // An alternate has no map: all of it is one, named by its label.
    expect(cutPartsOf('lamp', root, null, 'As printed').map(({ ref, name, meshes }) => [ref, name, meshes.length])).toEqual([[null, 'As printed', 4]])
  })

  test('leave whole what is named, its item or a part it is within', () => {
    const knob = box()
    const root = new Group()
    root.add(node('lid', node('knob', knob)))
    expect(isWhole(new Set(['lamp']), 'lamp', knob, root, map)).toBe(true)
    expect(isWhole(new Set(['lamp/lid']), 'lamp', knob, root, map)).toBe(true)
    expect(isWhole(new Set(['lamp/lid/knob']), 'lamp', knob, root, map)).toBe(true)
    expect(isWhole(new Set(['lamp/body', 'other']), 'lamp', knob, root, map)).toBe(false)
  })

  test('are coloured by the mesh of most triangles', () => {
    const small = box(1, 1, 1, '#111111')
    const large = new Mesh(new BoxGeometry(1, 1, 1, 4, 4, 4), new MeshBasicMaterial())
    large.userData[COLOUR] = '#222222'
    expect(colourOf([small, large])).toBe('#222222')
    expect(colourOf([box()])).toMatch(/^#/)
  })
})

describe('the box a bar is made of', () => {
  test('is from every corner of a turned mesh, not the box of its box, and leaves its step out', () => {
    const mesh = new Mesh(new BoxGeometry(40, 2, 2), new MeshBasicMaterial())
    // Turned 45 degrees about Z, and moved.
    mesh.rotation.z = Math.PI / 4
    mesh.position.set(100, 0, 0)
    mesh.updateMatrixWorld(true)
    const loose = new BoxGeometry(40, 2, 2)
    loose.computeBoundingBox()
    const reach = (40 / 2 + 2 / 2) * Math.SQRT1_2
    const box = boxTogether(mesh, new Vector3(30, 0, 0))
    expect(box.min.x).toBeCloseTo(70 - reach, 5)
    expect(box.max.x).toBeCloseTo(70 + reach, 5)
    expect(box.max.z).toBeCloseTo(1, 5)
  })
})

describe('the faces of a cut', () => {
  const plane = cutPlane({ axis: 'z', at: 0, flip: false })
  const cutOf = (mesh: Mesh, shift = new Vector3()): ToCut => {
    mesh.updateMatrixWorld(true)
    return { part: { item: 'lamp', ref: 'lamp/body', name: 'body', node: mesh, meshes: [mesh] }, meshes: [mesh], shift, colour: '#5C84A8' }
  }

  test('fill a closed part, outline an open one, and leave out one the plane does not cross', () => {
    const faces = new SectionFaces(() => {})
    const high = box()
    high.position.z = 50
    faces.set([cutOf(box()), cutOf(openBox()), cutOf(high)], plane, INKS)
    expect(faces.drawnFaces()).toEqual([
      { ref: 'lamp/body', item: 'lamp', filled: true },
      { ref: 'lamp/body', item: 'lamp', filled: false }
    ])
    faces.clear()
    expect(faces.drawnFaces()).toEqual([])
  })

  test('stand where the part is drawn, cut where it stood with the others', () => {
    const faces = new SectionFaces(() => {})
    // Drawn 30 over where it stood: its face is 30 over the plane.
    const moved = box()
    moved.position.z = 30
    faces.set([cutOf(moved, new Vector3(0, 0, 30))], plane, INKS)
    const hit = faces.hit(new Ray(new Vector3(0, 0, 100), new Vector3(0, 0, -1)))
    expect(hit?.point.z).toBeCloseTo(30)
    expect(hit?.distance).toBeCloseTo(70)
    // Off the face, nothing.
    expect(faces.hit(new Ray(new Vector3(20, 0, 100), new Vector3(0, 0, -1)))).toBeNull()
  })

  test('are worked out once the cut stands, past what is worked as it moves', () => {
    vi.useFakeTimers()
    const told = vi.fn()
    const faces = new SectionFaces(told)
    const many = new Mesh(new BoxGeometry(10, 10, 10, 400, 400, 1), new MeshBasicMaterial())
    expect(many.geometry.index!.count / 3).toBeGreaterThan(MOST_LIVE_TRIANGLES / 2)
    // Two of them, over the limit.
    const other = many.clone()
    other.position.x = 20
    faces.set([cutOf(many), cutOf(other)], plane, INKS)
    expect([faces.pending, faces.drawnFaces().length]).toEqual([true, 0])
    vi.advanceTimersByTime(SETTLE_MS - 1)
    expect(faces.drawnFaces()).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect([faces.pending, faces.drawnFaces().length, told.mock.calls.length]).toEqual([false, 2, 1])
    // What did not move is not worked again, whatever its size.
    faces.set([cutOf(many), cutOf(other)], plane, INKS)
    expect(faces.pending).toBe(false)
  })

  test('are hatched and outlined in the ink of their part: dark on a light part and light on a dark one', () => {
    const faces = new SectionFaces(() => {})
    const light = { ...cutOf(box()), colour: '#E8E0CC' }
    const darkBox = box()
    darkBox.position.x = 20
    const dark = { ...cutOf(darkBox), colour: '#2B3A4A' }
    faces.set([light, dark], plane, INKS)
    expect(faces.faceInks()).toEqual([
      { colour: '#E8E0CC', fill: '#1e2427', outline: '#1e2427' },
      { colour: '#2B3A4A', fill: '#e6eaec', outline: '#e6eaec' }
    ])
    // Whatever the theme: the inks are the two themes' own, by the part.
    faces.set([light, dark], plane, { ...INKS, inks: { onLight: '#101010', onDark: '#F0F0F0' } })
    expect(faces.faceInks().map(({ fill }) => fill)).toEqual(['#101010', '#f0f0f0'])
  })

  test('take no step from a turned matrix as they are placed', () => {
    const faces = new SectionFaces(() => {})
    const turned = box()
    turned.rotation.x = Math.PI / 3
    faces.set([cutOf(turned)], plane, INKS)
    const hit = faces.hit(new Ray(new Vector3(0, 0, 10), new Vector3(0, 0, -1)))
    expect(hit?.point.z).toBeCloseTo(0)
  })
})
