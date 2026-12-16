// How the camera's turn looks on what stands over a scene: the faces of the cube and the arms of the axis marker. Pure,
// from the view matrix alone (a camera's `matrixWorldInverse`), so that they can be written to the page at each drawing.

import { Matrix4, Vector3 } from 'three'
import type { Scene, StandardView } from './Scene'

/** Half the side of the cube, in pixels. `styles/item.css` draws its faces twice this. */
export const CUBE_HALF = 28

export type CubeFace = Exclude<StandardView, 'iso'>

/** Where a camera looks from before anything has put it elsewhere, as a direction from what it looks at. */
export const FIRST_LOOK = [0.6, -0.8, 0.65] as const

/** The view matrix of such a camera: what stands over a scene is drawn by it until the scene has been drawn. */
export const FIRST_VIEW: readonly number[] = new Matrix4().lookAt(new Vector3(...FIRST_LOOK), new Vector3(), new Vector3(0, 0, 1)).transpose().elements

/** What is read of a scene to draw what turns with it. */
export type Turned = Pick<Scene, 'viewMatrix' | 'onRendered'>

type Direction = readonly [number, number, number]

/** Of each face, in the project's frame: what is its right and what its down, seen from outside, and what it faces. Z is up. */
const FACES: Record<CubeFace, readonly [Direction, Direction, Direction]> = {
  top: [[1, 0, 0], [0, -1, 0], [0, 0, 1]],
  front: [[1, 0, 0], [0, 0, -1], [0, -1, 0]],
  right: [[0, 1, 0], [0, 0, -1], [1, 0, 0]],
  back: [[-1, 0, 0], [0, 0, -1], [0, 1, 0]],
  left: [[0, -1, 0], [0, 0, -1], [-1, 0, 0]],
  bottom: [[1, 0, 0], [0, 1, 0], [0, 0, -1]]
}

/** A direction of the project as the screen has it: x to the right, y down, z towards the person. */
function onScreen(view: readonly number[], [x, y, z]: Direction): [number, number, number] {
  return [view[0]! * x + view[4]! * y + view[8]! * z, -(view[1]! * x + view[5]! * y + view[9]! * z), view[2]! * x + view[6]! * y + view[10]! * z]
}

/**
 * The CSS transform of each face of the cube about its middle, and how far it is towards the person: 1 seen straight on,
 * 0 edge on, under 0 turned away.
 */
export function faceTransforms(view: readonly number[]): Record<CubeFace, { matrix3d: string; towards: number }> {
  return Object.fromEntries(
    (Object.entries(FACES) as Array<[CubeFace, (typeof FACES)[CubeFace]]>).map(([face, [right, down, out]]) => {
      const [r, d, n] = [onScreen(view, right), onScreen(view, down), onScreen(view, out)]
      const numbers = [...r, 0, ...d, 0, ...n, 0, ...n.map((k) => k * CUBE_HALF), 1]
      return [face, { matrix3d: `matrix3d(${numbers.map((k) => k.toFixed(5)).join(',')})`, towards: n[2] }]
    })
  ) as Record<CubeFace, { matrix3d: string; towards: number }>
}

const AXES: ReadonlyArray<readonly ['x' | 'y' | 'z', Direction]> = [
  ['x', [1, 0, 0]],
  ['y', [0, 1, 0]],
  ['z', [0, 0, 1]]
]

/** The three axes as they lie on the screen, each one long where it lies flat, the farthest first. */
export function axesOnScreen(view: readonly number[]): Array<{ axis: 'x' | 'y' | 'z'; x: number; y: number; depth: number }> {
  return AXES.map(([axis, direction]) => {
    const [x, y, depth] = onScreen(view, direction)
    return { axis, x, y, depth }
  }).sort((a, b) => a.depth - b.depth)
}
