// The light the items are drawn in, on screen and in every picture: a sky from +Z, and a key light that rides on the
// camera, so that no side of anything goes black.

import { type Camera, DirectionalLight, HemisphereLight, type Vector3 } from 'three'

/** The two lights of a scene. Add both, and the key light's target, to the scene. */
export function makeLights(): { sky: HemisphereLight; key: DirectionalLight } {
  const sky = new HemisphereLight(0xffffff, 0xc8c4bc, 1.5)
  sky.position.set(0, 0, 1)
  return { sky, key: new DirectionalLight(0xffffff, 2.1) }
}

/** Aims the key light at what a camera looks at: from behind the viewer, above and to the left. */
export function aimKeyLight(key: DirectionalLight, camera: Camera, target: Vector3): void {
  camera.updateMatrixWorld()
  const m = camera.matrixWorld.elements
  key.position.set(target.x + m[8] + 0.55 * m[4] - 0.4 * m[0], target.y + m[9] + 0.55 * m[5] - 0.4 * m[1], target.z + m[10] + 0.55 * m[6] - 0.4 * m[2])
  key.target.position.copy(target)
  key.target.updateMatrixWorld()
}
