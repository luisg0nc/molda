// Where each label's leader ends: inside a face of its part that the camera sees. A ray is cast through the model's own
// triangles, at every scroll stop, so no browser is needed.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tagsOf } from '../src/model/tags.mjs'
import { basisOf, fadeOf, moveOf, VIEWS } from '../src/model/views.mjs'
import { made, trianglesOf } from './model-data.mjs'

const triangles = trianglesOf()
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => a.map((n) => n / (Math.hypot(...a) || 1))

/** How far along the ray `from` + t `way` a triangle is, or null. */
function hit(from, way, [a, b, c]) {
  const e1 = sub(b, a)
  const e2 = sub(c, a)
  const p = cross(way, e2)
  const det = dot(e1, p)
  if (Math.abs(det) < 1e-9) return null
  const s = sub(from, a)
  const u = dot(s, p) / det
  const q = cross(s, e1)
  const v = dot(way, q) / det
  if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return null
  return dot(e2, q) / det
}

/** The faces of a part that hold a point and a little way all round it: their normals. */
function facesAt(point, group) {
  const found = []
  for (const triangle of triangles[group]) {
    const [a, b, c] = triangle
    const normal = unit(cross(sub(b, a), sub(c, a)))
    // On it, to the hundredth of a millimetre the model is kept in and what thinning moves.
    const above = dot(sub(point, a), normal)
    if (Math.abs(above) > 0.35) continue
    if (hit(add(point, normal, 1), normal.map((n) => -n), triangle) === null) continue
    found.push(normal)
  }
  return found
}

/** Whether all round a point, `reach` millimetres out in the face's plane, there is still the part. */
function inside(point, group, normal, reach) {
  const along = unit(cross(normal, Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
  const across = cross(normal, along)
  return [along, across, along.map((n) => -n), across.map((n) => -n)].every((way) => facesAt(add(point, way, reach), group).some((one) => Math.abs(dot(one, normal)) > 0.9))
}

for (const [name, tags] of Object.entries(tagsOf(made))) {
  const view = VIEWS[name]
  for (const tag of tags) {
    test(`${name}: "${tag.name}" ends inside a face of ${tag.group} that is seen`, () => {
      const faces = facesAt(tag.anchor, tag.group)
      assert(faces.length, 'it is on no face of its part')
      // The camera sways a little each way, and the face is not seen edge on from any of it.
      for (const sway of [-0.03, 0, 0.03]) {
        const { toEye } = basisOf(view, sway)
        assert(
          faces.some((normal) => Math.abs(dot(normal, toEye)) > 0.1 && inside(tag.anchor, tag.group, normal, 0.6)),
          'it is on an edge of its part, or on a face seen edge on'
        )
        const here = add(tag.anchor, moveOf(view, tag.group))
        for (const [group, list] of Object.entries(triangles)) {
          // What is seen through hides nothing.
          if (fadeOf(view, group) <= 0.6) continue
          const move = moveOf(view, group)
          const from = sub(here, move)
          const before = list.find((triangle) => hit(from, toEye, triangle) > 0.5)
          assert(!before, `${group} is in front of it`)
        }
      }
    })
  }
}
