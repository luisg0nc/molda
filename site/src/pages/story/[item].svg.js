// The drawings of "How it works", each a file of its own, so that the home page fetches none of them until the section
// is near. A file carries the app's tokens and the drawings' rules, and so is right in both themes as a picture; the
// played story puts it in the page without them, since the page has both.
import tokens from '../../../../host/src/renderer/styles/tokens.css?raw'
import { arm, board, box } from '../../drawings/iso.mjs'
import rules from '../../styles/iso.css?raw'

const DRAWINGS = { arm, box, buttons: board }

const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, ' ').trim()

export const getStaticPaths = () => Object.keys(DRAWINGS).map((item) => ({ params: { item } }))

export const GET = ({ params }) =>
  new Response(DRAWINGS[params.item]().replace(/^<svg ([^>]*)>/, (_, attributes) => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}><style>${bare(tokens)} ${bare(rules)}</style>`), {
    headers: { 'Content-Type': 'image/svg+xml' }
  })
