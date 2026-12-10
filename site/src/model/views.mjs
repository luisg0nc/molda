// How the car's model is looked at, for the live drawing (`stage.mjs`) and for the still pictures (`demo/model.mjs`),
// so that the two are the same drawing. All lengths are millimetres, Z up, as in the app.

/**
 * What the scroll moves, fades or hides as one. `load` is an arrow of the site's own; all else is from the builds:
 * torno's shell, wing and chassis, the wheels' tyres and rims, the bought bodies torno draws in the chassis (`bought`,
 * and the antenna's `mast` apart), pino's controller (`board` and the `parts` on it) and its two smaller boards whole
 * (`radio`, `lights`), limite's study (`stress`, and `bent` as the solve has it), and tunel's study (`pressure` on the
 * skin, and its flow `lines`).
 */
export const GROUPS = ['shell', 'wing', 'chassis', 'tyres', 'rims', 'bought', 'mast', 'board', 'parts', 'radio', 'lights', 'stress', 'bent', 'load', 'pressure', 'lines']

/** The flat colours of what has none of its own in its file. The boards and their parts keep KiCad's. */
export const PALETTE = {
  light: { shell: '#E9ECEE', wing: '#F8F9F9', chassis: '#AEB7BC', tyres: '#2E3438', rims: '#D3D8DB', bought: '#7E8B93', mast: '#1E2427', load: '#F5C400', edge: '#1E2427', lines: '#4F5D65' },
  dark: { shell: '#59656B', wing: '#6B777E', chassis: '#3F4A50', tyres: '#1D2225', rims: '#87939A', bought: '#4C5960', mast: '#D9DFE2', load: '#F5C400', edge: '#E6EAEC', lines: '#A9B5BB' }
}

/** Where a group is, how solid it is and whether the camera sees it, in a view that says nothing of it. */
const AT_HOME = {}
const UNSEEN = { stress: 0, bent: 0, load: 0, pressure: 0, lines: 0 }

/** Where the hand lifts the wing, on its underside in the project's frame: where the load's arrow points. */
export const LIFT_AT = [-58, 0, 81.8]

/** What a view hides and moves away, all but the study it shows. */
const CAR = ['shell', 'wing', 'chassis', 'tyres', 'rims', 'bought', 'mast', 'board', 'parts', 'radio', 'lights']
const none = (groups) => Object.fromEntries(groups.map((group) => [group, 0]))
const all = (groups, move) => Object.fromEntries(groups.map((group) => [group, move]))

/**
 * One view for each chapter of the home page. `az` and `el` are the camera's angles in degrees, `at` what it looks at,
 * `span` the height of what it sees, `shift` how far the model is moved across the screen, as a share of its width, to
 * the side the words are not on. `move` takes groups apart and `fade` says how solid each is.
 */
export const VIEWS = {
  whole: { az: -58, el: 20, at: [0, 0, 52], span: 330, shift: 0.22, move: {}, fade: {} },
  torno: { az: -62, el: 36, at: [0, 0, 66], span: 380, shift: 0.21, move: { shell: [0, 0, 84], wing: [0, 0, 104] }, fade: {} },
  pino: {
    az: -90,
    el: 62,
    at: [-10, -29, 30],
    span: 150,
    shift: -0.18,
    // The two small boards in a column to the left of the controller: the radio over the light bar.
    move: { radio: [-94, -21, 14], lights: [-149, -44, 7], board: [0, 0, 14], parts: [0, 0, 14], ...all(['shell', 'wing', 'mast'], [0, 0, 220]) },
    fade: none(['shell', 'wing', 'chassis', 'tyres', 'rims', 'bought', 'mast'])
  },
  link: { az: -62, el: 30, at: [20, 0, 50], span: 330, shift: 0.22, move: {}, fade: { shell: 0.14, wing: 0.14 } },
  tunel: { az: -52, el: 16, at: [-10, 0, 44], span: 400, shift: -0.15, move: {}, fade: { ...none(CAR), pressure: 1, lines: 1 } },
  limite: { az: -66, el: -18, at: [-75, 0, 72], span: 160, shift: 0.23, move: all(CAR.filter((group) => group !== 'wing'), [0, 0, -170]), fade: { ...none(CAR), stress: 1, bent: 0.34, load: 1 } },
  done: { az: -45, el: 30, at: [0, 0, 40], span: 620, shift: 0, move: {}, fade: none(CAR) }
}

/** The chapters that have a still picture of their own, for a page with no live drawing. */
export const STILLS = ['whole', 'torno', 'pino', 'link', 'tunel', 'limite']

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
 * group and its positions in millimetres. What is barely seen does not count, nor the flow lines, which fade out at
 * their ends and may pass behind the words.
 */
export function extentOf(view, meshes, width, height) {
  const { project } = screenOf(view, width, height)
  let left = Infinity
  let right = -Infinity
  for (const { group, positions } of meshes) {
    if (fadeOf(view, group) <= 0.3 || group === 'lines') continue
    const move = moveOf(view, group)
    for (let i = 0; i < positions.length; i += 3) {
      const [x] = project([positions[i] + move[0], positions[i + 1] + move[1], positions[i + 2] + move[2]])
      if (x < left) left = x
      if (x > right) right = x
    }
  }
  return { left, right }
}

/**
 * The arrow of the study's load: a shaft and a head that point up at the wing's underside from below, in millimetres,
 * as a hand under it pushes.
 */
export function arrow(at = LIFT_AT) {
  const [x, y, z] = at
  const positions = []
  const indices = []
  const ring = (radius, below) => {
    const first = positions.length / 3
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2
      positions.push(x + radius * Math.cos(a), y + radius * Math.sin(a), z - below)
    }
    return first
  }
  const join = (a, b) => {
    for (let i = 0; i < 20; i++) {
      const j = (i + 1) % 20
      indices.push(a + i, a + j, b + j, a + i, b + j, b + i)
    }
  }
  join(ring(0.01, 1), ring(5, 12))
  join(ring(5, 12), ring(1.7, 12))
  join(ring(1.7, 12), ring(1.7, 32))
  join(ring(1.7, 32), ring(0.01, 32))
  return { positions, indices }
}
