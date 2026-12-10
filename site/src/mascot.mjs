// Claude Code's mascot, in the place of the word "Claude" in each toolkit's line on the home page. The creature is a
// redrawing of Anthropic's mark, named in NOTICE, and so are the two scenes: torno's, at its bench with a vise, and
// pino's, soldering a board, both as the standalone apps' sites drew them. limite had no site, so its line has the
// creature alone. Nothing else is drawn here.
//
// The word is what the page holds until a script shows the drawing, so the sentence reads whole with no script, with
// less motion asked for, or with the setting in `site.mjs` off. `styles/mascot.css` moves it.

const legs = '<rect x="120" y="450" width="40" height="83"/><rect x="200" y="450" width="40" height="83"/><rect x="400" y="450" width="40" height="83"/><rect x="480" y="450" width="40" height="83"/>'
const body = '<rect x="80" y="133" width="480" height="322"/><rect x="0" y="292" width="640" height="82"/><rect class="cc-eye" x="160" y="215" width="40" height="77"/><rect class="cc-eye" x="440" y="215" width="40" height="77"/>'
const critter = (held = '') => `<g class="cc-critter">${legs}<g class="cc-body">${body}${held}</g></g>`

const VISE =
  '<rect class="cc-floor" x="-10" y="533" width="1330" height="8"/>' +
  '<g class="cc-table"><rect x="660" y="330" width="640" height="40"/><rect x="700" y="370" width="40" height="163"/><rect x="1220" y="370" width="40" height="163"/></g>' +
  '<g class="cc-vise"><rect x="820" y="290" width="340" height="40"/><rect x="820" y="170" width="60" height="120"/><rect x="1000" y="170" width="60" height="120"/><rect x="1060" y="215" width="140" height="30"/><rect class="cc-handle" x="1200" y="150" width="24" height="160"/></g>' +
  '<g class="cc-cube"><rect x="880" y="170" width="120" height="120"/><rect class="cc-cube-top" x="880" y="150" width="120" height="20"/></g>' +
  critter()

const IRON =
  '<g class="cc-iron" transform="translate(598 318)"><g class="cc-iron-arm"><rect class="cc-handle" x="0" y="-18" width="190" height="36"/><rect class="cc-grip" x="40" y="-18" width="10" height="36"/><rect class="cc-grip" x="70" y="-18" width="10" height="36"/><rect class="cc-grip" x="100" y="-18" width="10" height="36"/><rect class="cc-metal" x="190" y="-12" width="22" height="24"/><rect class="cc-shaft" x="212" y="-6" width="50" height="12"/><rect class="cc-metal" x="262" y="-3" width="28" height="6"/></g></g>'

const SOLDER =
  '<rect class="cc-floor" x="-10" y="533" width="1330" height="8"/>' +
  '<g class="cc-table"><rect x="660" y="330" width="640" height="40"/><rect x="700" y="370" width="40" height="163"/><rect x="1220" y="370" width="40" height="163"/></g>' +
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

const SCENES = {
  torno: { viewBox: '-10 140 1330 401', drawing: VISE },
  pino: { viewBox: '-10 140 1330 401', drawing: SOLDER },
  limite: { viewBox: '-4 129 648 408', drawing: critter() }
}

/**
 * The word "Claude" as a toolkit's line holds it: with the drawing beside it, or the word alone when `on` is not, and for
 * a toolkit that has no drawing (tunel).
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
