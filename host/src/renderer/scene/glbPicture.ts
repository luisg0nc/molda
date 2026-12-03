// A picture of one binary glTF, for the previews of shelf entries and library entries: the host draws it, so a toolkit
// sets no camera, light or size. A scene of its own off the screen, which is let go with its WebGL context as soon as
// the picture is read. It has no ref map, no picking and no project.

import { AmbientLight, Box3, PerspectiveCamera, Scene as World, Sphere, Vector3, WebGLRenderer } from 'three'
import { DRAW_TIMEOUT_MS, type DrawRequest } from '../../shared/preview'
import { spaceMatrix } from '../../shared/space'
import { disposeObject, parseGlb } from './content'
import { aimKeyLight, makeLights } from './lights'
import { FOV } from './Scene'

/** From where a part is looked at: from the front, to its right and above, in the Z-up frame the file is put into. */
const FROM = new Vector3(1, -1.25, 0.8).normalize()

/** Where a camera of this field of view and shape stands to see a sphere whole, looking at its centre. */
export function eyeFor(sphere: Sphere, fov: number, aspect: number): Vector3 {
  const half = (fov * Math.PI) / 360
  // The narrower of the two fields is the one that has to take it in.
  const narrow = aspect >= 1 ? half : Math.atan(Math.tan(half) * aspect)
  return sphere.center.clone().addScaledVector(FROM, (Math.max(sphere.radius, 1e-6) / Math.sin(narrow)) * 1.08)
}

/** The PNG of a `.glb`, drawn at twice the size asked for, on no ground. Rejects with why there is none. */
export async function drawGlb({ glb, space, size }: DrawRequest, signal: AbortSignal): Promise<Uint8Array> {
  const inTime = (): void => {
    if (signal.aborted) throw new Error(`it was not drawn in ${DRAW_TIMEOUT_MS / 1000} s`)
  }
  let renderer: WebGLRenderer | undefined
  let root: Awaited<ReturnType<typeof parseGlb>> | undefined
  try {
    const canvas = document.createElement('canvas')
    try {
      renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
    } catch {
      throw new Error('this computer gives no WebGL')
    }
    const exact = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer
    root = await parseGlb(exact)
    inTime()
    root.matrixAutoUpdate = false
    root.matrix.fromArray(spaceMatrix(space))
    root.updateMatrixWorld(true)
    const box = new Box3().setFromObject(root)
    if (box.isEmpty()) throw new Error('there is nothing in it to draw')
    const world = new World()
    const lights = makeLights()
    world.add(lights.sky, lights.key, lights.key.target, new AmbientLight(0xffffff, 0.15), root)
    const camera = new PerspectiveCamera(FOV, size.width / size.height, 0.01, 1e9)
    camera.up.set(0, 0, 1)
    const sphere = box.getBoundingSphere(new Sphere())
    camera.position.copy(eyeFor(sphere, FOV, camera.aspect))
    camera.near = Math.max(sphere.radius / 100, 1e-3)
    camera.far = sphere.radius * 20 + camera.position.length()
    camera.lookAt(sphere.center)
    camera.updateProjectionMatrix()
    aimKeyLight(lights.key, camera, sphere.center)
    renderer.setPixelRatio(2)
    renderer.setSize(size.width, size.height, false)
    renderer.render(world, camera)
    inTime()
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
    if (!blob) throw new Error('the picture could not be read')
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    if (root) disposeObject(root)
    renderer?.dispose()
    renderer?.forceContextLoss()
  }
}
