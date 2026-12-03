// Small drawings as SVG in isometric view, worked out from sizes in millimetres. They are drawn when the site is built:
// the package of the quickstart's pages, and the sketched cards of "How it works". They are sketches, not builds.
const C = Math.cos(Math.PI / 6)
const S = Math.sin(Math.PI / 6)
export const P = (x, y, z) => [(x - y) * C, (x + y) * S - z]
const pts = (list) => list.map((p) => P(...p).map((n) => n.toFixed(2)).join(',')).join(' ')

/** The outline of a rectangle with rounded corners, at height z. */
function ring(w, d, r, z, ox = 0, oy = 0) {
  const out = []
  const corners = [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, 90], [-w / 2 + r, -d / 2 + r, 180], [w / 2 - r, -d / 2 + r, 270]]
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= 8; i++) {
      const a = ((a0 + (i * 90) / 8) * Math.PI) / 180
      out.push([ox + cx + r * Math.cos(a), oy + cy + r * Math.sin(a), z])
    }
  }
  return out
}

/** A circle lying flat at height z. */
function disc(x, y, z, r, cls) {
  const list = []
  for (let i = 0; i < 36; i++) list.push([x + r * Math.cos((i / 36) * 2 * Math.PI), y + r * Math.sin((i / 36) * 2 * Math.PI), z])
  return `<polygon class="${cls}" points="${pts(list)}"/>`
}

/** A rounded prism: its walls that face the viewer, then its top. */
export function prism(w, d, h, r, z = 0, ox = 0, oy = 0, cls = '') {
  const low = ring(w, d, r, z, ox, oy)
  const top = ring(w, d, r, z + h, ox, oy)
  const at = (p) => P(...p).map((n) => n.toFixed(2)).join(' ')
  const faces = (i) => {
    const j = (i + low.length) % low.length
    const k = (j + 1) % low.length
    // Outward is (dy, -dx), since the ring turns anticlockwise.
    return low[k][1] - low[j][1] - (low[k][0] - low[j][0]) > 1e-6
  }
  let walls = ''
  let edge = ''
  for (let i = 0; i < low.length; i++) {
    if (!faces(i)) continue
    const j = (i + 1) % low.length
    const side = low[j][1] - low[i][1] > low[i][0] - low[j][0] ? 'right' : 'left'
    walls += `<polygon class="wall ${side} ${cls}" points="${pts([low[i], low[j], top[j], top[i]])}"/>`
    edge += `M${at(low[i])}L${at(low[j])}`
    if (!faces(i - 1)) edge += `M${at(low[i])}L${at(top[i])}`
    if (!faces(i + 1)) edge += `M${at(low[j])}L${at(top[j])}`
  }
  return `${walls}<path class="edge ${cls}" d="${edge}"/><polygon class="top ${cls}" points="${pts(top)}"/>`
}

const frame = (inner, view, label) => `<svg class="iso" viewBox="${view}" role="img" aria-label="${label}">${inner}</svg>`

/** The box: a printed case with two rows of button holes and the cutout for J1. */
export function box() {
  const [width, depth, height] = [96, 72, 22]
  let s = prism(width, depth, height, 6)
  for (let c = 0; c < 3; c++) {
    for (const y of [-14, 14]) {
      const x = -26 + c * 24
      s += disc(x, y, height, 7, 'hole') + disc(x + 0.9, y + 0.9, height, 4.4, 'cap')
    }
  }
  const y = depth / 2
  s += `<polygon class="hole" points="${pts([[14, y, 8], [28, y, 8], [28, y, 14], [14, y, 14]])}"/>`
  return frame(s, '-92 -72 184 144', 'A sketch of a box with six button holes')
}

/** The button board: six switches, a module, the connector and some copper. */
export function board() {
  let s = prism(80, 60, 1.6, 4, 0, 0, 0, 'pcb')
  const z = 1.7
  const track = (list) => `<polyline class="track" fill="none" points="${pts(list.map(([x, y]) => [x, y, z]))}"/>`
  s += track([[-26, -10], [-26, -2], [-8, -2], [-8, 20], [-3, 30]])
  s += track([[-7, -10], [-7, -5], [2, -5], [2, 30]])
  s += track([[12, -10], [12, 14], [6, 22], [6, 30]])
  s += track([[-26, 12], [-26, 20], [-14, 20], [-3, 26]])
  for (const x of [-26, -7, 12]) {
    for (const y of [-11, 11]) s += prism(12, 12, 3.4, 1.5, 1.6, x, y, 'sw') + disc(x, y, 7.6, 3.6, 'cap')
  }
  s += prism(14, 20, 3, 1, 1.6, 29, 0, 'sw')
  s += prism(10, 8, 3.4, 1.2, 1.6, 0, 27, 'usb')
  for (const [x, y] of [[-35, -25], [35, -25], [-35, 25], [35, 25]]) s += disc(x, y, z, 2, 'hole')
  return frame(s, '-86 -56 172 108', 'A sketch of a circuit board with six switches')
}

/** The clamp arm: a jaw that grips the desk, an upright and a reach. */
export function arm() {
  let s = ''
  s += prism(10, 24, 36, 3, -4, -49, 0)
  s += prism(42, 24, 7, 4, -4, -28, 0)
  s += prism(42, 24, 7, 4, 25, -28, 0)
  s += prism(12, 16, 52, 4, 32, -37, 0)
  s += prism(70, 16, 11, 5, 82, -8, 0)
  s += prism(30, 24, 5, 5, 93, 24, 0)
  return frame(s, '-77 -134 140 156', 'A sketch of a clamp arm')
}

/** What the download holds, drawn solid, and what the person brings, dashed and apart above it. */
export const PACKAGE = [
  // id, name, note, size x, size y, height, x, y, z, brought, label at
  ['molda', 'MOLDA', 'the app', 130, 100, 16, 0, 0, -62, false, [-118, 66]],
  ['uv', 'uv', 'inside', 30, 100, 12, -50, 0, -26, false, [-142, 22]],
  ['torno', 'torno', 'inside', 30, 100, 24, -16, 0, -26, false, [-66, 100]],
  ['pino', 'pino', 'inside', 30, 100, 24, 18, 0, -26, false, [10, 124]],
  ['limite', 'limite', 'inside', 30, 100, 24, 52, 0, -26, false, [78, 104]],
  ['kicad', 'KiCad 10', 'you install it', 30, 46, 18, 18, -24, 46, true, [74, -62]],
  ['ccx', 'CalculiX', 'you install it', 30, 46, 18, 52, 26, 46, true, [96, -22]],
  ['claude', 'Claude Code', 'you sign in', 46, 46, 18, -42, 10, 78, true, [-134, -92]]
]

export function packageDrawing() {
  const slabs = PACKAGE.map(([id, name, note, w, d, h, x, y, z, brought, [tx, ty]]) =>
    `<g class="slab${brought ? ' out' : ''}" data-slab="${id}">${prism(w, d, h, 4, z, x, y, 'key')}<text x="${tx}" y="${ty}">${name}</text><text class="sub" x="${tx}" y="${ty + 11}">${note}</text></g>`
  ).join('')
  return `<svg class="package" viewBox="-166 -170 356 320" role="img" aria-label="The download holds MOLDA, uv, torno, pino and limite. You bring Claude Code, signed in, and KiCad 10 for pino and CalculiX for limite.">${slabs}</svg>`
}
