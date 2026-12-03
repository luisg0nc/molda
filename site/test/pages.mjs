// What the tests of the built site read it by. They run on `site/dist`, so build it first: `pnpm site`.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../..', import.meta.url))
export const dist = join(root, 'site', 'dist')

/** Every file of the built site, by its path from `dist`, with forward slashes. */
export function files() {
  assert(existsSync(dist), 'site/dist is not there: run `pnpm site` first')
  return readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dist, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
}

export const read = (path) => readFileSync(join(dist, path), 'utf8')

/** The pages, each with its address as the site is served: `install/index.html` is `/install/`. */
export const pages = () =>
  files()
    .filter((path) => path.endsWith('.html'))
    .map((path) => ({ path, url: `/${path.replace(/(^|\/)index\.html$/, '$1')}`, html: read(path) }))

/** The pages a person can stay on: all but those that lead on by themselves, which there is nothing to measure of. */
export const stayed = () => pages().filter((page) => !/<meta[^>]+http-equiv="refresh"/i.test(page.html))

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
export const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] !== '#') return ENTITIES[name] ?? whole
    return String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
  })

/** A page with what no tag holds as text taken out: its scripts, styles, drawings and comments. */
export const markup = (html) => html.replace(/<!--[\s\S]*?-->|<(script|style|svg)\b[\s\S]*?<\/\1>/gi, '')

/** Every tag of a page, with its name and attributes. What is inside a script or a style is no tag. */
export function tags(html) {
  const bare = html.replace(/<!--[\s\S]*?-->/g, '').replace(/(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2>)/gi, '$1$3')
  return [...bare.matchAll(/<([a-z][a-z0-9-]*)((?:\s+[^\s"'=<>`/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/gi)].map(([, name, rest]) => {
    const attrs = {}
    for (const [, key, double, single, plain] of rest.matchAll(/([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      attrs[key.toLowerCase()] = decode(double ?? single ?? plain ?? '')
    }
    return { name: name.toLowerCase(), attrs }
  })
}

/** The words of a piece of a page, as a person reads them: no tags, no drawings. */
export const words = (html) => decode(markup(html).replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()

/** The headings of a Markdown file at one level, as their words read once drawn. A line in a code fence is none. */
export function headings(markdown, level) {
  let fenced = false
  const found = []
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const match = !fenced && line.match(new RegExp(`^#{${level}} (.+?)\\s*$`))
    if (match) found.push(match[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*_]/g, ''))
  }
  return found
}
