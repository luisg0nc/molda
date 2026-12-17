// What Measure takes of a face of the mesh: its surface brought from the mesh's own space into its item's frame, and the
// faces lit while a size is chosen. The faces themselves are `facePatch.ts`'s.

import type { Ref, Surface, Vec3 } from '@molda/sdk'
import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, type Mesh, Mesh as ThreeMesh, MeshBasicMaterial, type Plane, Vector3 } from 'three'
import { APP } from '../../shared/app'
import { OVERLAY } from './picking'

/** On what is laid over a mesh that no cut takes away: a lit face. */
export const UNCUT = `${APP.name}Uncut`

/** A face of an item that was pressed or taken again, in its item's frame. */
export interface FaceHit {
  item: string
  /** The face's ref: a range of the ref map. Null for a face grown from the mesh, which has no name. */
  ref: Ref | null
  /** Where it is drawn from: its part's ref, or the item's id where the map names none. */
  part: Ref
  /** The build drawn, of an item drawn from one. */
  build?: number
  /** Where it was pressed, in the item's frame. */
  point: Vec3
  /** Flat or round, from the mesh; null for neither. */
  surface: Surface | null
  /** It is of an alternate, which has no refs. */
  alternate: boolean
  /** The mesh and its own triangles that are the face: what is lit. */
  mesh: Mesh
  triangles: readonly number[]
}

/** How many millimetres one unit of a matrix's space is: its scale, the same along every axis. */
export function unitOf(matrix: Matrix4): number {
  return Math.cbrt(Math.abs(matrix.determinant())) || 1
}

/**
 * A surface of a mesh's own space in the space the matrix takes it to. A plane's normal goes by the matrix's normal
 * matrix, so the side that was out of the material is still out of it under a matrix that mirrors. A cylinder's radius
 * goes by the matrix's scale.
 */
export function surfaceThrough(surface: Surface, matrix: Matrix4): Surface {
  const at = new Vector3(...surface.at).applyMatrix4(matrix).toArray()
  if (surface.type === 'plane') {
    const normal = new Vector3(...surface.normal).applyMatrix3(new Matrix3().getNormalMatrix(matrix)).normalize().toArray()
    return { type: 'plane', at, normal }
  }
  const direction = new Vector3(...surface.direction).transformDirection(matrix).toArray()
  return { type: 'cylinder', at, direction, radius: surface.radius * unitOf(matrix) }
}

/** The face's triangles as a mesh of their own over it: a fill, laid on the face, cut as the face is. */
export function litFace(mesh: Mesh, triangles: readonly number[], fill: string, plane: Plane | null): ThreeMesh {
  const source = mesh.geometry
  const position = source.getAttribute('position')
  const index = source.index
  const points = new Float32Array(triangles.length * 9)
  triangles.forEach((t, n) => {
    for (let corner = 0; corner < 3; corner++) {
      const at = index ? index.getX(t * 3 + corner) : t * 3 + corner
      points.set([position.getX(at), position.getY(at), position.getZ(at)], n * 9 + corner * 3)
    }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(points, 3))
  const material = new MeshBasicMaterial({
    color: fill,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: 2,
    clippingPlanes: plane ? [plane] : null
  })
  const lit = new ThreeMesh(geometry, material)
  lit.userData[OVERLAY] = true
  lit.userData[UNCUT] = true
  lit.raycast = () => {}
  lit.renderOrder = 55
  return lit
}
