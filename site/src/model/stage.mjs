// The live model: the car's triangles drawn with three.js, as flat fills and edges, flown together and then moved by
// the scroll. tunel's flow lines draw in along the air as their chapter arrives, and dashes drift along them at the
// air's own pace. It is loaded only where motion is wanted (`motion.mjs`), and takes itself away whole when stopped.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  WebGLRenderer
} from 'three'
import { meshesOf, UNITS_PER_MM, UNITS_PER_MS } from './format.mjs'
import { layoutLabels, roomBeside } from './labels.mjs'
import { modelAt } from './scroll.mjs'
import { arrow, extentOf, fadeOf, GROUPS, moveOf, NARROW, PALETTE, screenOf, VIEWS } from './views.mjs'

/** How far each group starts from home as the model flies together, in millimetres up, and how late it sets off. */
const FLIGHT = { chassis: [-150, 0], tyres: [-150, 0], rims: [-150, 0], bought: [140, 120], mast: [140, 120], board: [200, 180], parts: [280, 360], radio: [240, 260], lights: [240, 260], shell: [380, 560], wing: [480, 780] }
const FLIGHT_MS = 1200

/**
 * The flow lines: how wide they are drawn, in CSS pixels; how many milliseconds of the air's own a second of the page
 * plays as they draw in, and as their dashes drift; how long a dash and the gap after it are, in the air's milliseconds
 * (at 15 m/s, a millisecond is 15 mm); and how solid a line is between its dashes.
 */
const LINES = { width: 1.6, reveal: 26, drift: 2.4, period: 3.2, dash: 0.34, between: 0.3 }
/** How far from either end a line has faded in, in millimetres: they end where the site cut them, not in the air. */
const FADE_MM = 24

const mix = (a, b, t) => a + (b - a) * t
const outExpo = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t))

async function fetched() {
  const [header, binary] = await Promise.all(
    ['/model/assembly.json', '/model/assembly.bin'].map(async (url) => {
      const answer = await fetch(url)
      if (!answer.ok) throw new Error(`${url}: ${answer.status}`)
      return url.endsWith('.json') ? answer.json() : answer.arrayBuffer()
    })
  )
  return meshesOf(header, binary)
}

const millimetres = (values) => Float32Array.from(values, (value) => value / UNITS_PER_MM)

/**
 * A mesh of flow lines as one instanced strip of quads, a segment each, drawn the same width in pixels whatever the
 * zoom. Each end of a segment knows when the air gets there and how far it has faded in.
 */
function flowLines({ positions, strips, along }) {
  const at = millimetres(positions)
  const starts = []
  const ends = []
  const when = []
  const fades = []
  let first = 0
  for (const count of strips) {
    const travelled = [0]
    for (let k = 1; k < count; k++) {
      const [i, j] = [(first + k - 1) * 3, (first + k) * 3]
      travelled.push(travelled[k - 1] + Math.hypot(at[j] - at[i], at[j + 1] - at[i + 1], at[j + 2] - at[i + 2]))
    }
    const total = travelled.at(-1)
    const fade = (k) => Math.min(1, travelled[k] / FADE_MM, (total - travelled[k]) / FADE_MM)
    for (let k = 0; k + 1 < count; k++) {
      const [i, j] = [(first + k) * 3, (first + k + 1) * 3]
      starts.push(at[i], at[i + 1], at[i + 2])
      ends.push(at[j], at[j + 1], at[j + 2])
      when.push(along[first + k] / UNITS_PER_MS, along[first + k + 1] / UNITS_PER_MS)
      fades.push(fade(k), fade(k + 1))
    }
    first += count
  }
  const geometry = new InstancedBufferGeometry()
  // x: which side of the line, y: which end of the segment.
  geometry.setAttribute('position', new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 2, 1, 3])
  geometry.setAttribute('start', new InstancedBufferAttribute(new Float32Array(starts), 3))
  geometry.setAttribute('end', new InstancedBufferAttribute(new Float32Array(ends), 3))
  geometry.setAttribute('when', new InstancedBufferAttribute(new Float32Array(when), 2))
  geometry.setAttribute('fade', new InstancedBufferAttribute(new Float32Array(fades), 2))
  geometry.instanceCount = starts.length / 3
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // The quads' corners turn clockwise on the screen whichever way a line runs.
    side: DoubleSide,
    uniforms: {
      colour: { value: new Color() },
      opacity: { value: 1 },
      width: { value: LINES.width },
      resolution: { value: new Vector2(1, 1) },
      reveal: { value: 0 },
      drift: { value: 0 }
    },
    vertexShader: `
      attribute vec3 start;
      attribute vec3 end;
      attribute vec2 when;
      attribute vec2 fade;
      uniform vec2 resolution;
      uniform float width;
      varying float vWhen;
      varying float vFade;
      varying float vSide;
      void main() {
        vec4 a = projectionMatrix * modelViewMatrix * vec4(start, 1.0);
        vec4 b = projectionMatrix * modelViewMatrix * vec4(end, 1.0);
        vec2 way = (b.xy / b.w - a.xy / a.w) * resolution;
        way = length(way) > 0.0001 ? normalize(way) : vec2(1.0, 0.0);
        vec4 here = position.y < 0.5 ? a : b;
        here.xy += vec2(-way.y, way.x) * position.x * (width + 1.0) / resolution * here.w; // (width + 1) / 2 px each side, a pixel being 2 / resolution of clip space
        gl_Position = here;
        vWhen = position.y < 0.5 ? when.x : when.y;
        vFade = position.y < 0.5 ? fade.x : fade.y;
        vSide = position.x * (width + 1.0) * 0.5;
      }`,
    fragmentShader: `
      uniform vec3 colour;
      uniform float opacity;
      uniform float width;
      uniform float reveal;
      uniform float drift;
      varying float vWhen;
      varying float vFade;
      varying float vSide;
      void main() {
        if (vWhen > reveal) discard;
        float phase = fract((vWhen - drift) / ${LINES.period.toFixed(3)});
        float dash = smoothstep(0.0, 0.06, phase) * (1.0 - smoothstep(${LINES.dash.toFixed(3)}, ${(LINES.dash + 0.06).toFixed(3)}, phase));
        // The newest piece of a line is drawn full, as smoke is at the nozzle.
        float head = 1.0 - smoothstep(0.0, 1.6, reveal - vWhen);
        float solid = max(mix(${LINES.between.toFixed(3)}, 1.0, dash), head);
        float edge = 1.0 - smoothstep(width * 0.5 - 0.5, width * 0.5 + 0.5, abs(vSide));
        gl_FragColor = vec4(colour, solid * vFade * edge * opacity);
        #include <colorspace_fragment>
      }`
  })
  const most = Math.max(...when)
  const mesh = new Mesh(geometry, material)
  // Its bounds would be the quad's, a millimetre round the origin: three.js would leave it out wherever that is not seen.
  mesh.frustumCulled = false
  return { mesh, material, most }
}

/** Draws the model over the page's viewport and follows the scroll. Answers the way to stop. */
export async function startStage(doc) {
  const canvas = doc.querySelector('.viewport canvas')
  const leads = doc.querySelector('.leads')
  const labels = doc.querySelector('.labels')
  const sections = [...doc.querySelectorAll('main > [data-view]')]
  const tags = JSON.parse(doc.getElementById('tags').textContent)
  const parts = await fetched()
  // It throws where there is no WebGL, and the stills stay.
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))

  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 4000)
  camera.up.set(0, 0, 1) // millimetres, Z up, as in the app
  const groups = Object.fromEntries(GROUPS.map((name) => [name, Object.assign(new Group(), { name })]))
  const materials = Object.fromEntries(GROUPS.map((name) => [name, []]))
  /** The materials whose colour is the page's theme's: what to ask the palette for. */
  const themed = []
  for (const name of GROUPS) scene.add(groups[name])

  const load = arrow()
  /** What each group draws, in millimetres, for how far a view's model reaches. */
  const meshes = [...parts.map((part) => ({ group: part.group, positions: millimetres(part.positions) })), { group: 'load', positions: load.positions }]
  const shapes = [...parts, { group: 'load', colour: null, flat: load }]
  let air = null
  for (const part of shapes) {
    if (part.strips) {
      air = flowLines(part)
      groups[part.group].add(air.mesh)
      materials[part.group].push(air.material)
      themed.push([air.material, 'lines'])
      continue
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(part.flat ? Float32Array.from(part.flat.positions) : millimetres(part.positions), 3))
    geometry.setIndex(part.flat ? part.flat.indices : new BufferAttribute(part.indices, 1))
    const common = { transparent: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }
    let material
    if (part.colours) {
      // A study is drawn unlit, as the app draws it: its colour is its value.
      const colours = new Float32Array(part.colours.length)
      const one = new Color()
      for (let i = 0; i < colours.length; i += 3) one.setRGB(part.colours[i] / 255, part.colours[i + 1] / 255, part.colours[i + 2] / 255, SRGBColorSpace).toArray(colours, i)
      geometry.setAttribute('color', new BufferAttribute(colours, 3))
      material = new MeshBasicMaterial({ ...common, vertexColors: true })
    } else if (part.group === 'load') {
      material = new MeshBasicMaterial(common)
      themed.push([material, 'load'])
    } else {
      geometry.computeVertexNormals()
      // Flat shading, so that a corner two faces share doesn't round the edge between them.
      material = new MeshLambertMaterial({ ...common, flatShading: true })
      if (part.colour) material.color.set(part.colour)
      else themed.push([material, part.group])
    }
    groups[part.group].add(new Mesh(geometry, material))
    materials[part.group].push(material)
    if (part.edges) {
      const lines = new BufferGeometry()
      lines.setAttribute('position', new Float32BufferAttribute(millimetres(part.edges), 3))
      const ink = new LineBasicMaterial({ transparent: true })
      themed.push([ink, 'edge'])
      groups[part.group].add(new LineSegments(lines, ink))
      materials[part.group].push(ink)
    }
  }
  scene.add(new HemisphereLight('#ffffff', '#8d99a0', 2.3))
  const sun = new DirectionalLight('#ffffff', 1.1)
  sun.position.set(80, -140, 200)
  scene.add(sun)

  const dark = matchMedia('(prefers-color-scheme: dark)')
  const paint = () => {
    const palette = PALETTE[dark.matches ? 'dark' : 'light']
    for (const [material, key] of themed) (material.uniforms?.colour.value ?? material.color).set(palette[key])
  }
  paint()
  dark.addEventListener('change', paint)

  /** Where the scroll is, as a stop and how far to the next one (`scroll.mjs`). */
  const target = () => modelAt(scrollY, sections.map((section) => section.offsetTop))
  /** The stop whose words tell of the air, where the flow lines draw in. */
  const airStop = sections.findIndex((section) => section.dataset.view === 'tunel')

  let width = 0
  let height = 0
  function size() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    renderer.setSize(width, height, false)
    air?.material.uniforms.resolution.value.set(width, height)
    leads.setAttribute('viewBox', `0 0 ${width} ${height}`)
    room = null
  }
  addEventListener('resize', size)

  let tagged = -1
  function setTags(index) {
    labels.replaceChildren(
      ...tags[sections[index].dataset.view].map(({ name, note, dot }) => {
        const tag = doc.createElement('div')
        tag.className = 'tag'
        if (dot) tag.append(Object.assign(doc.createElement('i'), { className: `dot ${dot}` }))
        tag.append(Object.assign(doc.createElement('b'), { textContent: name }), Object.assign(doc.createElement('span'), { textContent: note }))
        return tag
      })
    )
  }

  /** How far a chapter's words reach toward the model, in pixels: the far edge of what is drawn of them. */
  function wordsOf(section, onRight) {
    const copy = section.querySelector('.copy')
    const range = doc.createRange()
    const boxes = [...copy.querySelectorAll('img, .btn, .legend, blockquote, .cols')].map((one) => one.getBoundingClientRect())
    const walker = doc.createTreeWalker(copy, 4 /* text */)
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent.trim()) continue
      range.selectNodeContents(walker.currentNode)
      boxes.push(...range.getClientRects())
    }
    const drawn = boxes.filter((box) => box.width > 0)
    // The labels are placed in the canvas, which in a wide window begins right of the window's side.
    const reach = onRight ? Math.max(...drawn.map((box) => box.right)) : Math.min(...drawn.map((box) => box.left))
    return reach - canvas.getBoundingClientRect().left
  }

  /** What holds while one chapter's labels are shown: how far its model reaches, and the room its words leave. */
  let room = null
  function roomOf(index, sizes) {
    const name = sections[index].dataset.view
    const view = VIEWS[name]
    const onRight = view.shift >= 0
    const asked = {
      prefer: onRight ? 'right' : 'left',
      area: roomBeside(wordsOf(sections[index], onRight), onRight, width, height),
      model: extentOf(view, meshes, width, height)
    }
    // The sides are chosen from where the points come to rest. The labels first show while the parts are still on
    // their way, and a choice made then would be held.
    const { project } = screenOf(view, width, height)
    const resting = tags[name].map(({ anchor, group }, k) => {
      const [x, y] = project(anchor.map((n, axis) => n + moveOf(view, group)[axis]))
      return { x, y, ...sizes[k] }
    })
    return { ...asked, sides: layoutLabels({ ...asked, labels: resting }).sides }
  }

  /** Each label beside the model with its leader to its point, laid out by `labels.mjs`. */
  function label(index, screen, shown) {
    labels.style.opacity = leads.style.opacity = String(shown)
    const list = tags[sections[index].dataset.view]
    if (!shown || !list.length) {
      if (!list.length) leads.innerHTML = ''
      return
    }
    const sizes = list.map((_, k) => ({ width: labels.children[k].offsetWidth, height: labels.children[k].offsetHeight }))
    room ??= roomOf(index, sizes)
    const points = list.map(({ anchor, group }, k) => {
      const move = groups[group].position
      const [x, y] = screen.project([anchor[0] + move.x, anchor[1] + move.y, anchor[2] + move.z])
      return { x, y, ...sizes[k] }
    })
    // While the parts are on their way the sides may have a fault; they are kept again as soon as they have none.
    const found = layoutLabels({ labels: points, model: room.model, area: room.area, prefer: room.prefer, keep: room.sides })
    leads.innerHTML = found.placed
      .map(({ side, left, top, path }, k) => {
        const node = labels.children[k]
        node.classList.toggle('left', side === 'left')
        node.style.left = `${left}px`
        node.style.top = `${top}px`
        const [x, y] = path.at(-1)
        return `<path d="M${path.map((point) => point.join(' ')).join(' L')}"/><circle cx="${x}" cy="${y}" r="3.5"/>`
      })
      .join('')
  }

  const started = performance.now()
  // A page opened part way down has had its flight.
  const flies = scrollY < 40
  let position = target()
  let frame = 0
  let last = started
  /** How much of the air's time the lines have drawn, and how far their dashes have drifted, in its milliseconds. */
  let revealed = 0
  let drifted = 0
  function draw(now) {
    if (!width || canvas.clientWidth !== width || canvas.clientHeight !== height) size()
    const seconds = Math.min(0.1, (now - last) / 1000)
    last = now
    const goal = target()
    position += (goal - position) * 0.14
    if (Math.abs(goal - position) < 0.001) position = goal
    const i = Math.floor(position)
    const j = Math.min(sections.length - 1, i + 1)
    const t = position - i
    const a = VIEWS[sections[i].dataset.view]
    const b = VIEWS[sections[j].dataset.view]
    const between = (key) => mix(a[key], b[key], t)
    let landed = 1
    for (const name of GROUPS) {
      const from = moveOf(a, name)
      const to = moveOf(b, name)
      const [drop, delay] = FLIGHT[name] ?? [0, 0]
      const flown = !flies || !drop ? 1 : outExpo(Math.max(0, Math.min(1, (now - started - delay) / FLIGHT_MS)))
      landed = Math.min(landed, flown)
      groups[name].position.set(mix(from[0], to[0], t), mix(from[1], to[1], t), mix(from[2], to[2], t) + drop * (1 - flown))
      const solid = mix(fadeOf(a, name), fadeOf(b, name), t)
      groups[name].visible = solid > 0.01
      for (const material of materials[name]) {
        if (material.uniforms) material.uniforms.opacity.value = solid
        else material.opacity = material.isLineBasicMaterial ? solid * 0.72 : solid
        material.depthWrite = !material.uniforms && solid > 0.6
      }
    }
    if (air) {
      // The lines draw in once the air's words are the nearest, and start again from nothing after the page has left.
      const near = Math.abs(position - airStop)
      if (near < 0.5) revealed = Math.min(air.most + 2, revealed + seconds * LINES.reveal)
      else if (near > 0.98) revealed = 0
      drifted += seconds * LINES.drift
      air.material.uniforms.reveal.value = revealed
      air.material.uniforms.drift.value = drifted
    }
    const sway = Math.sin(now / 4200) * 0.03
    // Between two views the camera goes the short way round.
    const turn = ((((b.az - a.az) % 360) + 540) % 360) - 180
    const here = { az: a.az + turn * t, el: between('el'), at: [0, 1, 2].map((k) => mix(a.at[k], b.at[k], t)), span: between('span'), shift: between('shift') }
    const screen = screenOf(here, width, height, sway)
    const { toEye } = screen
    camera.position.set(here.at[0] + 1200 * toEye[0], here.at[1] + 1200 * toEye[1], here.at[2] + 1200 * toEye[2])
    camera.lookAt(...here.at)
    Object.assign(camera, screen.box)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)

    const near = Math.round(position)
    if (near !== tagged) {
      tagged = near
      setTags(near)
      room = null
    }
    label(near, screen, width < NARROW ? 0 : Math.max(0, 1 - Math.abs(position - near) * 5) * (landed > 0.995 ? 1 : 0))
    frame = requestAnimationFrame(draw)
  }
  // The first frame is drawn before the stills are put away, so that nothing blinks.
  draw(started)
  doc.body.classList.add('live')

  const stop = () => {
    cancelAnimationFrame(frame)
    removeEventListener('resize', size)
    dark.removeEventListener('change', paint)
    canvas.removeEventListener('webglcontextlost', stop)
    doc.body.classList.remove('live')
    labels.replaceChildren()
    leads.innerHTML = ''
    scene.traverse((one) => {
      one.geometry?.dispose()
      one.material?.dispose()
    })
    renderer.dispose()
  }
  canvas.addEventListener('webglcontextlost', stop)
  return stop
}
