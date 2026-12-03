import { type Frame, frameMatrix, ORIGIN } from '@molda/sdk'
import * as THREE from 'three'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { gltfPoint, inGltfSpace, square, testGlb } from '../../test/glb'
import { loadGlb, parseGlb, placeGroup, type SceneItem, SceneItems } from './content'
import { contentMeshes } from './picking'

const refs = { format: 1 as const, nodes: {}, ranges: [] }
const item = (id: string, over: Partial<SceneItem> = {}): SceneItem => ({
  id, toolkit: 'example', kind: 'note', frame: ORIGIN, content: { glb: `molda-project://p1/${id}.glb?v=1`, refs, version: '1' }, ...over
})

/** A loader whose loads are answered by hand. */
function loader() {
  const asked: Array<{ url: string; done(root?: THREE.Object3D): THREE.Object3D; fail(message: string): void }> = []
  const load = (url: string) =>
    new Promise<THREE.Object3D>((resolve, reject) => {
      asked.push({
        url,
        done: (root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())) => (resolve(root), root),
        fail: (message) => reject(new Error(message))
      })
    })
  return { load, asked }
}

function items() {
  const parent = new THREE.Group()
  const { load, asked } = loader()
  const log: string[] = []
  const set = new SceneItems(parent, load, {
    shown: (drawn) => void log.push(`shown ${drawn.item.id}`),
    hidden: (id) => void log.push(`hidden ${id}`),
    changed: () => {}
  })
  const tick = () => new Promise((done) => setTimeout(done))
  return { parent, set, asked, log, tick }
}

afterEach(() => vi.unstubAllGlobals())

describe('placement', () => {
  test("an item's group is at its frame, as the SDK's frameMatrix has it", () => {
    const frame: Frame = { position: [0, 0, 0], rotation: [90, 0, 90] }
    const group = new THREE.Group()
    placeGroup(group, frame)
    const parent = new THREE.Group()
    parent.add(group)
    parent.updateMatrixWorld()
    expect(group.matrix.elements).toEqual(frameMatrix(frame))
    expect(group.matrixWorld.elements).toEqual(frameMatrix(frame))
    // Z up: the item's +Y ends up on the project's +Z.
    expect(new THREE.Vector3(0, 1, 0).applyMatrix4(group.matrixWorld).toArray().map((n) => Math.round(n * 1e9) / 1e9 + 0)).toEqual([0, 0, 1])
  })

  test('each item is drawn into a group of its own at its place, and moved without being read again', async () => {
    const { parent, set, asked, tick } = items()
    set.set([item('todo', { frame: { position: [60, 0, 0], rotation: [0, 0, 0] } })])
    const root = asked[0].done()
    await tick()
    const { group } = set.get('todo')!
    expect(parent.children).toEqual([group])
    expect(group.children).toEqual([root])
    expect(group.matrix.elements.slice(12, 15)).toEqual([60, 0, 0])
    set.set([item('todo', { frame: { position: [0, 5, 0], rotation: [0, 0, 0] } })])
    expect(group.matrix.elements.slice(12, 15)).toEqual([0, 5, 0])
    expect(asked).toHaveLength(1)
  })
})

describe('an item placed with another', () => {
  const at = (x: number): Frame => ({ position: [x, 0, 0], rotation: [0, 0, 0] })
  const nodes: typeof refs = { format: 1, nodes: { body: 'stress', ghost: 'unloaded' }, ranges: [] }
  const content = (id: string, covers: boolean) => ({ glb: `molda-project://p1/${id}.glb?v=1`, refs: id === 's1' ? nodes : refs, version: '1', ...(covers ? { covers: true as const } : {}) })
  const base = (over: Partial<SceneItem> = {}): SceneItem => item('bracket', { content: content('bracket', false), ...over })
  const follower = (covers: boolean, over: Partial<SceneItem> = {}): SceneItem => item('s1', { placedWith: 'bracket', content: content('s1', covers), ...over })
  const mesh = (): THREE.Mesh => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
  const offsetOf = (root: THREE.Object3D) => {
    const { polygonOffset, polygonOffsetFactor, polygonOffsetUnits } = (root as THREE.Mesh).material as THREE.Material
    return [polygonOffset, polygonOffsetFactor, polygonOffsetUnits]
  }

  /** A scene of these, everything asked of it read, with what is hidden by each item's controls. */
  async function drawn(list: SceneItem[], hidden: Record<string, string[]> = {}) {
    const made = items()
    made.set.set(list)
    for (const one of made.asked) one.done(mesh())
    await made.tick()
    const hide = (next: Record<string, string[]>) => made.set.cover((id) => next[id] ?? [])
    hide(hidden)
    const covered = (id: string): boolean => made.set.get(id)!.root!.visible === false
    return { ...made, hide, covered }
  }

  test("moving the other moves the follower's drawn frame", async () => {
    const { set, asked } = await drawn([base({ frame: at(10) }), follower(false, { frame: at(10) })])
    set.set([base({ frame: at(60) }), follower(false, { frame: at(60) })])
    expect(set.get('s1')!.group.matrix.elements).toEqual(frameMatrix(at(60)))
    expect(asked).toHaveLength(2)
  })

  test('without covers is drawn with a depth offset, so that it is in front where it lies on the other', async () => {
    const { set } = await drawn([base(), follower(false)])
    expect(offsetOf(set.get('s1')!.root!)).toEqual([true, -1, -1])
    expect(offsetOf(set.get('bracket')!.root!)).toEqual([false, 0, 0])
    expect(set.get('bracket')!.root!.visible).toBe(true)
  })

  test('that stops being placed with the other loses the offset, its content not read again', async () => {
    const { set, asked } = await drawn([base(), follower(false)])
    set.set([base(), follower(false, { placedWith: undefined })])
    expect(offsetOf(set.get('s1')!.root!)).toEqual([false, 0, 0])
    expect(asked).toHaveLength(2)
  })

  test('with covers has no offset, and the content it covers is not drawn while its group stays', async () => {
    const { set, covered, parent } = await drawn([base(), follower(true)])
    expect(offsetOf(set.get('s1')!.root!)).toEqual([false, 0, 0])
    expect(covered('bracket')).toBe(true)
    expect(set.get('bracket')!.covered).toBe(true)
    expect(set.get('bracket')!.group.visible).toBe(true)
    expect(parent.children).toHaveLength(2)
    expect(covered('s1')).toBe(false)
  })

  test('with covers draws the other again while all its nodes are hidden, and not while some are', async () => {
    const { hide, covered } = await drawn([base(), follower(true)])
    hide({ s1: ['s1/stress'] })
    expect(covered('bracket')).toBe(true)
    hide({ s1: ['s1/unloaded', 's1/stress'] })
    expect(covered('bracket')).toBe(false)
    hide({})
    expect(covered('bracket')).toBe(true)
  })

  test.each<[string, SceneItem[]]>([
    ['is switched off in the Assembly or removed', [base()]],
    ['draws nothing, as one with no good build or switched off in the project', [base(), follower(true, { content: null, problem: 'there is nothing to draw yet' })]]
  ])('with covers draws the other again once it %s', async (_name, next) => {
    const { set, covered, hide } = await drawn([base(), follower(true)])
    set.set(next)
    hide({})
    expect(covered('bracket')).toBe(false)
  })

  test('with covers covers nothing until it is read, and not when its first content fails', async () => {
    const { set, asked, tick } = items()
    set.set([base(), follower(true)])
    asked[0].done(mesh())
    await tick()
    set.cover(() => [])
    expect(set.get('bracket')!.root!.visible).toBe(true)
    asked[1].fail('the file ends early')
    await tick()
    set.cover(() => [])
    expect(set.get('bracket')!.root!.visible).toBe(true)
  })

  test('with covers still stands in for its own while another covers it', async () => {
    const second = item('s2', { placedWith: 's1', content: content('s2', true) })
    const { covered } = await drawn([base(), follower(true), second])
    expect([covered('bracket'), covered('s1'), covered('s2')]).toEqual([true, true, false])
  })

  test('placed with none covers nothing, whatever its content says', async () => {
    const { covered } = await drawn([base(), follower(true, { placedWith: undefined })])
    expect(covered('bracket')).toBe(false)
  })
})

describe("the space a content's .glb is in", () => {
  const frame: Frame = { position: [60, 5, 2], rotation: [0, 0, 90] }
  /** The same off-centre square, in a node off the origin, said in each space. */
  const millimetres = () => testGlb([{ name: 'tag', mesh: 0, translation: [100, 0, 0] }], [[square(2, 30, 10, 20)]])
  const metres = () => testGlb([{ name: 'tag', mesh: 0, translation: gltfPoint([100, 0, 0]) }], [[inGltfSpace(square(2, 30, 10, 20))]])
  const at = (url: string, space?: 'mm-z-up' | 'gltf', version = '1'): SceneItem => item('todo', { frame, content: { glb: url, refs, version, ...(space ? { space } : {}) } })

  /** Where the corners of what an item draws are in the project, to a ten-thousandth of a millimetre: a file keeps them as float32. */
  const corners = (set: SceneItems): number[][] => {
    const { group } = set.get('todo')!
    group.updateWorldMatrix(true, true)
    return contentMeshes(group).flatMap((mesh) => {
      const points = mesh.geometry.getAttribute('position')
      return Array.from({ length: points.count }, (_, i) =>
        new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld).toArray().map((n) => Math.round(n * 1e4) / 1e4 + 0)
      )
    })
  }

  async function drawn(bytes: ArrayBuffer, space?: 'mm-z-up' | 'gltf') {
    const set = new SceneItems(new THREE.Group(), () => parseGlb(bytes), { shown: () => {}, hidden: () => {}, changed: () => {} })
    set.set([at('a.glb', space)])
    await set.settled()
    return set
  }

  test("puts each point of a 'gltf' content where the same point of an 'mm-z-up' one lands", async () => {
    const plain = corners(await drawn(millimetres()))
    expect(corners(await drawn(millimetres(), 'mm-z-up'))).toEqual(plain)
    expect(corners(await drawn(metres(), 'gltf'))).toEqual(plain)
    // (100 + 9, 19, 30) of the item, turned a quarter about Z and moved by the frame.
    expect(plain[0]).toEqual([41, 114, 32])
  })

  test("leaves the item's group at its frame alone, so what is laid in it stays in millimetres", async () => {
    const set = await drawn(metres(), 'gltf')
    expect(set.get('todo')!.group.matrix.elements).toEqual(frameMatrix(frame))
  })

  test('is put on anew when the same file is said to be in another', async () => {
    const set = await drawn(millimetres(), 'gltf')
    const plain = corners(await drawn(millimetres()))
    expect(corners(set)).not.toEqual(plain)
    set.set([at('a.glb', undefined, '1')])
    expect(corners(set)).toEqual(plain)
  })
})

describe('the items of a scene', () => {
  test('an item whose content was refused, one with none and one that fails to load say why, and the rest draw', async () => {
    const { set, asked, log, tick } = items()
    set.set([
      item('box', { content: null, problem: 'the .glb is not a glTF binary' }),
      item('lid', { content: null, problem: 'there is nothing to draw yet' }),
      item('torn'),
      item('todo')
    ])
    expect(set.status()).toEqual({
      drawn: [],
      problems: [{ id: 'box', problem: 'the .glb is not a glTF binary' }, { id: 'lid', problem: 'there is nothing to draw yet' }],
      loading: true
    })
    asked[0].fail('the file ends early')
    asked[1].done()
    await tick()
    expect(set.status()).toEqual({
      drawn: ['todo'],
      problems: [
        { id: 'box', problem: 'the .glb is not a glTF binary' },
        { id: 'lid', problem: 'there is nothing to draw yet' },
        { id: 'torn', problem: 'the .glb could not be read: the file ends early' }
      ],
      loading: false
    })
    expect(log).toEqual(['shown todo'])
  })

  test('of one that has nothing built, the status says it is that and no fault', () => {
    const { set } = items()
    set.set([item('lid', { content: null, problem: 'there is nothing to draw yet', empty: true })])
    expect(set.status().problems).toEqual([{ id: 'lid', problem: 'there is nothing to draw yet', empty: true }])
  })

  test('an item that is drawn from an older build says so; one that draws nothing says only why', async () => {
    const { set, asked, tick } = items()
    const stale = 'stale (#12 failed)'
    set.set([item('box', { stale }), item('lid', { content: null, problem: 'the .glb is not there', stale })])
    asked[0].done()
    await tick()
    expect(set.status()).toEqual({ drawn: ['box'], problems: [{ id: 'lid', problem: 'the .glb is not there' }], loading: false, stale: [{ id: 'box', words: stale }] })
    set.set([item('box')])
    expect(set.status()).not.toHaveProperty('stale')
    expect(asked).toHaveLength(1)
  })

  test('an item still waiting for main is neither drawn nor listed, and the scene is not settled', () => {
    const { set } = items()
    set.set([item('todo', { content: null })])
    expect(set.status()).toEqual({ drawn: [], problems: [], loading: true })
    set.set([item('todo', { content: null, problem: 'there is nothing to draw yet' })])
    expect(set.status().loading).toBe(false)
  })

  test('new content takes the place of the old once it is read, and the item stays shown', async () => {
    const { set, asked, log, tick } = items()
    set.set([item('todo')])
    const first = asked[0].done() as THREE.Mesh
    await tick()
    const disposed = vi.spyOn(first.geometry, 'dispose')
    set.set([item('todo', { content: { glb: 'molda-project://p1/todo.glb?v=2', refs, version: '2' } })])
    expect(set.get('todo')!.root).toBe(first)
    const second = asked[1].done()
    await tick()
    expect(set.get('todo')!.group.children).toEqual([second])
    expect(disposed).toHaveBeenCalled()
    expect(log).toEqual(['shown todo'])
  })

  test('an item that leaves, or loses its content, is hidden once and what was read of it is disposed', async () => {
    const { parent, set, asked, log, tick } = items()
    set.set([item('todo'), item('box')])
    const todo = asked[0].done() as THREE.Mesh
    asked[1].done()
    await tick()
    const disposed = vi.spyOn(todo.geometry, 'dispose')
    set.set([item('box', { content: null, problem: 'gone' })])
    expect(log).toEqual(['shown todo', 'shown box', 'hidden todo', 'hidden box'])
    expect(disposed).toHaveBeenCalled()
    expect(parent.children).toHaveLength(1)
    set.clear()
    expect(parent.children).toEqual([])
    expect(log).toHaveLength(4)
  })

  test('an item whose kind or toolkit is another is drawn anew', async () => {
    const { set, asked, log, tick } = items()
    set.set([item('todo')])
    asked[0].done()
    await tick()
    set.set([item('todo', { kind: 'card' })])
    asked[1].done()
    await tick()
    expect(log).toEqual(['shown todo', 'hidden todo', 'shown todo'])
  })

  test('a load that comes after its item has gone, or has other content, is let go', async () => {
    const { set, asked, log, tick } = items()
    set.set([item('todo')])
    set.set([item('todo', { content: { glb: 'two', refs, version: '2' } })])
    const late = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
    const disposed = vi.spyOn(late.geometry, 'dispose')
    asked[0].done(late)
    await tick()
    expect(disposed).toHaveBeenCalled()
    expect(set.get('todo')!.root).toBeNull()
    set.set([])
    asked[1].done()
    await tick()
    expect(log).toEqual([])
  })

  test('settled answers once nothing is being read', async () => {
    const { set, asked, tick } = items()
    set.set([item('todo')])
    let done = false
    void set.settled().then(() => (done = true))
    await tick()
    expect(done).toBe(false)
    asked[0].done()
    await tick()
    expect(done).toBe(true)
    await set.settled()
  })
})

describe('loading a .glb', () => {
  test('reads it from its address', async () => {
    const bytes = testGlb([{ name: 'body', mesh: 0 }], [[square(10)]])
    const fetch = vi.fn(async () => new Response(bytes))
    vi.stubGlobal('fetch', fetch)
    const root = await loadGlb('molda-project://p1/example/todo/note.glb?v=1')
    expect(fetch).toHaveBeenCalledWith('molda-project://p1/example/todo/note.glb?v=1')
    expect(root.getObjectByName('body')).toBeInstanceOf(THREE.Mesh)
  })

  test('says that the file is not there', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }))
    await expect(loadGlb('molda-project://p1/x.glb')).rejects.toThrow('the file is not there')
  })
})
