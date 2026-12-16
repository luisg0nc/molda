import type { Vec3 } from '@molda/sdk'
import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { type Eye, MOST_PITCH, turnAbout } from './turn'

/** Where a point is in the view of an eye, from -1 to 1 each way. */
function seen(eye: Eye, point: Vec3): Vector3 {
  const camera = new PerspectiveCamera(30, 4 / 3, 1, 10_000)
  camera.up.set(0, 0, 1)
  camera.position.set(...eye.position)
  camera.lookAt(...eye.target)
  camera.updateMatrixWorld()
  return new Vector3(...point).project(camera)
}

const distance = ({ position, target }: Eye): number => new Vector3(...position).distanceTo(new Vector3(...target))
/** How far above level the eye looks, in radians. */
const elevation = ({ position, target }: Eye): number => {
  const forward = new Vector3(...target).sub(new Vector3(...position)).normalize()
  return Math.asin(forward.z)
}

const eye: Eye = { position: [120, -160, 90], target: [5, 10, 2] }
const pivot: Vec3 = [30, -12, 8]

describe('a turn about a point', () => {
  test('keeps the point where it is in the view', () => {
    const before = seen(eye, pivot)
    for (const [yaw, pitch] of [[0.4, 0], [0, 0.3], [-1.2, -0.5], [2.9, 0.7]] as const) {
      const after = seen(turnAbout(eye, pivot, yaw, pitch), pivot)
      expect(after.x).toBeCloseTo(before.x, 6)
      expect(after.y).toBeCloseTo(before.y, 6)
    }
  })

  test('keeps the target in the middle of the view, as far from the eye', () => {
    const turned = turnAbout(eye, pivot, 0.8, -0.4)
    const middle = seen(turned, turned.target)
    expect(middle.x).toBeCloseTo(0, 9)
    expect(middle.y).toBeCloseTo(0, 9)
    expect(distance(turned)).toBeCloseTo(distance(eye), 9)
  })

  test('turns the target about the point too, so that nothing jumps', () => {
    const turned = turnAbout(eye, pivot, 0.5, 0)
    // About Z through the point: the target keeps its height and its distance from the point's vertical.
    expect(turned.target[2]).toBeCloseTo(eye.target[2], 9)
    const flat = (p: Vec3) => Math.hypot(p[0] - pivot[0], p[1] - pivot[1])
    expect(flat(turned.target)).toBeCloseTo(flat(eye.target), 9)
    expect(turned.target).not.toEqual(eye.target)
  })

  test('nothing to turn is no turn', () => {
    const same = turnAbout(eye, pivot, 0, 0)
    for (let i = 0; i < 3; i++) {
      expect(same.position[i]).toBeCloseTo(eye.position[i]!, 9)
      expect(same.target[i]).toBeCloseTo(eye.target[i]!, 9)
    }
  })

  test('a whole turn of yaw is where it began', () => {
    const round = turnAbout(eye, pivot, 2 * Math.PI, 0)
    for (let i = 0; i < 3; i++) {
      expect(round.position[i]).toBeCloseTo(eye.position[i]!, 6)
      expect(round.target[i]).toBeCloseTo(eye.target[i]!, 6)
    }
  })

  test('a positive yaw takes the eye anticlockwise about Z, seen from above', () => {
    const from: Eye = { position: [0, -100, 0], target: [0, 0, 0] }
    const turned = turnAbout(from, [0, 0, 0], Math.PI / 2, 0)
    expect(turned.position[0]).toBeCloseTo(100, 6)
    expect(turned.position[1]).toBeCloseTo(0, 6)
  })

  test('a positive pitch tips the view up, about its right, and so lowers the eye', () => {
    const from: Eye = { position: [0, -100, 0], target: [0, 0, 0] }
    const turned = turnAbout(from, [0, 0, 0], 0, 0.3)
    expect(turned.position[2]).toBeLessThan(0)
    expect(elevation(turned)).toBeCloseTo(0.3, 9)
  })

  test('pitch stops short of straight up and down, and Z stays up', () => {
    for (const pitch of [10, -10, Math.PI, -Math.PI / 2]) {
      const turned = turnAbout(eye, pivot, 0, pitch)
      expect(Math.abs(elevation(turned))).toBeLessThan(Math.PI / 2)
      expect(Math.abs(elevation(turned))).toBeCloseTo(MOST_PITCH, 9)
      // The view is not rolled: its right stays level.
      const forward = new Vector3(...turned.target).sub(new Vector3(...turned.position))
      const right = forward.clone().cross(new Vector3(0, 0, 1))
      expect(right.length()).toBeGreaterThan(0)
      expect(right.z).toBeCloseTo(0, 9)
    }
    // Past the stop, the point still stays where it was in the view.
    const before = seen(eye, pivot)
    const after = seen(turnAbout(eye, pivot, 0.2, 10), pivot)
    expect(after.x).toBeCloseTo(before.x, 6)
    expect(after.y).toBeCloseTo(before.y, 6)
  })

  test('an eye already past the stop is not jumped back, and may turn away from it', () => {
    // Straight down but for a hair, as a top view stands.
    const top: Eye = { position: [0, -1e-3, 100], target: [0, 0, 0] }
    const was = elevation(top)
    expect(was).toBeLessThan(-MOST_PITCH)
    expect(elevation(turnAbout(top, [0, 0, 0], 0, -0.1))).toBeCloseTo(was, 9)
    expect(elevation(turnAbout(top, [0, 0, 0], 0, 0.1))).toBeGreaterThan(was)
    // Yaw alone turns it about Z, as it was.
    expect(elevation(turnAbout(top, [0, 0, 0], 1, 0))).toBeCloseTo(was, 9)
  })

  test('an eye straight over its target still turns, and stays upright', () => {
    const over: Eye = { position: [0, 0, 100], target: [0, 0, 0] }
    const turned = turnAbout(over, [0, 0, 0], 0.5, 0.2)
    for (const n of [...turned.position, ...turned.target]) expect(Number.isFinite(n)).toBe(true)
    expect(distance(turned)).toBeCloseTo(100, 9)
  })
})
