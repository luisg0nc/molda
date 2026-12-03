// The model's own file: `assembly.json` says what is where in `assembly.bin`. Positions and edge ends are whole
// hundredths of a millimetre in 16 bits, so a model reaches 327 mm each way from its origin; indices are 16 bits and
// colours 8 bits a channel. `demo/model.mjs` writes it and `stage.js` reads it.

export const UNITS_PER_MM = 100

/** Each mesh of a model as typed arrays that look into `buffer`, with its group. */
export function meshesOf(header, buffer) {
  const view = (Type, at) => (at ? new Type(buffer, at.offset, at.count) : null)
  return header.meshes.map((mesh) => ({
    group: mesh.group,
    colour: mesh.colour,
    positions: view(Int16Array, mesh.positions),
    indices: view(Uint16Array, mesh.indices),
    edges: view(Int16Array, mesh.edges),
    colours: view(Uint8Array, mesh.colours)
  }))
}
