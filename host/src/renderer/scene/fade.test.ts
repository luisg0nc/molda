import { BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, type Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, Plane, Vector3 } from 'three'
import { describe, expect, test } from 'vitest'
import { Fader, type Look } from './fade'
import { Glow } from './glow'
import { Highlight } from './highlight'
import { OVERLAY } from './picking'

/** Two triangles with no normals, as a file may have them. */
function bare(material: Material = new MeshStandardMaterial({ color: '#000000', flatShading: true })): Mesh {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3))
  expect(geometry.getAttribute('normal')).toBeUndefined()
  return new Mesh(geometry, material)
}
const INK = '#E6EAEC'
const wire = (ink = INK, opacity = 1): Look => ({ opacity, wireframe: true, ink })
const halfway = (own: string, ink: string) => new Color(own).lerp(new Color(ink), 0.5).getHexString()

describe('a wireframe', () => {
  test('is drawn unlit, in its own colour half way to the ink, and the material read is not touched', () => {
    const mesh = bare()
    const read = mesh.material as MeshStandardMaterial
    const fader = new Fader()
    fader.apply(new Map([[mesh, wire()]]))
    const drawn = mesh.material as MeshBasicMaterial
    expect(drawn).toBeInstanceOf(MeshBasicMaterial)
    expect(drawn.wireframe).toBe(true)
    expect(drawn.color.getHexString()).toBe(halfway('#000000', INK))
    expect([read.wireframe, read.color.getHexString()]).toEqual([false, '000000'])
  })

  test("keeps the part's opacity, its cut, its side and its depth offset", () => {
    const plane = new Plane(new Vector3(0, 0, 1), 0)
    const own = new MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    own.clippingPlanes = [plane]
    const mesh = bare(own)
    new Fader().apply(new Map([[mesh, wire(INK, 0.5)]]))
    const drawn = mesh.material as MeshBasicMaterial
    expect([drawn.transparent, drawn.opacity, drawn.depthWrite, drawn.side]).toEqual([true, 0.4, false, DoubleSide])
    expect(drawn.clippingPlanes).toEqual([plane])
    expect([drawn.polygonOffset, drawn.polygonOffsetFactor, drawn.polygonOffsetUnits]).toEqual([true, -1, -1])
  })

  test('of a part with a texture or colours of its points is in the ink alone', () => {
    for (const own of [new MeshStandardMaterial({ color: '#000000', map: new DataTexture() }), new MeshStandardMaterial({ color: '#000000', vertexColors: true })]) {
      const mesh = bare(own)
      new Fader().apply(new Map([[mesh, wire()]]))
      const drawn = mesh.material as MeshBasicMaterial
      expect([drawn.color.getHexString(), drawn.map, drawn.vertexColors]).toEqual([new Color(INK).getHexString(), null, false])
    }
  })

  test("takes another theme's ink, and gives the material read back for another style or none", () => {
    const mesh = bare(new MeshStandardMaterial({ color: '#ffffff' }))
    const read = mesh.material
    const fader = new Fader()
    fader.apply(new Map([[mesh, wire()]]))
    const first = mesh.material
    fader.apply(new Map([[mesh, wire('#1E2427')]]))
    expect(mesh.material).toBe(first)
    expect((mesh.material as MeshBasicMaterial).color.getHexString()).toBe(halfway('#ffffff', '#1E2427'))
    fader.apply(new Map([[mesh, { opacity: 0.3, behind: true }]]))
    expect(mesh.material).toBeInstanceOf(MeshStandardMaterial)
    expect(mesh.material).not.toBe(read)
    fader.apply(new Map([[mesh, wire()]]))
    expect(mesh.material).toBeInstanceOf(MeshBasicMaterial)
    fader.apply(new Map([[mesh, { opacity: 1 }]]))
    expect(mesh.material).toBe(read)
  })

  test('shows the highlight and the glow over it', () => {
    const mesh = bare()
    new Fader().apply(new Map([[mesh, wire()]]))
    const highlight = new Highlight()
    highlight.add({ mesh, spans: 'all' }, '#F5C400')
    expect((mesh.material as MeshBasicMaterial).color.getHexString()).toBe(new Color('#F5C400').getHexString())
    expect((mesh.material as MeshBasicMaterial).wireframe).toBe(true)
    highlight.clear()
    highlight.add({ mesh, spans: [[0, 1]] }, '#F5C400')
    expect(mesh.children.filter((one) => one.userData[OVERLAY]).length).toBe(1)
    highlight.clear()
    new Glow().set([{ mesh, spans: 'all' }], '#F5C400')
    const glow = mesh.children.find((one) => one.userData[OVERLAY]) as Mesh
    expect((glow.material as MeshBasicMaterial).wireframe).toBe(true)
  })
})
