// The licences of what the built site carries of other people's: its scripts' libraries and its typefaces, read from
// the packages the build used, and a word on the model.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const PACKAGES = ['three', 'animejs', '@fontsource/barlow', '@fontsource/barlow-semi-condensed', '@fontsource/ibm-plex-mono']

export function GET() {
  const texts = PACKAGES.map((name) => {
    // `pnpm site` builds from the site's own folder, which is where its packages are.
    const folder = join(process.cwd(), 'node_modules', name)
    const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
    const text = ['LICENSE', 'LICENSE.md'].map((file) => {
      try {
        return readFileSync(join(folder, file), 'utf8')
      } catch {
        return null
      }
    }).find(Boolean)
    if (!text) throw new Error(`${name} has no licence file`)
    return `${name} ${version}\n\n${text.trim()}`
  })
  texts.push(
    "The 3D model on the home page is built from a demonstration project. Its board's part models are from KiCad's 3D model library (CC-BY-SA 4.0 with the KiCad library exception, which waives its share-alike terms for designs and the files made from them): https://www.kicad.org/libraries/license/"
  )
  return new Response(`${texts.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
