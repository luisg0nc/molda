// How the demo's model is looked at, for the live drawing (`stage.js`) and for the still pictures
// (`demo/model.mjs`), so that the two are the same drawing. All lengths are millimetres, Z up, as in the app.

/** What the scroll moves, fades or hides as one. `load` is an arrow of the site's own; all else is from the builds. */
export const GROUPS = ['case', 'lid', 'board', 'parts', 'arm', 'stress', 'bent', 'load']

/** The flat colours of what has none of its own in its file. The board and its parts keep KiCad's. */
export const PALETTE = {
  light: { case: '#E9ECEE', lid: '#F8F9F9', arm: '#C3CACE', load: '#F5C400', edge: '#1E2427' },
  dark: { case: '#59656B', lid: '#6B777E', arm: '#4A555B', load: '#F5C400', edge: '#E6EAEC' }
}

/** Where a group is, how solid it is and whether the camera sees it, in a view that says nothing of it. */
const AT_HOME = { load: [0, 0, 0] }
const UNSEEN = { stress: 0, bent: 0, load: 0 }

/**
 * One view for each chapter of the home page. `az` and `el` are the camera's angles in degrees, `at` what it looks at,
 * `span` the height of what it sees, `shift` how far the model is moved across the screen, as a share of its width, to
 * the side the words are not on. `move` takes groups apart and `fade` says how solid each is.
 */
export const VIEWS = {
  whole: { az: -56, el: 27, at: [-30, 0, -30], span: 250, shift: 0.174, move: {}, fade: {} },
  torno: { az: -64, el: 22, at: [-30, 0, 0], span: 330, shift: 0.17, move: { lid: [0, 0, 92], board: [0, 0, 46], parts: [0, 0, 46], arm: [0, 0, -46] }, fade: { board: 0.14, parts: 0.14 } },
  pino: { az: -90, el: 62, at: [0, -6, 58], span: 168, shift: -0.18, move: { lid: [0, 0, 190], board: [0, 0, 56], parts: [0, 0, 56], arm: [0, 0, -70], case: [0, 0, -16] }, fade: { lid: 0, case: 0.14, arm: 0 } },
  link: { az: -90, el: 56, at: [4, -4, 12], span: 142, shift: 0.2, move: { lid: [0, 0, 190] }, fade: { arm: 0.08, lid: 0, case: 0.72 } },
  limite: { az: -82, el: 8, at: [-40, 0, -40], span: 225, shift: -0.19, move: { case: [0, 0, 170], lid: [0, 0, 185], board: [0, 0, 170], parts: [0, 0, 170] }, fade: { case: 0, lid: 0, board: 0, parts: 0, arm: 0, stress: 1, bent: 0.34, load: 1 } },
  done: { az: -45, el: 34, at: [-30, 0, -30], span: 620, shift: 0, move: {}, fade: { case: 0, lid: 0, board: 0, parts: 0, arm: 0 } }
}

/** The chapters that have a still picture of their own, for a page with no live drawing. */
export const STILLS = ['whole', 'torno', 'pino', 'link', 'limite']

export const moveOf = (view, group) => view.move[group] ?? AT_HOME[group] ?? [0, 0, 0]
export const fadeOf = (view, group) => view.fade[group] ?? UNSEEN[group] ?? 1

/** The camera of a view: the way it looks, and the screen's right and up, each of length 1. */
export function basisOf({ az, el }, sway = 0) {
  const a = (az * Math.PI) / 180 + sway
  const e = (el * Math.PI) / 180
  const toEye = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)]
  const right = [-Math.sin(a), Math.cos(a), 0]
  const up = [-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)]
  return { toEye, right, up }
}

/** Under this width the page is a phone's: the model stands over the words, with no labels. */
export const NARROW = 920

/**
 * How a view lies on a screen of `width` by `height` pixels: the camera's way to the model, the sides of what it sees
 * in millimetres from what it looks at, and where a point of the model comes out, y down.
 */
export function screenOf(view, width, height, sway = 0) {
  const { toEye, right, up } = basisOf(view, sway)
  const aspect = width / height
  let span = view.span
  let across = view.shift
  let down = 0
  if (width < NARROW) {
    span = Math.max(span, 240) * 1.25
    across = 0
    down = 0.2
  } else if (aspect < 1.6) span *= 1.6 / aspect
  const box = {
    left: (-span * aspect) / 2 - across * span * aspect,
    right: (span * aspect) / 2 - across * span * aspect,
    top: span / 2 - down * span,
    bottom: -span / 2 - down * span
  }
  const along = (axis, point) => axis.reduce((sum, n, k) => sum + n * (point[k] - view.at[k]), 0)
  const project = (point) => [((along(right, point) - box.left) / (box.right - box.left)) * width, ((box.top - along(up, point)) / (box.top - box.bottom)) * height]
  return { toEye, box, project }
}

/**
 * How far to the left and the right a view draws the model on that screen, in pixels, at rest. `meshes` are each a
 * group and its positions in millimetres. What is barely seen does not count.
 */
export function extentOf(view, meshes, width, height) {
  const { project } = screenOf(view, width, height)
  let left = Infinity
  let right = -Infinity
  for (const { group, positions } of meshes) {
    if (fadeOf(view, group) <= 0.3) continue
    const move = moveOf(view, group)
    for (let i = 0; i < positions.length; i += 3) {
      const [x] = project([positions[i] + move[0], positions[i + 1] + move[1], positions[i + 2] + move[2]])
      if (x < left) left = x
      if (x > right) right = x
    }
  }
  return { left, right }
}

/** The arrow of the study's load: a shaft and a head that point down at the plate, in millimetres. */
export function arrow(at = [14, 0, 0]) {
  const [x, y, z] = at
  const positions = []
  const indices = []
  const ring = (radius, height) => {
    const first = positions.length / 3
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2
      positions.push(x + radius * Math.cos(a), y + radius * Math.sin(a), z + height)
    }
    return first
  }
  const join = (a, b) => {
    for (let i = 0; i < 20; i++) {
      const j = (i + 1) % 20
      indices.push(a + i, a + j, b + j, a + i, b + j, b + i)
    }
  }
  join(ring(0.01, 1), ring(6, 14))
  join(ring(6, 14), ring(2, 14))
  join(ring(2, 14), ring(2, 38))
  join(ring(2, 38), ring(0.01, 38))
  return { positions, indices }
}
