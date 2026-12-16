import { afterEach, describe, expect, test } from 'vitest'
import type { CameraState } from '../scene/cameraMoves'
import { cameras } from './cameras'

const camera = (x: number): CameraState => ({ position: [x, -200, 100], target: [0, 0, 0], fov: 30 })

describe('the camera of each view, kept for the run', () => {
  afterEach(() => cameras.reset())

  test('is kept by project and scene, and none is kept at first', () => {
    expect(cameras.of('p1', 'assembly')).toBeNull()
    cameras.keep('p1', 'assembly', camera(1))
    cameras.keep('p1', 'todo', { ...camera(2), zoom: 3 })
    cameras.keep('p2', 'assembly', camera(4))
    expect(cameras.of('p1', 'assembly')).toEqual(camera(1))
    expect(cameras.of('p1', 'todo')).toEqual({ ...camera(2), zoom: 3 })
    expect(cameras.of('p2', 'assembly')).toEqual(camera(4))
    expect(cameras.of('p1', 'ideas')).toBeNull()
    cameras.keep('p1', 'assembly', camera(5))
    expect(cameras.of('p1', 'assembly')).toEqual(camera(5))
  })

  test('keeps a copy, and gives one', () => {
    const mine = camera(1)
    cameras.keep('p1', 'assembly', mine)
    mine.position[0] = 99
    const given = cameras.of('p1', 'assembly')!
    expect(given.position[0]).toBe(1)
    given.target[2] = 7
    expect(cameras.of('p1', 'assembly')!.target).toEqual([0, 0, 0])
  })

  test('forgets all of one project, and no other', () => {
    cameras.keep('p1', 'assembly', camera(1))
    cameras.keep('p1', 'todo', camera(2))
    cameras.keep('p2', 'assembly', camera(3))
    cameras.forget('p1')
    expect(cameras.of('p1', 'assembly')).toBeNull()
    expect(cameras.of('p1', 'todo')).toBeNull()
    expect(cameras.of('p2', 'assembly')).toEqual(camera(3))
    cameras.forget('p3')
    cameras.reset()
    expect(cameras.of('p2', 'assembly')).toBeNull()
  })
})
