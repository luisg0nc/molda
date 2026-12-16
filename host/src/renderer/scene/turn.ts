// The person's turn of the camera with the pointer: about a point, the one under the pointer as the press began, so
// that it stays where it is in the view. Eye and target turn together, so the target stays in the middle of the view
// and nothing jumps as the turn begins. Z stays up.

import type { Vec3 } from '@molda/sdk'
import { MathUtils, Quaternion, Vector3 } from 'three'

export interface Eye {
  position: Vec3
  target: Vec3
}

/** How far above or below level the view may look, in radians: short of straight up and down, where Z up says nothing. */
export const MOST_PITCH = Math.PI / 2 - 1e-4

const UP = new Vector3(0, 0, 1)

/**
 * Turns eye and target together about `pivot`: by `yaw` about Z (anticlockwise seen from above), then by `pitch` about
 * the camera's right (a positive one tips the view up, so the eye goes down). Z stays up: the pitch stops at
 * `MOST_PITCH`, and a view already past it may only turn back.
 */
export function turnAbout(eye: Eye, pivot: Vec3, yaw: number, pitch: number): Eye {
  const centre = new Vector3(...pivot)
  const position = new Vector3(...eye.position)
  const target = new Vector3(...eye.target)
  const forward = target.clone().sub(position)
  let tip = 0
  // Of an eye straight over or under its target, the right is that of one looking along +Y, as `Scene` leans it.
  const right = new Vector3(1, 0, 0)
  if (forward.lengthSq() > 0) {
    forward.normalize()
    const elevation = Math.asin(MathUtils.clamp(forward.z, -1, 1))
    tip = MathUtils.clamp(pitch, Math.min(0, -MOST_PITCH - elevation), Math.max(0, MOST_PITCH - elevation))
    const level = forward.clone().cross(UP)
    if (level.lengthSq() > 1e-24) right.copy(level.normalize())
  }
  // Yaw after the pitch about the right as it is now is the pitch about the right as the yaw left it.
  const turn = new Quaternion().setFromAxisAngle(UP, yaw).multiply(new Quaternion().setFromAxisAngle(right, tip))
  const about = (point: Vector3): Vec3 => point.sub(centre).applyQuaternion(turn).add(centre).toArray()
  return { position: about(position), target: about(target) }
}
