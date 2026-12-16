import { BoxGeometry, DoubleSide, type Material, Mesh, type MeshBasicMaterial, MeshStandardMaterial, type Object3D } from 'three'
import { describe, expect, test } from 'vitest'
import { Glow, GLOW, Pacer } from './glow'
import { OVERLAY } from './picking'

describe('the glow of what is pointed at', () => {
  const mesh = () => new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
  const glowsOf = (one: Object3D) => one.children.filter((child) => child.userData[OVERLAY])

  test('lies over each mesh, touching no material of its own, and comes off whole', () => {
    const [a, b] = [mesh(), mesh()]
    const materials = [a.material, b.material]
    const glow = new Glow()
    glow.set([{ mesh: a, spans: 'all' }, { mesh: b, spans: [[0, 2]] }], '#f5c400')
    expect([a.material, b.material]).toEqual(materials)
    expect(glowsOf(a).length).toBe(1)
    expect(glowsOf(b).length).toBe(1)
    const over = glowsOf(a)[0] as Mesh
    expect((over.material as Material).opacity).toBe(GLOW)
    expect((over as Mesh).geometry).toBe(a.geometry)
    expect((glowsOf(b)[0] as Mesh).geometry.index!.count).toBe(6)
    glow.clear()
    expect([glowsOf(a), glowsOf(b)]).toEqual([[], []])
  })

  test('set again on the same parts makes nothing new', () => {
    const a = mesh()
    const glow = new Glow()
    glow.set([{ mesh: a, spans: 'all' }], '#f5c400')
    const first = glowsOf(a)[0]
    for (let i = 0; i < 100; i++) glow.set([{ mesh: a, spans: 'all' }], '#f5c400')
    expect(glowsOf(a)).toEqual([first])
  })
})

describe('the pace of pointing', () => {
  function clock() {
    const frames: Array<() => void> = []
    const timers = new Map<number, { at: number; fn: () => void }>()
    let now = 0
    let next = 1
    return {
      frames,
      timers,
      now: () => now,
      pass: (ms: number) => {
        now += ms
        for (const [id, timer] of [...timers]) if (timer.at <= now) (timers.delete(id), timer.fn())
      },
      frame: (fn: () => void) => void frames.push(fn),
      after: (ms: number, fn: () => void) => (timers.set(next, { at: now + ms, fn }), next++),
      cancel: (id: number) => void timers.delete(id)
    }
  }

  test('picks once a frame at most, at the last place asked', () => {
    const time = clock()
    const asked: number[][] = []
    const pacer = new Pacer((x, y) => asked.push([x, y]), time)
    pacer.ask(1, 1)
    pacer.ask(2, 2)
    pacer.ask(3, 3)
    expect(time.frames.length).toBe(1)
    time.frames.shift()!()
    expect(asked).toEqual([[3, 3]])
  })

  test('after a pick over 12 ms, waits for the pointer to rest 120 ms', () => {
    const time = clock()
    const asked: number[][] = []
    const pacer = new Pacer((x, y) => {
      asked.push([x, y])
      time.pass(20)
    }, time)
    pacer.ask(1, 1)
    time.frames.shift()!()
    pacer.ask(2, 2)
    expect(time.frames.length).toBe(0)
    time.pass(100)
    pacer.ask(3, 3)
    time.pass(100)
    expect(asked).toEqual([[1, 1]])
    time.pass(20)
    expect(asked).toEqual([[1, 1], [3, 3]])
    pacer.ask(4, 4)
    pacer.stop()
    time.pass(500)
    expect(asked).toEqual([[1, 1], [3, 3]])
  })
})

describe('the materials of the glow', () => {
  const meshOf = (over: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) => new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial(over))
  const glowOf = (one: Object3D) => one.children.find((child) => child.userData[OVERLAY]) as Mesh
  const materialOf = (one: Object3D) => glowOf(one).material as Material

  test('are one where side, cut, offset and wireframe are the same, and another where they are not', () => {
    const [a, b, c] = [meshOf(), meshOf(), meshOf({ wireframe: true })]
    const glow = new Glow()
    glow.set([{ mesh: a, spans: 'all' }, { mesh: b, spans: 'all' }, { mesh: c, spans: 'all' }], '#f5c400')
    expect(materialOf(a)).toBe(materialOf(b))
    expect(materialOf(c)).not.toBe(materialOf(a))
    expect((materialOf(c) as MeshBasicMaterial).wireframe).toBe(true)
  })

  test('are made again only where what they copy of the material under them changed', () => {
    const a = meshOf()
    const glow = new Glow()
    glow.set([{ mesh: a, spans: 'all' }], '#f5c400')
    const first = glowOf(a)
    a.material = new MeshStandardMaterial()
    glow.set([{ mesh: a, spans: 'all' }], '#f5c400')
    expect(glowOf(a)).toBe(first)
    a.material = new MeshStandardMaterial({ side: DoubleSide })
    glow.set([{ mesh: a, spans: 'all' }], '#f5c400')
    expect(glowOf(a)).not.toBe(first)
    expect(materialOf(a).side).toBe(DoubleSide)
    expect(a.children.filter((child) => child.userData[OVERLAY]).length).toBe(1)
  })
})
