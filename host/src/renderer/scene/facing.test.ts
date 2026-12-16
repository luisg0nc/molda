import { PerspectiveCamera } from 'three'
import { describe, expect, test } from 'vitest'
import { axesOnScreen, CUBE_HALF, faceTransforms } from './facing'

/** The view matrix of a camera that looks at the origin from a direction, as the scene puts one: Z up, never quite along it. */
function viewFrom(x: number, y: number, z: number): number[] {
  const eye = new PerspectiveCamera()
  eye.up.set(0, 0, 1)
  const along = x === 0 && y === 0
  eye.position.set(x, along ? -1e-5 : y, z).multiplyScalar(200)
  eye.lookAt(0, 0, 0)
  eye.updateMatrixWorld()
  return [...eye.matrixWorldInverse.elements]
}

const numbers = (matrix3d: string): number[] => matrix3d.replace(/^matrix3d\(|\)$/g, '').split(',').map(Number)
/** A face seen straight on stands upright: no turn, and half the cube towards the person. */
const UPRIGHT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, CUBE_HALF, 1]

const SIDES = { top: [0, 0, 1], front: [0, -1, 0], right: [1, 0, 0], back: [0, 1, 0], left: [-1, 0, 0], bottom: [0, 0, -1] } as const

describe("the cube's faces", () => {
  test.each(Object.entries(SIDES))('from the %s view only that face is towards the person, and it stands upright', (side, [x, y, z]) => {
    const faces = faceTransforms(viewFrom(x, y, z))
    expect(Object.keys(faces).sort()).toEqual(['back', 'bottom', 'front', 'left', 'right', 'top'])
    for (const [name, { towards }] of Object.entries(faces)) {
      if (name === side) expect(towards).toBeGreaterThan(0.995)
      else expect(towards).toBeLessThan(0.001)
    }
    numbers(faces[side as keyof typeof SIDES].matrix3d).forEach((n, i) => expect(n).toBeCloseTo(UPRIGHT[i]!, 3))
  })

  test('from the corner three are towards the person, none straight', () => {
    const towards = Object.entries(faceTransforms(viewFrom(1, -1, 1))).filter(([, face]) => face.towards > 0)
    expect(towards.map(([name]) => name).sort()).toEqual(['front', 'right', 'top'])
    for (const [, face] of towards) expect(face.towards).toBeLessThan(0.995)
  })
})

describe('the axis marker', () => {
  test('from the corner has Z up, X to the right and Y back, the farthest first', () => {
    const axes = axesOnScreen(viewFrom(1, -1, 1))
    const at = Object.fromEntries(axes.map((one) => [one.axis, one]))
    // On the screen y grows downwards.
    expect(at.z!.x).toBeCloseTo(0, 5)
    expect(at.z!.y).toBeLessThan(-0.5)
    expect(at.x!.x).toBeGreaterThan(0.5)
    expect(at.y!.x).toBeGreaterThan(0.5)
    expect(at.y!.y).toBeLessThan(0)
    expect(axes.map((one) => one.axis)[0]).toBe('y')
    expect(axes.map((one) => one.depth)).toEqual([...axes.map((one) => one.depth)].sort((a, b) => a - b))
  })

  test('from the front points at the person along Y, away', () => {
    const at = Object.fromEntries(axesOnScreen(viewFrom(0, -1, 0)).map((one) => [one.axis, one]))
    expect([at.x!.x, at.x!.y]).toEqual([expect.closeTo(1, 5), expect.closeTo(0, 5)])
    expect([at.z!.x, at.z!.y]).toEqual([expect.closeTo(0, 5), expect.closeTo(-1, 5)])
    expect(at.y!.depth).toBeCloseTo(-1, 5)
  })
})
