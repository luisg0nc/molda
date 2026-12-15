// Claude Code's mascot, in the place of the word "Claude" in each toolkit's line on the home page and the Toolkits page.
// The creature is a redrawing of Anthropic's mark, named in NOTICE. Each toolkit's line has it at work in a scene of its
// own: torno's at its bench with a vise and pino's soldering a board, both as the standalone apps' sites drew them,
// limite's pressing on the tip of a beam, tunel's holding a fan to a model car, and guia's putting a fitting together
// beside a list it ticks off.
//
// The word is what the page holds until a script shows the drawing, so the sentence reads whole with no script, with
// less motion asked for, or with the setting in `site.mjs` off. `styles/mascot.css` moves it.

const legs = '<rect x="120" y="450" width="40" height="83"/><rect x="200" y="450" width="40" height="83"/><rect x="400" y="450" width="40" height="83"/><rect x="480" y="450" width="40" height="83"/>'
const body = '<rect x="80" y="133" width="480" height="322"/><rect x="0" y="292" width="640" height="82"/><rect class="cc-eye" x="160" y="215" width="40" height="77"/><rect class="cc-eye" x="440" y="215" width="40" height="77"/>'
const critter = (held = '') => `<g class="cc-critter">${legs}<g class="cc-body">${body}${held}</g></g>`

const FLOOR = '<rect class="cc-floor" x="-10" y="533" width="1330" height="8"/>'
const TABLE = '<g class="cc-table"><rect x="660" y="330" width="640" height="40"/><rect x="700" y="370" width="40" height="163"/><rect x="1220" y="370" width="40" height="163"/></g>'

const VISE =
  FLOOR +
  TABLE +
  '<g class="cc-vise"><rect x="820" y="290" width="340" height="40"/><rect x="820" y="170" width="60" height="120"/><rect x="1000" y="170" width="60" height="120"/><rect x="1060" y="215" width="140" height="30"/><rect class="cc-handle" x="1200" y="150" width="24" height="160"/></g>' +
  '<g class="cc-cube"><rect x="880" y="170" width="120" height="120"/><rect class="cc-cube-top" x="880" y="150" width="120" height="20"/></g>' +
  critter()

const IRON =
  '<g class="cc-iron" transform="translate(598 318)"><g class="cc-iron-arm"><rect class="cc-handle" x="0" y="-18" width="190" height="36"/><rect class="cc-grip" x="40" y="-18" width="10" height="36"/><rect class="cc-grip" x="70" y="-18" width="10" height="36"/><rect class="cc-grip" x="100" y="-18" width="10" height="36"/><rect class="cc-metal" x="190" y="-12" width="22" height="24"/><rect class="cc-shaft" x="212" y="-6" width="50" height="12"/><rect class="cc-metal" x="262" y="-3" width="28" height="6"/></g></g>'

const SOLDER =
  FLOOR +
  TABLE +
  '<g class="cc-pcb"><rect x="740" y="310" width="440" height="20"/></g>' +
  '<g class="cc-chip"><rect x="1000" y="262" width="140" height="40"/><rect class="cc-pin-one" x="1012" y="274" width="12" height="12"/>' +
  '<g class="cc-legs"><rect x="1008" y="302" width="10" height="8"/><rect x="1030" y="302" width="10" height="8"/><rect x="1052" y="302" width="10" height="8"/><rect x="1074" y="302" width="10" height="8"/><rect x="1096" y="302" width="10" height="8"/><rect x="1118" y="302" width="10" height="8"/></g></g>' +
  '<circle class="cc-shine" cx="896" cy="194" r="64"/>' +
  '<g class="cc-led"><rect class="cc-lead" x="892" y="236" width="8" height="68"/><rect class="cc-flange" x="862" y="226" width="68" height="10"/><rect class="cc-lens" x="868" y="166" width="56" height="60"/><rect class="cc-lens" x="876" y="154" width="40" height="12"/></g>' +
  '<rect class="cc-pad" x="866" y="304" width="60" height="6"/>' +
  '<g class="cc-bead"><rect x="874" y="292" width="44" height="12"/><rect x="882" y="284" width="28" height="8"/></g>' +
  '<circle class="cc-glow" cx="886" cy="298" r="26"/>' +
  '<path class="cc-smoke" pathLength="1" d="M868 280C846 254 876 230 852 204S838 170 858 146"/>' +
  '<path class="cc-smoke cc-smoke-2" pathLength="1" d="M856 286C834 264 862 242 838 218S822 186 840 160"/>' +
  critter(IRON)

/** limite's beam: pieces from its root at the wall to its tip, each moved and skewed so that together they bend as one.
    `TIP` is how far the tip goes down, which `cc-press` of the stylesheet follows. */
const PIECES = 10
const PIECE = 60
const TIP = 66
const ROOT = 1180
const down = (from) => TIP * (from / (PIECES * PIECE)) ** 2
const BEAM = Array.from({ length: PIECES }, (_, at) => {
  const [near, far] = [down(at * PIECE), down((at + 1) * PIECE)]
  const move = `--bend:${((near + far) / 2).toFixed(2)}px;--skew:${(-Math.atan((far - near) / PIECE) * 180 / Math.PI).toFixed(3)}deg;--heat:${((1 - at / PIECES) ** 1.3).toFixed(2)}`
  const box = `x="${ROOT - (at + 1) * PIECE}" y="374" width="${PIECE + 1}" height="42"`
  return `<g class="cc-seg cc-seg-${at}" style="${move}"><rect class="cc-bar" ${box}/><rect class="cc-hot" ${box}/></g>`
}).join('')

const BENDING =
  FLOOR +
  '<rect class="cc-wall" x="1180" y="230" width="60" height="303"/>' +
  '<g class="cc-hatch">' + [240, 300, 360, 420, 480].map((y) => `<rect x="1240" y="${y}" width="34" height="26"/>`).join('') + '</g>' +
  BEAM +
  critter()

/** tunel's fan in the creature's hand: a guard, and three blades round a hub. The unpainted circle keeps the middle of
    what turns on the hub. */
const PETAL = 'M716 206C698 184 696 152 718 150S742 184 716 206Z'
const FAN =
  '<g class="cc-fan"><rect class="cc-handle" x="620" y="284" width="108" height="24"/><rect class="cc-grip" x="704" y="264" width="24" height="44"/>' +
  '<circle class="cc-guard" cx="716" cy="206" r="68"/>' +
  `<g class="cc-blade"><circle class="cc-sweep" cx="716" cy="206" r="56"/>${[0, 120, 240].map((turn) => `<path d="${PETAL}" transform="rotate(${turn} 716 206)"/>`).join('')}</g>` +
  '<circle class="cc-hub" cx="716" cy="206" r="13"/></g>'

const AIR = [
  'M780 168C900 168 930 150 1010 150S1160 168 1310 168',
  'M780 208C880 208 910 178 1000 178S1150 196 1310 206',
  'M780 250C840 250 860 232 890 218S960 200 1040 200S1180 226 1310 244'
]

const TUNNEL =
  FLOOR +
  TABLE +
  '<g class="cc-car"><path d="M868 304V278C868 268 876 264 890 262L940 256C958 226 976 216 1010 216H1060C1090 218 1108 236 1122 258L1144 264C1154 268 1158 276 1158 286V304Z"/></g>' +
  '<g class="cc-wheels">' + [928, 1098].map((x) => `<circle class="cc-tyre" cx="${x}" cy="300" r="30"/><circle class="cc-axle" cx="${x}" cy="300" r="10"/>`).join('') + '</g>' +
  AIR.map((d, at) => `<path class="cc-air cc-air-${at}" d="${d}"/>`).join('') +
  critter(FAN)

/** The page's three lines, each with its box. The first is ticked from the start. */
const LINES = [186, 234, 282]
  .map((y, at) => `<rect class="cc-text" x="766" y="${y + 7}" width="86" height="20"/><rect class="cc-box" x="718" y="${y}" width="34" height="34"/><rect class="cc-tick cc-tick-${at}" x="718" y="${y}" width="34" height="34"/>`)
  .join('')

const BOOKLET =
  FLOOR +
  TABLE +
  `<g class="cc-page"><rect class="cc-paper" x="700" y="170" width="170" height="160"/><rect class="cc-spine" x="694" y="170" width="10" height="160"/>${LINES}</g>` +
  '<path class="cc-socket" d="M950 330v-70h80v36h90v-36h80v70z"/>' +
  '<g class="cc-fitting"><rect class="cc-stem" x="1030" y="196" width="90" height="100"/><rect class="cc-cap" x="1000" y="170" width="150" height="26"/></g>' +
  critter()

/** One frame for every scene, so that the creature is the same size in every line. What moves out of it still shows. */
const scene = (drawing) => ({ viewBox: '-10 140 1330 401', drawing })
const SCENES = { torno: scene(VISE), pino: scene(SOLDER), limite: scene(BENDING), tunel: scene(TUNNEL), guia: scene(BOOKLET) }

/**
 * The word "Claude" as a toolkit's line holds it: with the drawing beside it, or the word alone when `on` is not, and for
 * a toolkit that has no drawing.
 */
export function mascotHTML(toolkit, on) {
  if (!on || !Object.hasOwn(SCENES, toolkit)) return 'Claude'
  const { viewBox, drawing } = SCENES[toolkit]
  return `<span class="mascot mascot-${toolkit}" data-mascot><span class="mascot-word">Claude</span><svg class="mascot-art" role="img" aria-label="Claude" viewBox="${viewBox}" focusable="false">${drawing}</svg></span>`
}

/**
 * Shows each drawing in the word's place while less motion is not asked for (`less`), and lets one move only while it
 * is on screen.
 */
export function watchMascots({ doc, less, Observer }) {
  const mascots = [...doc.querySelectorAll('[data-mascot]')]
  const observer = new Observer((entries) => {
    for (const { target, isIntersecting } of entries) target.classList.toggle('mascot-run', isIntersecting)
  })
  const follow = () => {
    observer.disconnect()
    for (const one of mascots) {
      one.classList.toggle('mascot-on', !less.matches)
      if (less.matches) one.classList.toggle('mascot-run', false)
      else observer.observe(one)
    }
  }
  less.addEventListener('change', follow)
  follow()
}
