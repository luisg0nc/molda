// The camera's swing to where it is sent: round what it looks at, so that nothing is cut through on the way.

import type { Vec3 } from '@molda/sdk'
import { Quaternion, Vector3 } from 'three'

export interface CameraState {
  position: Vec3
  target: Vec3
  fov: number
  /**
   * Of an orthographic camera, how many times larger it draws than one in perspective as far from what it looks at as
   * this one is. A camera in perspective says none.
   */
  zoom?: number
}

/** How long the camera takes to go to where it is sent. */
export const MOVE_MS = 240

/**
 * Whether the camera swings to where it is sent, asked at each move: not where reduced motion is asked for, where it
 * goes there at once. Under test it swings, as `motionOn` would not say.
 */
export function swings(): boolean {
  return typeof matchMedia !== 'function' || !matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Where a camera on its way from one place to another is, a share `k` of the way (0 to 1). */
export function between(from: CameraState, to: CameraState, k: number): CameraState {
  const vec = (a: Vec3): Vector3 => new Vector3().fromArray(a)
  const target = vec(from.target).lerp(vec(to.target), k)
  const a = vec(from.position).sub(vec(from.target))
  const b = vec(to.position).sub(vec(to.target))
  const [la, lb] = [a.length(), b.length()]
  const turn = new Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize())
  const offset = a
    .normalize()
    .applyQuaternion(new Quaternion().slerp(turn, k))
    .multiplyScalar(la * (lb / la) ** k)
  const was = from.zoom ?? 1
  const zoomed = to.zoom === undefined ? {} : { zoom: was * (to.zoom / was) ** k }
  return { fov: to.fov, position: target.clone().add(offset).toArray(), target: target.toArray(), ...zoomed }
}

/**
 * The camera's move to where it was sent, over `MOVE_MS`. `step` says where it is now, and forgets the move once it
 * has arrived.
 */
export class CameraMove {
  private move: { from: CameraState; to: CameraState; start: number } | null = null

  get under(): boolean {
    return this.move !== null
  }

  /** Where the move there is under way is going; null with none. */
  get goal(): CameraState | null {
    return this.move?.to ?? null
  }

  begin(from: CameraState, to: CameraState, now: number): void {
    this.move = { from, to, start: now }
  }

  /** Gives the move up where it is. */
  drop(): void {
    this.move = null
  }

  step(now: number): CameraState | null {
    const move = this.move
    if (!move) return null
    const t = Math.min(Math.max((now - move.start) / MOVE_MS, 0), 1)
    if (t >= 1) {
      this.move = null
      return move.to
    }
    return between(move.from, move.to, t * t * (3 - 2 * t))
  }
}
