// The site's model as the tests read it: its meshes, and each group's triangles in millimetres.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { meshesOf, UNITS_PER_MM } from '../src/model/format.mjs'
import { arrow } from '../src/model/views.mjs'
import { root } from './pages.mjs'

/** What the home page quotes of the car, and the model's own part of it. */
export const made = JSON.parse(readFileSync(join(root, 'site', 'demo', 'made-car.json'), 'utf8'))

/** Each mesh with its positions in millimetres and its indices (none for flow lines), the load's arrow among them. */
export function meshes() {
  const model = join(root, 'site', 'public', 'model')
  const file = readFileSync(join(model, 'assembly.bin'))
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
  const read = meshesOf(JSON.parse(readFileSync(join(model, 'assembly.json'), 'utf8')), buffer)
  return [
    ...read.map((mesh) => ({ group: mesh.group, positions: Float32Array.from(mesh.positions, (n) => n / UNITS_PER_MM), indices: mesh.indices })),
    { group: 'load', positions: Float32Array.from(arrow().positions), indices: arrow().indices }
  ]
}

/** By group, each triangle as its three corners. Flow lines have none. */
export function trianglesOf() {
  const groups = {}
  for (const { group, positions, indices } of meshes()) {
    if (!indices) continue
    const corner = (i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]
    for (let t = 0; t < indices.length; t += 3) (groups[group] ??= []).push([corner(indices[t]), corner(indices[t + 1]), corner(indices[t + 2])])
  }
  return groups
}
